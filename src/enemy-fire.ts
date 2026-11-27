import { config } from './config.ts'
import { drivePathClear } from './course.ts'
import type { EnemyActions } from './enemy-ai.ts'
import type { EnemyState, GameState, Point, Point3 } from './game.ts'
import { vehicles } from './vehicles.ts'
import { ammunition, clearWarning, directShotAvailable, gunAngles, rememberPlayer } from './weapons.ts'
import type { ShotPath } from './weapons.ts'

export type FinalWarning = (enemy: EnemyState, bank: boolean, followUp: boolean) => void

export function cueBeforeShot(enemy: EnemyState, remaining: number, notify?: FinalWarning) {
  if (enemy.warningImminent || remaining > config.enemy.warningLeadTime) return
  enemy.warningImminent = true
  notify?.(enemy, enemy.warningPath !== null, enemy.maneuver.burst !== null)
}

function wrappedAngle(delta: number) {
  return Math.atan2(Math.sin(delta), Math.cos(delta))
}

export function turnTurret(enemy: EnemyState, heading: number, pitch: number, maxTurn: number): number {
  const yawDelta = wrappedAngle(heading - enemy.turretHeading)
  const pitchDelta = pitch - enemy.gunPitch
  const distance = Math.hypot(yawDelta, pitchDelta)
  if (distance === 0) return 0
  const fraction = Math.min(1, maxTurn / distance)
  enemy.turretHeading += yawDelta * fraction
  enemy.gunPitch += pitchDelta * fraction
  return distance * (1 - fraction)
}

export function readyToWarn(enemy: EnemyState): boolean {
  return enemy.reloadLeft <= config.enemy.warningTime + 1e-9
}

export function tryStartShot(game: GameState, enemy: EnemyState, player: Point3 | null, canWarn: boolean, actions: EnemyActions): boolean {
  if (!player || !canWarn || !readyToWarn(enemy)) return false
  actions.aim(game, enemy, player)
  startWarning(enemy, player, actions)
  return true
}

export function startWarning(enemy: EnemyState, point: Point3, actions: EnemyActions, path: ShotPath | null = null) {
  enemy.warningLeft = path ? config.enemy.bankWarningTime : config.enemy.warningTime
  enemy.warningImminent = false
  enemy.warningPoint = { ...point }
  enemy.warningPath = path
  enemy.directTrack = null
  actions.warn?.(enemy, path !== null)
}

export interface DirectTrack {
  point: Point3
  at: number
  velocity: Point
}

function velocitySince(track: DirectTrack, sight: Point3, age: number): Point {
  return age >= config.enemy.directAim.minSampleTime
    ? { x: (sight.x - track.point.x) / age, z: (sight.z - track.point.z) / age }
    : track.velocity
}

function predictedAim(game: GameState, enemy: EnemyState, sight: Point3, velocity: Point, lockLeft: number): Point3 {
  const { maxAhead, maxSeconds } = config.enemy.directAim
  const speed = Math.hypot(velocity.x, velocity.z)
  if (speed < 0.35) return sight
  const distance = Math.hypot(sight.x - enemy.x, sight.z - enemy.z)
  const lead = Math.min(maxSeconds, maxAhead / speed, lockLeft + distance / ammunition(enemy).speed)
  const point = { ...sight, x: sight.x + velocity.x * lead, z: sight.z + velocity.z * lead }
  if (enemy.deployment.kind === 'sentry' && enemy.deployment.tracking) {
    const angles = gunAngles(game, enemy, point)
    if (!angles) return sight
    const yaw = wrappedAngle(angles.turretHeading - enemy.turretHeading)
    const turn = enemy.deployment.tracking.turnDegreesPerSecond * Math.PI / 180 * lockLeft
    if (Math.hypot(yaw, angles.gunPitch - enemy.gunPitch) > turn) return sight
  }
  if (!drivePathClear(game.stage, sight, [point], vehicles[game.loadout.vehicle].radius, [])) return sight
  return directShotAvailable(game, enemy, rememberPlayer(game, point), Infinity) ? point : sight
}

function trackDirectAim(game: GameState, enemy: EnemyState, sight: Point3 | null, lockLeft: number) {
  if (enemy.warningPath || enemy.warningImminent || game.mission.enemyAim === 'fixed') return
  if (!sight) {
    enemy.directTrack = null
    return
  }
  const track = enemy.directTrack
  const age = track ? game.elapsed - track.at : 0
  const velocity = track ? velocitySince(track, sight, age) : { x: 0, z: 0 }
  if (!track || age >= config.enemy.directAim.sampleTime) {
    enemy.directTrack = { point: sight, at: game.elapsed, velocity }
  }
  enemy.warningPoint = lockLeft <= config.enemy.warningLeadTime
    ? predictedAim(game, enemy, sight, velocity, lockLeft)
    : sight
}

export function finishWarning(game: GameState, enemy: EnemyState, sight: Point3 | null, dt: number, actions: EnemyActions) {
  enemy.warningLeft = Math.max(0, enemy.warningLeft - dt)
  const lockLeft = Math.max(enemy.warningLeft, enemy.reloadLeft)
  trackDirectAim(game, enemy, sight, lockLeft)
  const point = enemy.warningPoint!
  const tracking = enemy.deployment.kind === 'sentry' ? enemy.deployment.tracking : undefined
  if (tracking) {
    const angles = gunAngles(game, enemy, point)
    if (angles) {
      const turn = tracking.turnDegreesPerSecond * Math.PI / 180 * dt
      turnTurret(enemy, angles.turretHeading, angles.gunPitch, turn)
    }
  } else if (!enemy.warningPath && sight && !enemy.warningImminent) {
    actions.aim(game, enemy, point)
  }

  // The final cue commits the shot. Breaking visibility keeps the last aim and the original countdown.
  cueBeforeShot(enemy, lockLeft, actions.warnBeforeShot)
  if (lockLeft > 0) return

  const role = enemy.deployment.kind === 'patrol' ? enemy.deployment.role : undefined
  const { reflections } = ammunition(enemy)
  if (actions.shoot(game, enemy, point, enemy.warningPath ? Math.max(1, reflections) : reflections) && role === 'rush') {
    const { burstSize, burstInterval } = config.enemy.maneuvers.rush
    enemy.maneuver.burst = { point, left: burstSize - 1 }
    enemy.reloadLeft = burstInterval
  }
  clearWarning(enemy)
}
