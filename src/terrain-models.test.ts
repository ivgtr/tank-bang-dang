import { equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, InstancedMesh } from 'three'
import type { StageWall } from './config.ts'
import { makeTerrainWalls } from './terrain-models.ts'

const walls: readonly Pick<StageWall, 'material' | 'form'>[] = [
  { material: 'reflective' },
  { material: 'breakable' },
  { material: 'breakable', form: 'barrier' },
  { material: 'breakable', form: 'shutter' },
] as const

test('wall models stay inside their collision dimensions in both orientations', () => {
  const tolerance = 0.0001
  for (const wall of walls) {
    for (const [width, depth, height] of [[7.6, 1.2, 2.8], [0.72, 10, 2.5], [0.9, 1.3, 0.055]]) {
      const x = -2.3
      const z = 7.1
      const group = makeTerrainWalls(new Group(), [{ ...wall, x, z, width, depth, height }])
      const { min, max } = new Box3().setFromObject(group)
      ok(min.x >= x - width / 2 - tolerance && max.x <= x + width / 2 + tolerance, wall.form ?? wall.material)
      ok(min.z >= z - depth / 2 - tolerance && max.z <= z + depth / 2 + tolerance, wall.form ?? wall.material)
      ok(Math.abs(min.y) < tolerance && Math.abs(max.y - height) < tolerance, wall.form ?? wall.material)
    }
  }
})

test('more walls of the same kinds add instances to the existing batches', () => {
  const sample: StageWall[] = walls.map((wall, index) => ({
    ...wall, x: index * 2, z: 0, width: 6, depth: 1, height: 2.3,
  }))
  const once = makeTerrainWalls(new Group(), sample)
  const repeated = makeTerrainWalls(new Group(), [...sample, ...sample.map((wall) => ({ ...wall, z: 8 }))])
  equal(repeated.children.length, once.children.length)
  for (const [index, mesh] of repeated.children.entries()) {
    const original = once.children[index]
    ok(mesh instanceof InstancedMesh && original instanceof InstancedMesh)
    equal(mesh.count, original.count * 2)
  }
})
