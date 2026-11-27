import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, BufferGeometry, MathUtils, Mesh, MeshStandardMaterial, PlaneGeometry, Texture, Vector3 } from 'three'
import { createGame, retry } from './game.ts'
import { createGarageCamera } from './garage-camera.ts'
import { makeTank } from './vehicle-models.ts'
import { defaultLoadout, paintFamilies, paints, playerPaints, vehicles } from './vehicles.ts'
import type { VehicleId } from './vehicles.ts'

test('only the painted player armor and turret portrait use the skin textures', () => {
  const woodland = new Texture()
  const pitCrew = new Texture()
  const akane = new Texture()
  const maidWelcome = new Texture()
  const maidRest = new Texture()
  const jirai = new Texture()
  const textures: Record<string, Texture> = {
    'woodland.png': woodland, 'pit-crew.png': pitCrew, 'akane.png': akane,
    'maid-livery.png': new Texture(), 'maid-quilt-linen.png': maidWelcome, 'maid-rest-linen.png': maidRest,
    'jirai-livery.png': new Texture(), 'jirai.png': jirai,
  }

  for (const id of Object.keys(vehicles) as VehicleId[]) {
    const player = makeTank(id, true, (name) => textures[name])
    const enemy = makeTank(id, false, () => { throw new Error('An enemy should use solid materials') })
    const mapped = () => {
      const meshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = []
      player.root.traverseVisible((object) => {
        if (object instanceof Mesh && object.material instanceof MeshStandardMaterial && object.material.map) meshes.push(object)
      })
      return meshes
    }
    try {
      equal(defaultLoadout.paint, 'forest')
      deepEqual(mapped(), [])
      player.repaint('woodland')
      const camo = mapped()
      equal(camo.length, 2)
      ok(camo.every((mesh) => mesh.material.map === woodland && mesh.geometry.hasAttribute('uv')))

      player.repaint('pitCrew')
      const livery = mapped()
      equal(livery.filter((mesh) => mesh.material.map === pitCrew).length, 2)
      const [portrait] = livery.filter((mesh) => mesh.material.map === akane)
      ok(portrait && portrait.geometry.getAttribute('position').count >= 3)
      equal(portrait.parent, player.turret)
      player.showImpact(0, 1)
      ok(portrait.material.color.r < 0.5)

      player.repaint('maid')
      const [welcome] = mapped().filter((mesh) => mesh.material.map === maidWelcome)
      const [rest] = mapped().filter((mesh) => mesh.material.map === maidRest)
      ok(welcome?.geometry instanceof PlaneGeometry && rest?.geometry instanceof PlaneGeometry)
      const fender = welcome.parent!
      equal(fender.parent, player.hull)
      equal(rest.parent, fender)
      ok(welcome.position.x < 0 && rest.position.x > 0)
      equal(welcome.position.z, rest.position.z)
      deepEqual(welcome.geometry.parameters, rest.geometry.parameters)
      const { width, height } = welcome.geometry.parameters
      ok(Math.abs(width / height - playerPaints.maid.decal.aspect) < 1e-9)
      for (const print of [welcome, rest]) {
        const insert = fender.children.find((item) => item instanceof Mesh && item.geometry instanceof BoxGeometry &&
          item.position.x === print.position.x && item.position.z === print.position.z &&
          Math.abs(item.geometry.parameters.height - 0.028) < 1e-9)
        ok(insert instanceof Mesh && insert.geometry instanceof BoxGeometry)
        ok(Math.abs(insert.geometry.parameters.width - width - 0.024) < 1e-9)
        ok(Math.abs(insert.geometry.parameters.depth - height - 0.024) < 1e-9)
      }
      player.showImpact(0.6, 0.5)
      equal(welcome.material.emissiveIntensity, rest.material.emissiveIntensity)

      player.repaint('jirai')
      const [cheek] = mapped().filter((mesh) => mesh.material.map === jirai)
      ok(cheek && cheek.geometry.getAttribute('position').count >= 3)
      const badge = cheek.parent!
      equal(badge.parent, player.turret)
      equal(cheek.geometry.type, 'PlaneGeometry')
      const uv = cheek.geometry.getAttribute('uv')
      for (const value of [0, 1]) {
        ok(Array.from({ length: uv.count }, (_, index) => uv.getX(index)).includes(value))
        ok(Array.from({ length: uv.count }, (_, index) => uv.getY(index)).includes(value))
      }
      player.root.updateMatrixWorld(true)
      const facing = new Vector3(0, 0, 1).transformDirection(cheek.matrixWorld)
      const decalDepth = facing.dot(cheek.getWorldPosition(new Vector3()))
      const armor = mapped().find((mesh) => mesh.parent === player.turret && mesh !== cheek)
      ok(armor)
      const points = armor.geometry.getAttribute('position')
      const point = new Vector3()
      for (let index = 0; index < points.count; index++) {
        point.fromBufferAttribute(points, index).applyMatrix4(armor.matrixWorld)
        ok(facing.dot(point) < decalDepth)
      }
      equal(fender.visible, false)
      equal(portrait.visible, false)

      player.repaint(defaultLoadout.paint)
      deepEqual(mapped(), [])
      equal(badge.visible, false)
      for (const paint of Object.keys(paints) as (keyof typeof paints)[]) enemy.repaint(paint)
    } finally {
      player.dispose()
      enemy.dispose()
    }
  }
})

test('standard variants stay within one family and each skin has one selection entry', () => {
  deepEqual(paintFamilies.standard.choices, Object.keys(paints))
  deepEqual(paintFamilies.anime.choices, ['maid', 'jirai', 'pitCrew'])
  deepEqual(Object.values(paintFamilies).flatMap(({ choices }) => [...choices]).sort(), Object.keys(playerPaints).sort())
})

test('a retry retains the selected skin with the rest of the loadout', () => {
  const loadout = { ...defaultLoadout, vehicle: 'heavy', paint: 'jirai' } as const
  const game = createGame(loadout)
  game.player.hp = 0
  game.outcome = 'lost'
  retry(game)
  deepEqual(game.loadout, loadout)
  ok(game.player.hp > 0)
})

test('the paint inspection orbit crosses behind the tank by the short route', () => {
  const garage = createGarageCamera()
  garage.focus('vehicle', defaultLoadout, false)
  garage.focus('paint', defaultLoadout, true)
  for (let step = 0; step < 8; step++) {
    garage.update(0.06, false)
    ok(garage.camera.position.z < 0)
  }
  ok(garage.camera.position.x < 0)
})

test('paint inspection frames every chassis in wide and portrait windows', () => {
  const texture = new Texture()
  const point = new Vector3()
  for (const vehicle of Object.keys(vehicles) as VehicleId[]) {
    const tank = makeTank(vehicle, true, () => texture)
    try {
      for (const paint of ['jirai', 'maid'] as const) {
        const loadout = { ...defaultLoadout, vehicle, paint }
        tank.parts?.update(loadout)
        tank.repaint(loadout.paint)
        for (const [width, height] of [[820, 630], [375, 760], [1200, 580]]) {
          const garage = createGarageCamera()
          garage.focus('paint', loadout, false)
          tank.turret.rotation.y = garage.turretOffset
          tank.root.updateMatrixWorld(true)
          const { camera } = garage
          const horizontalFit = 2 * Math.atan(Math.tan(MathUtils.degToRad(17)) * height / width)
          camera.fov = Math.max(36, MathUtils.radToDeg(horizontalFit))
          camera.setViewOffset(width, height, 0, height * (width <= 700 ? 0.15 : 0.13), width, height)
          tank.root.traverseVisible((mesh) => {
            if (!(mesh instanceof Mesh)) return
            const positions = mesh.geometry.getAttribute('position')
            for (let index = 0; index < positions.count; index++) {
              point.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld).project(camera)
              ok(Math.abs(point.x) < 0.98 && Math.abs(point.y) < 0.98, vehicle + ' / ' + paint + ' at ' + width + 'px')
            }
          })
        }
      }
    } finally {
      tank.dispose()
    }
  }
})
