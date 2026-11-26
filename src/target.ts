import { boxImpact } from './course.ts'
import type { Point3, TankState } from './game.ts'
import { vehicleLayout } from './vehicles.ts'
import type { VehicleId } from './vehicles.ts'

export function vehicleImpact(start: Point3, end: Point3, tank: TankState, id: VehicleId) {
  const {
    width, length, height, trackWidth, trackHeight, bodyY,
    bodyHalfLength, trackX, turretBase, turretHeight, turretHalfWidth, turretHalfDepth,
  } = vehicleLayout(id)

  function local(point: Point3, heading: number): Point3 {
    const dx = point.x - tank.x
    const dz = point.z - tank.z
    const sin = Math.sin(heading)
    const cos = Math.cos(heading)
    return { x: dx * cos - dz * sin, y: point.y, z: dx * sin + dz * cos }
  }

  const bodyFrom = local(start, tank.heading)
  const bodyTo = local(end, tank.heading)
  const hits = [
    boxImpact(bodyFrom, bodyTo,
      { x: -width / 2, y: bodyY - height / 2, z: -bodyHalfLength },
      { x: width / 2, y: turretBase, z: bodyHalfLength }),
  ]
  for (const side of [-1, 1]) {
    hits.push(boxImpact(bodyFrom, bodyTo,
      { x: trackX * side - trackWidth / 2, y: 0, z: -length / 2 },
      { x: trackX * side + trackWidth / 2, y: trackHeight, z: length / 2 }))
  }

  hits.push(boxImpact(local(start, tank.turretHeading), local(end, tank.turretHeading),
    { x: -turretHalfWidth, y: turretBase, z: -turretHalfDepth },
    { x: turretHalfWidth, y: turretBase + turretHeight + 0.03, z: turretHalfDepth }))

  let fraction = Infinity
  for (const hit of hits) if (hit) fraction = Math.min(fraction, hit.fraction)
  if (!Number.isFinite(fraction)) return null
  return {
    fraction,
    point: {
      x: start.x + (end.x - start.x) * fraction,
      y: start.y + (end.y - start.y) * fraction,
      z: start.z + (end.z - start.z) * fraction,
    },
  }
}
