import * as THREE from 'three'
import type { StageWall } from './config.ts'

type Vector = [number, number, number]

function bevelGeometry() {
  const center = 0.445
  const outer = 0.5
  const positions: number[] = []
  const signs = [-1, 1] as const
  const axes = [0, 1, 2] as const
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const origin = new THREE.Vector3()
  function face(points: Vector[]) {
    origin.fromArray(points[0])
    a.fromArray(points[1]).sub(origin)
    b.fromArray(points[2]).sub(origin)
    if (a.cross(b).dot(origin) < 0) points.reverse()
    for (let i = 1; i < points.length - 1; i++) positions.push(...points[0], ...points[i], ...points[i + 1])
  }

  // Six flat faces, twelve chamfered edges and eight corner facets.
  for (const axis of axes) {
    for (const direction of signs) {
      const points = [[-center, -center], [center, -center], [center, center], [-center, center]]
      const u = (axis + 1) % 3
      const v = (axis + 2) % 3
      face(points.map(([x, y]) => {
        const point: Vector = [0, 0, 0]
        point[axis] = direction * outer
        point[u] = x
        point[v] = y
        return point
      }))
    }
    for (const alongA of signs) for (const alongB of signs) {
      const u = (axis + 1) % 3
      const v = (axis + 2) % 3
      const points: Vector[] = [[-center, outer, center], [center, outer, center],
        [center, center, outer], [-center, center, outer]].map(([length, sideA, sideB]) => {
        const point: Vector = [0, 0, 0]
        point[axis] = length
        point[u] = alongA * sideA
        point[v] = alongB * sideB
        return point
      })
      face(points)
    }
  }
  for (const x of signs) for (const y of signs) for (const z of signs) {
    face([[x * outer, y * center, z * center], [x * center, y * outer, z * center], [x * center, y * center, z * outer]])
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

function concreteSectionGeometry() {
  // Horizontal cross-sections give the barrier a wide toe and a lipped cap.
  const section = [
    [0, 0.5], [0.12, 0.5], [0.29, 0.39], [0.88, 0.39], [0.91, 0.46], [0.98, 0.46], [1, 0.42],
  ] as const
  const positions: number[] = []
  function quad(a: Vector, b: Vector, c: Vector, d: Vector) {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d)
  }
  for (let i = 1; i < section.length; i++) {
    const [bottom, toe] = section[i - 1]
    const [top, cap] = section[i]
    const y0 = bottom - 0.5
    const y1 = top - 0.5
    quad([-0.5, y0, toe], [0.5, y0, toe], [0.5, y1, cap], [-0.5, y1, cap])
    quad([0.5, y0, -toe], [-0.5, y0, -toe], [-0.5, y1, -cap], [0.5, y1, -cap])
    quad([0.5, y0, toe], [0.5, y0, -toe], [0.5, y1, -cap], [0.5, y1, cap])
    quad([-0.5, y0, -toe], [-0.5, y0, toe], [-0.5, y1, cap], [-0.5, y1, -cap])
  }
  const toe = section[0][1]
  const cap = section[section.length - 1][1]
  quad([-0.5, -0.5, -toe], [0.5, -0.5, -toe], [0.5, -0.5, toe], [-0.5, -0.5, toe])
  quad([-0.5, 0.5, cap], [0.5, 0.5, cap], [0.5, 0.5, -cap], [-0.5, 0.5, -cap])

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

function bagGeometry() {
  // Uneven, flattened ends and a domed center read as a filled sack at a grazing angle.
  const rings = [
    [-0.5, 0.58, -0.045], [-0.42, 0.94, -0.03], [-0.14, 1, 0],
    [0.25, 0.98, 0.026], [0.42, 0.86, 0.013], [0.5, 0.51, 0],
  ] as const
  const section = [
    [-0.35, -0.50], [-0.49, -0.28], [-0.49, 0.24], [-0.34, 0.50],
    [0.32, 0.50], [0.48, 0.23], [0.49, -0.25], [0.35, -0.50],
  ] as const
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  for (const [ring, [x, fullness, offset]] of rings.entries()) {
    for (const [side, [z, y]] of section.entries()) {
      positions.push(x, y * fullness, Math.max(-0.5, Math.min(0.5, (z + offset) * fullness)))
      const seam = side === 1 || side === 6 || ring === 1 || ring === 4 ? 0.86 : 1
      const tint = (0.83 + (y + 0.47) * 0.17) * seam
      colors.push(tint, tint, tint)
      if (ring === 0) continue
      const prev = (ring - 1) * section.length + side
      const next = (ring - 1) * section.length + (side + 1) % section.length
      indices.push(prev, next, next + section.length, prev, next + section.length, prev + section.length)
    }
  }
  const last = (rings.length - 1) * section.length
  for (let side = 1; side < section.length - 1; side++) {
    indices.push(0, side + 1, side, last, last + side, last + side + 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function stripeGeometry() {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, -0.5, 0, 0.07, -0.5, 0, 0.5, 0.5, 0, -0.07, 0.5, 0,
  ], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  geometry.computeVertexNormals()
  return geometry
}

const shapes = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  bevel: bevelGeometry,
  concrete: concreteSectionGeometry,
  bag: bagGeometry,
  bolt: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6).rotateX(Math.PI / 2),
  stripe: stripeGeometry,
}

const surfaces = {
  painted: { roughness: 0.58, metalness: 0.28 },
  brace: { roughness: 0.81, metalness: 0.12 },
  rubble: { roughness: 0.94 },
  cloth: { roughness: 1, vertexColors: true },
  enamel: { roughness: 0.71, emissive: 0x235d52, emissiveIntensity: 0.24, side: THREE.DoubleSide },
} satisfies Record<string, THREE.MeshStandardMaterialParameters>

type Part = {
  position: Vector
  size: Vector
  rotation: number
  tint: number
}
type ShapeId = keyof typeof shapes
type SurfaceId = keyof typeof surfaces
type Batch = {
  shape: ShapeId
  surface: SurfaceId
  shadow: boolean
  parts: Part[]
}

type AddPart = (shape: ShapeId, surface: SurfaceId, size: Vector, at: Vector, tint: number, shadow?: boolean) => void
type WallBuilder = (add: AddPart, span: number, height: number, depth: number) => void

const steel: WallBuilder = (add, span, height, depth) => {
  const bays = Math.max(1, Math.round(span / 1.8))
  const bayWidth = span / bays
  const rail = Math.min(0.10, height * 0.065)
  const bolt = Math.min(0.061, bayWidth * 0.09, height * 0.08)
  const lip = Math.min(0.037, height * 0.044)
  const shades = [0x4a767f, 0x4d7b83, 0x446e78, 0x527b82]

  add('box', 'brace', [span, height - rail, depth * 0.82], [0, height / 2, 0], 0x2b4243)
  for (const y of [rail / 2, height - rail / 2]) {
    add('bevel', 'painted', [span, rail, depth], [0, y, 0], 0x385352)
  }

  for (let i = 0; i < bays; i++) {
    const x = -span / 2 + (i + 0.5) * bayWidth
    const width = bayWidth * 0.965
    for (const side of [-1, 1]) {
      add('bevel', 'painted', [width, height - rail * 2, depth * 0.12],
        [x, height / 2, side * depth * 0.432], shades[i % shades.length])
      // The enamel occupies the edge of each bay, leaving the steel face clear at cannon height.
      add('box', 'enamel', [width * 0.94, lip, depth * 0.019],
        [x, height - rail * 1.6, side * depth * 0.4905], 0x9bd6d0, false)
      for (const dx of [-width * 0.36, width * 0.36]) {
        for (const y of [rail * 1.7, height - rail * 2.28]) {
          add('bolt', 'brace', [bolt, bolt, depth * 0.028], [x + dx, y, side * depth * 0.486], 0xadc0b1, false)
        }
      }
    }
    const stile = Math.min(bayWidth * 0.14, 0.165)
    for (const ribX of i === 0 ? [-span / 2 + stile / 2, span / 2 - stile / 2] : [x - bayWidth / 2]) {
      add('bevel', 'brace', [stile, height, depth], [ribX, height / 2, 0], 0x304949)
      add('bevel', 'painted', [stile * 1.52, rail * 1.72, depth],
        [Math.max(-span / 2 + stile * 0.76, Math.min(span / 2 - stile * 0.76, ribX)), rail * 0.86, 0], 0x516460)
    }
  }
}

const concrete: WallBuilder = (add, span, height, depth) => {
  const modules = Math.max(1, Math.round(span / 2.65))
  const width = span / modules
  const tint = [0xb6aa95, 0xad9f88, 0xb9ab92, 0xa69884]
  add('box', 'rubble', [span, height * 0.965, depth * 0.71], [0, height * 0.4825, 0], 0x6e6555)
  for (let i = 0; i < modules; i++) {
    const x = -span / 2 + (i + 0.5) * width
    add('concrete', 'rubble', [width * 0.977, height, depth], [x, height / 2, 0], tint[i % tint.length])
    for (const side of [-1, 1]) {
      const plateZ = side * depth * 0.384
      const plate = Math.min(0.26, width * 0.19)
      const pin = Math.min(0.05, plate * 0.32, height * 0.09)
      add('bevel', 'brace', [plate, height * 0.065, depth * 0.046], [x, height * 0.76, plateZ], 0x66695d, false)
      add('box', 'rubble', [width * 0.92, Math.min(0.085, height * 0.063), depth * 0.018],
        [x, height * 0.4, side * depth * 0.393], 0xc1ae81, false)
      for (const dx of [-plate * 0.31, plate * 0.31]) {
        add('bolt', 'brace', [pin, pin, depth * 0.03], [x + dx, height * 0.76, side * depth * 0.4], 0xbdb3a0, false)
      }
    }
  }
}

const shutter: WallBuilder = (add, span, height, depth) => {
  const stile = Math.min(0.19, span * 0.145)
  const opening = span - stile * 2
  const toe = height * 0.20
  const crown = height * 0.12
  const strips = Math.max(2, Math.round((height - toe - crown) / 0.18))
  const step = (height - toe - crown) / strips
  add('box', 'brace', [span, height, depth * 0.65], [0, height * 0.5, 0], 0x443831)

  for (const x of [-span / 2 + stile / 2, span / 2 - stile / 2]) {
    add('bevel', 'painted', [stile, height, depth], [x, height / 2, 0], 0x645446)
  }
  add('bevel', 'painted', [opening, crown, depth * 0.98], [0, height - crown / 2, 0], 0x645446)
  add('bevel', 'painted', [opening, toe, depth * 0.99], [0, toe / 2, 0], 0xb68c50)

  for (const side of [-1, 1]) {
    for (let i = 0; i < strips; i++) {
      const y = toe + (i + 0.5) * step
      add('bevel', 'painted', [opening * 0.99, step * 0.87, depth * 0.14],
        [0, y, side * depth * 0.429], i % 3 === 0 ? 0x9f7651 : 0xab875c)
    }
    const bands = Math.max(2, Math.round(opening / 0.8))
    const unit = opening / bands
    for (let i = 0; i < bands; i++) {
      add('stripe', 'enamel', [unit * 0.91, toe * 0.67, 1],
        [(i - (bands - 1) / 2) * unit, toe * 0.54, side * depth * 0.499], 0x524536, false)
    }
    add('bevel', 'painted', [Math.min(1.0, opening * 0.8), crown * 0.43, depth * 0.034],
      [0, height - crown / 2, side * depth * 0.483], 0xcaa66d, false)
  }
}

const sandbags: WallBuilder = (add, span, height, depth) => {
  const rows = Math.max(1, Math.round(height / 0.35))
  const columns = Math.max(1, Math.round(span / 0.96))
  const rise = height / rows
  const length = span / columns
  const tint = [0x9c7858, 0xad8864, 0x9b7554, 0xa4805d, 0xb1916d, 0x927358]
  add('box', 'brace', [span * 0.98, height * 0.92, depth * 0.32], [0, height * 0.46, 0], 0x605140)
  for (let row = 0; row < rows; row++) {
    const stagger = (row % 2) * 0.48
    for (let column = 0; column <= columns; column++) {
      const left = Math.max(0, (column - stagger) * length)
      const right = Math.min(span, (column + 1 - stagger) * length)
      if (right <= left) continue
      const centered = (left + right) / 2 - span / 2
      const top = row === rows - 1
      const sackDepth = depth * (top ? 0.86 : 0.955)
      add('bag', 'cloth', [(right - left) * 0.996, rise, sackDepth],
        [centered, (row + 0.50) * rise, depth * (top ? 0.023 : 0.016) * Math.sin(row + column * 2.4)],
        tint[(column * 5 + row * 3 + Math.floor(column / 5)) % tint.length])
    }
  }
}

export function makeTerrainWalls(parent: THREE.Object3D, walls: readonly StageWall[]) {
  const batches = new Map<string, Batch>()
  for (const wall of walls) {
    const alongZ = wall.depth > wall.width
    const span = alongZ ? wall.depth : wall.width
    const depth = alongZ ? wall.width : wall.depth
    const rotation = alongZ ? Math.PI / 2 : 0
    const add: AddPart = (shape, surface, size, [u, y, v], tint, shadow = true) => {
      const name = `${shape}:${surface}:${shadow}`
      let batch = batches.get(name)
      if (!batch) {
        batch = { shape, surface, shadow, parts: [] }
        batches.set(name, batch)
      }
      batch.parts.push({ position: [wall.x + (alongZ ? v : u), y, wall.z + (alongZ ? -u : v)], rotation, size, tint })
    }
    const build = wall.material === 'reflective' ? steel
      : wall.form === 'shutter' ? shutter : wall.form === 'barrier' ? concrete : sandbags
    build(add, span, wall.height, depth)
  }

  const geometries = new Map<ShapeId, THREE.BufferGeometry>()
  const materials = new Map<SurfaceId, THREE.MeshStandardMaterial>()
  const group = new THREE.Group()
  group.name = 'terrain-walls'
  const pose = new THREE.Object3D()
  const color = new THREE.Color()
  for (const [name, { shape, surface, parts, shadow }] of batches) {
    const geometry = geometries.get(shape) ?? shapes[shape]()
    const material = materials.get(surface) ?? new THREE.MeshStandardMaterial(surfaces[surface])
    geometries.set(shape, geometry)
    materials.set(surface, material)
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length)
    mesh.name = name
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    for (const [index, part] of parts.entries()) {
      pose.position.set(...part.position)
      pose.rotation.y = part.rotation
      pose.scale.set(...part.size)
      pose.updateMatrix()
      mesh.setMatrixAt(index, pose.matrix)
      mesh.setColorAt(index, color.setHex(part.tint))
    }
    mesh.computeBoundingSphere()
    group.add(mesh)
  }
  parent.add(group)
  return group
}
