import { drivePathClear, findDrivePath, tankBlockers, vehicleId } from './course.ts'
import type { EnemyState, GameState, Point } from './game.ts'
import type { StageDocument } from './stage-data.ts'
import { vehicles } from './vehicles.ts'
import { directShotAvailable, planPlayerBankShot, planShot } from './weapons.ts'

function playerAt(game: GameState, location: Point): GameState {
  return { ...game, player: { ...game.player, ...location } }
}

function hasDirectShot(game: GameState, enemy: EnemyState) {
  const y = vehicles[vehicleId(game, enemy)].gun.height - 0.15
  return planShot(game, { point: { ...enemy, y }, contact: null }, 0)?.legs[0]?.enemyId === enemy.id
}

export function reviewArena(game: GameState, validation: StageDocument['validation']) {
  const { stage, player, enemies } = game
  const { points } = stage.navigation
  const issues: string[] = []
  const cover = { point: { ...player, y: 0.92 }, heading: player.heading, turretHeading: player.turretHeading }
  if (enemies.some((enemy) => directShotAvailable(game, enemy, cover, 27))) {
    issues.push('出撃位置から敵の直射を遮れない')
  }

  const firstMove = { x: player.x + 2.5 * Math.sin(player.heading), z: player.z + 2.5 * Math.cos(player.heading) }
  if (!drivePathClear(stage, player, [firstMove], vehicles.heavy.radius, [])) {
    issues.push('出撃時の向きへ重戦車で前進する余地がない')
  }

  const blockers = tankBlockers(game, player)
  const approach = (validation?.destinations ?? []).some((id) =>
    Math.hypot(points[id].x - player.x, points[id].z - player.z) >= 5 &&
    findDrivePath(stage, player, points[id], vehicles.heavy.radius, blockers).length > 0)
  if (!approach) issues.push('敵車体を避けて出撃地点から最初の角へ進めない')

  for (const [from, to] of validation?.clearLinks ?? []) {
    if (!drivePathClear(stage, points[from], [points[to]], vehicles.heavy.radius, [])) {
      issues.push(`重戦車が ${from} から ${to} へ通れない`)
    }
  }
  for (const lesson of validation?.lessons ?? []) {
    const target = enemies.find(({ deployment }) => deployment.dataId === lesson.enemy)
    if (!target) {
      issues.push(`射点 ${lesson.post} の敵 ${lesson.enemy} がいない`)
      continue
    }
    const probe = playerAt(game, points[lesson.post])
    const direct = hasDirectShot(probe, target)
    const passes = lesson.shot === 'direct' ? direct : !direct &&
      (lesson.shot === 'blocked' || !!planPlayerBankShot(probe, target))
    if (!passes) issues.push(`射点 ${lesson.post} から ${lesson.enemy} への ${lesson.shot} が成立しない`)
  }

  const breach = validation?.breach
  if (breach) {
    const from = typeof breach.from === 'string' ? points[breach.from] : breach.from
    const sealed = playerAt(game, from)
    const open = { ...sealed, stage: { ...stage, walls: stage.walls.filter(({ id }) => id !== breach.wall) } }
    if (!enemies.some((enemy) => !hasDirectShot(sealed, enemy) && hasDirectShot(open, enemy))) {
      issues.push(`仕切り ${breach.wall} を開けても新しい直射が通らない`)
    }
  }

  for (const enemy of enemies) {
    if (!(validation?.destinations ?? []).some((post) => hasDirectShot(playerAt(game, points[post]), enemy))) {
      issues.push(`敵 ${enemy.deployment.dataId} を直射できる交戦地点がない`)
    }
  }
  return issues
}
