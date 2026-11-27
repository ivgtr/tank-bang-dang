import * as THREE from 'three'
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js'
import { box, matte } from './meshes.ts'
import { vehicleLayout } from './vehicles.ts'
import type { PaintDefinition, VehicleId } from './vehicles.ts'

export function skinAssetUrl(filename: string) {
  return import.meta.env.BASE_URL + 'skins/' + filename
}

export function createSkinTextures(onReady: () => void) {
  const cache = new Map<string, THREE.Texture>()
  const loader = new THREE.TextureLoader()
  return (filename: string, repeat = false) => {
    const key = repeat ? `repeat:${filename}` : filename
    let texture = cache.get(key)
    if (!texture) {
      texture = loader.load(skinAssetUrl(filename), onReady)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 4
      if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping
      cache.set(key, texture)
    }
    return texture
  }
}

export type SkinTextures = ReturnType<typeof createSkinTextures>

type PaintSurface = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>

const roofPlacement = {
  light: { x: 0.105, z: 0.105, width: 0.37 },
  medium: { x: -0.175, z: 0.135, width: 0.61 },
  heavy: { x: 0, z: 0.295, width: 0.57 },
} satisfies Record<VehicleId, { x: number; z: number; width: number }>

// Project each armor face without stretching the swatch across thin bevels or turret sides.
function projectPaintUVs(mesh: PaintSurface) {
  if (mesh.geometry.index) {
    const original = mesh.geometry
    mesh.geometry = original.toNonIndexed()
    original.dispose()
  }
  mesh.updateMatrix()
  const position = mesh.geometry.getAttribute('position')
  const uv: number[] = []
  const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const edge = new THREE.Vector3()
  const normal = new THREE.Vector3()
  for (let index = 0; index < position.count; index += 3) {
    points.forEach((point, vertex) => point.fromBufferAttribute(position, index + vertex).applyMatrix4(mesh.matrix))
    normal.subVectors(points[1], points[0]).cross(edge.subVectors(points[2], points[0]))
    const x = Math.abs(normal.x)
    const y = Math.abs(normal.y)
    const z = Math.abs(normal.z)
    for (const point of points) {
      if (y >= x && y >= z) uv.push(point.x * 0.45 + 0.26, point.z * 0.45 + 0.29)
      else if (x >= z) uv.push(point.z * 0.45 + 0.29, point.y * 0.45)
      else uv.push(point.x * 0.45 + 0.26, point.y * 0.45)
    }
  }
  mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
}

type SkinDecal = NonNullable<PaintDefinition['decal']>

function projectDecal(surface: PaintSurface, position: THREE.Vector3, orientation: THREE.Euler,
  size: THREE.Vector3, material: THREE.MeshStandardMaterial) {
  // Work in the surface parent's coordinates so a skin can be fitted even after driving.
  surface.updateMatrix()
  const localSurface = new THREE.Mesh(surface.geometry, surface.material)
  localSurface.matrixWorld.copy(surface.matrix)
  const decal = new THREE.Mesh(new DecalGeometry(localSurface, position, orientation, size), material)
  decal.receiveShadow = true
  return decal
}

const topFacing = new THREE.Euler(-Math.PI / 2, 0, Math.PI)

function roofDecal(id: VehicleId, surface: PaintSurface, material: THREE.MeshStandardMaterial) {
  const { turretBase, turretHeight } = vehicleLayout(id)
  const { x, z, width } = roofPlacement[id]
  return projectDecal(surface, new THREE.Vector3(x, turretBase + turretHeight, z),
    topFacing, new THREE.Vector3(width, width, 0.055), material)
}

const cheekPlacement = {
  light: { side: 0.76, elevation: 0.72, rear: 0.50, width: 0.49 },
  medium: { side: 0.67, elevation: 0.63, rear: 0.56, width: 0.62 },
  heavy: { side: 0.60, elevation: 0.63, rear: 0.58, width: 0.75 },
} satisfies Record<VehicleId, { side: number; elevation: number; rear: number; width: number }>

function cheekBadge(id: VehicleId, surface: PaintSurface, ink: THREE.MeshStandardMaterial,
  enamel: THREE.MeshStandardMaterial) {
  const { turretBase, turretHeight, turretHalfWidth, turretHalfDepth } = vehicleLayout(id)
  const outward = new THREE.Vector3(-0.65, 0.24, -0.72).normalize()
  const { side, elevation, rear, width } = cheekPlacement[id]
  const center = new THREE.Vector3(-turretHalfWidth * side, turretBase + turretHeight * elevation, -turretHalfDepth * rear)

  // Fit the plate just outside the armor silhouette so its faces cannot slice through the artwork.
  surface.updateMatrix()
  const vertices = surface.geometry.getAttribute('position')
  const point = new THREE.Vector3()
  let edge = -Infinity
  for (let index = 0; index < vertices.count; index++) {
    point.fromBufferAttribute(vertices, index).applyMatrix4(surface.matrix)
    edge = Math.max(edge, outward.dot(point))
  }
  center.addScaledVector(outward, edge - outward.dot(center) + 0.005)

  const mount = new THREE.Group()
  mount.position.copy(center)
  mount.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(
    center, center.clone().sub(outward), new THREE.Vector3(0, 1, 0),
  ))

  const height = width * 0.75
  const x = width * 0.52
  const y = height * 0.53
  const corner = height * 0.25
  const corners = [
    [-x + corner, -y], [x - corner, -y], [x, -y + corner], [x, y - corner],
    [x - corner, y], [-x + corner, y], [-x, y - corner], [-x, -y + corner],
  ]
  const frameDepth = 0.042
  const positions = [0, frameDepth].flatMap((z) => corners.flatMap(([u, v]) => [u, v, z]))
  const indices: number[] = []
  const count = corners.length
  for (let index = 1; index < count - 1; index++) {
    indices.push(0, index + 1, index, count, count + index, count + index + 1)
  }
  for (let index = 0; index < count; index++) {
    const next = (index + 1) % count
    indices.push(index, next, next + count, index, next + count, index + count)
  }
  const frameGeometry = new THREE.BufferGeometry()
  frameGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  frameGeometry.setIndex(indices)
  frameGeometry.computeVertexNormals()
  const frame = new THREE.Mesh(frameGeometry, enamel)
  frame.position.z = -0.017
  frame.castShadow = frame.receiveShadow = true
  const portrait = new THREE.Mesh(new THREE.PlaneGeometry(width, height), ink)
  portrait.position.z = frame.position.z + frameDepth + 0.0015
  portrait.receiveShadow = true
  mount.add(frame, portrait)
  return mount
}

function mountFender(assembly: THREE.Group, id: VehicleId, side: -1 | 1, aspect: number,
  ink: THREE.MeshStandardMaterial, panel: THREE.MeshStandardMaterial, trim: THREE.MeshStandardMaterial) {
  const { trackX, trackWidth, trackHeight, length } = vehicleLayout(id)
  const width = trackWidth * 1.26
  const depth = length * 0.76
  const x = side * trackX
  const y = trackHeight + 0.095
  const z = length * 0.035
  box(assembly, [width, 0.084, depth], [x, y, z], trim)
  const trimWidth = 0.012
  const artWidthLimit = width * 0.94 - trimWidth * 2
  const artDepthLimit = depth * 0.96 - trimWidth * 2
  const artDepth = Math.min(artDepthLimit, artWidthLimit / aspect)
  const artWidth = artDepth * aspect
  const printZ = z + (artDepthLimit - artDepth) / 2
  // The pale insert follows the print; the surrounding fender remains painted steel.
  box(assembly, [artWidth + trimWidth * 2, 0.028, artDepth + trimWidth * 2], [x, y + 0.052, printZ], panel)
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(artWidth, artDepth), ink)
  decal.position.set(x, y + 0.0675, printZ)
  decal.rotation.copy(topFacing)
  decal.receiveShadow = true
  assembly.add(decal)
}

export function makePlayerSkin(id: VehicleId, hull: THREE.Group, turret: THREE.Group,
  surfaces: readonly [hull: PaintSurface, turret: PaintSurface], textures: SkinTextures) {
  const originals = surfaces.map((surface) => surface.material)
  for (const surface of surfaces) projectPaintUVs(surface)
  const armor = matte(0xffffff)
  armor.emissive.setHex(0xffbe79)

  const ink = new THREE.MeshStandardMaterial({
    roughness: 0.89, alphaTest: 0.51, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    emissive: 0xffbe79, emissiveIntensity: 0,
  })
  const panel = matte(0xbdc9c9)
  const panelTrim = matte(0x28415a)
  const enamel = matte(0x392535)
  const placements = new Map<SkinDecal['placement'], THREE.Object3D>()
  const fenderInks: THREE.MeshStandardMaterial[] = []
  let applied: PaintDefinition | null = null

  function attachment(decal: SkinDecal) {
    const { placement } = decal
    const previous = placements.get(placement)
    if (previous) return previous
    if (placement === 'fenders') {
      const assembly = new THREE.Group()
      for (const [side, asset] of [[-1, decal.left], [1, decal.right]] as const) {
        const material = ink.clone()
        material.map = textures(asset)
        fenderInks.push(material)
        mountFender(assembly, id, side, decal.aspect, material, panel, panelTrim)
      }
      hull.add(assembly)
      placements.set(placement, assembly)
      return assembly
    }

    const paint = placement === 'cheek' ? cheekBadge(id, surfaces[1], ink, enamel) : roofDecal(id, surfaces[1], ink)
    turret.add(paint)
    placements.set(placement, paint)
    return paint
  }

  function set(paint: PaintDefinition) {
    if (applied === paint) return
    applied = paint
    const map = paint.pattern ? textures(paint.pattern, true) : null
    if (armor.map !== map) {
      armor.map = map
      armor.needsUpdate = true
    }
    surfaces.forEach((surface, index) => { surface.material = map ? armor : originals[index] })
    for (const item of placements.values()) item.visible = false
    const decal = paint.decal
    if (!decal) return
    if (decal.placement !== 'fenders') {
      const texture = textures(decal.asset)
      if (ink.map !== texture) {
        ink.map = texture
        ink.needsUpdate = true
      }
    }
    attachment(decal).visible = true
  }

  return {
    set,
    showImpact(flash: number, wreck: number) {
      const visibility = 1 - wreck * 0.64
      armor.color.setHex(0xffffff).multiplyScalar(visibility)
      ink.color.copy(armor.color)
      panel.color.setHex(0xbdc9c9).multiplyScalar(visibility)
      panelTrim.color.setHex(0x28415a).multiplyScalar(visibility)
      enamel.color.setHex(0x392535).multiplyScalar(visibility)
      armor.emissiveIntensity = ink.emissiveIntensity = flash * 0.85
      for (const material of fenderInks) {
        material.color.copy(ink.color)
        material.emissiveIntensity = ink.emissiveIntensity
      }
    },
    disposeMaterials() {
      armor.dispose()
      ink.dispose()
      panel.dispose()
      panelTrim.dispose()
      enamel.dispose()
      for (const material of fenderInks) material.dispose()
    },
  }
}
