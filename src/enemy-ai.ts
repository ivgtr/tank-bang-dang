import { moveSentryToPost, observeSentryCorner, stepSpecialManeuver, updateSentryAim } from './enemy-roles.ts'
import { config } from './config.ts'
import type { PatrolDeployment, PursuitSettings } from './config.ts'
import { drivePathClear, pathLength, tankBlockers, vehicleId } from './course.ts'
import type { EnemyId, EnemyState, GameState, Point, Point3 } from './game.ts'
import { chooseTacticalPlan, reportSighting } from './tactical-ai.ts'
import type { Observation, TacticalOrder, TacticsState } from './tactical-ai.ts'
import { vehicles } from './vehicles.ts'
import { bankFlightPreview, directShotAvailable, planBankShot, rememberPlayer, tickReload } from './weapons.ts'
import type { RememberedTarget } from './weapons.ts'
import { finishWarning, startWarning, tryStartShot, turnTurret } from './enemy-fire.ts'
import type { FinalWarning } from './enemy-fire.ts'
import { moveAlong, patrolRecheckTime, planFromTank, updatePatrol } from './enemy-patrol.ts'
import type { PatrolState, PursuitState } from './enemy-patrol.ts'

export interface EnemyActions {
  move(game: GameState, enemy: EnemyState, dx: number, dz: number): void
  visibleTarget(game: GameState, enemy: EnemyState): Point3 | null
  aim(game: GameState, enemy: EnemyState, point: Point3): void
  shoot(game: GameState, enemy: EnemyState, point: Point3, maxReflections?: number): boolean
  warn?(enemy: EnemyState, bank: boolean): void
  warnBeforeShot?: FinalWarning
}

function playerInSight(game: GameState, enemy: EnemyState, pursuit: PursuitState, settings: PursuitSettings,
  actions: EnemyActions): Point3 | null {
  const dx = game.player.x - enemy.x
  const dz = game.player.z - enemy.z
  const distance = Math.hypot(dx, dz)
  const alertRange = pursuit.hitCheck || pursuit.hitFocus ? config.enemy.hitCheck.extraSightRange : 0
  const range = alertRange && game.mission.counterfire
    ? config.shell.speed * config.shell.lifetime : settings.detectionRange + alertRange
  if (distance > range) return null
  const facing = dx * Math.sin(enemy.turretHeading) + dz * Math.cos(enemy.turretHeading)
  if ((pursuit.mode !== 'chasing' || pursuit.hitCheck) && facing < distance * Math.cos(settings.fieldOfView * Math.PI / 360)) return null
  return actions.visibleTarget(game, enemy)
}

export function collectTacticalOrders(game: GameState, actions: EnemyActions): Map<EnemyId, TacticalOrder> | undefined {
  const groups = new Map<string, { enemy: EnemyState; visible: Point3 | null; state: TacticsState; ttl: number }[]>()
  for (const enemy of game.enemies) {
    const pursuit = enemy.patrol?.pursuit
    const settings = enemy.deployment.kind === 'patrol' ? enemy.deployment.pursuit : undefined
    if (enemy.hp <= 0 || !pursuit?.tactics || !settings?.tactics) continue
    const visible = playerInSight(game, enemy, pursuit, settings, actions)
    const state = pursuit.tactics
    if (visible) state.observed = reportSighting(enemy, rememberPlayer(game, visible), state.observed, game.elapsed)
    const group = settings.tactics.group ?? String(enemy.id)
    const member = { enemy, visible, state, ttl: settings.searchTime }
    const members = groups.get(group)
    if (members) members.push(member)
    else groups.set(group, [member])
  }
  if (!groups.size) return undefined

  const orders = new Map<EnemyId, TacticalOrder>()
  for (const members of groups.values()) {
    // Sightings and role reservations are read before anyone moves this step.
    const report = members.flatMap(({ state, ttl }) => [state.observed, state.shared]
      .filter((record): record is Observation => record !== null && game.elapsed - record.at < ttl))
      .sort((a, b) => b.at - a.at || a.observer - b.observer)[0] ?? null
    const primary = members.find(({ state }) => state.role === 'pursuer')
      ?? members.find(({ enemy }) => enemy.id === report?.observer)
      ?? members.reduce((a, b) => a.enemy.id < b.enemy.id ? a : b)
    for (const member of members) {
      const flank = member !== primary
      const partner = flank ? primary : members.find((other) => other !== member)
      const position = partner?.state.plan?.goal ?? partner?.enemy
      member.state.shared = report
      orders.set(member.enemy.id, {
        visible: member.visible, report, role: flank ? 'flanker' : 'pursuer',
        partner: position ? { x: position.x, z: position.z } : null,
      })
    }
  }
  return orders
}

function approachPath(game: GameState, enemy: EnemyState, target: Point, standOff: number, includePlayer = true): Point[] {
  const angle = Math.atan2(enemy.x - target.x, enemy.z - target.z)
  for (const offset of [0, Math.PI / 3, -Math.PI / 3]) {
    const goal = { x: target.x + Math.sin(angle + offset) * standOff, z: target.z + Math.cos(angle + offset) * standOff }
    const path = planFromTank(game, enemy, goal, includePlayer)
    if (path.length > 0) return path
  }
  return []
}

function firingRoute(game: GameState, enemy: EnemyState, target: RememberedTarget, settings: PursuitSettings): Point[] {
  const positions = Object.values(game.stage.navigation.points)
    .map((point) => ({ point, distance: Math.hypot(point.x - enemy.x, point.z - enemy.z) }))
    .filter(({ distance }) => distance >= 0.8 && distance <= settings.detectionRange)
    .sort((a, b) => a.distance - b.distance)
  for (const { point } of positions) {
    const candidate = { ...enemy, ...point }
    if (!directShotAvailable(game, candidate, target, settings.fireRange) &&
      !planBankShot(game, candidate, target, settings.bankRange)) continue
    const path = planFromTank(game, enemy, point, false)
    if (path.length > 0) return path
  }
  return []
}

function resetPursuitPath(pursuit: PursuitState, keepDelay = false) {
  pursuit.path = []
  if (!keepDelay) pursuit.replanLeft = 0
  pursuit.blockedTime = 0
  pursuit.searchPoint = null
}

function scanFromHull(enemy: EnemyState, dt: number, range: number) {
  enemy.scanPhase = (enemy.scanPhase + 1.7 * dt) % (Math.PI * 2)
  enemy.turretHeading = enemy.heading + Math.sin(enemy.scanPhase) * range
  enemy.gunPitch = 0
}

function returnToPatrol(game: GameState, enemy: EnemyState, patrol: PatrolState, pursuit: PursuitState,
  definition: PatrolDeployment, dt: number, actions: EnemyActions) {
  const points = game.stage.navigation.points
  if (pursuit.returnStop !== null && Math.hypot(
    points[definition.stops[pursuit.returnStop]].x - enemy.x,
    points[definition.stops[pursuit.returnStop]].z - enemy.z,
  ) <= 0.06) {
    if (patrol.currentStop !== pursuit.returnStop) patrol.previousStop = patrol.currentStop
    patrol.currentStop = pursuit.returnStop
    patrol.route = null
    patrol.stopLeft = Math.min(definition.stopTime, 0.9)
    patrol.waitLeft = 0
    pursuit.mode = 'patrol'
    pursuit.returnStop = null
    pursuit.lastSeen = null
    resetPursuitPath(pursuit)
    return
  }

  if (pursuit.replanLeft <= 0) {
    const stops = definition.stops.map((name, index) => ({ point: points[name], index }))
      .sort((a, b) => Math.hypot(a.point.x - enemy.x, a.point.z - enemy.z) - Math.hypot(b.point.x - enemy.x, b.point.z - enemy.z))
    pursuit.path = []
    for (const { point, index } of stops) {
      const path = planFromTank(game, enemy, point, false)
      if (path.length === 0) continue
      pursuit.path = path
      pursuit.returnStop = index
      break
    }
    pursuit.replanLeft = patrolRecheckTime
  }
  moveAlong(game, enemy, pursuit, definition.speed, dt, actions.move, false)
}

function updatePursuit(game: GameState, enemy: EnemyState, patrol: PatrolState, pursuit: PursuitState,
  definition: PatrolDeployment, settings: PursuitSettings, dt: number, actions: EnemyActions, confirmed?: Point3): Point3 | null {
  pursuit.replanLeft = Math.max(0, pursuit.replanLeft - dt)
  if (pursuit.mode === 'returning' && !confirmed) {
    returnToPatrol(game, enemy, patrol, pursuit, definition, dt, actions)
    return null
  }

  const patrolling = pursuit.mode === 'patrol'
  if (!confirmed && patrolling && updatePatrol(game, enemy, patrol, definition, dt, actions.move)) scanFromHull(enemy, dt, 0.85)
  const target = confirmed ?? playerInSight(game, enemy, pursuit, settings, actions)
  if (target) {
    if (pursuit.mode !== 'chasing') resetPursuitPath(pursuit)
    pursuit.mode = 'chasing'
    pursuit.lastSeen = rememberPlayer(game, target)
    pursuit.bankUsed = false
    if (Math.hypot(target.x - enemy.x, target.z - enemy.z) <= settings.fireRange) {
      resetPursuitPath(pursuit)
      actions.aim(game, enemy, target)
      return target
    }
    if (patrolling) return null
    if (pursuit.replanLeft <= 0) {
      pursuit.path = approachPath(game, enemy, target, settings.fireRange * 0.72)
      pursuit.replanLeft = patrolRecheckTime
    }
  } else {
    if (patrolling) return null
    if (pursuit.mode === 'chasing') {
      pursuit.mode = 'searching'
      pursuit.searchLeft = settings.searchTime
      resetPursuitPath(pursuit)
    }
    pursuit.searchLeft -= dt
    const memory = pursuit.lastSeen
    if (memory && pursuit.replanLeft <= 0) {
      if (!pursuit.bankUsed && pursuit.searchLeft > 0 && enemy.reloadLeft <= config.enemy.bankWarningTime) {
        const bank = planBankShot(game, enemy, memory, settings.bankRange)
        if (bank) {
          pursuit.bankUsed = true
          resetPursuitPath(pursuit)
          if (settings.bankMode === 'suppress') {
            // Match the firing pause and reload in the comparison with the round disabled.
            pursuit.bankHoldLeft = config.enemy.bankWarningTime
          } else {
            actions.aim(game, enemy, bank.point)
            startWarning(enemy, bank.point, actions, bankFlightPreview(game, enemy, bank))
          }
          return null
        }
      }
      const currentAngle = directShotAvailable(game, enemy, memory, settings.fireRange)
      pursuit.path = currentAngle ? [] : firingRoute(game, enemy, memory, settings)
      if (pursuit.path.length === 0) pursuit.path = planFromTank(game, enemy, memory.point, false)
      if (pursuit.path.length === 0) pursuit.path = approachPath(game, enemy, memory.point, 3.2, false)
      pursuit.searchPoint = pursuit.path.at(-1) ?? null
      pursuit.replanLeft = patrolRecheckTime
    }
    if (nearSearchPoint(enemy, pursuit)) {
      pursuit.path = []
      scanFromHull(enemy, dt, 1.5)
    }
  }

  const moved = moveAlong(game, enemy, pursuit, settings.speed, dt, actions.move, Boolean(target))
  pursuit.blockedTime = moved ? 0 : pursuit.blockedTime + dt
  if ((!nearSearchPoint(enemy, pursuit) && pursuit.blockedTime >= settings.blockedTimeout) ||
    (pursuit.mode === 'searching' && pursuit.searchLeft <= 0)) {
    pursuit.mode = 'returning'
    resetPursuitPath(pursuit)
  }
  return null
}

const tacticalRecheck = 0.35

function reportsChanged(previous: Observation, current: Observation) {
  return previous.observer !== current.observer ||
    Math.hypot(previous.point.x - current.point.x, previous.point.z - current.point.z) > 1.4
}

function updateTactical(game: GameState, enemy: EnemyState, patrol: PatrolState, pursuit: PursuitState,
  state: TacticsState, definition: PatrolDeployment, settings: PursuitSettings, order: TacticalOrder,
  dt: number, actions: EnemyActions): Point3 | null {
  pursuit.replanLeft = Math.max(0, pursuit.replanLeft - dt)
  const report = order.visible ? state.observed : order.report
  if (!report || game.elapsed - report.at >= settings.searchTime) {
    state.role = null
    state.plan = state.avoid = null
    state.flankVisibleTime = 0
    state.flankUntil = 0
    if (pursuit.mode === 'patrol') {
      if (updatePatrol(game, enemy, patrol, definition, dt, actions.move)) scanFromHull(enemy, dt, 0.85)
    } else {
      if (pursuit.mode !== 'returning') resetPursuitPath(pursuit)
      pursuit.mode = 'returning'
      returnToPatrol(game, enemy, patrol, pursuit, definition, dt, actions)
    }
    return null
  }

  pursuit.lastSeen = report
  const mode = order.visible ? 'chasing' : 'searching'
  const roleChanged = state.role !== order.role
  const inRange = order.visible && Math.hypot(order.visible.x - enemy.x, order.visible.z - enemy.z) <= settings.fireRange
  const { minimumCommitment, arrivalMargin, retargetDistance, visibleGraceTime } = config.enemy.flank
  state.flankVisibleTime = inRange && state.flankUntil > game.elapsed ? state.flankVisibleTime + dt : 0
  const previous = state.plan
  const continuingFlank = !roleChanged && previous && state.flankUntil > game.elapsed &&
    state.flankVisibleTime < visibleGraceTime &&
    Math.hypot(enemy.x - previous.goal.x, enemy.z - previous.goal.z) > 0.15 &&
    Math.hypot(previous.observation.point.x - report.point.x, previous.observation.point.z - report.point.z) <= retargetDistance
  if (!continuingFlank && (roleChanged || pursuit.mode !== mode)) {
    state.role = order.role
    state.plan = state.avoid = null
    state.flankUntil = 0
    // Keep the planning delay when a corner alternates between visible and hidden.
    resetPursuitPath(pursuit, !roleChanged)
  }
  pursuit.mode = mode
  if (order.visible) {
    pursuit.bankUsed = false
    if (!continuingFlank && inRange) {
      state.plan = null
      state.flankUntil = 0
      resetPursuitPath(pursuit, true)
      actions.aim(game, enemy, order.visible)
      return order.visible
    }
  }
  if (state.avoid && state.avoid.until < game.elapsed) state.avoid = null
  if (!continuingFlank && pursuit.replanLeft <= 0 &&
    (!state.plan || state.plan.action === 'search' || reportsChanged(state.plan.observation, report))) {
    const next = chooseTacticalPlan(game, enemy, settings, report, order, state.avoid?.goal ?? null, pursuit.bankUsed)
    state.plan = next
    state.flankVisibleTime = 0
    pursuit.replanLeft = tacticalRecheck
    pursuit.path = [...next.path]
    // Only an assigned flank with a tested route can outrank an immediate direct shot.
    state.flankUntil = order.role === 'flanker' && next.opening && next.path.length
      ? game.elapsed + Math.min(settings.searchTime, Math.max(minimumCommitment, pathLength(enemy, next.path) / settings.speed + arrivalMargin))
      : 0
  }

  const plan = state.plan
  if (!plan) return null
  if (Math.hypot(enemy.x - plan.goal.x, enemy.z - plan.goal.z) <= 0.15) {
    if (plan.action === 'bank' && !pursuit.bankUsed && enemy.reloadLeft <= config.enemy.bankWarningTime) {
      const bank = planBankShot(game, enemy, plan.target, settings.bankRange)
      if (bank) {
        pursuit.bankUsed = true
        state.plan = null
        resetPursuitPath(pursuit)
        actions.aim(game, enemy, bank.point)
        startWarning(enemy, bank.point, actions, bankFlightPreview(game, enemy, bank))
      } else {
        state.avoid = { goal: plan.goal, until: game.elapsed + 1.2 }
        state.plan = null
      }
    } else {
      if (plan.action === 'pursue') plan.action = 'search'
      actions.aim(game, enemy, plan.target.point)
    }
    pursuit.blockedTime = 0
    return null
  }
  const moved = moveAlong(game, enemy, pursuit, settings.speed, dt, actions.move, false)
  pursuit.blockedTime = moved ? 0 : pursuit.blockedTime + dt
  if (pursuit.blockedTime >= tacticalRecheck) {
    state.avoid = { goal: plan.goal, until: game.elapsed + 1.2 }
    state.plan = null
    state.flankUntil = 0
    resetPursuitPath(pursuit)
  }
  return null
}

function nearSearchPoint(enemy: EnemyState, pursuit: PursuitState): boolean {
  const point = pursuit.searchPoint
  return point !== null && Math.hypot(point.x - enemy.x, point.z - enemy.z) <= 0.2
}

export function turnPatrolTowardHit(enemy: EnemyState, dt: number) {
  const pursuit = enemy.patrol?.pursuit
  if (!pursuit?.hitCheck || enemy.warningPoint || pursuit.bankHoldLeft > 0) return
  const check = pursuit.hitCheck
  const turn = config.enemy.hitCheck.turnDegreesPerSecond * Math.PI / 180 * dt
  if (turnTurret(enemy, check.heading, 0, turn) === 0) {
    check.holdLeft = Math.max(0, check.holdLeft - dt)
  }
}

function inspectHitBearing(game: GameState, enemy: EnemyState, pursuit: PursuitState, dt: number, actions: EnemyActions) {
  const check = pursuit.hitCheck!
  if (check.holdLeft > 0) return

  // A hit supplies a bearing. A short approach can reveal the attacker around cover.
  const distance = config.enemy.hitCheck.advanceSpeed * Math.min(dt, check.advanceLeft)
  const dx = Math.sin(check.heading) * distance
  const dz = Math.cos(check.heading) * distance
  const target = { x: enemy.x + dx, z: enemy.z + dz }
  const radius = vehicles[vehicleId(game, enemy)].radius
  const blockers = tankBlockers(game, enemy, false)
  if (!check.detour && drivePathClear(game.stage, enemy, [target], radius, blockers)) {
    enemy.heading = check.heading
    actions.move(game, enemy, dx, dz)
  } else if (game.mission.counterfire) {
    // Follow only the impact bearing and reachable terrain when the attacker is hidden.
    if (!check.detour) {
      const options = Object.values(game.stage.navigation.points)
        .filter((point) => {
          const x = point.x - enemy.x
          const z = point.z - enemy.z
          const length = Math.hypot(x, z)
          return length >= 1 && length <= 5 && (x * Math.sin(check.heading) + z * Math.cos(check.heading)) > -length * 0.25
        })
        .sort((a, b) => Math.hypot(a.x - enemy.x, a.z - enemy.z) - Math.hypot(b.x - enemy.x, b.z - enemy.z))
      const opening = options.find((point) => drivePathClear(game.stage, enemy, [point], radius, blockers))
      check.detour = opening ? [opening] : []
    }
    if (check.detour.length) {
      const { turretHeading, gunPitch } = enemy
      moveAlong(game, enemy, { path: check.detour }, config.enemy.hitCheck.advanceSpeed, dt, actions.move, false)
      enemy.turretHeading = turretHeading
      enemy.gunPitch = gunPitch
    }
  }
  check.advanceLeft = Math.max(0, check.advanceLeft - dt)
  if (check.advanceLeft <= 1e-9) pursuit.hitCheck = null
}

export function updateEnemy(game: GameState, enemy: EnemyState, dt: number, actions: EnemyActions, order?: TacticalOrder) {
  const definition = enemy.deployment
  tickReload(enemy, dt)
  if (enemy.warningPoint) {
    const patrol = enemy.patrol
    const pursuit = patrol?.pursuit
    if (patrol && !pursuit) patrol.stopLeft = Math.max(0, patrol.stopLeft - dt)
    const sight = definition.kind === 'patrol' && definition.pursuit && pursuit
      ? order ? order.visible : playerInSight(game, enemy, pursuit, definition.pursuit, actions)
      : enemy.warningPath || enemy.warningImminent ? null : actions.visibleTarget(game, enemy)
    if (pursuit) {
      if (sight) pursuit.lastSeen = rememberPlayer(game, sight)
      else pursuit.hitFocus = false
    }
    if (definition.kind === 'sentry' && !enemy.warningImminent) observeSentryCorner(game, enemy, sight)
    finishWarning(game, enemy, sight, dt, actions)
    return
  }
  if (enemy.returnPoint) {
    const dx = enemy.returnPoint.x - enemy.x
    const dz = enemy.returnPoint.z - enemy.z
    const distance = Math.hypot(dx, dz)
    if (distance <= 0.002) enemy.returnPoint = null
    else {
      const fraction = Math.min(1, 2.1 * dt / distance)
      actions.move(game, enemy, dx * fraction, dz * fraction)
    }
  }
  if (definition.kind === 'patrol' && definition.pursuit && enemy.patrol?.pursuit) {
    const pursuit = enemy.patrol.pursuit
    if (pursuit.bankHoldLeft > 0) {
      pursuit.bankHoldLeft = Math.max(0, pursuit.bankHoldLeft - dt)
      if (pursuit.bankHoldLeft === 0) enemy.reloadLeft = definition.shotInterval
      return
    }
    const settings = definition.pursuit
    const sight = () => order ? order.visible : playerInSight(game, enemy, pursuit, settings, actions)
    const checkingHit = Boolean(pursuit.hitCheck)
    let confirmed: Point3 | undefined
    if (checkingHit || pursuit.hitFocus) {
      confirmed = sight() ?? undefined
      pursuit.hitFocus = Boolean(confirmed)
      if (pursuit.hitCheck) {
        if (!confirmed) {
          inspectHitBearing(game, enemy, pursuit, dt, actions)
          return
        }
        pursuit.hitCheck = null
      }
    }
    if (!checkingHit && stepSpecialManeuver(game, enemy, confirmed ?? sight(), dt, actions)) return
    if (game.mission.counterfire && confirmed && (definition.role === 'marksman' || definition.role === 'layer') &&
      Math.hypot(confirmed.x - enemy.x, confirmed.z - enemy.z) <= settings.fireRange + config.enemy.hitCheck.counterfireRangeBonus &&
      tryStartShot(game, enemy, confirmed, true, actions)) return
    const target = order && pursuit.tactics
      ? updateTactical(game, enemy, enemy.patrol, pursuit, pursuit.tactics, definition, settings, order, dt, actions)
      : updatePursuit(game, enemy, enemy.patrol, pursuit, definition, settings, dt, actions, confirmed)
    if (confirmed && !target && !enemy.warningPoint) actions.aim(game, enemy, confirmed)
    tryStartShot(game, enemy, target, true, actions)
    return
  }
  if (definition.kind === 'patrol' && enemy.patrol && !updatePatrol(game, enemy, enemy.patrol, definition, dt, actions.move)) {
    return
  }

  const player = actions.visibleTarget(game, enemy)
  if (definition.kind === 'sentry') {
    observeSentryCorner(game, enemy, player)
    if (!moveSentryToPost(game, enemy, player, dt, actions)) {
      updateSentryAim(game, enemy, player, definition.tracking, dt, actions)
    }
    return
  }
  const timeToWarn = !enemy.patrol || enemy.patrol.stopLeft > config.enemy.warningTime
  tryStartShot(game, enemy, player, timeToWarn, actions)
}
