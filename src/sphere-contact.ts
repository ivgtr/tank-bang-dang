import type { Point3 } from './game.ts'

// Entry time of a moving point against a sphere at the origin.
export function sphereEntry(offset: Point3, velocity: Point3, radius: number): number | null {
  const c = offset.x ** 2 + offset.y ** 2 + offset.z ** 2 - radius ** 2
  if (c <= 0) return 0
  const b = offset.x * velocity.x + offset.y * velocity.y + offset.z * velocity.z
  if (b >= 0) return null
  const a = velocity.x ** 2 + velocity.y ** 2 + velocity.z ** 2
  const discriminant = b * b - a * c
  return discriminant < 0 ? null : c / (-b + Math.sqrt(discriminant))
}
