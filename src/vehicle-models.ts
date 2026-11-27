import * as THREE from 'three'
import { makeMountedEquipment } from './equipment-view.ts'
import { box, cylinder, matte } from './meshes.ts'
import { defaultLoadout, mainGun, playerPaints, vehicleLayout, vehicles } from './vehicles.ts'
import type { PlayerPaintId, VehicleId } from './vehicles.ts'
import { makePlayerSkin } from './tank-skins.ts'
import type { SkinTextures } from './tank-skins.ts'

type Layout = ReturnType<typeof vehicleLayout>
type OutlinePoint = readonly [x: number, z: number]
type Section = { y: number; outline: readonly OutlinePoint[] }
type Finish = {
  body: THREE.MeshStandardMaterial
  trim: THREE.MeshStandardMaterial
  steel: THREE.MeshStandardMaterial
  rubber: THREE.MeshStandardMaterial
  wheels: THREE.MeshStandardMaterial
  lamp: THREE.MeshBasicMaterial
}

// Sections run clockwise when viewed in the X/Z plane, starting at the rear edge.
function outline(rear: number, front: number, depth: number, corner: number, shiftX = 0): OutlinePoint[] {
  return [
    [shiftX - rear + corner, -depth], [shiftX - rear, -depth + corner],
    [shiftX - front, depth - corner], [shiftX - front + corner, depth],
    [shiftX + front - corner, depth], [shiftX + front, depth - corner],
    [shiftX + rear, -depth + corner], [shiftX + rear - corner, -depth],
  ]
}

function facetedShell(parent: THREE.Group, sections: Section[], material: THREE.MeshStandardMaterial) {
  const positions: number[] = []
  const first = sections[0]
  const last = sections[sections.length - 1]
  const point = (section: Section, index: number) => {
    const [x, z] = section.outline[index]
    positions.push(x, section.y, z)
  }
  const cap = (section: Section, b: number, c: number) => {
    point(section, 0)
    point(section, b)
    point(section, c)
  }
  const count = first.outline.length
  for (let index = 1; index < count - 1; index++) {
    cap(first, index + 1, index)
    cap(last, index, index + 1)
  }
  for (let layer = 1; layer < sections.length; layer++) {
    const lower = sections[layer - 1]
    const upper = sections[layer]
    for (let index = 0; index < count; index++) {
      const next = (index + 1) % count
      point(lower, index)
      point(lower, next)
      point(upper, next)
      point(lower, index)
      point(upper, next)
      point(upper, index)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function buildTracks(hull: THREE.Group, size: Layout, finish: Finish, wheelCount: number, wheelScale: number) {
  const { length, trackWidth, trackHeight, trackX } = size
  for (const side of [-1, 1]) {
    const x = trackX * side
    const beltWidth = trackWidth * 0.5
    const belt = outline(beltWidth, beltWidth, length / 2, beltWidth * 0.52, x)
    const end = outline(beltWidth * 0.94, beltWidth * 0.94, length * 0.44, beltWidth * 0.43, x)
    facetedShell(hull, [
      { y: 0, outline: end },
      { y: trackHeight * 0.25, outline: belt },
      { y: trackHeight * 0.75, outline: belt },
      { y: trackHeight, outline: end },
    ], finish.rubber)

    for (let index = 0; index < wheelCount; index++) {
      const z = length * (index / (wheelCount - 1) - 0.5) * 0.75
      const radius = trackHeight * wheelScale
      const wheel = cylinder(hull, radius, radius, 0.047, 10,
        [x + side * (beltWidth + 0.01), trackHeight * 0.49, z], finish.wheels)
      wheel.rotation.z = Math.PI / 2
    }
  }
}

function buildLight(hull: THREE.Group, turret: THREE.Group, size: Layout, finish: Finish) {
  const { width, length, height, bodyY, bodyHalfLength, trackX, trackWidth, trackHeight, turretBase, turretHeight,
    turretHalfWidth: w, turretHalfDepth: d } = size

  buildTracks(hull, size, finish, 4, 0.44)
  const hullShell = facetedShell(hull, [
    { y: bodyY - height * 0.5, outline: outline(width * 0.44, width * 0.31, bodyHalfLength * 0.92, 0.13) },
    { y: bodyY, outline: outline(width * 0.50, width * 0.40, bodyHalfLength, 0.14) },
    { y: turretBase, outline: outline(width * 0.42, width * 0.24, bodyHalfLength * 0.77, 0.14) },
  ], finish.body)
  for (const side of [-1, 1]) {
    box(hull, [trackWidth * 0.74, 0.075, length * 0.31],
      [side * trackX, trackHeight + 0.026, -length * 0.25], finish.trim)
    box(hull, [0.10, 0.075, 0.045],
      [side * width * 0.35, bodyY, -bodyHalfLength], finish.lamp)
  }
  const radiator = box(hull, [width * 0.64, 0.052, length * 0.21], [0, turretBase + 0.01, -length * 0.26], finish.steel)
  radiator.rotation.x = -0.11
  for (let index = -1; index <= 1; index++) {
    box(hull, [0.035, 0.028, length * 0.16], [index * width * 0.16, turretBase + 0.038, -length * 0.26], finish.trim)
  }

  const turretShell = facetedShell(turret, [
    { y: turretBase, outline: outline(w * 0.96, w * 0.88, d, 0.13) },
    { y: turretBase + turretHeight, outline: outline(w * 0.78, w * 0.48, d * 0.73, 0.11, -0.07) },
  ], finish.trim)
  box(turret, [0.25, 0.085, 0.30], [-w * 0.36, turretBase + turretHeight, d * 0.11], finish.steel)
  box(turret, [0.16, 0.05, 0.075], [-w * 0.36, turretBase + turretHeight + 0.054, d * 0.23], finish.rubber)
  return [hullShell, turretShell] as const
}

function buildMedium(hull: THREE.Group, turret: THREE.Group, size: Layout, finish: Finish) {
  const { width, length, height, bodyY, bodyHalfLength, trackX, trackWidth, trackHeight, turretBase, turretHeight,
    turretHalfWidth: w, turretHalfDepth: d } = size

  buildTracks(hull, size, finish, 5, 0.39)
  const hullShell = facetedShell(hull, [
    { y: bodyY - height * 0.5, outline: outline(width * 0.44, width * 0.44, bodyHalfLength * 0.95, 0.16) },
    { y: bodyY - height * 0.14, outline: outline(width / 2, width / 2, bodyHalfLength, 0.18) },
    { y: turretBase, outline: outline(width * 0.47, width * 0.44, bodyHalfLength * 0.84, 0.21) },
  ], finish.body)
  for (const side of [-1, 1]) {
    box(hull, [trackWidth * 1.05, 0.105, length * 0.91],
      [side * trackX, trackHeight + 0.044, 0], finish.trim)
    box(hull, [width * 0.24, 0.055, length * 0.25],
      [side * width * 0.25, turretBase + 0.02, -length * 0.245], finish.steel)
    box(hull, [0.11, 0.074, 0.055], [side * width * 0.37, bodyY, -bodyHalfLength], finish.lamp)
  }

  const turretShell = cylinder(turret, w * 0.73, w * 1.08, turretHeight * 0.91, 8,
    [0, turretBase + turretHeight * 0.545, 0], finish.body)
  turretShell.rotation.y = Math.PI / 8
  turretShell.scale.z = d / w
  cylinder(turret, w * 0.93, w * 0.93, turretHeight * 0.16, 12,
    [0, turretBase + turretHeight * 0.08, 0], finish.steel)
  cylinder(turret, w * 0.43, w * 0.46, 0.095, 8,
    [w * 0.24, turretBase + turretHeight + 0.035, -d * 0.20], finish.trim)
  box(turret, [w * 0.64, 0.17, 0.28], [0, turretBase + 0.18, -d * 0.66], finish.steel)
  return [hullShell, turretShell] as const
}

function buildHeavy(hull: THREE.Group, turret: THREE.Group, size: Layout, finish: Finish) {
  const { width, length, height, bodyY, bodyHalfLength, trackX, trackWidth, trackHeight, turretBase, turretHeight,
    turretHalfWidth: w, turretHalfDepth: d } = size

  buildTracks(hull, size, finish, 6, 0.34)
  const hullShell = facetedShell(hull, [
    { y: bodyY - height * 0.5, outline: outline(width * 0.49, width * 0.45, bodyHalfLength, 0.19) },
    { y: bodyY + height * 0.13, outline: outline(width * 0.50, width * 0.50, bodyHalfLength, 0.16) },
    { y: turretBase, outline: outline(width * 0.46, width * 0.39, bodyHalfLength * 0.81, 0.16) },
  ], finish.body)
  for (const side of [-1, 1]) {
    const edge = side * (trackX + trackWidth * 0.30)
    for (const z of [-0.25, 0, 0.25]) {
      box(hull, [trackWidth * 0.54, trackHeight * 0.63, length * 0.23],
        [edge, trackHeight * 0.72, z * length], finish.steel).rotation.z = side * 0.11
    }
    box(hull, [trackWidth * 0.9, 0.095, length * 0.78],
      [side * trackX, trackHeight * 1.04, 0], finish.trim)
    box(hull, [width * 0.20, 0.14, length * 0.17],
      [side * width * 0.28, turretBase + 0.035, -length * 0.23], finish.steel)
    box(hull, [0.16, 0.09, 0.06], [side * width * 0.38, bodyY, -bodyHalfLength], finish.lamp)
  }

  const turretShell = facetedShell(turret, [
    { y: turretBase, outline: outline(w * 0.83, w * 0.91, d * 0.86, 0.19) },
    { y: turretBase + turretHeight * 0.34, outline: outline(w, w * 0.99, d, 0.17) },
    { y: turretBase + turretHeight * 0.72, outline: outline(w, w * 0.97, d * 0.93, 0.21) },
    { y: turretBase + turretHeight, outline: outline(w * 0.79, w * 0.73, d * 0.67, 0.24) },
  ], finish.body)
  for (const side of [-1, 1]) {
    box(turret, [0.33, 0.16, d * 0.66],
      [side * w * 0.70, turretBase + turretHeight * 0.63, -d * 0.35], finish.steel)
    box(turret, [0.29, 0.079, 0.34],
      [side * w * 0.32, turretBase + turretHeight + 0.028, -d * 0.16], finish.trim)
  }
  return [hullShell, turretShell] as const
}

const buildChassis = {
  light: buildLight,
  medium: buildMedium,
  heavy: buildHeavy,
} satisfies Record<VehicleId, typeof buildLight>

export function makeTank(id: VehicleId, player = false, textures?: SkinTextures) {
  const root = new THREE.Group()
  const hull = new THREE.Group()
  const turret = new THREE.Group()
  const gun = new THREE.Group()
  turret.add(gun)
  root.add(hull, turret)

  const finish: Finish = {
    body: matte(0xffffff),
    trim: matte(0xffffff),
    steel: matte(0x46534d),
    rubber: matte(0x262a26),
    wheels: matte(0x7b8375),
    lamp: new THREE.MeshBasicMaterial({ color: 0xe48d5d }),
  }
  finish.body.emissive.setHex(0xffbe79)
  finish.trim.emissive.setHex(0xffbe79)

  const size = vehicleLayout(id)
  const surfaces = buildChassis[id](hull, turret, size, finish)
  const skin = player && textures ? makePlayerSkin(id, hull, turret, surfaces, textures) : null

  const fixedGun = vehicles[id].gun
  const armament = player ? mainGun : fixedGun
  const breech = size.turretHalfDepth * 0.74
  gun.position.y = fixedGun.height
  box(gun, [armament.bore * 4.2, armament.bore * 2.6, 0.32], [0, 0, breech], finish.trim)
  const barrelLength = armament.length - breech
  cylinder(gun, armament.bore, armament.bore * 1.22, barrelLength, 8,
    [0, 0, breech + barrelLength / 2], finish.body).rotation.x = Math.PI / 2
  cylinder(gun, armament.muzzleRadius, armament.muzzleRadius, armament.bore * 1.9, armament.muzzleSides,
    [0, 0, armament.length - armament.bore * 0.95], finish.rubber).rotation.x = Math.PI / 2

  const parts = player ? makeMountedEquipment(hull, size) : null
  let paint: PlayerPaintId = defaultLoadout.paint
  function showImpact(flash: number, wreck: number) {
    finish.body.color.setHex(playerPaints[paint].base).multiplyScalar(1 - wreck * 0.64)
    finish.trim.color.setHex(playerPaints[paint].trim).multiplyScalar(1 - wreck * 0.72)
    finish.body.emissiveIntensity = finish.trim.emissiveIntensity = flash * 0.85
    skin?.showImpact(flash, wreck)
  }

  function repaint(id: PlayerPaintId) {
    paint = id
    skin?.set(playerPaints[id])
    showImpact(0, 0)
  }

  function dispose() {
    root.removeFromParent()
    root.traverse((item) => {
      if (item instanceof THREE.Mesh) item.geometry.dispose()
    })
    parts?.disposeMaterials()
    skin?.disposeMaterials()
    for (const material of Object.values(finish)) material.dispose()
  }

  showImpact(0, 0)
  return { root, hull, turret, gun, muzzleLength: armament.length, repaint, dispose, showImpact, parts }
}
