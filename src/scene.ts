import * as THREE from 'three'
import { config, patrolRoles } from './config.ts'
import { makeFieldEquipment } from './equipment-view.ts'
import { createGarageCamera } from './garage-camera.ts'
import type { GarageStation } from './garage-camera.ts'
import { createGarageOutline } from './garage-outline.ts'
import { box, cylinder, matte } from './meshes.ts'
import { createSortieCamera } from './sortie-camera.ts'
import { makeTerrainWalls } from './terrain-models.ts'
import type { MissionDefinition, StageDefinition } from './config.ts'
import type { EnemyId, GameState, Hit, Point3, ShotPath, TankId, TankState } from './game.ts'
import { makeTank } from './vehicle-models.ts'
import { createSkinTextures } from './tank-skins.ts'
import { defaultLoadout } from './vehicles.ts'
import type { Loadout } from './vehicles.ts'

interface ShellView {
  mesh: THREE.Mesh
  trail: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>
  position: THREE.BufferAttribute
  fade: number
}

const color = {
  background: 0x89948e,
  floor: 0x9b8969,
  edge: 0x665640,
  foundation: 0x3b352b,
  paint: 0xd2bb8b,
}

function makeFloorTexture(stage: StageDefinition, width: number, depth: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 1600
  canvas.height = 1200
  const context = canvas.getContext('2d')!
  let seed = 183
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x1_0000_0000
  }

  context.scale(canvas.width / width, canvas.height / depth)
  context.fillStyle = stage.floorAreas?.length ? '#a5967b' : '#fff'
  context.fillRect(0, 0, width, depth)

  for (const area of stage.floorAreas ?? []) {
    const x = area.x + width / 2 - area.width / 2
    const z = area.z + depth / 2 - area.depth / 2
    const service = area.material === 'service'
    context.fillStyle = service ? '#71786e' : '#a4a193'
    context.fillRect(x, z, area.width, area.depth)
    context.strokeStyle = service ? '#9b9a81' : '#77786c'
    context.lineWidth = service ? 0.09 : 0.045
    context.strokeRect(x + 0.08, z + 0.08, area.width - 0.16, area.depth - 0.16)
    if (!service) {
      context.beginPath()
      for (let seam = 3.8; seam < area.width - 0.2; seam += 3.8) {
        context.moveTo(x + seam, z + 0.09)
        context.lineTo(x + seam, z + area.depth - 0.09)
      }
      context.stroke()
    }
  }

  for (let index = 0; index < 65; index++) {
    const x = random() * width
    const y = random() * depth
    const radius = 0.7 + random() * 3
    const patch = context.createRadialGradient(x, y, 0, x, y, radius)
    patch.addColorStop(0, 'rgba(65, 40, 16, 0.11)')
    patch.addColorStop(1, 'rgba(65, 40, 16, 0)')
    context.fillStyle = patch
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  for (let index = 0; index < 36000; index++) {
    const x = random() * width
    const y = random() * depth
    const size = 0.014 + random() * 0.046
    context.fillStyle = index % 3 ? 'rgba(55, 37, 19, 0.19)' : 'rgba(255, 255, 255, 0.40)'
    context.fillRect(x, y, size, size)
  }

  context.strokeStyle = 'rgba(77, 59, 35, 0.16)'
  context.lineWidth = 0.025
  context.beginPath()
  for (let x = 0; x < width; x += 1) {
    context.moveTo(x, 0)
    context.lineTo(x, depth)
  }
  for (let y = 0; y < depth; y += 1) {
    context.moveTo(0, y)
    context.lineTo(width, y)
  }
  if (!stage.floorAreas?.length) context.stroke()
  context.strokeStyle = 'rgba(117, 95, 58, 0.55)'
  context.lineWidth = 0.05
  context.strokeRect(0.78, 0.78, width - 1.56, depth - 1.56)
  context.setLineDash([0.22, 0.3])
  context.strokeRect(1.02, 1.02, width - 2.04, depth - 2.04)

  for (const marking of Object.values(stage.markings)) {
    context.strokeStyle = marking.color
    context.globalAlpha = 0.80
    context.lineWidth = 0.17
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.setLineDash([0.56, 0.4])
    context.beginPath()
    for (const [index, [x, z]] of marking.points.entries()) {
      const u = x + width / 2
      const v = z + depth / 2
      if (index === 0) context.moveTo(u, v)
      else context.lineTo(u, v)
    }
    context.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function makeArena(scene: THREE.Group, stage: StageDefinition) {
  const { halfWidth, halfDepth } = stage
  const width = halfWidth * 2
  const depth = halfDepth * 2
  box(scene, [width + 0.7, 0.7, depth + 0.7], [0, -0.61, 0], matte(color.foundation))
  box(scene, [width + 0.3, 0.35, depth + 0.3], [0, -0.2, 0], matte(color.edge))

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshStandardMaterial({
    color: stage.floorAreas?.length ? 0xffffff : color.floor,
    map: makeFloorTexture(stage, width, depth),
    roughness: 1,
  }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  const paint = new THREE.MeshBasicMaterial({ color: color.paint })
  const marks = new THREE.Group()
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const cornerX = x * (halfWidth - 0.75)
      const cornerZ = z * (halfDepth - 0.75)
      for (const offset of [0, 0.22, 0.44]) {
        const stripe = box(marks, [0.11, 0.012, 0.7],
          [cornerX - x * (0.3 + offset), 0.02, cornerZ - z * 0.68], paint)
        stripe.rotation.y = Math.PI / 4
      }
    }
  }
  scene.add(marks)
}

function makeTerrain(stage: StageDefinition) {
  const terrain = new THREE.Group()
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), matte(0x666653))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = stage.surroundingHeight
  ground.receiveShadow = true
  terrain.add(ground)

  const ridge = matte(0x666f64)
  for (let index = 0; index < 16; index++) {
    const angle = index * Math.PI * 2 / 16
    const distance = Math.hypot(stage.halfWidth, stage.halfDepth) + 16 + index % 3 * 8
    const height = 5 + index % 4 * 1.4
    const peak = cylinder(terrain, 0.3, 9 + index % 4 * 2, height, 4,
      [Math.sin(angle) * distance, stage.surroundingHeight + height / 2, Math.cos(angle) * distance], ridge)
    peak.rotation.y = index * 0.9
    peak.castShadow = false
  }
  makeArena(terrain, stage)
  makeTerrainWalls(terrain, stage.walls)
  return terrain
}

function disposeTerrain(terrain: THREE.Group) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  terrain.removeFromParent()
  terrain.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    if (object instanceof THREE.InstancedMesh) object.dispose()
    geometries.add(object.geometry)
    materials.add(object.material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) {
    if (material instanceof THREE.MeshStandardMaterial) material.map?.dispose()
    material.dispose()
  }
}

function pathGeometry(capacity: number) {
  const geometry = new THREE.BufferGeometry()
  const position = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3)
  position.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  geometry.setDrawRange(0, 0)
  return { geometry, position }
}

function writePoint(position: THREE.BufferAttribute, index: number, point: Point3) {
  position.setXYZ(index, point.x, point.y, point.z)
}

type HullPose = Pick<TankState, 'x' | 'z' | 'heading'>

function positionTank(model: ReturnType<typeof makeTank>, state: TankState, pose: HullPose) {
  model.root.position.set(pose.x, 0, pose.z)
  model.hull.rotation.y = pose.heading
  model.turret.rotation.y = state.turretHeading
  model.gun.rotation.x = -state.gunPitch
  model.root.visible = state.hp > 0
}

export function createScene(viewport: HTMLElement, preview: HTMLElement, camera: THREE.PerspectiveCamera,
  sortieHost: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  viewport.append(renderer.domElement)
  renderer.domElement.setAttribute('aria-hidden', 'true')

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(color.background)
  scene.fog = new THREE.Fog(color.background, 33, 100)

  scene.add(new THREE.HemisphereLight(0xffefd4, 0x685544, 1.95))
  const sun = new THREE.DirectionalLight(0xffedd2, 2.45)
  sun.position.set(-13, 27, -6)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.normalBias = 0.025
  scene.add(sun)

  let activeStage: StageDefinition | undefined
  let terrain: THREE.Group | undefined
  const garage = new THREE.Scene()
  const previewCamera = createGarageCamera()
  const garageCamera = previewCamera.camera
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let previewMode: 'title' | GarageStation = 'title'
  const outline = createGarageOutline()
  garage.add(outline.root)
  const titleSky = new THREE.Color(color.background)
  const titleFog = new THREE.Fog(titleSky, 24, 76)
  const workshopSky = new THREE.Color(0x22302c)
  garage.add(new THREE.HemisphereLight(0xedf3e6, 0x625946, 2.05))
  const studioLight = new THREE.DirectionalLight(0xffecd1, 2.5)
  studioLight.castShadow = true
  studioLight.shadow.mapSize.set(512, 512)
  studioLight.shadow.normalBias = 0.02
  Object.assign(studioLight.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, far: 24 })
  studioLight.shadow.camera.updateProjectionMatrix()
  garage.add(studioLight, studioLight.target)

  const workshop = new THREE.Group()
  garage.add(workshop)
  const floor = matte(0x444a40)
  const steel = matte(0x31463f)
  const girder = matte(0x5d6d61)
  const floorPaint = new THREE.MeshBasicMaterial({ color: 0x9a8d57 })
  box(workshop, [36, 0.25, 36], [0, -0.125, 0], floor).castShadow = false
  for (const z of [-9, 9]) {
    box(workshop, [23, 5.8, 0.28], [0, 2.9, z], steel).castShadow = false
    for (const x of [-9, -4.5, 4.5, 9]) box(workshop, [0.17, 5.8, 0.4], [x, 2.9, z], girder)
    box(workshop, [23, 0.21, 0.42], [0, 4.9, z], girder)
  }
  for (const x of [-2.25, 2.25]) {
    box(workshop, [0.071, 0.005, 12], [x, 0.007, 0], floorPaint).castShadow = false
  }
  for (const x of [-6, 6]) box(workshop, [1.85, 0.86, 0.86], [x, 0.43, 6.1], steel)

  const sortie = new THREE.Scene()
  sortie.add(new THREE.HemisphereLight(0xf6ecd3, 0x526559, 1.65))
  const surveyLight = new THREE.DirectionalLight(0xffe1b6, 2.5)
  surveyLight.castShadow = true
  surveyLight.shadow.mapSize.set(1024, 1024)
  surveyLight.shadow.normalBias = 0.025
  sortie.add(surveyLight, surveyLight.target)
  const surveyFloor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShadowMaterial({ opacity: 0.28 }))
  surveyFloor.rotation.x = -Math.PI / 2
  surveyFloor.position.y = -2.35
  surveyFloor.receiveShadow = true
  sortie.add(surveyFloor)
  const sortieStart = new THREE.Mesh(new THREE.RingGeometry(2.46, 2.58, 36),
    new THREE.MeshBasicMaterial({ color: 0xffb669 }))
  sortieStart.rotation.x = -Math.PI / 2
  sortie.add(sortieStart)
  const surveyCamera = createSortieCamera()
  let sortieMission: MissionDefinition | undefined
  let sortieTerrain: THREE.Group | undefined

  const skinTextures = createSkinTextures(() => {
    if (activeHost === preview) renderPreview()
    if (activeHost === sortieHost) renderSortie()
  })
  let vehicleId = defaultLoadout.vehicle
  let tank = makeTank(vehicleId, true, skinTextures)
  tank.repaint(defaultLoadout.paint)
  scene.add(tank.root)
  let activeHost = viewport
  const impactViews = new Map<TankId, { left: number; duration: number; destroyed: boolean; tiltX: number; tiltZ: number }>()
  const fieldEquipment = makeFieldEquipment(scene)
  let looseArmor: { mesh: THREE.Group; velocity: THREE.Vector3; left: number } | null = null
  const flareGeometry = new THREE.IcosahedronGeometry(0.22)
  function makeEnemyView(state: GameState['enemies'][number]) {
    const role = state.deployment.kind === 'patrol' ? state.deployment.role : undefined
    const definition = role ? patrolRoles[role] : config.enemy.types[state.kind]
    const { color } = definition.cue
    const enemy = makeTank(definition.vehicle)
    enemy.repaint(definition.paint)
    if (role) {
      const attachment = matte(0x343c3d)
      if (role === 'rush') {
        for (const x of [-0.65, 0.65]) box(enemy.turret, [0.23, 0.22, 1.22], [x, 1.03, 0.63], attachment)
      } else if (role === 'marksman') {
        box(enemy.turret, [0.19, 0.14, 1.30], [0.44, 1.1, 0.52], attachment)
        box(enemy.turret, [0.28, 0.13, 0.27], [0.44, 1.21, 0.92], matte(0x83dcf0))
      } else if (role === 'ricochet') {
        for (const x of [-0.74, 0.74]) box(enemy.turret, [0.3, 0.63, 0.84], [x, 1.12, 0.14], attachment)
      } else {
        box(enemy.hull, [1.46, 0.28, 0.45], [0, 0.95, -1.42], attachment)
        for (const x of [-0.42, 0, 0.42]) cylinder(enemy.hull, 0.15, 0.2, 0.22, 6, [x, 1.14, -1.42], matte(0xdb985b))
      }
    }
    const warningBuffer = pathGeometry(Math.max(1, ...Object.values(patrolRoles).map(({ reflections }) => reflections)) + 2)
    const warning = new THREE.Line(warningBuffer.geometry,
      new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false }))
    warning.visible = false
    warning.frustumCulled = false
    const flareMaterial = new THREE.MeshBasicMaterial({ color })
    const warningFlare = new THREE.Mesh(flareGeometry, flareMaterial)
    warningFlare.position.z = enemy.muzzleLength + 0.035
    warningFlare.visible = false
    enemy.gun.add(warningFlare)
    const reflectionPoint = new THREE.Mesh(flareGeometry, flareMaterial)
    const incoming = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 1, color, 0.35, 0.22)
    reflectionPoint.visible = incoming.visible = false
    enemy.root.visible = false
    scene.add(enemy.root, warning, reflectionPoint, incoming)
    return { enemy, warningBuffer, warning, warningFlare, flareMaterial, reflectionPoint, incoming }
  }
  const enemyViews = new Map<EnemyId, ReturnType<typeof makeEnemyView>>()
  const previousHulls = new Map<TankState, HullPose>()
  const incomingDirection = new THREE.Vector3()
  const shellGeometry = new THREE.SphereGeometry(config.shell.radius, 10, 8)
  const shellMaterial = new THREE.MeshBasicMaterial({ color: 0xffe99a })
  const shellViews = new Map<number, ShellView>()
  const guideBuffer = pathGeometry(Math.max(0, Math.floor(config.shell.maxReflections)) + 2)
  const guide = new THREE.Line(guideBuffer.geometry,
    new THREE.LineBasicMaterial({ color: 0x9aeae5, transparent: true, opacity: 0.34, depthWrite: false }))
  guide.visible = false
  guide.frustumCulled = false
  scene.add(guide)
  const sparkGeometry = new THREE.BoxGeometry(0.16, 0.16, 0.16)
  const sparkMaterial = new THREE.MeshBasicMaterial({ color: 0xffc47c })
  const dustMaterial = new THREE.MeshBasicMaterial({ color: 0xd7bc8a })
  const bounceMaterial = new THREE.MeshBasicMaterial({ color: 0x90ffff })
  const interceptionMaterial = new THREE.MeshBasicMaterial({ color: 0xe6f8ff })
  const selfHitMaterial = new THREE.MeshBasicMaterial({ color: 0xff805c })
  const bounceFlash = new THREE.IcosahedronGeometry(0.48)
  const sparks: { mesh: THREE.Mesh; velocity: THREE.Vector3; remaining: number }[] = []

  let flash = 0
  const flashMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34), shellMaterial)
  flashMesh.visible = false

  function selectModel(loadout: Loadout, parent: THREE.Scene) {
    if (vehicleId !== loadout.vehicle) {
      outline.select(null)
      flashMesh.removeFromParent()
      tank.dispose()
      vehicleId = loadout.vehicle
      tank = makeTank(vehicleId, true, skinTextures)
    }
    parent.add(tank.root)
    tank.repaint(loadout.paint)
    flashMesh.position.set(0, 0, tank.muzzleLength)
    tank.gun.add(flashMesh)
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = activeHost
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height, false)
    if (activeHost === sortieHost) {
      renderSortie(width, height)
      return
    }
    const aspect = width / height
    camera.aspect = aspect
    const narrow = Math.max(1, 0.95 / aspect)
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(config.camera.fov / 2)) * narrow))
    camera.updateProjectionMatrix()
    if (activeHost !== preview) return
    const title = previewMode === 'title'
    const narrowPreview = width <= 700
    const baseFov = title ? 40 : 36
    // Preserve horizontal room for the selected chassis on tall viewports.
    const fitWidth = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(17)) / aspect))
    garageCamera.fov = !title || narrowPreview ? Math.max(baseFov, fitWidth) : baseFov
    const offsetX = title && !narrowPreview ? -width * 0.19 : 0
    const offsetY = title ? (narrowPreview ? height * 0.13 : 0) : height * (narrowPreview ? 0.15 : 0.13)
    garageCamera.setViewOffset(width, height, offsetX, offsetY, width, height)
    outline.viewport.set(width, height)
    renderPreview()
  }

  function renderPreview() {
    if (previewMode !== 'title') studioLight.position.z = previewCamera.lightZ
    renderer.render(garage, garageCamera)
  }

  function renderSortie(width = sortieHost.clientWidth, height = sortieHost.clientHeight) {
    if (!sortieMission || !width || !height) return
    surveyCamera.frame(sortieMission, width / height)
    renderer.render(sortie, surveyCamera.camera)
  }

  function updatePreview(dt: number) {
    if (activeHost === sortieHost && surveyCamera.update(dt, reducedMotion.matches)) renderSortie()
    if (activeHost === preview && previewCamera.update(dt, reducedMotion.matches)) renderPreview()
  }

  function setHost(host: HTMLElement) {
    if (activeHost !== host) {
      activeHost = host
      host.prepend(renderer.domElement)
    }
    resize()
  }

  function placePreviewTank(loadout: Loadout, parent: THREE.Scene, spawn: MissionDefinition['playerSpawn'] | undefined,
    turretOffset: number) {
    selectModel(loadout, parent)
    tank.root.visible = true
    tank.root.position.set(spawn?.x ?? 0, 0, spawn?.z ?? 0)
    tank.root.rotation.set(0, 0, 0)
    tank.showImpact(0, 0)
    tank.hull.rotation.y = spawn?.heading ?? 0
    tank.turret.rotation.y = tank.hull.rotation.y - turretOffset
    tank.gun.rotation.x = 0
    tank.parts?.update(loadout)
    flashMesh.visible = false
  }

  function showSortie(loadout: Loadout, mission: MissionDefinition | undefined) {
    const changed = mission !== sortieMission
    if (changed) {
      if (sortieTerrain) disposeTerrain(sortieTerrain)
      sortieTerrain = undefined
      sortieMission = mission
      surveyCamera.reset()
      if (mission) {
        const { stage } = mission
        const { halfWidth, halfDepth } = stage
        const range = Math.hypot(halfWidth, halfDepth) + 5
        sortieTerrain = new THREE.Group()
        box(sortieTerrain, [halfWidth * 2 + 1.15, 1.2, halfDepth * 2 + 1.15],
          [0, -1.53, 0], matte(0x494130)).receiveShadow = true
        makeArena(sortieTerrain, stage)
        makeTerrainWalls(sortieTerrain, stage.walls)
        sortie.add(sortieTerrain)
        surveyFloor.scale.set(range * 18, range * 18, 1)
        surveyLight.position.set(-range * 0.62, range * 0.95, range * 0.18)
        Object.assign(surveyLight.shadow.camera, { left: -range, right: range, top: range, bottom: -range, far: range * 3 })
        surveyLight.shadow.camera.updateProjectionMatrix()
        sortieStart.position.set(mission.playerSpawn.x, 0.031, mission.playerSpawn.z)
      }
    }
    if (mission && (changed || activeHost !== sortieHost)) {
      outline.select(null)
      placePreviewTank(loadout, sortie, mission.playerSpawn, 0)
      setHost(sortieHost)
    }
    return changed
  }

  function focusSortie(close: boolean) {
    surveyCamera.focus(close)
    if (reducedMotion.matches && surveyCamera.update(0, true)) renderSortie()
  }

  function showPreview(loadout: Loadout, mission: MissionDefinition, mode: 'title' | GarageStation) {
    const wasTitle = previewMode === 'title'
    previewMode = mode
    const title = mode === 'title'
    if (title) {
      garage.add(terrainFor(mission.stage))
      garage.background = titleSky
      garage.fog = titleFog
      previewCamera.showTitle(mission.playerSpawn)
      const { x, z } = mission.playerSpawn
      studioLight.position.set(x - 4, 7, z + 3)
      studioLight.target.position.set(x, 0, z)
    } else {
      if (terrain?.parent === garage) terrain.removeFromParent()
      garage.background = workshopSky
      garage.fog = null
      const animate = activeHost === preview && !wasTitle && !reducedMotion.matches
      previewCamera.focus(mode, loadout, animate)
      studioLight.position.set(1.5, 6, previewCamera.lightZ)
      studioLight.target.position.set(0, 0, 0)
    }
    workshop.visible = !title
    placePreviewTank(loadout, garage, title ? mission.playerSpawn : undefined, title ? 0.18 : previewCamera.turretOffset)
    const equipment = mode === 'hull' ? loadout.hullPart : mode === 'auxiliary' ? loadout.auxiliary : null
    outline.select(equipment ? tank.parts?.mounted[equipment] ?? null : null)
    if (activeHost !== preview || title !== wasTitle) setHost(preview)
    else renderPreview()
  }

  function terrainFor(stage: StageDefinition): THREE.Group {
    if (!terrain || stage !== activeStage) {
      if (terrain) disposeTerrain(terrain)
      activeStage = stage
      terrain = makeTerrain(stage)
      const range = Math.hypot(stage.halfWidth, stage.halfDepth) + 2
      Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range, far: Math.max(45, range * 2.5) })
      sun.shadow.camera.updateProjectionMatrix()
    }
    return terrain
  }

  function deploy(game: GameState) {
    outline.select(null)
    scene.add(terrainFor(game.stage))
    selectModel(game.loadout, scene)
    for (const { enemy, warning, warningFlare, flareMaterial, reflectionPoint, incoming } of enemyViews.values()) {
      warningFlare.removeFromParent()
      enemy.dispose()
      scene.remove(warning, reflectionPoint, incoming)
      warning.geometry.dispose()
      warning.material.dispose()
      flareMaterial.dispose()
      incoming.dispose()
    }
    enemyViews.clear()
    for (const enemy of game.enemies) enemyViews.set(enemy.id, makeEnemyView(enemy))
    setHost(viewport)
  }

  function showGuide(path: ShotPath | null) {
    guide.visible = path !== null
    if (!path) return
    const returning = path.legs.at(-1)?.contact === 'player'
    guide.material.color.setHex(returning ? 0xff9b76 : 0x9aeae5)
    guide.material.opacity = returning ? 0.68 : 0.34
    writePoint(guideBuffer.position, 0, path.start)
    path.legs.forEach((leg, index) => writePoint(guideBuffer.position, index + 1, leg.point))
    guideBuffer.position.needsUpdate = true
    guide.geometry.setDrawRange(0, path.legs.length + 1)
  }

  function showHit(hit: Hit) {
    if (hit.contact === 'mine-warning') return
    const actor = hit.contact === 'player' || hit.contact === 'shield' ? 'player' : hit.enemyId
    const model = actor === 'player' ? tank : actor === undefined ? undefined : enemyViews.get(actor)?.enemy
    if (actor !== undefined && model) {
      const dx = hit.x - model.root.position.x
      const dz = hit.z - model.root.position.z
      const scale = 1 / Math.max(0.3, Math.hypot(dx, dz))
      const duration = hit.destroyed ? 0.6 : 0.24
      impactViews.set(actor, { left: duration, duration, destroyed: hit.destroyed, tiltX: -dz * scale, tiltZ: dx * scale })
    }
    if (hit.contact === 'shield' && tank.parts) {
      const mesh = tank.parts.detachArmor()
      const normal = new THREE.Vector3(hit.x - tank.root.position.x, 0, hit.z - tank.root.position.z).normalize()
      looseArmor = { mesh, velocity: normal.multiplyScalar(-1.1).setY(2.9), left: 0.78 }
      scene.add(mesh)
    }
    finishTrail(hit.shellId, hit.legIndex, hit)
    if (hit.intercepted) finishTrail(hit.intercepted.shellId, hit.intercepted.legIndex, hit)

    const bounce = hit.contact === 'bounce'
    const clash = hit.contact === 'interception'
    const dust = hit.contact === 'ground' || hit.contact === 'wall'
    const count = clash ? 14 : hit.destroyed ? 28 : hit.source === 'mine' ? 21 : dust ? 5 : 10
    const material = clash ? interceptionMaterial : bounce ? bounceMaterial : dust ? dustMaterial
      : hit.source === 'self' ? selfHitMaterial : sparkMaterial
    if (bounce || clash) {
      const mesh = new THREE.Mesh(bounceFlash, material)
      mesh.position.set(hit.x, hit.y, hit.z)
      sparks.push({ mesh, velocity: new THREE.Vector3(0, clash ? 0 : 0.6, 0), remaining: clash ? 0.13 : 0.22 })
      scene.add(mesh)
    }
    for (let index = 0; index < count; index++) {
      const mesh = new THREE.Mesh(sparkGeometry, material)
      mesh.position.set(hit.x, hit.y, hit.z)
      const angle = Math.random() * Math.PI * 2
      const speed = (1 + Math.random() * 4) * (dust ? 0.5 : 1)
      const velocity = new THREE.Vector3(Math.cos(angle) * speed, 1 + Math.random() * speed, Math.sin(angle) * speed)
      sparks.push({ mesh, velocity, remaining: clash ? 0.17 + Math.random() * 0.16 : 0.32 + Math.random() * 0.45 })
      scene.add(mesh)
    }
  }

  function finishTrail(shellId: number, legIndex: number, point: Point3) {
    const shell = shellViews.get(shellId)
    if (!shell) return
    writePoint(shell.position, legIndex + 1, point)
    shell.position.needsUpdate = true
    shell.trail.geometry.setDrawRange(0, legIndex + 2)
  }

  function reactToHit(model: ReturnType<typeof makeTank>, actor: TankId, dt: number) {
    const effect = impactViews.get(actor)
    if (!effect) {
      model.root.rotation.set(0, 0, 0)
      model.showImpact(0, 0)
      return
    }
    const remaining = Math.max(0, effect.left / effect.duration)
    const wreck = effect.destroyed ? 1 - remaining : 0
    const tilt = remaining * 0.075 + wreck * 0.16
    model.root.rotation.set(effect.tiltX * tilt, 0, effect.tiltZ * tilt)
    model.showImpact(remaining ** 3, wreck)
    if (effect.destroyed) model.root.visible = true
    effect.left -= dt
    if (effect.left <= 0) impactViews.delete(actor)
  }

  function removeShell(shell: ShellView) {
    scene.remove(shell.mesh, shell.trail)
    shell.trail.geometry.dispose()
    shell.trail.material.dispose()
  }

  function captureHulls(game: GameState) {
    previousHulls.clear()
    const capture = (state: TankState) => {
      previousHulls.set(state, { x: state.x, z: state.z, heading: state.heading })
    }
    capture(game.player)
    for (const enemy of game.enemies) capture(enemy)
  }

  function hullPose(state: TankState, fraction: number): HullPose {
    const previous = previousHulls.get(state)
    if (!previous || fraction >= 1) return state
    const turn = state.heading - previous.heading
    return {
      x: THREE.MathUtils.lerp(previous.x, state.x, fraction),
      z: THREE.MathUtils.lerp(previous.z, state.z, fraction),
      heading: previous.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction,
    }
  }

  function draw(game: GameState, dt: number, fraction = 1) {
    if (activeStage !== game.stage) scene.add(terrainFor(game.stage))
    positionTank(tank, game.player, hullPose(game.player, fraction))
    tank.parts?.update(game.loadout, game.equipment)
    fieldEquipment.draw(game)
    reactToHit(tank, 'player', dt)
    if (looseArmor) {
      const { mesh, velocity } = looseArmor
      looseArmor.left -= dt
      velocity.y -= dt * 9
      mesh.position.addScaledVector(velocity, dt)
      mesh.rotation.x += dt * 4.3
      mesh.rotation.z -= dt * 3
      mesh.position.y = Math.max(0.13, mesh.position.y)
      if (looseArmor.left <= 0) {
        scene.remove(mesh)
        looseArmor = null
      }
    }
    for (const state of game.enemies) {
      const { enemy, warningBuffer, warning, warningFlare, reflectionPoint, incoming } = enemyViews.get(state.id)!
      positionTank(enemy, state, hullPose(state, fraction))
      reactToHit(enemy, state.id, dt)
      const burstCue = state.maneuver.burst && state.warningImminent
      warningFlare.visible = !!state.warningPoint || state.maneuver.layerLeft > 0 || !!burstCue
      const bank = state.warningPath
      warning.visible = !!bank
      reflectionPoint.visible = incoming.visible = false
      if (!warningFlare.visible) continue
      const progress = state.maneuver.layerLeft > 0
        ? 1 - state.maneuver.layerLeft / config.enemy.maneuvers.layer.deployTime
        : burstCue
          ? 1 - state.reloadLeft / config.enemy.warningLeadTime
          : 1 - state.warningLeft / (bank ? config.enemy.bankWarningTime : config.enemy.warningTime)
      warningFlare.scale.setScalar(0.65 + progress * 1.3)
      if (!bank) continue
      writePoint(warningBuffer.position, 0, bank.start)
      bank.legs.forEach((leg, index) => writePoint(warningBuffer.position, index + 1, leg.point))
      warningBuffer.geometry.setDrawRange(0, bank.legs.length + 1)
      warningBuffer.position.needsUpdate = true
      warning.material.opacity = 0.55 + progress * 0.35
      const bounceIndex = bank.legs.findIndex((leg) => leg.contact === 'bounce')
      const turn = bank.legs[bounceIndex]
      const impact = bank.legs[bounceIndex + 1]
      if (!turn || !impact) continue
      reflectionPoint.visible = incoming.visible = true
      reflectionPoint.position.set(turn.point.x, turn.point.y, turn.point.z)
      reflectionPoint.scale.setScalar(0.9 + progress * 1.2)
      incomingDirection.set(impact.point.x - turn.point.x, impact.point.y - turn.point.y, impact.point.z - turn.point.z)
      const outgoingLength = incomingDirection.length()
      incomingDirection.normalize()
      // Along an extended flight preview, mark the outgoing leg where it crosses the lane.
      const offset = outgoingLength - Math.min(10, outgoingLength * 0.85)
      const length = Math.min(1.55, offset * 0.75)
      incoming.position.set(impact.point.x, impact.point.y, impact.point.z).addScaledVector(incomingDirection, -offset)
      incoming.position.y += 0.18
      incoming.setDirection(incomingDirection)
      incoming.setLength(length, Math.min(0.36, length * 0.4), Math.min(0.24, length * 0.3))
    }

    const active = new Set<number>()
    for (const shell of game.shells) {
      active.add(shell.id)
      let view = shellViews.get(shell.id)
      if (!view) {
        const material = shell.owner === 'player' ? shellMaterial : enemyViews.get(shell.owner)!.flareMaterial
        const mesh = new THREE.Mesh(shellGeometry, material)
        mesh.rotation.order = 'YXZ'
        const { geometry, position } = pathGeometry(shell.reflectionsLeft + shell.bends.length + 2)
        const trail = new THREE.Line(geometry, new THREE.LineBasicMaterial({
          color: material.color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
        }))
        trail.frustumCulled = false
        view = { mesh, trail, position, fade: 0.42 }
        shellViews.set(shell.id, view)
        scene.add(mesh, trail)
      }
      view.mesh.position.set(shell.x, shell.y, shell.z)
      view.mesh.rotation.y = Math.atan2(shell.direction.x, shell.direction.z)
      view.mesh.rotation.x = -Math.atan2(shell.direction.y, Math.hypot(shell.direction.x, shell.direction.z))
      writePoint(view.position, 0, shell.start)
      shell.bends.forEach((point, index) => writePoint(view.position, index + 1, point))
      writePoint(view.position, shell.bends.length + 1, shell)
      view.position.needsUpdate = true
      view.trail.geometry.setDrawRange(0, shell.bends.length + 2)
    }
    for (const [id, view] of shellViews) {
      if (active.has(id)) continue
      view.mesh.visible = false
      view.fade -= dt
      view.trail.material.opacity = Math.max(0, view.fade / 0.42) * 0.9
      if (view.fade > 0) continue
      removeShell(view)
      shellViews.delete(id)
    }

    for (let index = sparks.length - 1; index >= 0; index--) {
      const spark = sparks[index]
      spark.remaining -= dt
      spark.velocity.y -= dt * 9
      spark.mesh.position.addScaledVector(spark.velocity, dt)
      spark.mesh.rotation.x += dt * 8
      spark.mesh.scale.setScalar(Math.min(spark.remaining * 5, 1))
      if (spark.remaining <= 0 || spark.mesh.position.y < game.stage.surroundingHeight) {
        scene.remove(spark.mesh)
        sparks.splice(index, 1)
      }
    }

    flashMesh.visible = flash > 0
    flash = Math.max(0, flash - dt)
    renderer.render(scene, camera)
  }

  function resetEffects() {
    previousHulls.clear()
    impactViews.clear()
    if (looseArmor) {
      scene.remove(looseArmor.mesh)
      looseArmor = null
    }
    for (const { mesh } of sparks) scene.remove(mesh)
    sparks.length = 0
    for (const shell of shellViews.values()) removeShell(shell)
    shellViews.clear()
    showGuide(null)
    for (const { warning, warningFlare, reflectionPoint, incoming } of enemyViews.values()) {
      warning.visible = warningFlare.visible = reflectionPoint.visible = incoming.visible = false
    }
    flash = 0
  }

  const observer = new ResizeObserver(resize)
  observer.observe(viewport)
  observer.observe(preview)
  observer.observe(sortieHost)
  resize()
  return { draw, captureHulls, hullPose, showPreview, showSortie, focusSortie, updatePreview, deploy, showGuide, showHit, resetEffects,
    showShot: () => { flash = 0.075 } }
}
