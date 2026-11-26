import { config, patrolRoles } from './config.ts'
import type { StageDefinition, StageWall } from './config.ts'
import type { EnemyState, GameState, Point, Point3, TankState } from './game.ts'
import { vehicles } from './vehicles.ts'

interface BoxImpact {
  point: Point3
  normal: Point3
  fraction: number
  exit: number
}

export interface WallImpact extends BoxImpact {
  wall: StageWall
}

export function wallBounds(wall: StageWall) {
  return {
    min: { x: wall.x - wall.width / 2, y: 0, z: wall.z - wall.depth / 2 },
    max: { x: wall.x + wall.width / 2, y: wall.height, z: wall.z + wall.depth / 2 },
  }
}

export function reflectsShells(wall: StageWall): boolean {
  return wall.material === 'reflective'
}

const wallCache = new WeakMap<StageDefinition, { wall: StageWall; min: Point3; max: Point3 }[]>()
const axes = ['x', 'y', 'z'] as const

function stageWalls(stage: StageDefinition) {
  let walls = wallCache.get(stage)
  if (!walls) {
    walls = stage.walls.map((wall) => ({ wall, ...wallBounds(wall) }))
    wallCache.set(stage, walls)
  }
  return walls
}

export function boxImpact(start: Point3, end: Point3, min: Point3, max: Point3): BoxImpact | null {
  const delta = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z }
  let enter = 0
  let exit = 1
  const normal = { x: 0, y: 0, z: 0 }

  for (const axis of axes) {
    const step = delta[axis]
    const origin = start[axis]
    if (step === 0) {
      if (origin < min[axis] || origin > max[axis]) return null
      continue
    }
    const a = (min[axis] - origin) / step
    const b = (max[axis] - origin) / step
    const first = Math.min(a, b)
    if (first >= enter) {
      enter = first
      normal.x = normal.y = normal.z = 0
      normal[axis] = -Math.sign(step)
    }
    exit = Math.min(exit, Math.max(a, b))
    if (enter > exit) return null
  }

  return {
    fraction: enter, exit, normal,
    point: { x: start.x + delta.x * enter, y: start.y + delta.y * enter, z: start.z + delta.z * enter },
  }
}

export function wallImpact(stage: StageDefinition, start: Point3, end: Point3, padding = 0): WallImpact | null {
  let nearest: WallImpact | null = null
  for (const { wall, min, max } of stageWalls(stage)) {
    const hit = padding > 0
      ? boxImpact(start, end,
        { x: min.x - padding, y: min.y - padding, z: min.z - padding },
        { x: max.x + padding, y: max.y + padding, z: max.z + padding })
      : boxImpact(start, end, min, max)
    if (hit && hit.exit > 0 && (!nearest || hit.fraction < nearest.fraction)) {
      nearest = { ...hit, wall }
    }
  }
  return nearest
}

export function overlapsWall(stage: StageDefinition, position: Point, radius: number): boolean {
  return stageWalls(stage).some(({ min, max }) => {
    const x = Math.max(min.x, Math.min(max.x, position.x))
    const z = Math.max(min.z, Math.min(max.z, position.z))
    return Math.hypot(position.x - x, position.z - z) < radius
  })
}

export function vehicleId(game: GameState, tank: TankState | EnemyState) {
  if (!('kind' in tank)) return game.loadout.vehicle
  const role = tank.deployment.kind === 'patrol' ? tank.deployment.role : undefined
  return role ? patrolRoles[role].vehicle : config.enemy.types[tank.kind].vehicle
}

interface TankBlocker extends Point {
  radius: number
}

export function tankBlockers(game: GameState, mover: TankState, includePlayer = true): TankBlocker[] {
  return (includePlayer ? [game.player, ...game.enemies] : game.enemies).filter((tank) => tank !== mover && tank.hp > 0)
    .map((tank) => ({ x: tank.x, z: tank.z, radius: vehicles[vehicleId(game, tank)].radius }))
}

export function drivePathClear(stage: StageDefinition, from: Point, points: readonly Point[], radius: number,
  obstacles: readonly TankBlocker[]): boolean {
  let start = from
  for (const end of points) {
    if (Math.abs(end.x) > stage.halfWidth - radius || Math.abs(end.z) > stage.halfDepth - radius ||
      wallImpact(stage, { x: start.x, y: 0, z: start.z }, { ...end, y: 0 }, radius)) return false

    const dx = end.x - start.x
    const dz = end.z - start.z
    const lengthSquared = dx * dx + dz * dz
    for (const other of obstacles) {
      const projection = (other.x - start.x) * dx + (other.z - start.z) * dz
      const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, projection / lengthSquared))
      if (Math.hypot(other.x - (start.x + t * dx), other.z - (start.z + t * dz)) < radius + other.radius) return false
    }
    start = end
  }
  return true
}

export function linksFrom(stage: StageDefinition, from: string) {
  const paths: { to: string; points: Point[] }[] = []
  for (const link of stage.navigation.links) {
    if (link.from !== from && link.to !== from) continue
    const forward = link.from === from
    const to = forward ? link.to : link.from
    const waypoints = [...(link.via ?? [])]
    if (!forward) waypoints.reverse()
    paths.push({ to, points: [...waypoints, stage.navigation.points[to]] })
  }
  return paths
}

export function pathLength(from: Point, path: readonly Point[]): number {
  let length = 0
  for (const point of path) {
    length += Math.hypot(point.x - from.x, point.z - from.z)
    from = point
  }
  return length
}

export function findDrivePath(stage: StageDefinition, from: Point, goal: Point, radius: number,
  obstacles: readonly TankBlocker[]): Point[] {
  const clear = (start: Point, path: readonly Point[]) => drivePathClear(stage, start, path, radius, obstacles)
  if (clear(from, [goal])) return [goal]

  // Only the entry and exit legs attach to visible nodes. The middle follows configured links.
  const { points } = stage.navigation
  const open = new Map<string, { cost: number; path: Point[] }>()
  const visited = new Set<string>()
  for (const [name, point] of Object.entries(points)) {
    if (clear(from, [point])) open.set(name, { cost: pathLength(from, [point]), path: [point] })
  }

  let best: Point[] = []
  let bestCost = Infinity
  while (open.size > 0) {
    const [name, route] = [...open].reduce((a, b) => a[1].cost <= b[1].cost ? a : b)
    if (route.cost >= bestCost) break
    open.delete(name)
    visited.add(name)
    const node = points[name]
    const costToGoal = route.cost + pathLength(node, [goal])
    if (costToGoal < bestCost && clear(node, [goal])) {
      best = [...route.path, goal]
      bestCost = costToGoal
    }
    for (const link of linksFrom(stage, name)) {
      if (visited.has(link.to)) continue
      const cost = route.cost + pathLength(node, link.points)
      if (cost >= (open.get(link.to)?.cost ?? bestCost) || !clear(node, link.points)) continue
      open.set(link.to, { cost, path: [...route.path, ...link.points] })
    }
  }
  return best
}

export function moveTank(game: GameState, tank: TankState | EnemyState, dx: number, dz: number) {
  const { stage } = game
  const radius = vehicles[vehicleId(game, tank)].radius
  const obstacles = tankBlockers(game, tank)

  function clear(x: number, z: number) {
    return !overlapsWall(stage, { x, z }, radius) && obstacles.every((other) =>
      Math.hypot(x - other.x, z - other.z) >= radius + other.radius)
  }

  const maxX = stage.halfWidth - radius
  const maxZ = stage.halfDepth - radius
  const x = Math.min(maxX, Math.max(-maxX, tank.x + dx))
  const z = Math.min(maxZ, Math.max(-maxZ, tank.z + dz))
  if (clear(x, tank.z)) tank.x = x
  if (clear(tank.x, z)) tank.z = z
}
