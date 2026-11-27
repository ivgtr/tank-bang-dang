import type { PatrolDeployment, StageDefinition } from './config.ts'
import { drivePathClear, findDrivePath, linksFrom, tankBlockers, vehicleId } from './course.ts'
import type { EnemyActions } from './enemy-ai.ts'
import type { EnemyState, GameState, Point } from './game.ts'
import { createTactics } from './tactical-ai.ts'
import type { TacticsState } from './tactical-ai.ts'
import { vehicles } from './vehicles.ts'
import type { RememberedTarget } from './weapons.ts'

interface PatrolRoute {
  to: number
  points: readonly Point[]
  index: number
  retreat?: boolean
}

export interface PursuitState {
  tactics?: TacticsState
  mode: 'patrol' | 'chasing' | 'searching' | 'returning'
  lastSeen: RememberedTarget | null
  hitCheck: { heading: number; holdLeft: number; advanceLeft: number; detour?: Point[] } | null
  hitFocus: boolean
  bankUsed: boolean
  bankHoldLeft: number
  searchLeft: number
  blockedTime: number
  replanLeft: number
  path: Point[]
  searchPoint: Point | null
  returnStop: number | null
}

export interface PatrolState {
  currentStop: number | null
  previousStop: number | null
  stopLeft: number
  waitLeft: number
  route: PatrolRoute | null
  randomState: number
  pursuit: PursuitState | null
}

export const patrolRecheckTime = 0.2

export function createPatrol(stage: StageDefinition, deployment: PatrolDeployment, seed: number): PatrolState {
  return {
    currentStop: null, previousStop: null, stopLeft: 0, waitLeft: 0, randomState: seed,
    route: { to: deployment.startStop, points: [stage.navigation.points[deployment.stops[deployment.startStop]]], index: 0 },
    pursuit: deployment.pursuit ? {
      tactics: deployment.pursuit.tactics ? createTactics() : undefined,
      mode: 'patrol', lastSeen: null, hitCheck: null, hitFocus: false, bankUsed: false, bankHoldLeft: 0, searchLeft: 0, blockedTime: 0, replanLeft: 0, path: [], searchPoint: null, returnStop: null,
    } : null,
  }
}

function patrolRandom(patrol: PatrolState): number {
  // Mulberry32 keeps all random state in the match so retry can replay the decisions.
  patrol.randomState = (patrol.randomState + 0x6d2b79f5) >>> 0
  let value = patrol.randomState
  value = Math.imul(value ^ (value >>> 15), value | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return ((value ^ (value >>> 14)) >>> 0) / 0x100000000
}

function routeClear(game: GameState, enemy: EnemyState, from: Point, points: readonly Point[]): boolean {
  return drivePathClear(game.stage, from, points, vehicles[vehicleId(game, enemy)].radius,
    tankBlockers(game, enemy, !enemy.patrol?.pursuit?.tactics))
}

function openRoutes(game: GameState, enemy: EnemyState, definition: PatrolDeployment, from: number, excluded?: number): PatrolRoute[] {
  const routes: PatrolRoute[] = []
  const { stage } = game
  const fromName = definition.stops[from]
  for (const link of linksFrom(stage, fromName)) {
    const to = definition.stops.indexOf(link.to)
    if (to < 0 || to === excluded) continue
    if (routeClear(game, enemy, stage.navigation.points[fromName], link.points)) routes.push({ to, points: link.points, index: 0 })
  }
  return routes
}

function chooseRoute(routes: PatrolRoute[], patrol: PatrolState, returnWeight: number): PatrolRoute | null {
  if (routes.length < 2) return routes[0] ?? null
  const weights = routes.map(({ to }) => to === patrol.previousStop ? returnWeight : 1)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let pick = patrolRandom(patrol) * total
  for (const [index, route] of routes.entries()) {
    pick -= weights[index]
    if (pick < 0) return route
  }
  return routes.at(-1)!
}

export function updatePatrol(game: GameState, enemy: EnemyState, patrol: PatrolState, definition: PatrolDeployment, dt: number, move: EnemyActions['move']): boolean {
  if (patrol.stopLeft > 0) {
    patrol.stopLeft = Math.max(0, patrol.stopLeft - dt)
    if (patrol.stopLeft > 0) return true
  }

  patrol.waitLeft = Math.max(0, patrol.waitLeft - dt)
  if (patrol.waitLeft > 0) return false

  const from = patrol.currentStop
  if (!patrol.route && from !== null) {
    patrol.route = chooseRoute(openRoutes(game, enemy, definition, from), patrol, definition.returnWeight)
  }
  const route = patrol.route
  if (!route) {
    patrol.waitLeft = patrolRecheckTime
    return false
  }
  if (!routeClear(game, enemy, enemy, route.points.slice(route.index))) {
    if (!route.retreat && from !== null && openRoutes(game, enemy, definition, from, route.to).length > 0) {
      // Backtrack on traveled segments to reach the junction for a different link.
      const origin = game.stage.navigation.points[definition.stops[from]]
      const points = [...route.points.slice(0, route.index).reverse(), origin]
      if (routeClear(game, enemy, enemy, points)) patrol.route = { to: from, points, index: 0, retreat: true }
    }
    patrol.waitLeft = patrolRecheckTime
    return false
  }

  const point = route.points[route.index]
  const dx = point.x - enemy.x
  const dz = point.z - enemy.z
  const distance = Math.hypot(dx, dz)
  if (distance <= 0.005) {
    route.index++
    if (route.index < route.points.length) return false
    patrol.route = null
    if (route.retreat) return false
    patrol.previousStop = from
    patrol.currentStop = route.to
    patrol.stopLeft = definition.stopTime
    return true
  }

  enemy.heading = enemy.turretHeading = Math.atan2(dx, dz)
  enemy.gunPitch = 0
  const fraction = Math.min(1, definition.speed * dt / distance)
  move(game, enemy, dx * fraction, dz * fraction)
  return false
}

export function moveAlong(game: GameState, enemy: EnemyState, pursuit: Pick<PursuitState, 'path'>, speed: number, dt: number,
  move: EnemyActions['move'], inspectRoute = true): boolean {
  let point = pursuit.path[0]
  if (point && Math.hypot(point.x - enemy.x, point.z - enemy.z) <= 0.035) {
    pursuit.path.shift()
    point = pursuit.path[0]
  }
  if (!point || (inspectRoute && !routeClear(game, enemy, enemy, [point]))) return false
  const dx = point.x - enemy.x
  const dz = point.z - enemy.z
  const distance = Math.hypot(dx, dz)
  if (distance === 0) return false
  enemy.heading = enemy.turretHeading = Math.atan2(dx, dz)
  enemy.gunPitch = 0
  const fraction = Math.min(1, speed * dt / distance)
  const { x, z } = enemy
  move(game, enemy, dx * fraction, dz * fraction)
  return Math.hypot(enemy.x - x, enemy.z - z) > 0.00001
}

export function planFromTank(game: GameState, enemy: EnemyState, goal: Point, includePlayer = true): Point[] {
  return findDrivePath(game.stage, enemy, goal, vehicles[vehicleId(game, enemy)].radius,
    tankBlockers(game, enemy, includePlayer))
}
