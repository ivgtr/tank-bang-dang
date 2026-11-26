import type { Location, MissionDefinition } from './config.ts'
import { drivePathClear, findDrivePath, linksFrom, overlapsWall, tankBlockers, vehicleId, wallBounds } from './course.ts'
import { createGame } from './game.ts'
import type { GameState, TankState } from './game.ts'
import { vehicles } from './vehicles.ts'

export interface StageCandidate {
  name: string
  mission: MissionDefinition
  destinations: readonly string[]
  terrainAccess?: boolean
  variants?: { layout: string; deployment: string; roster: string }
  breach?: { wall: number; from: Location; to: Location }
}

export interface StageConcept {
  id: string
  candidates: readonly StageCandidate[]
  fallback: StageCandidate
  check(game: GameState): string[]
}

const maxAttempts = 4

function checkPatrols(game: GameState): string[] {
  const { stage } = game.mission
  const { points } = stage.navigation
  const issues: string[] = []
  for (const enemy of game.enemies) {
    const { deployment } = enemy
    if (deployment.kind !== 'patrol') continue
    const initial = deployment.stops[deployment.startStop]
    if (!points[initial] || deployment.stops.some((stop) => !points[stop])) {
      issues.push(`巡回型 ${deployment.dataId ?? enemy.id} の経由点が未定義`)
      continue
    }
    const radius = vehicles[vehicleId(game, enemy)].radius
    const blockers = tankBlockers(game, enemy)
    if (!drivePathClear(stage, enemy, [points[initial]], radius, blockers)) {
      issues.push(`巡回型 ${deployment.dataId ?? enemy.id} が最初の経由点に進めない`)
    }
    const stops = new Set(deployment.stops)
    const visited = new Set([initial])
    for (const stop of visited) {
      for (const link of linksFrom(stage, stop)) {
        if (!stops.has(link.to)) continue
        if (!drivePathClear(stage, points[stop], link.points, radius, blockers)) {
          issues.push(`巡回型 ${deployment.dataId ?? enemy.id} が ${stop} → ${link.to} を通れない`)
        } else visited.add(link.to)
      }
    }
    if (visited.size !== stops.size) issues.push(`巡回型 ${deployment.dataId ?? enemy.id} の経由点がつながっていない`)
  }
  return issues
}

export function checkCandidate(concept: StageConcept, candidate: StageCandidate, seed: number): string[] {
  const { mission, destinations } = candidate
  const { stage } = mission
  const issues: string[] = []
  if (![stage.halfWidth, stage.halfDepth].every((value) => Number.isFinite(value) && value > 0)) {
    return ['盤面寸法が無効']
  }
  stage.walls.forEach((wall, index) => {
    const { min, max } = wallBounds(wall)
    if (![wall.x, wall.z, wall.width, wall.height, wall.depth].every(Number.isFinite) ||
      wall.width <= 0 || wall.height <= 0 || wall.depth <= 0 ||
      min.x < -stage.halfWidth || max.x > stage.halfWidth || min.z < -stage.halfDepth || max.z > stage.halfDepth) {
      issues.push(`壁 ${wall.id ?? index} の寸法または境界が無効`)
    }
  })

  const game = createGame(undefined, mission, seed)
  const actors: { tank: TankState; radius: number; id: string | number }[] = [
    { tank: game.player, radius: vehicles.heavy.radius, id: 'player' },
    ...game.enemies.map((tank) => ({ tank, radius: vehicles[vehicleId(game, tank)].radius, id: tank.deployment.dataId ?? tank.id + 1 })),
  ]
  actors.forEach(({ tank, radius, id }, index) => {
    if (![tank.x, tank.z, tank.heading].every(Number.isFinite) ||
      Math.abs(tank.x) + radius > stage.halfWidth || Math.abs(tank.z) + radius > stage.halfDepth ||
      overlapsWall(stage, tank, radius)) issues.push(`出撃位置 ${id} が壁または境界と重なる`)
    for (const other of actors.slice(index + 1)) {
      if (Math.hypot(tank.x - other.tank.x, tank.z - other.tank.z) < radius + other.radius) {
        issues.push(`出撃位置 ${id} の車体が別の車体と重なる`)
      }
    }
  })

  const { points, links } = stage.navigation
  const validPoint = ({ x, z }: { x: number; z: number }) =>
    Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) <= stage.halfWidth && Math.abs(z) <= stage.halfDepth
  for (const [name, point] of Object.entries(points)) {
    if (!validPoint(point)) issues.push(`移動地点 ${name} が盤面外`)
  }
  for (const { from, to, via } of links) {
    if (!points[from] || !points[to] || via?.some((point) => !validPoint(point))) {
      issues.push(`経路 ${from} → ${to} の地点が無効`)
    }
  }
  if (issues.length) return issues
  const blockers = candidate.terrainAccess ? [] : tankBlockers(game, game.player)
  for (const name of destinations) {
    if (!points[name] || !findDrivePath(stage, game.player, points[name], vehicles.heavy.radius, blockers).length) {
      issues.push(`重戦車で ${name} に届かない`)
    }
  }
  if (candidate.breach) {
    const { wall, from, to } = candidate.breach
    const opened = { ...stage, walls: stage.walls.filter((_, index) => index !== wall) }
    const radius = vehicles.heavy.radius
    if (stage.walls[wall]?.material !== 'breakable' ||
      drivePathClear(stage, from, [to], radius, []) ||
      !drivePathClear(opened, from, [to], radius, [])) issues.push('壁を破壊して開く重戦車の経路がない')
    if (!findDrivePath(stage, game.player, from, radius, blockers).length ||
      !findDrivePath(stage, game.player, to, radius, blockers).length) issues.push('壁を残したまま破壊地点の両側に届かない')
  }
  return issues.length ? issues : [...checkPatrols(game), ...concept.check(game)]
}

function candidateOrder(candidates: readonly StageCandidate[], seed: number) {
  const order = [...candidates]
  let state = seed >>> 0
  for (let i = order.length - 1; i > 0; i--) {
    state = (state + 0x9e3779b9) >>> 0
    let mixed = Math.imul(state ^ (state >>> 16), 0x21f0aaad)
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97)
    const j = ((mixed ^ (mixed >>> 15)) >>> 0) % (i + 1)
    const candidate = order[i]
    order[i] = order[j]
    order[j] = candidate
  }
  return order
}

export function generateStage(concept: StageConcept, seed: number, validationSeed = seed) {
  const rejected: { candidate: string; reasons: string[] }[] = []
  for (const candidate of candidateOrder(concept.candidates, seed).slice(0, maxAttempts)) {
    const reasons = checkCandidate(concept, candidate, validationSeed)
    if (!reasons.length) return { candidate, rejected, usedFallback: false }
    rejected.push({ candidate: candidate.name, reasons })
  }

  const reasons = checkCandidate(concept, concept.fallback, validationSeed)
  if (reasons.length) throw new Error(`${concept.id} の予備配置が無効: ${reasons.join('、')}`)
  return { candidate: concept.fallback, rejected, usedFallback: true }
}
