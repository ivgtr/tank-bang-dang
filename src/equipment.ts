import type { Mine } from './mines.ts'
import { config } from './config.ts'
import type { GameState, Point, Point3 } from './game.ts'
import type { AuxiliaryId, Loadout } from './vehicles.ts'

export interface EquipmentState {
  legs: number
  braced: boolean
  armorReady: boolean
  used: boolean
  mine: Mine | null
  smoke: (Point & { left: number }) | null
}

export function createEquipment(loadout: Loadout): EquipmentState {
  const braced = loadout.hullPart === 'stabilizers'
  return { legs: Number(braced), braced, armorReady: loadout.hullPart === 'armor', used: false, mine: null, smoke: null }
}

export function useAuxiliary(game: GameState): AuxiliaryId | null {
  const { equipment, player, loadout: { auxiliary } } = game
  if (game.outcome !== 'playing' || equipment.used) return null
  equipment.used = true
  const position = { x: player.x, z: player.z }
  if (auxiliary === 'mine') equipment.mine = { ...position, owner: 'player', armLeft: config.equipment.mine.armTime, fuse: null }
  else equipment.smoke = { ...position, left: config.equipment.smoke.duration }
  return auxiliary
}

export function stepEquipment(game: GameState, dt: number, moving: boolean) {
  const { equipment } = game
  if (game.loadout.hullPart === 'stabilizers') {
    const settings = config.equipment.stabilizers
    equipment.legs = moving ? Math.max(0, equipment.legs - dt / settings.retractTime) :
      Math.min(1, equipment.legs + dt / settings.deployTime)
    equipment.braced = !moving && equipment.legs >= 1 - 1e-9
  }
  if (equipment.smoke) {
    equipment.smoke.left -= dt
    if (equipment.smoke.left <= 0) equipment.smoke = null
  }
}

export function absorbFrontalHit(game: GameState, impact: Point, incoming: Point3): boolean {
  if (!game.equipment.armorReady) return false
  const { x, z, heading } = game.player
  const frontX = Math.sin(heading)
  const frontZ = Math.cos(heading)
  const angleLimit = Math.cos(config.equipment.armor.frontHalfAngle * Math.PI / 180)
  const opposed = -incoming.x * frontX - incoming.z * frontZ
  const frontSide = (impact.x - x) * frontX + (impact.z - z) * frontZ
  if (frontSide < 0 || opposed <= Math.hypot(incoming.x, incoming.z) * angleLimit) return false
  game.equipment.armorReady = false
  return true
}

export function smokeBlocksSight(game: GameState, from: Point3, to: Point3): boolean {
  const smoke = game.equipment.smoke
  const { radius, height } = config.equipment.smoke
  if (!smoke || Math.min(from.y, to.y) > height) return false
  const dx = to.x - from.x
  const dz = to.z - from.z
  const distanceSquared = dx * dx + dz * dz
  const fraction = distanceSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((smoke.x - from.x) * dx + (smoke.z - from.z) * dz) / distanceSquared))
  const y = from.y + (to.y - from.y) * fraction
  return y <= height && Math.hypot(from.x + dx * fraction - smoke.x, from.z + dz * fraction - smoke.z) < radius
}
