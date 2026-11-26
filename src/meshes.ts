import * as THREE from 'three'

export function box(parent: THREE.Object3D, size: [number, number, number], at: [number, number, number], material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.position.set(...at)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

export function cylinder(parent: THREE.Object3D, top: number, bottom: number, height: number,
  sides: number, at: [number, number, number], material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, sides), material)
  mesh.position.set(...at)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

export function matte(tint: number) {
  return new THREE.MeshStandardMaterial({ color: tint, roughness: 0.88, flatShading: true })
}
