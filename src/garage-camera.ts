import { MathUtils, PerspectiveCamera } from 'three'
import type { MissionDefinition } from './config.ts'
import { playerPaints, vehicleLayout } from './vehicles.ts'
import type { Loadout, PaintDefinition } from './vehicles.ts'

export type GarageStation = 'hull' | 'auxiliary' | 'vehicle' | 'paint'

function framing(x: number, height: number, z: number, focusOffset: number, lightZ: number) {
  return { angle: Math.atan2(x, z), distance: Math.hypot(x, z), height, focusOffset, lightZ }
}

// Inspect equipment from the front or rear, and paint from the rear-left quarter.
const armor = framing(3.3, 2.6, 5.6, 0.20, 4)
const stabilizers = framing(3.3, 2.6, -5.7, -0.13, -4)
const auxiliary = framing(2.85, 2.46, -5.7, -0.23, -4)
const overview = framing(4.7, 3.2, -6.6, -0.13, -4)
const paint = framing(-3.3, 3.9, -4.15, -0.04, -4)
const paintDeck = framing(-0.30, 6.38, -4.75, 0.105, -4)

interface OrbitPose {
  angle: number
  distance: number
  height: number
  focusY: number
  focusZ: number
  lightZ: number
}

const reference = vehicleLayout('medium')
const referenceHeight = reference.turretBase + reference.turretHeight

export function createGarageCamera() {
  const camera = new PerspectiveCamera(36, 1, 0.1, 105)
  const pose: OrbitPose = { angle: 0, distance: 0, height: 0, focusY: 0, focusZ: 0, lightZ: 0 }
  let transition: { from: OrbitPose; to: OrbitPose; elapsed: number; duration: number } | null = null
  let destination: { shot: typeof armor; vehicle: Loadout['vehicle'] } | null = null

  function applyPose() {
    camera.position.set(Math.sin(pose.angle) * pose.distance, pose.height, Math.cos(pose.angle) * pose.distance)
    camera.lookAt(0, pose.focusY, pose.focusZ)
    camera.updateMatrixWorld()
  }

  function setDestination(to: OrbitPose, animate: boolean) {
    if (!animate) {
      transition = null
      Object.assign(pose, to)
      applyPose()
      return
    }
    const angleDelta = MathUtils.euclideanModulo(to.angle - pose.angle + Math.PI, Math.PI * 2) - Math.PI
    transition = {
      from: { ...pose },
      to: { ...to, angle: pose.angle + angleDelta },
      elapsed: 0,
      duration: Math.min(0.48, 0.24 + Math.abs(angleDelta) * 0.12),
    }
  }

  function focus(station: GarageStation, loadout: Loadout, animate: boolean) {
    const model = vehicleLayout(loadout.vehicle)
    const scale = Math.max(model.length / reference.length, (model.trackX + model.trackWidth / 2) /
      (reference.trackX + reference.trackWidth / 2))
    const focusY = 0.59 * (model.turretBase + model.turretHeight) / referenceHeight
    const hullShot = loadout.hullPart === 'armor' ? armor : stabilizers
    const definition: PaintDefinition = playerPaints[loadout.paint]
    const paintShot = definition.decal?.placement === 'fenders' ? paintDeck : paint
    const shot = station === 'hull' ? hullShot : station === 'auxiliary' ? auxiliary : station === 'paint' ? paintShot : overview
    if (!animate || destination?.shot !== shot || destination.vehicle !== loadout.vehicle) {
      const { angle, distance, height, focusOffset, lightZ } = shot
      destination = { shot, vehicle: loadout.vehicle }
      const zoom = station === 'paint' ? scale * 1.055 : scale
      setDestination({
        angle, distance: distance * zoom, height: focusY + (height - 0.59) * zoom,
        focusY, focusZ: model.length * focusOffset, lightZ,
      }, animate)
    }
  }

  function showTitle({ x, z, heading }: MissionDefinition['playerSpawn']) {
    transition = null
    destination = null
    const side = Math.cos(heading)
    const forward = Math.sin(heading)
    camera.position.set(x - 5.4 * forward + 2.65 * side, 2.8, z - 5.4 * side - 2.65 * forward)
    camera.lookAt(x, 0.69, z)
  }

  function update(dt: number, reducedMotion: boolean) {
    if (!transition) return false
    transition.elapsed += dt
    const { from, to, elapsed, duration } = transition
    if (reducedMotion || elapsed >= duration) {
      Object.assign(pose, to)
      transition = null
    } else {
      const blend = MathUtils.smoothstep(elapsed, 0, duration)
      pose.angle = MathUtils.lerp(from.angle, to.angle, blend)
      pose.distance = MathUtils.lerp(from.distance, to.distance, blend)
      pose.height = MathUtils.lerp(from.height, to.height, blend)
      pose.focusY = MathUtils.lerp(from.focusY, to.focusY, blend)
      pose.focusZ = MathUtils.lerp(from.focusZ, to.focusZ, blend)
      pose.lightZ = MathUtils.lerp(from.lightZ, to.lightZ, blend)
    }
    applyPose()
    return true
  }

  return {
    camera, focus, showTitle, update,
    get lightZ() { return pose.lightZ },
    get turretOffset() { return destination?.shot === paintDeck ? 0 : 0.32 },
    get moving() { return transition !== null },
  }
}
