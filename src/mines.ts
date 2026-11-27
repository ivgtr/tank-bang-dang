import { config } from './config.ts'
import { boxImpact, wallBounds, wallImpact } from './course.ts'
import type { EnemyState, GameState, Point, Point3, TankId } from './game.ts'
import { damageTank } from './weapons.ts'
import type { Hit } from './weapons.ts'

export interface Mine extends Point {
  owner: TankId
  armLeft: number
  fuse: number | null
}

export function activeMines(game: GameState): Mine[] {
  return game.equipment.mine ? [game.equipment.mine, ...game.enemyMines] : game.enemyMines
}

export function mineImpact(game: GameState, start: Point3, end: Point3) {
  let nearest: { mine: Mine; point: Point3; fraction: number } | undefined
  for (const mine of activeMines(game)) {
    if (mine.armLeft > 0) continue
    const hit = boxImpact(start, end, { x: mine.x - 0.35, y: 0, z: mine.z - 0.35 },
      { x: mine.x + 0.35, y: 0.43, z: mine.z + 0.35 })
    if (hit && (!nearest || hit.fraction < nearest.fraction)) nearest = { mine, ...hit }
  }
  return nearest
}

export function detonateMine(game: GameState, mine: Mine, hits: Hit[], shellId = -1) {
  if (mine === game.equipment.mine) game.equipment.mine = null
  else {
    const index = game.enemyMines.indexOf(mine)
    if (index < 0) return
    game.enemyMines.splice(index, 1)
  }

  const settings = config.equipment.mine
  const collapsedWalls: Point[] = []
  const walls = game.stage.walls.filter((wall) => {
    if (wall.material === 'reflective') return true
    const { min, max } = wallBounds(wall)
    if (Math.hypot(mine.x - Math.max(min.x, Math.min(max.x, mine.x)),
      mine.z - Math.max(min.z, Math.min(max.z, mine.z))) > settings.blastRadius) return true
    collapsedWalls.push({ x: wall.x, z: wall.z })
    return false
  })
  if (walls.length !== game.stage.walls.length) game.stage = { ...game.stage, walls }

  const center = { x: mine.x, z: mine.z, y: 0.3 }
  hits.push({
    ...center, contact: 'mine', owner: mine.owner, source: 'mine', destroyed: false, shellId, legIndex: 0,
    ...(collapsedWalls.length > 0 ? { collapsedWalls } : {}),
  })
  const targets: (GameState['player'] | EnemyState)[] = mine.owner === 'player' ? game.enemies : [game.player]
  for (const tank of targets) {
    if (tank.hp <= 0 || Math.hypot(tank.x - mine.x, tank.z - mine.z) > settings.blastRadius ||
      wallImpact(game.stage, center, { x: tank.x, z: tank.z, y: 0.65 })) continue
    const player = tank === game.player
    const destroyed = damageTank(game, tank, player ? 1 : settings.damage)
    hits.push({ ...center, contact: player ? 'player' : 'enemy', enemyId: 'id' in tank ? tank.id : undefined,
      owner: mine.owner, source: 'mine', destroyed, shellId, legIndex: 0 })
  }
}

export function stepMines(game: GameState, dt: number, hits: Hit[]) {
  const settings = config.equipment.mine
  for (const mine of [...activeMines(game)]) {
    if (game.outcome !== 'playing') break
    mine.armLeft = Math.max(0, mine.armLeft - dt)
    if (mine.armLeft > 0) continue
    if (mine.fuse === null) {
      const targets = mine.owner === 'player' ? game.enemies : [game.player]
      if (!targets.some((tank) => tank.hp > 0 && Math.hypot(tank.x - mine.x, tank.z - mine.z) <= settings.triggerRadius)) continue
      mine.fuse = mine.owner === 'player' ? 0 : settings.enemyFuse
      if (mine.fuse > 0) hits.push({ x: mine.x, y: 0.2, z: mine.z, contact: 'mine-warning',
        owner: mine.owner, destroyed: false, shellId: -1, legIndex: 0 })
    } else mine.fuse -= dt
    if (mine.fuse <= 0) detonateMine(game, mine, hits)
  }
}
