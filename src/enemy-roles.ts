import { config } from './config.ts'
import type { SentryTracking } from './config.ts'
import { cueBeforeShot, readyToWarn, startWarning, tryStartShot, turnTurret } from './enemy-fire.ts'
import { drivePathClear, findDrivePath, tankBlockers, vehicleId, wallImpact } from './course.ts'
import { smokeBlocksSight } from './equipment.ts'
import type { EnemyActions } from './enemy-ai.ts'
import type { EnemyState, GameState, Point, Point3 } from './game.ts'
import { directShotAvailable, gunAngles, rememberPlayer } from './weapons.ts'
import type { RememberedTarget } from './weapons.ts'
import { vehicles } from './vehicles.ts'

export interface EnemyManeuver {
  post: Point[]
  changedPost: boolean
  corner: { target: RememberedTarget; until: number; visible: boolean; exposures: number } | null
  burst: { point: Point3; left: number } | null
  evade: Point | null
  dodgeLeft: number
  layerLeft: number
  mineCooldown: number
  minesPlaced: number
}

export function createManeuver(): EnemyManeuver {
  return { post: [], changedPost: false, corner: null, burst: null, evade: null, dodgeLeft: 0, layerLeft: 0, mineCooldown: 0, minesPlaced: 0 }
}

export function moveSentryToPost(game: GameState, enemy: EnemyState, sight: Point3 | null, dt: number, actions: EnemyActions) {
  const { deployment, maneuver } = enemy
  const settings = config.enemy.maneuvers.sentry
  if (deployment.kind !== 'sentry' || !deployment.relocate || enemy.warningPoint) return false
  const radius = vehicles[vehicleId(game, enemy)].radius
  const blockers = tankBlockers(game, enemy, Boolean(sight))
  if (sight && !maneuver.changedPost && enemy.reloadLeft <= config.enemy.warningTime) {
    maneuver.changedPost = true
    const target = rememberPlayer(game, sight)
    const direction = Math.atan2(sight.x - enemy.x, sight.z - enemy.z)
    const posts = Object.values(game.stage.navigation.points)
      .filter((point) => {
        const distance = Math.hypot(point.x - enemy.x, point.z - enemy.z)
        return distance >= 2.4 && distance <= 6.6
      })
    for (const side of [1, -1]) {
      posts.push({ x: enemy.x + settings.fallbackDistance * Math.cos(direction) * side, z: enemy.z - settings.fallbackDistance * Math.sin(direction) * side })
    }
    for (const post of posts) {
      if (!directShotAvailable(game, { ...enemy, ...post }, target, 23)) continue
      const path = findDrivePath(game.stage, enemy, post, radius, blockers)
      if (path.length) {
        maneuver.post = path
        break
      }
    }
  }
  const goal = maneuver.post[0]
  if (!goal) return false
  if (!drivePathClear(game.stage, enemy, [goal], radius, blockers)) {
    maneuver.post = []
    return false
  }
  if (moveToward(game, enemy, goal, settings.postSpeed * dt, actions)) maneuver.post.shift()
  if (sight && !deployment.tracking) actions.aim(game, enemy, sight)
  return true
}

function moveToward(game: GameState, enemy: EnemyState, goal: Point, distance: number, actions: EnemyActions) {
  const dx = goal.x - enemy.x
  const dz = goal.z - enemy.z
  const remaining = Math.hypot(dx, dz)
  if (remaining <= 0.05) return true
  enemy.heading = Math.atan2(dx, dz)
  const fraction = Math.min(1, distance / remaining)
  actions.move(game, enemy, dx * fraction, dz * fraction)
  return remaining <= distance
}

export function stepSpecialManeuver(game: GameState, enemy: EnemyState, sight: Point3 | null, dt: number, actions: EnemyActions): boolean {
  const { deployment, maneuver } = enemy
  if (deployment.kind !== 'patrol' || !deployment.role) return false
  if (maneuver.burst) {
    if (sight && !enemy.warningImminent && game.mission.enemyAim !== 'fixed') {
      maneuver.burst.point = sight
      actions.aim(game, enemy, sight)
    }
    cueBeforeShot(enemy, enemy.reloadLeft, actions.warnBeforeShot)
    if (enemy.reloadLeft <= 0) {
      if (!actions.shoot(game, enemy, maneuver.burst.point, 0) || --maneuver.burst.left <= 0) maneuver.burst = null
      else enemy.reloadLeft = config.enemy.maneuvers.rush.burstInterval
      enemy.warningImminent = false
    }
    return true
  }
  if (deployment.role === 'marksman') return stepMarksman(game, enemy, sight, dt, actions)
  if (deployment.role === 'layer') return stepLayer(game, enemy, dt, actions)
  return false
}

function stepMarksman(game: GameState, enemy: EnemyState, sight: Point3 | null, dt: number, actions: EnemyActions) {
  const { maneuver } = enemy
  maneuver.dodgeLeft = Math.max(0, maneuver.dodgeLeft - dt)
  if (!maneuver.evade && maneuver.dodgeLeft === 0) {
    const threat = game.shells.find((shell) => {
      if (shell.owner !== 'player') return false
      const dx = enemy.x - shell.x
      const dz = enemy.z - shell.z
      const ahead = dx * shell.direction.x + dz * shell.direction.z
      return ahead > 0 && ahead < 8 && Math.abs(dx * shell.direction.z - dz * shell.direction.x) < 0.9 &&
        !wallImpact(game.stage, shell, { x: enemy.x, y: shell.y, z: enemy.z }) &&
        !smokeBlocksSight(game, shell, { x: enemy.x, y: shell.y, z: enemy.z })
    })
    const nearby = sight && Math.hypot(sight.x - enemy.x, sight.z - enemy.z) < 7 && enemy.reloadLeft > 0.55
    if (threat || nearby) {
      const angle = threat ? Math.atan2(threat.direction.x, threat.direction.z)
        : Math.atan2(enemy.x - sight!.x, enemy.z - sight!.z)
      const turns = threat ? [Math.PI / 2, -Math.PI / 2] : [0, Math.PI / 3, -Math.PI / 3]
      for (const offset of turns) {
        const target = { x: enemy.x + Math.sin(angle + offset) * 2.2, z: enemy.z + Math.cos(angle + offset) * 2.2 }
        if (!drivePathClear(game.stage, enemy, [target], vehicles.light.radius, tankBlockers(game, enemy, Boolean(sight)))) continue
        maneuver.evade = target
        maneuver.dodgeLeft = 2.1
        break
      }
    }
  }
  if (!maneuver.evade) return false
  const before = { x: enemy.x, z: enemy.z }
  if (moveToward(game, enemy, maneuver.evade, 7.2 * dt, actions) ||
    Math.hypot(enemy.x - before.x, enemy.z - before.z) < 0.0001) maneuver.evade = null
  if (sight) actions.aim(game, enemy, sight)
  return true
}

function stepLayer(game: GameState, enemy: EnemyState, dt: number, actions: EnemyActions) {
  const { maneuver, patrol } = enemy
  maneuver.mineCooldown = Math.max(0, maneuver.mineCooldown - dt)
  const pursuit = patrol?.pursuit
  const memory = pursuit?.lastSeen
  const settings = config.enemy.maneuvers.layer
  if (maneuver.layerLeft > 0) {
    maneuver.layerLeft = Math.max(0, maneuver.layerLeft - dt)
    if (maneuver.layerLeft === 0) {
      game.enemyMines.push({ x: enemy.x, z: enemy.z, owner: enemy.id, armLeft: config.equipment.mine.enemyArmTime, fuse: null })
      maneuver.minesPlaced++
      maneuver.mineCooldown = settings.interval
    }
    return true
  }
  const nearOpening = Object.values(game.stage.navigation.points)
    .some((point) => Math.hypot(point.x - enemy.x, point.z - enemy.z) < 2.1)
  if (!memory || pursuit.mode === 'returning' || !nearOpening || maneuver.mineCooldown > 0 || maneuver.minesPlaced >= settings.limit ||
    Math.hypot(memory.point.x - enemy.x, memory.point.z - enemy.z) > 13 ||
    game.enemyMines.some((mine) => Math.hypot(mine.x - enemy.x, mine.z - enemy.z) < 3.5)) return false
  maneuver.layerLeft = settings.deployTime
  actions.warn?.(enemy, false)
  return true
}

function nextScanHeading(enemy: EnemyState, dt: number): number {
  const { scanRate, scanRange } = config.enemy.types.sentry
  enemy.scanPhase = (enemy.scanPhase + scanRate * dt) % (Math.PI * 2)
  return enemy.deployment.spawn.heading + Math.sin(enemy.scanPhase) * scanRange
}

export function observeSentryCorner(game: GameState, enemy: EnemyState, sight: Point3 | null) {
  if (game.mission.enemyAim === 'fixed') return
  const { holdTime, repeatDistance } = config.enemy.sentryWatch
  const previous = enemy.maneuver.corner
  if (sight) {
    const sameCorner = previous && game.elapsed < previous.until &&
      Math.hypot(previous.target.point.x - sight.x, previous.target.point.z - sight.z) <= repeatDistance
    const exposures = sameCorner ? previous.exposures + Number(!previous.visible) : 1
    enemy.maneuver.corner = {
      target: rememberPlayer(game, sight), visible: true, until: game.elapsed + holdTime, exposures,
    }
  } else if (previous) {
    previous.visible = false
    if (game.elapsed >= previous.until) enemy.maneuver.corner = null
  }
}

export function updateSentryAim(game: GameState, enemy: EnemyState, player: Point3 | null,
  tracking: SentryTracking | undefined, dt: number, actions: EnemyActions) {
  const turnRate = tracking?.turnDegreesPerSecond ?? config.enemy.types.sentry.scanTurnDegreesPerSecond
  const maxTurn = turnRate * Math.PI / 180 * dt
  if (!player) {
    if (game.elapsed < enemy.scanHoldUntil) return
    const corner = enemy.maneuver.corner
    if (!corner) {
      turnTurret(enemy, nextScanHeading(enemy, dt), 0, maxTurn)
      return
    }
    const angles = gunAngles(game, enemy, corner.target.point)
    if (!angles) return
    const remaining = turnTurret(enemy, angles.turretHeading, angles.gunPitch, maxTurn)
    const tolerance = (tracking?.aimToleranceDegrees ?? 4) * Math.PI / 180
    // At most one shot at a repeatedly exposed lane, with the normal full warning.
    if (corner.exposures >= 2 && remaining <= tolerance && readyToWarn(enemy) &&
      directShotAvailable(game, enemy, corner.target, Infinity)) {
      corner.exposures = 0
      startWarning(enemy, corner.target.point, actions)
    }
    return
  }

  if (!tracking) {
    if (!tryStartShot(game, enemy, player, true, actions)) actions.aim(game, enemy, player)
    return
  }

  const angles = gunAngles(game, enemy, player)
  if (!angles) return
  const remaining = turnTurret(enemy, angles.turretHeading, angles.gunPitch, maxTurn)
  if (remaining <= tracking.aimToleranceDegrees * Math.PI / 180 && readyToWarn(enemy)) {
    startWarning(enemy, player, actions)
  }
}
