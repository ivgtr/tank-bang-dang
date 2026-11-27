import { config } from './config.ts'
import type { PursuitSettings } from './config.ts'
import { drivePathClear, findDrivePath, pathLength, tankBlockers, vehicleId } from './course.ts'
import type { EnemyId, EnemyState, GameState, Point, Point3 } from './game.ts'
import { vehicles } from './vehicles.ts'
import { directShotAvailable, planBankShot } from './weapons.ts'
import type { RememberedTarget } from './weapons.ts'

export interface Observation extends RememberedTarget {
  observer: EnemyId
  at: number
  movement: Point
}

type Role = 'pursuer' | 'flanker'
type Action = 'pursue' | 'reposition' | 'bank' | 'guard' | 'search'

export interface TacticalPlan {
  action: Action
  goal: Point
  path: Point[]
  opening?: string
  target: RememberedTarget
  observation: Observation
}

export interface TacticsState {
  observed: Observation | null
  shared: Observation | null
  role: Role | null
  flankUntil: number
  flankVisibleTime: number
  plan: TacticalPlan | null
  avoid: { goal: Point; until: number } | null
}

export interface TacticalOrder {
  visible: Point3 | null
  report: Observation | null
  role: Role
  partner: Point | null
}

export function createTactics(): TacticsState {
  return { observed: null, shared: null, role: null, flankUntil: 0, flankVisibleTime: 0, plan: null, avoid: null }
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

export function reportSighting(enemy: EnemyState, seen: RememberedTarget, previous: Observation | null, at: number): Observation {
  const interval = previous ? at - previous.at : Infinity
  const recent = previous && interval > 0 && interval <= 0.2
  return {
    ...seen, observer: enemy.id, at,
    movement: recent
      ? { x: (seen.point.x - previous.point.x) / interval, z: (seen.point.z - previous.point.z) / interval }
      : { x: 0, z: 0 },
  }
}

function inferredTarget(game: GameState, observation: Observation): RememberedTarget {
  const { point, movement } = observation
  const speed = Math.hypot(movement.x, movement.z)
  const lead = speed > 0 ? Math.min(0.55, 2.7 / speed) : 0
  const stage = game.stage
  for (const fraction of [1, 0.5]) {
    const future = { ...point, x: point.x + movement.x * lead * fraction, z: point.z + movement.z * lead * fraction }
    if (drivePathClear(stage, point, [future], vehicles[game.loadout.vehicle].radius, [])) {
      return { ...observation, point: future }
    }
  }
  return observation
}

function approachGoal(enemy: EnemyState, target: Point, standOff: number): Point {
  const separation = distance(enemy, target)
  if (separation <= standOff) return { x: enemy.x, z: enemy.z }
  const fraction = standOff / separation
  return { x: target.x + (enemy.x - target.x) * fraction, z: target.z + (enemy.z - target.z) * fraction }
}

function sameDirection(target: Point, a: Point, b: Point) {
  const radii = distance(target, a) * distance(target, b)
  return radii > 0.01 && ((a.x - target.x) * (b.x - target.x) + (a.z - target.z) * (b.z - target.z)) / radii > 0.63
}

export function chooseTacticalPlan(game: GameState, enemy: EnemyState, settings: PursuitSettings,
  observation: Observation, order: TacticalOrder, avoid: Point | null, bankUsed: boolean): TacticalPlan {
  const { stage } = game
  const radius = vehicles[vehicleId(game, enemy)].radius
  // Navigation knows allied vehicles. Hidden player coordinates never enter the candidate search.
  const obstacles = tankBlockers(game, enemy, false)
  const route = (point: Point) => findDrivePath(stage, enemy, point, radius, obstacles)
  const lead = inferredTarget(game, observation)
  const targets = distance(lead.point, observation.point) > 0.3 ? [lead, observation] : [observation]
  const remaining = settings.searchTime - (game.elapsed - observation.at)
  const flank = order.role === 'flanker'
  const flankByReflection = settings.tactics?.flankByReflection
  const teamBankPenalty = order.partner && !flank ? 2.5 : 0
  const ranked: { plan: TacticalPlan; score: number }[] = []

  function consider(action: Action, goal: Point, path: Point[], target: RememberedTarget, score: number, opening?: string) {
    if (path.length === 0 || (avoid && distance(goal, avoid) < 0.85)) return
    ranked.push({ plan: { action, goal, path, target, opening, observation }, score })
  }

  const search = approachGoal(enemy, observation.point, 2.2)
  const chasePath = route(search)
  if (distance(enemy, search) > 0.15 && chasePath.length) {
    consider('pursue', search, chasePath, observation, pathLength(enemy, chasePath) / settings.speed + (flank ? 5 : 1.45))
  }

  const openings = (settings.tactics?.openings ?? []).flatMap((name) => {
    const point = stage.navigation.points[name]
    return point ? [{ point, name }] : []
  }).sort((a, b) => distance(enemy, a.point) - distance(enemy, b.point)).slice(0, 8)

  for (const { point, name } of [{ point: { x: enemy.x, z: enemy.z }, name: undefined }, ...openings]) {
    const nearPartner = order.partner && distance(point, order.partner) < 4.2
    const overlap = nearPartner || (order.partner && sameDirection(observation.point, point, order.partner))
    if (flank && (nearPartner || (overlap && !flankByReflection))) continue
    if (distance(enemy, point) / settings.speed > remaining) continue
    const candidate = { ...enemy, ...point }
    const direct = targets.find((target) => directShotAvailable(game, candidate, target, settings.fireRange))
    const bank = !order.visible && !bankUsed && targets.find((target) => {
      const shot = planBankShot(game, candidate, target, settings.bankRange)
      if (!shot) return false
      const arrival = shot.path.legs.at(-2)?.point ?? point
      return !flankByReflection || !flank || !order.partner || !sameDirection(target.point, arrival, order.partner)
    })
    if ((!direct || (flank && overlap)) && !bank &&
      (!flank || overlap || !name || distance(point, observation.point) > settings.detectionRange)) continue

    const path = route(point)
    if (!path.length) continue
    const travel = pathLength(enemy, path) / settings.speed
    const penalty = overlap ? 1.5 : 0
    if (travel > remaining) continue
    if (name && direct && (!flank || !overlap)) {
      consider('reposition', point, path, direct, Math.max(travel, enemy.reloadLeft - config.enemy.warningTime) +
        0.65 + penalty, name)
    }
    if (bank && Math.max(travel, enemy.reloadLeft - config.enemy.bankWarningTime) < remaining) {
      consider('bank', point, path, bank, Math.max(travel, enemy.reloadLeft - config.enemy.bankWarningTime) +
        0.85 + (flankByReflection && !nearPartner ? 0 : penalty) + teamBankPenalty, name)
    }
    if (name && flank && !overlap) consider('guard', point, path, lead, travel + 2.6 + distance(point, lead.point) * 0.08, name)
  }

  const result = ranked.sort((a, b) => a.score - b.score)[0]
  if (result) return result.plan
  // A covered sighting can leave no valid approach or firing angle. Scan from the current cover.
  const here = { x: enemy.x, z: enemy.z }
  return { action: 'search', goal: here, path: [], target: observation, observation }
}
