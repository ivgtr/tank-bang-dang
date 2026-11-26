import { patrolDefaults, patrolRoles } from './config.ts'
import type { EnemyDeployment, FloorArea, Location, MissionDefinition, PatrolRole, PursuitSettings, SentryTracking, Spawn, StageDefinition, StageWall } from './config.ts'
import { assignRole } from './encounters.ts'
import type { StageCandidate } from './stage-generator.ts'

export type SortieMode = 'fixed' | 'random' | 'open'

type EnemyType = EnemyDeployment['kind'] | PatrolRole
interface EnemySpec {
  id: string
  type: EnemyType
  shotInterval?: number
  relocate?: boolean
  tracking?: SentryTracking
  returnWeight?: number
  speed?: number
  stopTime?: number
  pursuit?: Partial<Omit<PursuitSettings, 'tactics'>> | false
}
interface Placement {
  enemy: string
  spawn: Spawn
  route?: { stops: readonly string[]; start: string; tactics?: PursuitSettings['tactics'] }
}

export interface EncounterRef {
  stage: string
  roster: string
  deployment: string
}

export interface StageSelection extends EncounterRef {
  version: 1
  mode: SortieMode
}

export interface StageLesson {
  post: string
  enemy: string
  shot: 'blocked' | 'direct' | 'bank'
}

export interface StageDocument {
  version: 1
  id: string
  name: string
  instruction: string
  width: number
  depth: number
  surroundingHeight?: number
  walls: readonly (StageWall & { id: string })[]
  floorAreas?: readonly FloorArea[]
  navigation: StageDefinition['navigation']
  markings?: StageDefinition['markings']
  player: Spawn
  rosters: readonly { id: string; name: string; enemies: readonly EnemySpec[] }[]
  deployments: readonly { id: string; name: string; enemies: readonly Placement[] }[]
  fixed: Omit<EncounterRef, 'stage'>
  candidates?: readonly Omit<EncounterRef, 'stage'>[]
  counterfire?: boolean
  validation?: {
    tacticalReview?: boolean
    destinations?: readonly string[]
    breach?: { wall: string; from: string | Location; to: string | Location }
    lessons?: readonly StageLesson[]
    clearLinks?: readonly (readonly [string, string])[]
  }
}

const patrol = {
  kind: 'patrol', spawn: { x: 0, z: 0, heading: 0 }, stops: [], startStop: 0, ...patrolDefaults,
} as const

export function enemyDefaults(type: EnemyType): EnemyDeployment {
  if (type === 'sentry') return { kind: type, spawn: { x: 0, z: 0, heading: 0 }, shotInterval: 2.9 }
  return type === 'patrol' ? patrol : assignRole(patrol, type)
}

function instantiateEnemy(spec: EnemySpec, placement: Placement): EnemyDeployment {
  const base = enemyDefaults(spec.type)
  const shotInterval = spec.shotInterval ?? base.shotInterval
  const { spawn, route } = placement
  if (base.kind === 'sentry') {
    return { dataId: spec.id, kind: base.kind, spawn, shotInterval, relocate: spec.relocate, tracking: spec.tracking }
  }
  if (!route) throw new StageDataError(spec.id, '巡回経路がありません')
  return {
    ...base, dataId: spec.id, spawn, shotInterval,
    speed: spec.speed ?? base.speed,
    returnWeight: spec.returnWeight ?? base.returnWeight,
    stopTime: spec.stopTime ?? base.stopTime,
    stops: route.stops,
    startStop: route.stops.indexOf(route.start),
    pursuit: spec.pursuit === false || !base.pursuit ? undefined
      : { ...base.pursuit, ...spec.pursuit, tactics: route.tactics },
  }
}

export function stageCandidate(document: StageDocument, ref: EncounterRef): StageCandidate {
  const { navigation, walls, validation } = document
  const { points } = navigation
  const roster = document.rosters.find(({ id }) => id === ref.roster)
  const deployment = document.deployments.find(({ id }) => id === ref.deployment)
  const label = `${document.id}.${ref.roster}.${ref.deployment}`
  if (!roster || !deployment) throw new StageDataError(label, '編成または配置が見つかりません')
  const placements = new Map(deployment.enemies.map((placement) => [placement.enemy, placement]))
  if (placements.size !== roster.enemies.length || roster.enemies.some((enemy) => !placements.has(enemy.id))) {
    throw new StageDataError(label, '編成と配置の敵IDが一致しません')
  }
  const { breach } = validation ?? {}
  const breachPoint = (location: string | Location) => typeof location === 'string' ? points[location] : location
  const variants = { layout: document.id, roster: roster.name, deployment: deployment.name }
  const mission: MissionDefinition = {
    number: 0,
    stage: { name: document.name, instruction: document.instruction, halfWidth: document.width / 2,
      halfDepth: document.depth / 2, surroundingHeight: document.surroundingHeight ?? -0.98, walls,
      ...(document.floorAreas ? { floorAreas: document.floorAreas } : {}), navigation, markings: document.markings ?? {} },
    playerSpawn: document.player,
    enemies: roster.enemies.map((enemy) => {
      const placement = placements.get(enemy.id)!
      if ((enemy.type === 'sentry') === Boolean(placement.route)) {
        throw new StageDataError(`${label}.${enemy.id}.route`, enemy.type === 'sentry' ? '見張り型には巡回経路を指定できません' : '巡回経路がありません')
      }
      return instantiateEnemy(enemy, placement)
    }),
    counterfire: document.counterfire,
  }
  return {
    mission, name: Object.values(variants).join(' / '), variants,
    destinations: validation?.destinations ?? [],
    breach: breach && { wall: walls.findIndex(({ id }) => id === breach.wall), from: breachPoint(breach.from), to: breachPoint(breach.to) },
  }
}

export class StageDataError extends Error {
  constructor(path: string, reason: string) {
    super(`${path} / ${reason}`)
  }
}

function requireValue(condition: unknown, path: string, reason: string): asserts condition {
  if (!condition) throw new StageDataError(path, reason)
}

function object(value: unknown, path: string) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value), path, 'オブジェクトが必要です')
  return value as Record<string, unknown>
}

function array(value: unknown, path: string) {
  requireValue(Array.isArray(value), path, '配列が必要です')
  return value as unknown[]
}

function string(value: unknown, path: string) {
  requireValue(typeof value === 'string' && value.trim().length > 0, path, '文字列が必要です')
  return value
}

function id(value: unknown, path: string) {
  const key = string(value, path)
  requireValue(/^[a-z0-9][a-z0-9_-]*$/i.test(key), path, '英数字で始まるIDが必要です')
  return key
}

function number(value: unknown, path: string, range: (value: number) => boolean = () => true) {
  requireValue(typeof value === 'number' && Number.isFinite(value) && range(value), path, '有効な範囲の有限数が必要です')
  return value
}

function optionalBoolean(value: unknown, path: string) {
  requireValue(value === undefined || typeof value === 'boolean', path, '真偽値が必要です')
}

function namedItems(value: unknown, path: string, key: string, validate: (item: Record<string, unknown>, path: string) => void) {
  const ids = new Set<string>()
  array(value, path).forEach((entry, index) => {
    const item = object(entry, `${path}[${index}]`)
    const name = id(item[key], `${path}[${index}].${key}`)
    const location = `${path}.${name}`
    requireValue(!ids.has(name), location, 'IDが重複しています')
    ids.add(name)
    validate(item, location)
  })
  return ids
}

function within(value: unknown, path: string, width: number, depth: number) {
  const item = object(value, path)
  number(item.x, `${path}.x`, (x) => Math.abs(x) <= width / 2)
  number(item.z, `${path}.z`, (z) => Math.abs(z) <= depth / 2)
  return item
}

function validateEnemy(item: Record<string, unknown>, path: string) {
  const role = string(item.type, `${path}.type`)
  requireValue(role === 'sentry' || role === 'patrol' || Object.hasOwn(patrolRoles, role), `${path}.type`, '未登録の機種です')
  optionalBoolean(item.relocate, `${path}.relocate`)
  for (const key of ['shotInterval', 'returnWeight', 'speed', 'stopTime']) {
    if (item[key] !== undefined) number(item[key], `${path}.${key}`, (x) => key === 'shotInterval' ? x > 0 : x >= 0)
  }
  if (item.tracking !== undefined) {
    const tracking = object(item.tracking, `${path}.tracking`)
    number(tracking.turnDegreesPerSecond, `${path}.tracking.turnDegreesPerSecond`, (x) => x > 0)
    number(tracking.aimToleranceDegrees, `${path}.tracking.aimToleranceDegrees`, (x) => x >= 0 && x <= 180)
  }
  if (item.pursuit !== undefined && item.pursuit !== false) {
    const pursuit = object(item.pursuit, `${path}.pursuit`)
    for (const [key, value] of Object.entries(pursuit)) {
      if (key === 'bankMode') requireValue(value === 'suppress', `${path}.pursuit.bankMode`, '未登録の跳弾方針です')
      else {
        requireValue(['detectionRange', 'fieldOfView', 'fireRange', 'bankRange', 'speed', 'searchTime', 'blockedTimeout'].includes(key),
          `${path}.pursuit.${key}`, '未登録の設定です')
        number(value, `${path}.pursuit.${key}`, (x) => x >= 0 && (key !== 'fieldOfView' || x <= 360))
      }
    }
  }
}

export function parseStageDocument(value: unknown): StageDocument {
  const doc = object(value, 'stage')
  requireValue(doc.version === 1, 'stage.version', '対応するデータ版は1です')
  const root = id(doc.id, 'stage.id')
  string(doc.name, `${root}.name`)
  string(doc.instruction, `${root}.instruction`)
  const width = number(doc.width, `${root}.width`, (x) => x > 0)
  const depth = number(doc.depth, `${root}.depth`, (x) => x > 0)
  if (doc.surroundingHeight !== undefined) number(doc.surroundingHeight, `${root}.surroundingHeight`)
  optionalBoolean(doc.counterfire, `${root}.counterfire`)
  const position = (value: unknown, path: string) => within(value, path, width, depth)
  const spawn = (value: unknown, path: string) => number(position(value, path).heading, `${path}.heading`)
  spawn(doc.player, `${root}.player`)
  const wallIds = namedItems(doc.walls, `${root}.walls`, 'id', (item, path) => {
    position(item, path)
    for (const key of ['width', 'depth', 'height']) number(item[key], `${path}.${key}`, (x) => x > 0)
    requireValue(item.material === 'reflective' || item.material === 'breakable', `${path}.material`, '壁材は reflective または breakable です')
    requireValue(item.form === undefined || (item.material === 'breakable' &&
      (item.form === 'barrier' || item.form === 'shutter')), `${path}.form`, '破壊壁には barrier または shutter を指定できます')
  })
  if (doc.floorAreas !== undefined) namedItems(doc.floorAreas, `${root}.floorAreas`, 'id', (item, path) => {
    position(item, path)
    const areaWidth = number(item.width, `${path}.width`, (x) => x > 0)
    const areaDepth = number(item.depth, `${path}.depth`, (x) => x > 0)
    requireValue(Math.abs(item.x as number) + areaWidth / 2 <= width / 2 &&
      Math.abs(item.z as number) + areaDepth / 2 <= depth / 2, path, '床の区画が盤面外に出ています')
    requireValue(item.material === 'concrete' || item.material === 'service', `${path}.material`, '未登録の床材です')
  })
  const navigation = object(doc.navigation, `${root}.navigation`)
  const points = object(navigation.points, `${root}.navigation.points`)
  for (const [key, value] of Object.entries(points)) {
    id(key, `${root}.navigation.points`)
    position(value, `${root}.navigation.points.${key}`)
  }
  const point = (value: unknown, path: string) => {
    const key = id(value, path)
    requireValue(Object.hasOwn(points, key), path, `移動地点 ${key} がありません`)
    return key
  }
  for (const [index, value] of array(navigation.links, `${root}.navigation.links`).entries()) {
    const path = `${root}.navigation.links[${index}]`
    const link = object(value, path)
    point(link.from, `${path}.from`)
    point(link.to, `${path}.to`)
    if (link.via !== undefined) array(link.via, `${path}.via`).forEach((via, i) => position(via, `${path}.via[${i}]`))
  }
  if (doc.markings !== undefined) for (const [key, value] of Object.entries(object(doc.markings, `${root}.markings`))) {
    const path = `${root}.markings.${key}`
    const marking = object(value, path)
    requireValue(/^#[0-9a-f]{6}$/i.test(string(marking.color, `${path}.color`)), `${path}.color`, '#RRGGBB が必要です')
    array(marking.points, `${path}.points`).forEach((pair, i) => {
      const items = array(pair, `${path}.points[${i}]`)
      requireValue(items.length === 2, `${path}.points[${i}]`, '座標 [x, z] が必要です')
      position({ x: items[0], z: items[1] }, `${path}.points[${i}]`)
    })
  }

  const rosterIds = namedItems(doc.rosters, `${root}.rosters`, 'id', (item, path) => {
    string(item.name, `${path}.name`)
    const ids = namedItems(item.enemies, `${path}.enemies`, 'id', validateEnemy)
    requireValue(ids.size, `${path}.enemies`, '敵が1台以上必要です')
  })
  const deploymentIds = namedItems(doc.deployments, `${root}.deployments`, 'id', (item, path) => {
    string(item.name, `${path}.name`)
    namedItems(item.enemies, `${path}.enemies`, 'enemy', (enemy, path) => {
      spawn(enemy.spawn, `${path}.spawn`)
      if (enemy.route === undefined) return
      const route = object(enemy.route, `${path}.route`)
      const stops = array(route.stops, `${path}.route.stops`).map((stop, i) => point(stop, `${path}.route.stops[${i}]`))
      requireValue(stops.includes(point(route.start, `${path}.route.start`)), `${path}.route.start`, '開始地点が巡回点にありません')
      requireValue(new Set(stops).size === stops.length, `${path}.route.stops`, '巡回点が重複しています')
      if (route.tactics === undefined) return
      const tactics = object(route.tactics, `${path}.route.tactics`)
      if (tactics.group !== undefined) string(tactics.group, `${path}.route.tactics.group`)
      optionalBoolean(tactics.flankByReflection, `${path}.route.tactics.flankByReflection`)
      array(tactics.openings, `${path}.route.tactics.openings`).forEach((opening, i) => point(opening, `${path}.route.tactics.openings[${i}]`))
    })
  })
  function checkRef(value: unknown, path: string) {
    const ref = object(value, path)
    requireValue(rosterIds.has(id(ref.roster, `${path}.roster`)), `${path}.roster`, `編成 ${ref.roster} がありません`)
    requireValue(deploymentIds.has(id(ref.deployment, `${path}.deployment`)), `${path}.deployment`, `配置 ${ref.deployment} がありません`)
  }
  checkRef(doc.fixed, `${root}.fixed`)
  if (doc.candidates !== undefined) array(doc.candidates, `${root}.candidates`).forEach((ref, i) => checkRef(ref, `${root}.candidates[${i}]`))
  if (doc.validation !== undefined) {
    const validation = object(doc.validation, `${root}.validation`)
    optionalBoolean(validation.tacticalReview, `${root}.validation.tacticalReview`)
    if (validation.destinations !== undefined) array(validation.destinations, `${root}.validation.destinations`)
      .forEach((value, i) => point(value, `${root}.validation.destinations[${i}]`))
    if (validation.clearLinks !== undefined) array(validation.clearLinks, `${root}.validation.clearLinks`).forEach((pair, index) => {
      const path = `${root}.validation.clearLinks[${index}]`
      const list = array(pair, path)
      requireValue(list.length === 2, path, '通路の両端が必要です')
      point(list[0], `${path}[0]`)
      point(list[1], `${path}[1]`)
    })
    if (validation.lessons !== undefined) array(validation.lessons, `${root}.validation.lessons`).forEach((value, index) => {
      const path = `${root}.validation.lessons[${index}]`
      const lesson = object(value, path)
      point(lesson.post, `${path}.post`)
      id(lesson.enemy, `${path}.enemy`)
      requireValue(lesson.shot === 'blocked' || lesson.shot === 'direct' || lesson.shot === 'bank',
        `${path}.shot`, 'blocked、direct、bank のいずれかが必要です')
    })
    if (validation.breach !== undefined) {
      const breach = object(validation.breach, `${root}.validation.breach`)
      requireValue(wallIds.has(id(breach.wall, `${root}.validation.breach.wall`)), `${root}.validation.breach.wall`, '壁IDがありません')
      for (const key of ['from', 'to']) {
        const path = `${root}.validation.breach.${key}`
        if (typeof breach[key] === 'string') point(breach[key], path)
        else position(breach[key], path)
      }
    }
  }

  const parsed = value as StageDocument
  for (const ref of [parsed.fixed, ...parsed.candidates ?? []]) stageCandidate(parsed, { stage: root, ...ref })
  return parsed
}
