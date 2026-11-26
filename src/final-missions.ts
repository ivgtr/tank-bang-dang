import { config } from './config.ts'
import type { Location, MissionDefinition, PatrolRole, StageDefinition, StageLink, StageWall } from './config.ts'
import { drivePathClear, findDrivePath, tankBlockers, vehicleId, wallImpact } from './course.ts'
import { advancedDeployment, encounterConcept, standardDeployment } from './encounter-variants.ts'
import type { Deployment, Roster } from './encounter-variants.ts'
import { assignRole } from './encounters.ts'
import type { EnemyState, GameState } from './game.ts'
import { detonateMine } from './mines.ts'
import type { StageCandidate, StageConcept } from './stage-generator.ts'
import { vehicles } from './vehicles.ts'
import { directShotAvailable, planBankShot, planPlayerBankShot, planShot, visiblePlayer } from './weapons.ts'

type Position = readonly [number, number]
type Guard = { at: Position; interval?: number }
type Patrol = {
  at: Position
  route: readonly Position[]
  role: PatrolRole
  group: string
  openings: readonly string[]
}

interface Arena {
  name: string
  instruction: string
  size: Position
  walls: readonly StageWall[]
  points: Readonly<Record<string, Position>>
  paths: readonly (readonly string[])[]
  destinations: readonly string[]
  enemies: readonly (Guard | Patrol)[]
  markings?: Readonly<Record<string, readonly string[]>>
}

const heavy = vehicles.heavy.radius
const shellHeight = vehicles.medium.gun.height - 0.18

function sand(x: number, z: number, width: number, depth: number, height = 2.35): StageWall {
  return { x, z, width, depth, height, material: 'breakable' }
}

function steel(x: number, z: number, width: number, depth: number): StageWall {
  return { x, z, width, depth, height: 3.05, material: 'reflective' }
}

function buildArena(arena: Arena, mirrored: boolean): StageCandidate {
  const direction = mirrored ? -1 : 1
  const point = ([x, z]: Position): Location => ({ x: x * direction, z })
  const points = Object.fromEntries(Object.entries(arena.points).map(([name, position]) => [name, point(position)]))
  const links: StageLink[] = []
  function linkPath(names: readonly string[]) {
    for (let i = 1; i < names.length; i++) links.push({ from: names[i - 1], to: names[i] })
  }
  for (const path of arena.paths) linkPath(path)

  const enemies: MissionDefinition['enemies'] = arena.enemies.map((unit, index) => {
    const spawn = point(unit.at)
    if (!('route' in unit)) {
      return { kind: 'sentry', relocate: true, spawn: { ...spawn, heading: Math.atan2(-spawn.x, 21 - spawn.z) },
        shotInterval: unit.interval ?? 2.9 }
    }
    const stops = unit.route.map((position, stop) => {
      const name = `patrol${index}Stop${stop}`
      points[name] = point(position)
      return name
    })
    linkPath(stops)
    const first = points[stops[0]]
    return assignRole({
      ...config.missions[1].enemies[1], spawn: { ...spawn, heading: Math.atan2(first.x - spawn.x, first.z - spawn.z) },
      stops, startStop: 0, stopTime: 1.55 + 0.12 * index,
      pursuit: {
        ...config.missions[1].enemies[1].pursuit,
        tactics: { group: unit.group, openings: [...unit.openings, ...stops], flankByReflection: true },
      },
    }, unit.role)
  })
  const stage: StageDefinition = {
    name: arena.name, instruction: arena.instruction,
    halfWidth: arena.size[0] / 2, halfDepth: arena.size[1] / 2, surroundingHeight: -0.98,
    walls: arena.walls.map((wall) => ({ ...wall, x: wall.x * direction })),
    navigation: { points, links },
    markings: Object.fromEntries(Object.entries(arena.markings ?? {}).map(([name, path]) => [name, {
      color: '#628c83', points: path.map((node) => [points[node].x, points[node].z]),
    }])),
  }
  return {
    name: mirrored ? '西向きの配置' : '東向きの配置', destinations: arena.destinations,
    mission: { number: 0, stage, enemies, counterfire: true, playerSpawn: { ...points.entry, heading: Math.PI } },
  }
}

function sightFrom(game: GameState, enemy: EnemyState, point: Location, range = Infinity) {
  return directShotAvailable(game, enemy, {
    point: { ...point, y: shellHeight }, heading: Math.PI, turretHeading: Math.PI,
  }, range)
}

function shootFrom(game: GameState, point: Location, enemy: EnemyState) {
  const player = { ...game.player, ...point }
  const target = { x: enemy.x, z: enemy.z, y: vehicles[vehicleId(game, enemy)].gun.height - 0.15 }
  return planShot({ ...game, player }, { point: target, contact: null }, 0)?.legs[0]?.enemyId === enemy.id
}

function checkBattleSpace(game: GameState, destinations: readonly string[]): string[] {
  const { stage, player } = game
  if (game.enemies.some((enemy) => visiblePlayer(game, enemy))) return ['出撃地点に敵の射線が通る']
  const blockers = tankBlockers(game, player)
  const points = stage.navigation.points
  const firingPositions = [...destinations.map((name) => points[name]), ...Object.values(points)]
    .filter((point) => findDrivePath(stage, player, point, heavy, blockers).length)
  const issues: string[] = []
  for (const enemy of game.enemies) {
    if (!firingPositions.some((point) => shootFrom(game, point, enemy))) {
      issues.push(`敵${enemy.id}を狙える射点に重戦車で届かない`)
    }
    const { deployment } = enemy
    const range = deployment.kind === 'patrol' ? deployment.pursuit?.fireRange ?? 12 : 29
    const locations = deployment.kind === 'patrol' ? deployment.stops.map((name) => points[name]) : []
    if (![enemy, ...locations].some((post) =>
      destinations.some((name) => sightFrom(game, { ...enemy, ...post }, points[name], range)))) {
      issues.push(`敵${enemy.id}の配置と経由点から主要通路へ射線が通らない`)
    }
  }
  return issues
}

function concept(id: string, build: (mirrored: boolean) => StageCandidate, rosters: readonly Roster[],
  check: StageConcept['check'], deployment: Deployment = advancedDeployment): StageConcept {
  const ordinary = build(false)
  return encounterConcept({
    id, candidates: [ordinary, build(true)], fallback: ordinary,
    check: (game) => [...checkBattleSpace(game, ordinary.destinations), ...check(game)],
  }, [standardDeployment, deployment], rosters)
}

function advancePosts(name: string, indices: readonly number[]): Deployment {
  return {
    name,
    arrange: (mission) => mission.enemies.map((enemy, index) => {
      if (enemy.kind !== 'patrol' || !indices.includes(index)) return enemy
      const first = mission.stage.navigation.points[enemy.stops[enemy.startStop]]
      const { x, z } = enemy.spawn
      return { ...enemy, spawn: { ...enemy.spawn, x: x + 0.22 * (first.x - x), z: z + 0.22 * (first.z - z) } }
    }),
  }
}

function plaza(mirrored: boolean): StageCandidate {
  const shieldZ = mirrored ? 2.8 : 3.8
  return buildArena({
    name: '遮蔽物を渡る広場',
    instruction: '短い土嚢を渡って開口へ。青緑の破線の先では手前の鋼板から奥を狙える',
    size: mirrored ? [58, 46] : [54, 44],
    walls: [
      sand(0, 13.4, 10, 1.3), sand(8, shieldZ, 5.6, 1.2),
      sand(-9, 6.3, 5.3, 1.15), sand(-11.7, -1.1, 4.9, 1.2),
      sand(0, -4.7, 5.5, 1.2), sand(-3, -12.9, 4.8, 1.1),
      steel(16, 0, 0.7, 8.4), steel(-20.5, -3.6, 0.65, 8.3),
    ],
    points: {
      entry: [0, 18.5], westExit: [-8.4, 16], eastExit: [8.4, 16],
      bankPost: [8.0, 8.5], eastCross: [13.2, 6.7], eastPeek: [13.2, 0.6], eastBack: [13.2, -15.2],
      westCover: [-9.0, 9.75], westShoulder: [-15.9, 9.75], westCross: [-17.0, 3.3],
      westTurn: [-17.0, -4.1], westPeek: [-8.3, -4.6], westBack: [-9.5, -16.8],
      centerSouth: [0, 9.75], centerNorth: [0, -8.6], northLink: [0, -18.4],
      westLower: [-8.3, -8.6], eastBypass: [13.2, -18.4], behindSteel: [19, -7.2],
      outsideEast: [22.0, 5.3], outsideWest: [-23, 2.4],
    },
    paths: [
      ['entry', 'eastExit', 'bankPost', 'eastCross', 'eastPeek', 'eastBack', 'eastBypass', 'northLink', 'westBack'],
      ['entry', 'westExit', 'westCover', 'westShoulder', 'westCross', 'westTurn', 'westPeek', 'westLower', 'westBack'],
      ['westCover', 'centerSouth', 'bankPost'], ['westLower', 'centerNorth'],
      ['eastExit', 'outsideEast', 'behindSteel', 'eastBack'], ['westShoulder', 'outsideWest'],
    ],
    destinations: ['westExit', 'eastExit', 'bankPost', 'eastCross', 'eastPeek', 'westCover',
      'westCross', 'westPeek', 'northLink', 'eastBack', 'westBack', 'outsideEast', 'outsideWest', 'centerNorth'],
    markings: { bank: ['eastExit', 'bankPost'] },
    enemies: [
      { at: [8, -9.7] }, { at: [-16.1, -14.5] },
      { at: [13.2, -7.75], route: [[13.3, -10.8], [15, -13.5], [18.2, -13.7]], role: 'marksman', group: 'east', openings: ['outsideEast', 'eastCross', 'eastPeek'] },
      { at: [-14, -6.9], route: [[-16.2, -5.9], [-16.7, -0.85], [-16.8, 4.7]], role: 'rush', group: 'west', openings: ['westCross', 'westCover'] },
      { at: [3.05, -13.65], route: [[3.5, -11.35], [3.9, -8.1], [-0.2, -8.1]], role: 'ricochet', group: 'east', openings: ['eastPeek', 'eastBack', 'centerNorth'] },
      { at: [-4.8, -1.6], route: [[-4.9, 0.3], [-3.8, 3], [-3.25, 6.1]], role: 'rush', group: 'west', openings: ['centerSouth', 'westCover'] },
      { at: [22.1, -15.0], route: [[22.05, -12.8], [23.7, -8.4], [23.4, -0.35]], role: 'layer', group: 'east', openings: ['outsideEast', 'eastBack'] },
      { at: [-23.35, -8.7], route: [[-23.4, -6.2], [-23.5, -2.1], [-23.3, 5.3]], role: 'marksman', group: 'west', openings: ['outsideWest', 'westCross'] },
    ],
  }, mirrored)
}

function checkPlaza(game: GameState): string[] {
  const { stage } = game
  const { bankPost, eastCross, eastPeek, westCover } = stage.navigation.points
  const guard = game.enemies[0]
  const from = { ...game, player: { ...game.player, ...bankPost } }
  const bank = planPlayerBankShot(from, guard)
  const coverWorks = !shootFrom(game, bankPost, guard) && bank && Math.abs(Math.abs(bank.point.x) - 15.65) < 0.01
  const marksman = game.enemies.find((enemy) => enemy.deployment.kind === 'patrol' && enemy.deployment.role === 'marksman' &&
    !sightFrom(game, enemy, bankPost) && sightFrom(game, enemy, eastCross, 21))
  if (!coverWorks || !shootFrom(game, eastPeek, guard)) return ['広場の土嚢脇で跳弾と前進した先の直射を選べない']
  if (!marksman || !findDrivePath(stage, bankPost, westCover, heavy, []).length) return ['高速直射が渡り道に通らないか、反対の土嚢に退けない']
  return []
}

function circuit(mirrored: boolean): StageCandidate {
  const northGate = mirrored ? -7.45 : -6.3
  const southGate = mirrored ? 6.9 : 5.65
  return buildArena({
    name: '内外がつながる環状路',
    instruction: '長い中央仕切りの両端が内周。短い仕切りの切れ目から外周へ渡れる',
    size: mirrored ? [56, 49] : [53, 47],
    walls: [
      sand(0, 0, 4.4, 14.8, 2.7), sand(0, 15.3, 8.8, 1.25),
      steel(13, -0.45, 1.08, 5.7), sand(-13, 0.3, 1.18, 5.2),
      sand(13, -14.8, 1.1, 6.0), sand(-13, -14.8, 1.1, 5.9),
      sand(13, 14.5, 1.15, 5.6), sand(-13, 14.8, 1.15, 5.55),
      steel(-23.4, -2.8, 0.7, 8.2), sand(21.0, -0.35, 3.1, 1.1),
    ],
    points: {
      entry: [0, 20.2], startWest: [-8, 19.1], startEast: [8, 19.1],
      southWest: [-8.6, 10.4], southEast: [8.9, 10.4], southCap: [0, 10.45],
      northWest: [-8.6, -11.6], northEast: [8.9, -11.6], northCap: [0, -11.6],
      westInner: [-8.6, 0], eastInner: [8.9, 0.0],
      westSouthGate: [-11.2, southGate], eastSouthGate: [11.2, southGate],
      westNorthGate: [-11.2, northGate], eastNorthGate: [11.2, northGate],
      westOuterSouth: [-16.65, southGate], eastOuterSouth: [17.0, southGate],
      westOuterNorth: [-16.65, northGate], eastOuterNorth: [17.0, northGate],
      westOuterCap: [-18, -21], eastOuterCap: [18, -21], outerBridge: [0, -21],
    },
    paths: [
      ['entry', 'startWest', 'southWest', 'southCap', 'southEast', 'startEast', 'entry'],
      ['southWest', 'westInner', 'northWest', 'northCap', 'northEast', 'eastInner', 'southEast'],
      ['southWest', 'westSouthGate', 'westOuterSouth', 'westOuterNorth', 'westOuterCap', 'outerBridge', 'eastOuterCap', 'eastOuterNorth'],
      ['northWest', 'westNorthGate', 'westOuterNorth'], ['northEast', 'eastNorthGate', 'eastOuterNorth'],
      ['southEast', 'eastSouthGate', 'eastOuterSouth', 'eastOuterNorth'],
    ],
    destinations: ['startWest', 'startEast', 'southCap', 'northCap', 'westInner', 'eastInner', 'westSouthGate',
      'eastSouthGate', 'westNorthGate', 'eastNorthGate', 'westOuterSouth', 'eastOuterSouth',
      'westOuterNorth', 'eastOuterNorth', 'westOuterCap', 'eastOuterCap', 'outerBridge'],
    markings: { west: ['westSouthGate', 'westOuterSouth'], east: ['eastNorthGate', 'eastOuterNorth'] },
    enemies: [
      { at: [-6.2, -16.55] }, { at: [6.9, -16.55] },
      { at: [4.15, -3.85], route: [[4.15, -1.7], [4.25, 3.05], [4.35, 8.55]], role: 'rush', group: 'east', openings: ['southEast', 'eastSouthGate', 'eastInner', 'southCap'] },
      { at: [22.4, -9.9], route: [[22.4, -7.45], [22.6, -4.65], [23.7, -3.15]], role: 'marksman', group: 'east', openings: ['eastNorthGate', 'eastSouthGate', 'eastOuterSouth'] },
      { at: [-4.25, -7.6], route: [[-4.25, -5.4], [-4.35, -1.6], [-4.35, 2.5]], role: 'rush', group: 'west', openings: ['westInner', 'westNorthGate', 'westSouthGate'] },
      { at: [-20.8, -9.9], route: [[-20.35, -6.7], [-18.6, -1.15], [-18, 5.65]], role: 'ricochet', group: 'west', openings: ['westNorthGate', 'westSouthGate', 'westOuterSouth'] },
      { at: [22.15, -15.8], route: [[23.2, -17.9], [22.7, -20.7], [19.55, -20.8]], role: 'layer', group: 'east', openings: ['eastOuterNorth', 'eastNorthGate', 'eastOuterCap'] },
      { at: [-23.0, -16.35], route: [[-22.7, -14.4], [-20.4, -14.1], [-18.15, -13.1]], role: 'marksman', group: 'west', openings: ['westOuterNorth', 'westNorthGate', 'westOuterCap'] },
      { at: [0.6, -15.85], route: [[0.2, -17.45], [-1.1, -18.3], [1.65, -18.5]], role: 'ricochet', group: 'north', openings: ['northCap', 'eastNorthGate', 'westNorthGate'] },
    ],
  }, mirrored)
}

function checkCircuit(game: GameState): string[] {
  const { stage } = game
  const { points } = stage.navigation
  const loops = [
    ['southCap', 'southEast', 'eastInner', 'northEast', 'northCap', 'northWest', 'westInner', 'southWest', 'southCap'],
    ['eastOuterSouth', 'eastOuterNorth', 'eastOuterCap', 'outerBridge', 'westOuterCap', 'westOuterNorth', 'westOuterSouth'],
  ]
  if (!loops.every((loop) => drivePathClear(stage, points[loop[0]], loop.slice(1).map((name) => points[name]), heavy, []))) {
    return ['重戦車で環状路の内周または外周を抜けられない']
  }
  const linked = [
    ['southEast', 'eastSouthGate', 'eastOuterSouth'], ['northEast', 'eastNorthGate', 'eastOuterNorth'],
    ['southWest', 'westSouthGate', 'westOuterSouth'], ['northWest', 'westNorthGate', 'westOuterNorth'],
  ]
  if (!linked.every(([inner, gate, outer]) => drivePathClear(stage, points[inner], [points[gate], points[outer]], heavy, []))) {
    return ['内外の連絡口を重戦車で渡れない']
  }
  const east = game.enemies.slice(2, 4)
  const paths = east.map((enemy, index) => findDrivePath(stage, enemy, points[index === 0 ? 'eastSouthGate' : 'eastNorthGate'],
    vehicles[vehicleId(game, enemy)].radius, tankBlockers(game, enemy, false)))
  return paths.every((route) => route.length) ? [] : ['追う敵と先回りする敵が別々の連絡口へ届かない']
}

function partitions(mirrored: boolean): StageCandidate {
  const gateWidth = mirrored ? 8.8 : 10.2
  const arena = buildArena({
    name: '壊れる仕切りの区画',
    instruction: '中央の土嚢を開けると奥の砲塔まで見通せる。土嚢を残すなら外周、敵マインの点滅にも注意',
    size: mirrored ? [56, 46] : [52, 43],
    walls: [
      sand(0, 0, gateWidth, 1.25, 2.55), steel(-10.2, 0, 9, 1.1), steel(10.2, 0, 9, 1.1),
      sand(0, 11.4, 9.8, 1.2), sand(-8.6, 6.5, 5.15, 1.15), sand(11.9, 8.2, 4.75, 1.25),
      sand(-13.7, -11.5, 1.1, 4.1), sand(12.45, -13.6, 1.15, 4.8),
      steel(-21.8, -10.3, 0.7, 7.5), sand(0, -15.5, 4.4, 1.1),
    ],
    points: {
      entry: [0, 18.2], westEntry: [-8.6, 15.7], eastEntry: [8.6, 15.7],
      approachTop: [7.13, 14.0], approachInside: [7.13, 6.9], eastWideStart: [18.7, 14.1], eastOuterPivot: [22.0, 4.15],
      westSouth: [-18.65, 8.45], eastSouth: [18.45, 9.0],
      westGap: [-18.85, 1.35], eastGap: [18.85, 1.35], westNorth: [-18.9, -6.55], eastNorth: [18.85, -7.3],
      southLink: [0, 6.1], breakFrom: [0, 2.9], breakTo: [0, -2.9], minePost: [3.05, -3.0],
      westTurn: [-18.85, 3.05], eastTurn: [18.85, 3.05],
      westBackOfWall: [-18.9, -2.95], westCross: [-8.75, -2.95],
      eastBackOfWall: [18.85, -2.95], eastCross: [8.8, -2.95],
      northWest: [-6.25, -5.9], northEast: [8.15, -7.15], rearLink: [7.7, -19.1], farWest: [-8.8, -19.1],
      farWestTurn: [-17.75, -19.1], eastRail: [9.55, -15.9],
    },
    paths: [
      ['entry', 'westEntry', 'westSouth', 'westGap', 'westBackOfWall', 'westNorth', 'farWestTurn', 'farWest', 'rearLink'],
      ['entry', 'eastEntry', 'eastWideStart', 'eastSouth', 'eastOuterPivot', 'eastGap', 'eastBackOfWall', 'eastNorth'],
      ['eastEntry', 'approachTop', 'approachInside', 'southLink', 'breakFrom'],
      ['westGap', 'westTurn', 'breakFrom', 'southLink'], ['eastGap', 'eastTurn', 'breakFrom'],
      ['westBackOfWall', 'westCross', 'breakTo', 'minePost'], ['westCross', 'northWest'],
      ['eastBackOfWall', 'eastCross', 'northEast', 'eastRail', 'rearLink'],
    ],
    destinations: ['westEntry', 'eastEntry', 'westSouth', 'eastSouth', 'westGap', 'eastGap', 'westNorth',
      'eastNorth', 'southLink', 'breakFrom', 'breakTo', 'northWest', 'northEast', 'rearLink', 'farWest'],
    markings: { breach: ['southLink', 'breakFrom'] },
    enemies: [
      { at: [0.1, -10.1], interval: 2.7 }, { at: [-10.9, -15.2] },
      { at: [-12.0, -6.7], route: [[-13.7, -4.85], [-16, -3.55], [-18.3, -2.7]], role: 'marksman', group: 'west', openings: ['westGap', 'westNorth', 'northWest'] },
      { at: [3.8, -6.75], route: [[3.3, -3.1], [5.7, -3.1], [7.8, -3.1]], role: 'layer', group: 'east', openings: ['minePost', 'breakTo', 'northEast', 'eastGap'] },
      { at: [15.8, 3.65], route: [[15.0, 5.15], [18.3, 4.45], [18.6, -2.15]], role: 'rush', group: 'east', openings: ['approachInside', 'eastGap', 'eastNorth', 'minePost'] },
      { at: [-6.1, -11.2], route: [[-5.8, -8.8], [-5.75, -5.1], [-5.6, -3.1]], role: 'ricochet', group: 'west', openings: ['northWest', 'breakTo', 'westGap'] },
      { at: [19.2, -14.2], route: [[18.6, -11.7], [20.1, -7.4], [20.6, -4.5]], role: 'marksman', group: 'east', openings: ['eastNorth', 'eastGap'] },
      { at: [-20.1, -16.65], route: [[-19.35, -14.8], [-18.3, -12.9], [-18.4, -10.55]], role: 'rush', group: 'west', openings: ['westNorth', 'westGap'] },
      { at: [4.7, -14.25], route: [[5.5, -12.05], [6.2, -10.15], [7.65, -8.05]], role: 'ricochet', group: 'east', openings: ['northEast', 'rearLink', 'minePost'] },
    ],
  }, mirrored)
  const { breakFrom, breakTo } = arena.mission.stage.navigation.points
  return { ...arena, breach: { wall: 0, from: breakFrom, to: breakTo } }
}

function checkPartitions(game: GameState): string[] {
  const { stage } = game
  const { breakFrom, breakTo, westGap, eastGap } = stage.navigation.points
  const blockers = tankBlockers(game, game.player)
  if ([westGap, eastGap].some((gap) => !findDrivePath(stage, breakFrom, gap, heavy, blockers).length ||
    !findDrivePath(stage, gap, breakTo, heavy, blockers).length)) return ['仕切りを残して両側の区画へ回れない']
  const guard = game.enemies[0]
  if (shootFrom(game, breakFrom, guard) || sightFrom(game, guard, breakFrom)) return ['破壊前から中央を見通せる']
  const layer = game.enemies[3]
  if (layer.deployment.kind !== 'patrol' || layer.deployment.role !== 'layer') return ['中央仕切り付近の敷設型がいない']
  const mineAt = stage.navigation.points[layer.deployment.stops[0]]
  for (const owner of ['player', layer.id] as const) {
    const copy = { ...game, equipment: { ...game.equipment }, enemyMines: [] as GameState['enemyMines'] }
    const mine = { ...(owner === 'player' ? breakFrom : mineAt), owner, armLeft: 0, fuse: 0 }
    if (owner === 'player') copy.equipment.mine = mine
    else copy.enemyMines.push(mine)
    detonateMine(copy, mine, [])
    if (copy.stage.walls.includes(stage.walls[0]) ||
      !drivePathClear(copy.stage, breakFrom, [breakTo], heavy, []) ||
      !shootFrom(copy, breakFrom, guard) || !sightFrom(copy, guard, breakFrom)) {
      return ['起爆後の中央を重戦車で渡れないか、見張りとの射線が増えない']
    }
  }
  return []
}

function pocket(mirrored: boolean): StageCandidate {
  return buildArena({
    name: '少数の強敵がいる狭い盤面',
    instruction: '中央の角で高速直射を切り、鋼板の反射点を確認する。先にどちらの砲塔を止めるか',
    size: mirrored ? [38, 32] : [36, 30],
    walls: [
      sand(0, 8.1, 8.6, 1.15), sand(4.95, 1.4, 5.05, 1.1, 2.45),
      sand(-7.2, 0.5, 4.35, 1.15), sand(-12.1, -7.5, 1.05, 3.85),
      steel(11.3, mirrored ? -1.6 : -0.8, 0.7, 7.5), steel(-14.25, -3.25, 0.7, 7.8),
      sand(7.8, -10.5, 4.6, 1.1), sand(-3.4, -11.2, 2.9, 1),
    ],
    points: {
      entry: [0, 12.1], eastEntry: [7.2, 11.6], westEntry: [-7.2, 11.6],
      eastTurn: [7.55, 4.8], bankPost: [5.0, 4.8], hidden: [3.0, 4.3], peek: [0.25, 4.3], middle: [0.2, 0.05],
      westCover: [-7.2, 4.4], westMouth: [-3.65, 3.5], westAlong: [-13, 5.15],
      eastAlong: [14.75, 4.85], eastBack: [14.55, -7.25], centerBack: [0.5, -8.2],
      middleEnd: [0.2, -1.85], northTurn: [1.05, -4.0], westBack: [-6.6, -8.4], westOuter: [-12.6, -12.75],
      westShoulder: [-7.35, -8.4], westBackTurn: [-7.35, -12.75],
    },
    paths: [
      ['entry', 'eastEntry', 'eastTurn', 'bankPost', 'hidden', 'peek', 'middle', 'middleEnd', 'northTurn', 'centerBack'],
      ['entry', 'westEntry', 'westCover', 'westMouth', 'peek'],
      ['centerBack', 'westBack', 'westShoulder', 'westBackTurn', 'westOuter'], ['eastEntry', 'eastAlong', 'eastBack'], ['westEntry', 'westAlong'],
    ],
    destinations: ['eastEntry', 'westEntry', 'bankPost', 'hidden', 'peek', 'middle', 'westCover', 'westMouth',
      'westAlong', 'eastAlong', 'eastBack', 'centerBack', 'westBack', 'westOuter'],
    markings: { bank: ['eastEntry', 'bankPost'] },
    enemies: [
      { at: [5.25, -6.7], route: [[5.4, -4.4], [7.8, -4.65], [8.6, -2.95]], role: 'ricochet', group: 'center', openings: ['middle', 'bankPost', 'eastBack'] },
      { at: [-3.3, -4.7], route: [[-3.15, -2.6], [-2.6, -0.5], [-2.2, 1.3]], role: 'marksman', group: 'center', openings: ['middle', 'westMouth', 'peek'] },
      { at: [-8.9, -4.4], route: [[-7.8, -3.8], [-6.65, -2.4], [-5.8, -2.2]], role: 'marksman', group: 'west', openings: ['westMouth', 'westCover', 'westBack'] },
      { at: [0.5, -12.5], interval: 2.65 },
    ],
  }, mirrored)
}

function checkPocket(game: GameState): string[] {
  const { stage } = game
  const { bankPost, hidden, peek, westCover } = stage.navigation.points
  const bank = game.enemies[0]
  const sight = game.enemies[1]
  if (sightFrom(game, bank, hidden) || !sightFrom(game, bank, peek) ||
    !sightFrom(game, sight, peek, 15) || !drivePathClear(stage, hidden, [peek, westCover], heavy, [])) {
    return ['車体一つ分の横移動と、二方向からの射線が成立しない']
  }
  const shell = planPlayerBankShot({ ...game, player: { ...game.player, ...bankPost } }, bank)
  const ambush = bank.deployment.kind === 'patrol' && planBankShot(game, bank, {
    point: { ...bankPost, y: shellHeight }, heading: Math.PI, turretHeading: Math.PI,
  }, bank.deployment.pursuit?.bankRange ?? 0)
  return shell && ambush ? [] : ['短い側道で双方の跳弾が通らない']
}

function junction(mirrored: boolean): StageCandidate {
  const spineZ = mirrored ? -1.85 : -2.55
  return buildArena({
    name: '広場と狭い区画をまたぐ混成戦',
    instruction: '長い射線の広場と、点滅と反射が重なる区画。最初の一台を倒したら次の開口を選ぶ',
    size: mirrored ? [60, 54] : [57, 51],
    walls: [
      sand(-1.1, 15.2, 11.4, 1.25),
      steel(3.3, spineZ, 1.15, 18.7), sand(11.8, -4.85, 1.2, 14.0),
      sand(19.85, 1.7, 1.25, 10.5), steel(20.25, -12.9, 0.8, 5.4),
      sand(11.8, 9.55, 4.6, 1.2), sand(17.0, -8.35, 4.15, 1.15),
      sand(-11.1, 8.35, 6.2, 1.2), sand(-17.8, 0.65, 6.15, 1.3),
      sand(-9.6, -7.4, 4.65, 1.1), steel(-23.35, -7.5, 0.7, 12.3),
      sand(-3.0, -18.25, 3.5, 1.15), steel(9.0, -22, 7.1, 0.65),
    ],
    points: {
      entry: [-1.0, 21.2], yardEntry: [-10, 18.5], yardScreen: [-11, 12.3], yardStep: [-5.1, 10.25],
      yardAim: [-5.1, 2.7], yardWest: [-23, 6.6], yardRear: [-16.5, -11.4],
      yardSkirt: [-17, 12.1], yardScreenEdge: [-5.1, 12.1], yardCross: [-14.8, -2.65],
      yardInside: [-5.05, -4.8], yardInsideNorth: [-4.95, -10.85], yardNorthElbow: [-4.85, -13.65],
      southJunction: [0.0, 10.5], roomSouth: [8.55, 20.1], roomEntry: [7.1, 16.4], roomApproach: [7.4, 9.8],
      roomMouth: [7.3, 5.25], roomInner: [7.45, -1.3], roomNorth: [7.3, -15.1],
      roomOuterEntry: [22.92, 12.9], roomOuter: [23.15, 0], roomOuterNorth: [22.95, -13.9],
      roomCross: [16.4, 6.35], roomPocket: [15.45, -1.0], roomRearGap: [17.0, -19.8],
      roomSide: [17.0, 10.15], roomFarEdge: [22.8, -18.05],
      northJunction: [0.0, -15.1], northDoorStep: [2.05, -15.1], rearBridge: [2.05, -20.5],
    },
    paths: [
      ['entry', 'yardEntry', 'yardScreen', 'yardScreenEdge', 'yardStep', 'yardAim', 'yardInside', 'yardInsideNorth',
        'yardNorthElbow', 'northJunction', 'northDoorStep', 'rearBridge'],
      ['yardScreen', 'yardSkirt', 'yardWest'], ['yardAim', 'yardCross', 'yardRear'],
      ['yardStep', 'southJunction', 'roomApproach', 'roomMouth'],
      ['entry', 'roomSouth', 'roomEntry', 'roomApproach', 'roomMouth', 'roomInner'],
      ['roomEntry', 'roomOuterEntry', 'roomOuter', 'roomOuterNorth', 'roomFarEdge', 'roomRearGap'],
      ['roomMouth', 'roomCross', 'roomPocket'], ['roomCross', 'roomSide', 'roomOuterEntry'],
      ['northJunction', 'roomNorth'],
    ],
    destinations: ['yardEntry', 'yardScreen', 'yardStep', 'yardAim', 'yardWest', 'yardRear', 'southJunction',
      'roomEntry', 'roomApproach', 'roomMouth', 'roomInner', 'roomNorth', 'roomOuterEntry', 'roomOuter', 'roomOuterNorth',
      'roomCross', 'roomPocket', 'roomRearGap', 'northJunction', 'rearBridge'],
    markings: { corridor: ['roomEntry', 'roomApproach', 'roomMouth'] },
    enemies: [
      { at: [-14.8, -19.35], interval: 2.8 }, { at: [13.0, -18.7] },
      { at: [-9.1, -2.9], route: [[-9.95, -0.9], [-10.9, 3.0], [-9.5, 5.75]], role: 'marksman', group: 'yard', openings: ['yardAim', 'yardStep', 'yardScreen'] },
      { at: [-19.7, -8.6], route: [[-20.4, -6.4], [-20.25, -3.7], [-18.35, -2.2]], role: 'rush', group: 'yard', openings: ['yardWest', 'yardAim', 'yardRear'] },
      { at: [7.45, -7.5], route: [[7.45, -5.1], [7.45, -0.1], [7.3, 4.05]], role: 'rush', group: 'room', openings: ['roomMouth', 'roomApproach', 'southJunction'] },
      { at: [16.7, -14.6], route: [[16.0, -12.3], [15.35, -11.3], [17.6, -11.25]], role: 'ricochet', group: 'room', openings: ['roomRearGap', 'roomNorth', 'roomPocket', 'roomCross'] },
      { at: [26.72, -9.35], route: [[26.7, -7.05], [26.15, -3.8], [25.7, 0.5]], role: 'marksman', group: 'outer', openings: ['roomOuter', 'roomOuterEntry', 'roomCross'] },
      { at: [16.05, -6.05], route: [[16.0, -4.05], [16.1, 0.75], [16.2, 4.75]], role: 'layer', group: 'room', openings: ['roomCross', 'roomPocket', 'roomMouth'] },
      { at: [-8.05, -16.3], route: [[-7.45, -14.0], [-5.2, -11.4], [-4.95, -8.85]], role: 'ricochet', group: 'yard', openings: ['northJunction', 'yardAim', 'yardRear'] },
      { at: [26.25, -21.95], route: [[25.4, -18.7], [24.75, -15.4], [24.9, -13.15]], role: 'layer', group: 'outer', openings: ['roomRearGap', 'roomOuterNorth', 'roomOuter'] },
      { at: [-0.55, -10.35], route: [[-0.55, -8.1], [-0.65, -4.1], [-0.9, 0.35]], role: 'marksman', group: 'yard', openings: ['yardAim', 'southJunction', 'northJunction'] },
    ],
  }, mirrored)
}

function checkJunction(game: GameState): string[] {
  const { stage } = game
  const { yardAim, yardStep, roomMouth, roomInner, roomNorth, northJunction, southJunction } = stage.navigation.points
  if (wallImpact(stage, { ...yardAim, y: 0 }, { ...roomMouth, y: 0 }, heavy) === null ||
    !findDrivePath(stage, yardStep, roomMouth, heavy, []).length ||
    !findDrivePath(stage, roomNorth, northJunction, heavy, []).length ||
    !findDrivePath(stage, roomMouth, southJunction, heavy, []).length) {
    return ['両区画の仕切りと南北の連絡路を確保できない']
  }
  const yard = game.enemies[2]
  const room = game.enemies[4]
  const positions = room.deployment.kind === 'patrol'
    ? room.deployment.stops.map((name) => ({ ...room, ...stage.navigation.points[name] })) : [room]
  if (!sightFrom(game, yard, yardAim, 18) || sightFrom(game, yard, roomInner) ||
    !positions.some((post) => sightFrom(game, post, roomMouth, 7)) || sightFrom(game, room, yardAim) ||
    !game.enemies.some((enemy) => enemy.deployment.kind === 'patrol' && enemy.deployment.role === 'layer' &&
      enemy.deployment.stops.some((name) => Math.hypot(stage.navigation.points[name].x - roomMouth.x,
        stage.navigation.points[name].z - roomMouth.z) < 11))) {
    return ['広場の高速直射と、狭い区画での突撃・敷設の射点を分けられない']
  }
  return []
}

export const finalMissionConcepts: readonly StageConcept[] = [
  concept('generated-plaza', plaza, [
    { name: '広場の高速直射', roles: {} },
    { name: '横断路への突撃', roles: { 3: 'layer', 6: 'rush', 7: 'ricochet' } },
  ], checkPlaza),
  concept('generated-circuit', circuit, [
    { name: '内周を追う突撃', roles: {} },
    { name: '連絡口への敷設', roles: { 4: 'layer', 8: 'marksman' } },
  ], checkCircuit),
  concept('generated-partitions', partitions, [
    { name: '仕切り際の敷設', roles: {} },
    { name: '開口の高速直射', roles: { 2: 'rush', 5: 'marksman' } },
  ], checkPartitions, advancePosts('中央の巡回を前進', [3, 5])),
  concept('generated-pocket', pocket, [
    { name: '二方向の高速直射', roles: {} },
    { name: '反射弾が重なる', roles: { 2: 'ricochet' } },
  ], checkPocket, advancePosts('近い砲塔を前進', [0, 2])),
  concept('generated-junction', junction, [
    { name: '広場の高速直射と区画の敷設', roles: {} },
    { name: '広場の反射と高速直射', roles: { 3: 'marksman', 10: 'ricochet' } },
  ], checkJunction, advancePosts('区画の巡回を前進', [4, 7])),
]
