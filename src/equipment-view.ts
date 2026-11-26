import { activeMines } from './mines.ts'
import type { Mine } from './mines.ts'
import type { GameState } from './game.ts'
import * as THREE from 'three'
import { config } from './config.ts'
import type { EquipmentState } from './equipment.ts'
import { box, cylinder, matte } from './meshes.ts'
import type { Loadout } from './vehicles.ts'

export function makeMountedEquipment(hull: THREE.Group, dimensions: { width: number; length: number; trackWidth: number; trackHeight: number }) {
  const { width, length, trackWidth, trackHeight } = dimensions
  const steel = matte(0x52616a)
  const edge = matte(0xa5b5ba)
  const foot = matte(0xb68b43)
  const rackMetal = matte(0x393d36)
  const mineMetal = matte(0x777c4b)
  const canister = matte(0x858f82)
  const spent = matte(0x444b45)
  const legs = new THREE.Group()
  const armor = new THREE.Group()
  const rack = new THREE.Group()
  const tubes = new THREE.Group()
  hull.add(legs, armor, rack, tubes)
  const mountZ = -length * 0.45
  const pivots = [-1, 1].map((side) => {
    const pivot = new THREE.Group()
    pivot.position.set(side * (width / 2 + trackWidth * 0.38), 0.70, mountZ - 0.04)
    box(pivot, [0.19, 0.17, 0.3], [0, 0.03, 0.085], steel)
    box(pivot, [0.17, 0.065, 0.155], [0, 0.105, -0.015], foot)
    box(pivot, [0.11, 0.64, 0.12], [0, -0.30, -0.04], edge)
    box(pivot, [0.23, 0.07, 0.28], [0, -0.655, -0.055], foot)
    legs.add(pivot)
    return pivot
  })

  const nose = length * 0.47
  const ridge = trackHeight + 0.24
  box(armor, [width + trackWidth * 0.58, 0.40, 0.22], [0, ridge, nose], steel).rotation.x = -0.23
  box(armor, [width + trackWidth * 0.72, 0.065, 0.24], [0, ridge + 0.20, nose + 0.018], edge)
  for (const side of [-1, 1]) {
    const x = side * (width / 2 + trackWidth * 0.31)
    box(armor, [0.12, 0.27, length * 0.4], [x, ridge + 0.06, length * 0.26], steel)
    box(armor, [0.14, 0.065, length * 0.39], [x, ridge + 0.22, length * 0.26], edge)
  }

  box(rack, [0.62, 0.27, 0.24], [0, 0.72, mountZ + 0.07], steel)
  box(rack, [0.70, 0.09, 0.42], [0, 0.86, mountZ + 0.015], rackMetal)
  for (const side of [-1, 1]) box(rack, [0.07, 0.20, 0.43], [side * 0.325, 0.92, mountZ + 0.015], edge)
  const cartridge = cylinder(rack, 0.24, 0.29, 0.12, 8, [0, 0.961, mountZ + 0.005], mineMetal)

  const caps = [-1, 1].map((side) => {
    const x = side * width * 0.25
    const z = mountZ + 0.10
    cylinder(tubes, 0.095, 0.115, 0.29, 7, [x, 0.91, z], canister).rotation.x = -0.34
    return cylinder(tubes, 0.09, 0.09, 0.028, 7, [x, 1.057, z - 0.05], edge)
  })

  function update(loadout: Loadout, state?: EquipmentState) {
    legs.visible = loadout.hullPart === 'stabilizers'
    armor.visible = loadout.hullPart === 'armor' && (state?.armorReady ?? true)
    rack.visible = loadout.auxiliary === 'mine'
    tubes.visible = loadout.auxiliary === 'smoke'
    cartridge.visible = !state?.used
    for (const pivot of pivots) pivot.rotation.x = (1 - (state?.legs ?? 1)) * 1.48
    for (const cap of caps) cap.material = state?.used ? spent : edge
  }

  function detachArmor(): THREE.Group {
    armor.updateWorldMatrix(true, false)
    const dropped = armor.clone()
    armor.matrixWorld.decompose(dropped.position, dropped.quaternion, dropped.scale)
    dropped.visible = true
    return dropped
  }

  function disposeMaterials() {
    for (const material of [steel, edge, foot, rackMetal, mineMetal, canister, spent]) material.dispose()
  }

  const mounted = { stabilizers: legs, armor, mine: rack, smoke: tubes }
  return { update, detachArmor, disposeMaterials, mounted }
}

export function makeFieldEquipment(scene: THREE.Scene) {
  const mines = new Map<Mine, THREE.Group>()
  const bodyGeometry = new THREE.CylinderGeometry(0.30, 0.36, 0.105, 8)
  const lampGeometry = new THREE.CylinderGeometry(0.12, 0.15, 0.09, 6)
  const playerMetal = matte(0x777c4b)
  const enemyMetal = matte(0x8e4743)
  const arming = new THREE.MeshBasicMaterial({ color: 0xd59f50 })
  const armed = new THREE.MeshBasicMaterial({ color: 0xfe733f })
  const warning = new THREE.MeshBasicMaterial({ color: 0xfff09a })
  const smoke = new THREE.Group()
  const vapor = new THREE.MeshBasicMaterial({ color: 0xc3c7bd, transparent: true, depthWrite: false, opacity: 0.32 })
  const geometry = new THREE.IcosahedronGeometry(1, 1)
  const spots = Array.from({ length: 13 }, (_, index) => {
    const mesh = new THREE.Mesh(geometry, vapor)
    smoke.add(mesh)
    const angle = index * 2.4
    const radius = index === 0 ? 0 : index % 3 === 0 ? 0.9 : 1.72
    return { mesh, x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, y: 0.68 + index % 4 * 0.33, spin: angle }
  })
  scene.add(smoke)

  function draw(game: GameState) {
    const state = game.equipment
    const current = activeMines(game)
    for (const [mine, model] of mines) {
      if (current.includes(mine)) continue
      scene.remove(model)
      mines.delete(mine)
    }
    for (const mine of current) {
      let model = mines.get(mine)
      if (!model) {
        model = new THREE.Group()
        const body = new THREE.Mesh(bodyGeometry, mine.owner === 'player' ? playerMetal : enemyMetal)
        const lamp = new THREE.Mesh(lampGeometry, arming)
        body.position.y = 0.055
        lamp.position.y = 0.155
        model.add(body, lamp)
        model.position.set(mine.x, 0, mine.z)
        mines.set(mine, model)
        scene.add(model)
      }
      const lamp = model.children[1] as THREE.Mesh
      lamp.material = mine.armLeft > 0 ? arming
        : mine.fuse !== null && Math.floor(game.elapsed * 17) % 2 === 0 ? warning : armed
    }
    smoke.visible = !!state.smoke
    if (state.smoke) {
      const age = config.equipment.smoke.duration - state.smoke.left
      const scale = 0.54 + 0.46 * Math.min(1, age * 4)
      vapor.opacity = 0.37 * Math.min(1, state.smoke.left * 1.7)
      smoke.position.set(state.smoke.x, 0, state.smoke.z)
      for (const { mesh, x, y, z, spin } of spots) {
        mesh.position.set(x * scale, y * scale, z * scale)
        mesh.scale.set(1.35 * scale, 1.03 * scale, 1.35 * scale)
        mesh.rotation.set(spin * 0.29, spin + age * 0.12, 0)
      }
    }
  }

  return { draw }
}
