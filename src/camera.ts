import * as THREE from 'three'
import { config } from './config.ts'
import type { StageDefinition } from './config.ts'
import { wallImpact } from './course.ts'
import { traceAim } from './game.ts'
import type { GameState, Point } from './game.ts'

const settings = config.camera

export function createChaseCamera() {
  const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.08, 125)
  const anchor = new THREE.Vector3()
  const direction = new THREE.Vector3()
  const lookAt = new THREE.Vector3()
  const cameraAnchor = new THREE.Vector3()
  const desiredPosition = new THREE.Vector3()
  let pullback = 1
  let yaw = 0
  let pitch: number = settings.pitch
  let stage: StageDefinition | undefined

  function updatePose(dt = 0) {
    const sx = Math.sin(yaw)
    const sz = Math.cos(yaw)
    desiredPosition.set(
      anchor.x - sx * settings.distance - sz * settings.shoulderOffset,
      settings.height,
      anchor.z - sz * settings.distance + sx * settings.shoulderOffset,
    )
    cameraAnchor.set(anchor.x, settings.height, anchor.z)
    const obstruction = stage && wallImpact(stage, cameraAnchor, desiredPosition, settings.wallClearance)
    const available = obstruction ? Math.max(0, obstruction.fraction - 0.01) : 1
    const recovery = 1 - Math.exp(-settings.wallReturnSpeed * dt)
    pullback = Math.min(available, THREE.MathUtils.lerp(pullback, available, recovery))
    camera.position.lerpVectors(cameraAnchor, desiredPosition, pullback)
    direction.set(sx * Math.cos(pitch), Math.sin(pitch), sz * Math.cos(pitch))
    camera.lookAt(lookAt.copy(camera.position).add(direction))
    camera.updateMatrixWorld()
  }

  function update(game: GameState, dt: number, target: Point = game.player) {
    stage = game.stage
    const follow = 1 - Math.exp(-settings.followSpeed * dt)
    anchor.x += (target.x - anchor.x) * follow
    anchor.z += (target.z - anchor.z) * follow
    updatePose(dt)
  }

  function reset(game: GameState) {
    stage = game.stage
    anchor.set(game.player.x, 0, game.player.z)
    yaw = game.player.heading + settings.yawOffset
    pitch = settings.pitch
    pullback = 1
    updatePose()
  }

  function turn(radians: number) {
    yaw = (yaw - radians) % (Math.PI * 2)
    updatePose()
  }

  function rotate(dx: number, dy: number) {
    pitch = Math.max(settings.minPitch, Math.min(settings.maxPitch, pitch - dy * settings.pitchSensitivity))
    turn(dx * settings.yawSensitivity)
  }

  function aim(game: GameState) {
    const origin = camera.position
    const end = lookAt.copy(origin).addScaledVector(direction, camera.far)
    return traceAim(game, origin, end)
  }

  return { camera, update, reset, rotate, turn, aim }
}
