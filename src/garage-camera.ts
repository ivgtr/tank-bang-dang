import { MathUtils, PerspectiveCamera } from 'three'
import type { MissionDefinition } from './config.ts'
import { vehicles } from './vehicles.ts'
import type { Loadout } from './vehicles.ts'

export type GarageStation = 'hull' | 'auxiliary' | 'vehicle' | 'paint'

function framing(x: number, height: number, z: number, focusOffset: number, lightZ: number) {
  return { angle: Math.atan2(x, z), distance: Math.hypot(x, z), height, focusOffset, lightZ }
}

// All shots face the tank from the same side of the bay, including the arc between front and rear.
const armor = framing(3.3, 2.6, 5.6, 0.20, 4)
const stabilizers = framing(3.3, 2.6, -5.7, -0.13, -4)
const auxiliary = framing(2.85, 2.46, -5.7, -0.23, -4)
const overview = framing(4.7, 3.2, -6.6, -0.13, -4)

interface OrbitPose {
  angle: number
  distance: number
  height: number
  focusZ: number
  lightZ: number
}

export function createGarageCamera() {
  const camera = new PerspectiveCamera(36, 1, 0.1, 105)
  const pose: OrbitPose = { angle: 0, distance: 0, height: 0, focusZ: 0, lightZ: 0 }
  let transition: { from: OrbitPose; to: OrbitPose; elapsed: number; duration: number } | null = null
  let destination: { shot: typeof armor; focusZ: number } | null = null

  function applyPose() {
    camera.position.set(Math.sin(pose.angle) * pose.distance, pose.height, Math.cos(pose.angle) * pose.distance)
    camera.lookAt(0, 0.59, pose.focusZ)
    camera.updateMatrixWorld()
  }

  function setDestination(to: OrbitPose, animate: boolean) {
    if (!animate) {
      transition = null
      Object.assign(pose, to)
      applyPose()
      return
    }
    const turn = Math.abs(to.angle - pose.angle)
    transition = { from: { ...pose }, to, elapsed: 0, duration: Math.min(0.48, 0.24 + turn * 0.12) }
  }

  function focus(station: GarageStation, loadout: Loadout, animate: boolean) {
    const { length } = vehicles[loadout.vehicle].hull
    const hullShot = loadout.hullPart === 'armor' ? armor : stabilizers
    const shot = station === 'hull' ? hullShot : station === 'auxiliary' ? auxiliary : overview
    const { angle, distance, height, focusOffset, lightZ } = shot
    const focusZ = length * focusOffset
    if (!animate || destination?.shot !== shot || destination.focusZ !== focusZ) {
      destination = { shot, focusZ }
      setDestination({ angle, distance, height, focusZ, lightZ }, animate)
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
      pose.focusZ = MathUtils.lerp(from.focusZ, to.focusZ, blend)
      pose.lightZ = MathUtils.lerp(from.lightZ, to.lightZ, blend)
    }
    applyPose()
    return true
  }

  return {
    camera, focus, showTitle, update,
    get lightZ() { return pose.lightZ },
    get moving() { return transition !== null },
  }
}
