import { Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { vehicleId, wallImpact } from './course.ts'
import type { GameState } from './game.ts'
import { vehicles } from './vehicles.ts'

interface Bearing {
  angle: number
  distance: number
  imminent: boolean
}

export function createThreatIndicators(host: HTMLElement, camera: PerspectiveCamera) {
  const markers = Array.from({ length: 3 }, () => {
    const marker = document.createElement('span')
    marker.className = 'threat-bearing'
    marker.hidden = true
    host.append(marker)
    return marker
  })
  const world = new Vector3()
  const screen = new Vector3()

  function update(game: GameState, enabled: boolean) {
    if (!enabled) {
      host.hidden = true
      return
    }

    const basis = camera.matrixWorld.elements
    const position = camera.position
    const bearings: Bearing[] = []
    for (const enemy of game.enemies) {
      if (enemy.hp <= 0 || (!enemy.warningPoint && !(enemy.maneuver.burst && enemy.warningImminent))) continue
      world.set(enemy.x, vehicles[vehicleId(game, enemy)].gun.height, enemy.z)
      const dx = world.x - position.x
      const dz = world.z - position.z
      const front = -(dx * basis[8] + dz * basis[10])
      screen.copy(world).project(camera)
      const inView = front > 0 && Math.abs(screen.x) < 0.94 && Math.abs(screen.y) < 0.94 && Math.abs(screen.z) < 1
      if (inView && (wallImpact(game.stage, position, world)?.fraction ?? 1) >= 0.96) continue
      const side = dx * basis[0] + dz * basis[2]
      bearings.push({ angle: Math.atan2(side, front), distance: Math.hypot(dx, dz), imminent: enemy.warningImminent })
    }

    host.hidden = bearings.length === 0
    if (host.hidden) {
      for (const marker of markers) marker.hidden = true
      return
    }

    bearings.sort((a, b) => Number(b.imminent) - Number(a.imminent) || a.distance - b.distance)
    let count = 0
    const sectors = new Set<number>()
    for (const bearing of bearings) {
      const sector = (Math.round(bearing.angle * 6 / Math.PI) + 12) % 12
      if (sectors.has(sector)) continue
      sectors.add(sector)
      const marker = markers[count++]
      marker.hidden = false
      marker.style.setProperty('--bearing', `${bearing.angle}rad`)
      marker.toggleAttribute('data-imminent', bearing.imminent)
      if (count === markers.length) break
    }
    for (let i = count; i < markers.length; i++) markers[i].hidden = true
  }

  return { update }
}
