import { sphereEntry } from './sphere-contact.ts'
import { detonateMine, mineImpact } from './mines.ts'
import type { Mine } from './mines.ts'
import { config, patrolRoles } from './config.ts'
import type { StageDefinition } from './config.ts'
import { moveTank, reflectsShells, vehicleId, wallBounds, wallImpact } from './course.ts'
import type { WallImpact } from './course.ts'
import { absorbFrontalHit, smokeBlocksSight } from './equipment.ts'
import type { EnemyId, EnemyState, GameState, Point, Point3, TankId, TankState } from './game.ts'
import { vehicleImpact } from './target.ts'
import { mainGun, vehicles } from './vehicles.ts'
import type { VehicleId } from './vehicles.ts'

type Contact = 'player' | 'enemy' | 'ground' | 'wall' | 'bounce' | 'armor' | 'shield' | 'mine' | 'mine-warning' | 'interception'

export type Aim =
  | { point: Point3; contact: 'player' | 'ground' | null }
  | { point: Point3; contact: 'enemy'; enemyId: EnemyId }
  | { point: Point3; contact: 'mine'; mine: Mine }
  | { point: Point3; contact: 'shell' }
  | (WallImpact & { contact: 'wall' })

interface ShotLeg {
  point: Point3
  contact: Contact | null
  enemyId?: EnemyId
}

export interface ShotPath {
  start: Point3
  legs: ShotLeg[]
}

export interface RememberedTarget {
  point: Point3
  heading: number
  turretHeading: number
}

export interface BankShot {
  point: Point3
  path: ShotPath
}

export interface Shell extends Point3 {
  id: number
  owner: TankId
  start: Point3
  direction: Point3
  age: number
  speed: number
  reflectionsLeft: number
  bends: Point3[]
  reportedPass?: true
}

export interface Hit extends Point3 {
  contact: Contact
  enemyId?: EnemyId
  owner: TankId
  source?: 'mine' | 'self'
  collapsedWalls?: readonly Point[]
  intercepted?: { shellId: number; legIndex: number; owner: TankId }
  destroyed: boolean
  shellId: number
  legIndex: number
}

const surfaceOffset = 0.0001

export type FinalWarning = (enemy: EnemyState, bank: boolean, followUp: boolean) => void

export function cueBeforeShot(enemy: EnemyState, remaining: number, notify?: FinalWarning) {
  if (enemy.warningImminent || remaining > config.enemy.warningLeadTime) return
  enemy.warningImminent = true
  notify?.(enemy, enemy.warningPath !== null, enemy.maneuver.burst !== null)
}

export function clearWarning(enemy: EnemyState) {
  enemy.warningPoint = null
  enemy.warningPath = null
  enemy.warningLeft = 0
  enemy.warningImminent = false
}

export function tickReload(tank: TankState, dt: number) {
  tank.reloadLeft = tank.reloadLeft - dt <= 1e-9 ? 0 : tank.reloadLeft - dt
}

function shooterId(tank: TankState | EnemyState): TankId {
  return 'id' in tank ? tank.id : 'player'
}

function pivot(game: GameState, tank: TankState | EnemyState): Point3 {
  return { x: tank.x, y: vehicles[vehicleId(game, tank)].gun.height, z: tank.z }
}

export function gunAngles(game: GameState, tank: TankState | EnemyState, aim: Point3) {
  const dx = aim.x - tank.x
  const dz = aim.z - tank.z
  const distance = Math.hypot(dx, dz)
  if (distance < 0.001) return
  return {
    turretHeading: Math.atan2(dx, dz),
    gunPitch: Math.atan2(aim.y - pivot(game, tank).y, distance),
  }
}

export function aimGun(game: GameState, tank: TankState | EnemyState, aim: Point3): void {
  const angles = gunAngles(game, tank, aim)
  if (angles) Object.assign(tank, angles)
}

export function aimTurret(game: GameState, aim: Point3): void {
  if (game.outcome === 'playing') aimGun(game, game.player, aim)
}

function vector(from: Point3, to: Point3): Point3 {
  return { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }
}

function length({ x, y, z }: Point3): number {
  return Math.hypot(x, y, z)
}

function along(origin: Point3, direction: Point3, distance: number): Point3 {
  return { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance, z: origin.z + direction.z * distance }
}

function groundImpact(stage: StageDefinition, start: Point3, end: Point3): Point3 | null {
  if (end.y >= start.y) return null
  for (const height of [0, stage.surroundingHeight]) {
    if (height > start.y || height < end.y) continue
    const point = along(start, vector(start, end), (start.y - height) / (start.y - end.y))
    if (height !== 0 || (Math.abs(point.x) <= stage.halfWidth && Math.abs(point.z) <= stage.halfDepth)) {
      return { ...point, y: height }
    }
  }
  return null
}

type SegmentHit = Exclude<Aim, { contact: 'shell' }>

function traceSegment(game: GameState, start: Point3, end: Point3, shooter: TankId, player: TankState | null = game.player, vehiclesBlock = true, minesBlock = false, includeShooter = false): SegmentHit {
  const { stage } = game
  const wall = wallImpact(stage, start, end)
  const ground = groundImpact(stage, start, end)
  const groundFraction = ground ? (ground.y - start.y) / (end.y - start.y) : Infinity
  let limit = groundFraction
  let nearest: SegmentHit = ground ? { point: ground, contact: 'ground' } : { point: end, contact: null }
  if (wall && wall.fraction <= limit) {
    limit = wall.fraction
    nearest = { ...wall, contact: 'wall' }
  }
  if (minesBlock) {
    const mine = mineImpact(game, start, end)
    if (mine && mine.fraction < limit) {
      limit = mine.fraction
      nearest = { ...mine, contact: 'mine' }
    }
  }
  if (vehiclesBlock) {
    if ((shooter !== 'player' || includeShooter) && player) check(player, game.loadout.vehicle)
    for (const enemy of game.enemies) {
      if (shooter !== enemy.id || includeShooter) check(enemy, vehicleId(game, enemy), enemy.id)
    }
  }
  return nearest

  function check(tank: TankState, vehicle: VehicleId, enemyId?: EnemyId) {
    if (tank.hp <= 0) return
    const hit = vehicleImpact(start, end, tank, vehicle)
    if (!hit || hit.fraction >= limit) return
    limit = hit.fraction
    nearest = enemyId === undefined
      ? { point: hit.point, contact: 'player' }
      : { point: hit.point, contact: 'enemy', enemyId }
  }
}

export function traceAim(game: GameState, start: Point3, end: Point3): Aim {
  const aim = traceSegment(game, start, end, 'player', game.player, true, true)
  if (game.mission.projectileRules === 'legacy') return aim
  const direction = vector(start, aim.point)
  let closest = 1
  let target: Shell | undefined
  for (const shell of game.shells) {
    if (shell.owner === 'player') continue
    const fraction = sphereEntry(vector(shell, start), direction, config.shell.radius)
    if (fraction !== null && fraction < closest) {
      closest = fraction
      target = shell
    }
  }
  return target ? { point: { x: target.x, y: target.y, z: target.z }, contact: 'shell' } : aim
}

function launchLine(game: GameState, tank: TankState | EnemyState, point: Point3, player: TankState | null = game.player, vehiclesBlock = true, minesBlock = false) {
  const origin = pivot(game, tank)
  const offset = vector(origin, point)
  const distance = length(offset)
  if (distance < 0.001) return null
  const direction = { x: offset.x / distance, y: offset.y / distance, z: offset.z / distance }
  const barrel = 'kind' in tank ? vehicles[vehicleId(game, tank)].gun.length : mainGun.length
  const muzzle = along(origin, direction, barrel)
  const blocking = traceSegment(game, origin, muzzle, shooterId(tank), player, vehiclesBlock, minesBlock)
  const start = blocking.contact
    ? along(origin, direction, Math.max(0, length(vector(origin, blocking.point)) - surfaceOffset))
    : muzzle
  return { start, direction }
}

function reflect(hit: Aim, direction: Point3, available: number): Point3 | null {
  if (available <= 0 || hit.contact !== 'wall' || !reflectsShells(hit.wall)) return null
  const dot = direction.x * hit.normal.x + direction.y * hit.normal.y + direction.z * hit.normal.z
  return dot < 0 ? along(direction, hit.normal, -2 * dot) : null
}

export function planShot(game: GameState, aim: Aim, maxReflections: number = config.shell.maxReflections): ShotPath | null {
  return predictPath(game, game.player, aim.point, maxReflections, game.player, Infinity, true, true)
}

function predictPath(game: GameState, tank: TankState | EnemyState, point: Point3, maxReflections: number,
  player: TankState | null = game.player, maxDistance = Infinity, vehiclesBlock = true, minesBlock = false): ShotPath | null {
  const launch = launchLine(game, tank, point, player, vehiclesBlock, minesBlock)
  if (!launch) return null

  const owner = shooterId(tank)
  let { start: origin, direction } = launch
  let range = Math.min(ammo(tank).speed * config.shell.lifetime, maxDistance)
  const limit = Math.max(0, Math.floor(maxReflections))
  let available = limit
  const legs: ShotLeg[] = []
  let reflectedPlayer = player

  while (range > surfaceOffset) {
    const checkShooter = available < limit && game.mission.projectileRules === undefined
    const hit = traceSegment(game, origin, along(origin, direction, range), owner, reflectedPlayer, vehiclesBlock, minesBlock, checkShooter)
    range -= length(vector(origin, hit.point))
    const reflected = range > surfaceOffset ? reflect(hit, direction, available) : null
    const leg: ShotLeg = { point: hit.point, contact: reflected ? 'bounce' : hit.contact }
    if (hit.contact === 'enemy') leg.enemyId = hit.enemyId
    legs.push(leg)
    if (!reflected) break
    if (available === limit && owner === 'player' && game.mission.projectileRules === undefined && player) {
      reflectedPlayer = { ...player }
      const preview = { ...game, player: reflectedPlayer }
      aimGun(preview, reflectedPlayer, point)
      applyRecoil(preview, reflectedPlayer, direction)
    }
    direction = reflected
    origin = along(hit.point, direction, surfaceOffset)
    range -= surfaceOffset
    available--
  }

  return { start: launch.start, legs }
}

export function rememberPlayer(game: GameState, point: Point3): RememberedTarget {
  return { point: { ...point }, heading: game.player.heading, turretHeading: game.player.turretHeading }
}

function playerAt(game: GameState, memory: RememberedTarget): TankState {
  return { ...game.player, x: memory.point.x, z: memory.point.z, heading: memory.heading, turretHeading: memory.turretHeading }
}

export function directShotAvailable(game: GameState, enemy: EnemyState, target: RememberedTarget, range: number): boolean {
  if (Math.hypot(target.point.x - enemy.x, target.point.z - enemy.z) > range) return false
  const path = predictPath(game, enemy, target.point, 0, playerAt(game, target), range)
  return path?.legs[0]?.contact === 'player'
}

export function planBankShot(game: GameState, enemy: EnemyState, target: RememberedTarget, range: number): BankShot | null {
  return findBankPath(game, enemy, target.point, range, playerAt(game, target))
}

export function planPlayerBankShot(game: GameState, enemy: EnemyState, range = Infinity): BankShot | null {
  const goal = { ...pivot(game, enemy), y: vehicles[vehicleId(game, enemy)].gun.height - 0.18 }
  return findBankPath(game, game.player, goal, range, game.player, enemy.id)
}

function findBankPath(game: GameState, shooter: TankState | EnemyState, goal: Point3, range: number,
  player: TankState, targetId?: EnemyId): BankShot | null {
  const from = pivot(game, shooter)
  if (Math.hypot(goal.x - from.x, goal.z - from.z) > range) return null
  const playerShot = targetId !== undefined
  if (playerShot && ammo(shooter).reflections < 1) return null
  let best: BankShot | null = null
  let bestDistance = Infinity

  const faces = game.stage.walls.filter(reflectsShells).flatMap((wall) => {
    const { min, max } = wallBounds(wall)
    return (['x', 'y', 'z'] as const).flatMap((axis) =>
      [-1, 1].map((side) => ({ wall, min, max, axis, side, plane: side < 0 ? min[axis] : max[axis] })))
  })
  type Face = typeof faces[number]
  const mirror = (point: Point3, face: Face): Point3 => ({ ...point, [face.axis]: 2 * face.plane - point[face.axis] })
  const intersection = (start: Point3, end: Point3, face: Face) => {
    const { axis, side, plane, min, max } = face
    if ((start[axis] - plane) * side <= 0 || (end[axis] - plane) * side >= 0) return null
    const point = along(start, vector(start, end), (plane - start[axis]) / (end[axis] - start[axis]))
    return (['x', 'y', 'z'] as const).some((key) =>
      key !== axis && (point[key] <= min[key] + 0.025 || point[key] >= max[key] - 0.025)) ? null : point
  }
  const consider = (points: Point3[]) => {
    const distance = [...points, goal].reduce((total, point, index) => total + length(vector(index ? points[index - 1] : from, point)), 0)
    if (distance > range || distance >= bestDistance) return
    const path = predictPath(game, shooter, points[0], points.length, player, range, true, playerShot)
    const impact = path?.legs.at(-1)
    if (!path || path.legs.length !== points.length + 1 ||
      (playerShot ? impact?.enemyId !== targetId : impact?.contact !== 'player') ||
      !points.every((point, index) => path.legs[index].contact === 'bounce' && length(vector(path.legs[index].point, point)) < 0.02)) return
    best = { point: points[0], path }
    bestDistance = distance
  }

  for (const face of faces) {
    const bounce = intersection(from, mirror(goal, face), face)
    if (bounce) consider([bounce])
  }
  // Prefer one reflection. If none works, unfold pairs of vertical faces rather than exploring arbitrary shot angles.
  if (!best && !playerShot && ammo(shooter).reflections >= 2) {
    const vertical = faces.filter((face) => face.axis !== 'y')
    for (const first of vertical) {
      for (const second of vertical) {
        if (first.wall === second.wall) continue
        const mirroredGoal = mirror(goal, second)
        const bend = intersection(from, mirror(mirroredGoal, first), first)
        const secondBend = bend && intersection(bend, mirroredGoal, second)
        if (bend && secondBend) consider([bend, secondBend])
      }
    }
  }
  return best
}

export function bankFlightPreview(game: GameState, enemy: EnemyState, bank: BankShot): ShotPath {
  // The remembered tank validates the shot. The warning shows the full static flight from the muzzle.
  return predictPath(game, enemy, bank.point, Math.max(1, ammo(enemy).reflections), null, Infinity, false) ?? bank.path
}

export function fireWeapon(game: GameState, tank: TankState | EnemyState, point: Point3,
  maxReflections = ammo(tank).reflections): boolean {
  if (game.outcome !== 'playing' || tank.hp <= 0 || tank.reloadLeft > 0) return false
  const launch = launchLine(game, tank, point, game.player, true, true)
  if (!launch) return false

  const owner = shooterId(tank)
  game.shells.push({
    ...launch.start, ...launch, owner, id: game.nextShellId++, age: 0, speed: ammo(tank).speed, bends: [],
    reflectionsLeft: Math.max(0, Math.floor(maxReflections)),
  })
  aimGun(game, tank, point)
  tank.reloadLeft = 'deployment' in tank ? tank.deployment.shotInterval : config.shell.reloadTime

  if ('kind' in tank && tank.kind === 'sentry') {
    tank.scanHoldUntil = game.elapsed + config.enemy.types.sentry.postShotHold
    tank.returnPoint = { x: tank.x, z: tank.z }
  }
  applyRecoil(game, tank, launch.direction)
  return true
}

function applyRecoil(game: GameState, tank: TankState, direction: Point3) {
  const horizontal = Math.hypot(direction.x, direction.z)
  if (horizontal <= 0) return
  const braced = tank === game.player && game.equipment.braced
  const distance = config.shell.recoilDistance * (braced ? config.equipment.stabilizers.recoilMultiplier : 1)
  const steps = Math.max(1, Math.ceil(distance / 0.08))
  const scale = -distance / (horizontal * steps)
  for (let step = 0; step < steps; step++) moveTank(game, tank, direction.x * scale, direction.z * scale)
}

export function fire(game: GameState, aim: Aim): boolean {
  return fireWeapon(game, game.player, aim.point)
}

export function visiblePlayer(game: GameState, enemy: EnemyState): Point3 | null {
  const player = pivot(game, game.player)
  player.y -= 0.18
  if (smokeBlocksSight(game, pivot(game, enemy), player)) return null
  const path = predictPath(game, enemy, player, 0)
  return path?.legs[0]?.contact === 'player' ? player : null
}

function ammo(tank: TankState | EnemyState) {
  if (!('deployment' in tank)) return { speed: config.shell.speed, reflections: config.shell.maxReflections }
  const role = tank.deployment.kind === 'patrol' ? tank.deployment.role : undefined
  return role ? patrolRoles[role] : { speed: config.enemy.shellSpeed, reflections: 0 }
}

export function damageTank(game: GameState, tank: TankState | EnemyState, amount: number): boolean {
  tank.hp = Math.max(0, tank.hp - amount)
  if (tank.hp > 0) return false
  if ('kind' in tank) {
    clearWarning(tank)
    if (game.enemies.every((opponent) => opponent.hp === 0)) game.outcome = 'won'
  } else {
    game.outcome = 'lost'
  }
  return true
}

export function traceShell(game: GameState, shell: Shell, time: number): Aim {
  const end = along(shell, shell.direction, shell.speed * time)
  return traceSegment(game, shell, end, shell.owner, game.player, true, true,
    shell.bends.length > 0 && game.mission.projectileRules === undefined)
}

export function resolveShellContact(game: GameState, shell: Shell, hit: Aim, hits: Hit[]): boolean {
  if (hit.contact === 'mine') {
    detonateMine(game, hit.mine, hits, shell.id)
    return false
  }
  if (!hit.contact || hit.contact === 'shell') return false
  const reflected = reflect(hit, shell.direction, shell.reflectionsLeft)
  const enemyId = hit.contact === 'enemy' ? hit.enemyId : undefined
  const friendlyArmor = enemyId !== undefined && shell.owner !== 'player' && shell.owner !== enemyId
  const selfHit = (hit.contact === 'player' && shell.owner === 'player') || (enemyId !== undefined && shell.owner === enemyId)
  const absorbed = hit.contact === 'player' && absorbFrontalHit(game, hit.point, shell.direction)
  const contact = reflected ? 'bounce' : friendlyArmor ? 'armor' : absorbed ? 'shield' : hit.contact
  const enemy = friendlyArmor || enemyId === undefined ? undefined : game.enemies.find((tank) => tank.id === enemyId)
  const tank = hit.contact === 'player' ? game.player : enemy
  const destroyed = !!tank && !absorbed && damageTank(game, tank, config.shell.damage)
  const pursuit = enemy?.patrol?.pursuit
  if (pursuit && !destroyed && !selfHit) {
    // Take the bearing from the incoming leg, including after a reflection.
    pursuit.hitCheck = {
      heading: Math.atan2(-shell.direction.x, -shell.direction.z),
      holdLeft: config.enemy.hitCheck.holdTime,
      advanceLeft: config.enemy.hitCheck.advanceTime,
    }
  }
  hits.push({ ...hit.point, contact, enemyId, owner: shell.owner, source: selfHit ? 'self' : undefined,
    destroyed, shellId: shell.id, legIndex: shell.bends.length })
  if (!reflected) return false

  shell.direction = reflected
  shell.reflectionsLeft--
  shell.bends.push(hit.point)
  Object.assign(shell, along(hit.point, reflected, surfaceOffset))
  return true
}
