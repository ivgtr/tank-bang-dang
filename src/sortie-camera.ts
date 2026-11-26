import { MathUtils, OrthographicCamera } from 'three'
import type { MissionDefinition } from './config.ts'

export function createSortieCamera() {
  const camera = new OrthographicCamera()
  const azimuth = 0.59
  let blend = 0
  let target = 0

  function reset() { blend = target = 0 }

  function focus(close: boolean) { target = Number(close) }

  function update(dt: number, reducedMotion: boolean) {
    if (blend === target) return false
    const remaining = (target - blend) * Math.exp(-dt * 11)
    blend = reducedMotion || Math.abs(remaining) < 0.006 ? target : target - remaining
    return true
  }

  function frame({ stage, playerSpawn }: MissionDefinition, aspect: number) {
    const { halfWidth, halfDepth } = stage
    const elevation = MathUtils.lerp(0.77, 0.49, blend)
    const sin = Math.sin(azimuth)
    const cos = Math.cos(azimuth)
    const width = halfWidth * cos + halfDepth * sin + 1.3
    const height = (halfWidth * sin + halfDepth * cos) * Math.sin(elevation) + 2.5
    const overview = Math.max(width / aspect, height) * 1.04
    const closeup = Math.max(4.0, 5.0 / aspect)
    const extent = MathUtils.lerp(overview, closeup, blend)

    const x = playerSpawn.x * blend
    const z = playerSpawn.z * blend
    const y = 0.42 * blend
    const distance = Math.max(halfWidth, halfDepth) * 3 + 40
    const groundDistance = distance * Math.cos(elevation)
    camera.position.set(x + sin * groundDistance, y + Math.sin(elevation) * distance, z + cos * groundDistance)
    camera.lookAt(x, y, z)
    camera.left = -extent * aspect
    camera.right = extent * aspect
    camera.top = extent
    camera.bottom = -extent
    camera.far = distance * 2.5
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  return { camera, reset, focus, update, frame }
}
