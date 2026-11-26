import { lateMissionConcepts } from './late-missions.ts'
import { finalMissionConcepts } from './final-missions.ts'
import { advancedDeployment, applyEncounter, encounterConcept, standardDeployment } from './encounter-variants.ts'
import { expandBattle } from './encounters.ts'
import { config } from './config.ts'
import type { CampaignMission, Location, PatrolDeployment, StageDefinition } from './config.ts'
import { findDrivePath, tankBlockers } from './course.ts'
import { advance, fire, planShot, traceAim } from './game.ts'
import type { EnemyState, GameState, Point3 } from './game.ts'
import { pursuitConcept } from './pursuit-concept.ts'
import type { StageCandidate, StageConcept } from './stage-generator.ts'
import { generateStage } from './stage-generator.ts'
import { vehicles } from './vehicles.ts'
import { planPlayerBankShot, visiblePlayer } from './weapons.ts'

function sentry(x: number, z: number, heading: number) {
  return { kind: 'sentry', spawn: { x, z, heading }, shotInterval: 2.75 } as const
}

function patrol(x: number, z: number, heading: number, stops: readonly string[]): PatrolDeployment {
  return {
    ...config.missions[1].enemies[1],
    spawn: { x, z, heading },
    stops,
    startStop: 0,
  }
}

interface CrossfireSite {
  name: string
  halfWidth: number
  halfDepth: number
  entryX: number
  gapX: readonly [number, number]
  coverEnds: readonly [number, number]
  guards: readonly [Location, Location]
  wingCoverAcross?: boolean
}

function crossfire({
  name, halfWidth, halfDepth, entryX, gapX: [westX, eastX],
  coverEnds: [westEnd, eastEnd], guards: [westGuard, eastGuard], wingCoverAcross = false,
}: CrossfireSite): StageCandidate {
  const westLane = Math.min(-8.6, westX - 3.45)
  const eastLane = Math.max(8.6, eastX + 3.45)
  const opening = (westX + eastX) / 2
  const outerWest = -halfWidth + 3.3
  const outerEast = halfWidth - 3.3
  const westStops = ['westSide', 'westRear', 'westFar']
  const eastStops = ['eastSide', 'eastRear', 'eastFar']
  const crossPatrol = (x: number, stops: readonly string[]): PatrolDeployment => ({
    ...patrol(x, -2.5, 0, stops),
    pursuit: { ...config.missions[1].enemies[1].pursuit, tactics: { group: 'crossfire',
      openings: [...stops, 'westPass', 'eastPass', 'westCover', 'eastCover', 'mouth'] } },
  })
  const stage: StageDefinition = {
    name: '交差する射線',
    instruction: '開口の砲塔と両側道の巡回を見て、次の土嚢へ退く',
    halfWidth, halfDepth, surroundingHeight: -0.98,
    walls: [
      { x: entryX, z: 10.2, width: 10.2, depth: 1.2, height: 1.85, material: 'breakable' },
      { x: westX, z: (westEnd - 0.55) / 2, width: 1.15, depth: westEnd + 0.55, height: 1.75, material: 'breakable' },
      { x: eastX, z: (eastEnd + 0.15) / 2, width: 1.15, depth: eastEnd - 0.15, height: 1.75, material: 'breakable' },
      { x: outerWest + 3, z: 3.6, width: 1.1, depth: 3.2, height: 1.85, material: 'breakable' },
      { x: outerEast - 3, z: 3.6, width: 1.1, depth: 3.2, height: 1.85, material: 'breakable' },
      { x: opening, z: -4.8, width: 3.8, depth: 1.15, height: 1.8, material: 'breakable' },
    ],
    navigation: {
      points: {
        westEntry: { x: entryX - 8.05, z: 13.6 },
        eastEntry: { x: entryX + 8.05, z: 13.6 },
        westPass: { x: Math.min(westLane, entryX - 8.05), z: 7.25 },
        eastPass: { x: Math.max(eastLane, entryX + 8.05), z: 7.25 },
        westCover: { x: westLane, z: 6.6 },
        eastCover: { x: eastLane, z: 6.6 },
        mouth: { x: opening, z: 6.6 },
        exposed: { x: opening, z: 3.9 },
        westFar: { x: outerWest, z: -5.6 },
        westSide: { x: outerWest, z: 3.6 },
        westRear: { x: outerWest, z: 8.7 },
        eastFar: { x: outerEast, z: -5.6 },
        eastSide: { x: outerEast, z: 3.6 },
        eastRear: { x: outerEast, z: 8.7 },
      },
      links: [
        { from: 'westEntry', to: 'westPass' }, { from: 'eastEntry', to: 'eastPass' },
        { from: 'westPass', to: 'westCover' }, { from: 'eastPass', to: 'eastCover' },
        { from: 'westCover', to: 'mouth' }, { from: 'eastCover', to: 'mouth' },
        { from: 'mouth', to: 'exposed' },
        { from: 'westEntry', to: 'eastEntry' },
        { from: 'westEntry', to: 'westRear' }, { from: 'eastEntry', to: 'eastRear' },
        { from: 'westSide', to: 'westFar' }, { from: 'eastSide', to: 'eastFar' },
        { from: 'westSide', to: 'westRear' }, { from: 'eastSide', to: 'eastRear' },
      ],
    },
    markings: {},
  }
  const candidate: StageCandidate = {
    name, destinations: ['westCover', 'eastCover', 'exposed', 'westEntry', 'eastEntry'],
    mission: {
      number: 0, label: '生成訓練', stage,
      playerSpawn: { x: entryX, z: 14, heading: Math.PI },
      enemies: [
        sentry(westGuard.x, westGuard.z, 0.5), sentry(eastGuard.x, eastGuard.z, -0.5),
        crossPatrol(outerWest, westStops), crossPatrol(outerEast, eastStops),
      ],
    },
  }
  const offset = Math.sign(entryX)
  return expandBattle({
    ...candidate, breach: { wall: 0, from: candidate.mission.playerSpawn, to: { x: entryX, z: 6.6 } },
  }, {
    halfWidth: halfWidth + 5, halfDepth: halfDepth + 3, roles: ['marksman', 'rush'],
    walls: [
      { x: -offset * 5.2, z: -halfDepth + 1, width: 9.5, depth: 0.65, height: 2.8, material: 'reflective' },
      { x: offset * (wingCoverAcross ? 17 : 17.8), z: -9.8, width: wingCoverAcross ? 3.1 : 1.1, depth: wingCoverAcross ? 1.1 : 4.7, height: 2.15, material: 'breakable' },
    ],
    wings: [
      {
        role: 'ricochet', spawn: { x: -offset * 13, z: -halfDepth - 0.6, heading: 0 },
        stops: [{ x: -offset * 15.9, z: -halfDepth - 0.6 }, { x: -offset * 18.8, z: -halfDepth - 0.6 },
          { x: -offset * 20.7, z: -12.3 }], opening: offset > 0 ? 'westFar' : 'eastFar',
      },
      {
        role: 'layer', spawn: { x: offset * 20.5, z: -13.4, heading: 0 },
        stops: [{ x: offset * 21.1, z: -10 }, { x: offset * 21.3, z: -4.5 },
          { x: offset * 22.1, z: 0.3 }], opening: offset > 0 ? 'eastFar' : 'westFar',
      },
    ],
  })
}

interface BankSite {
  name: string
  halfWidth: number
  halfDepth: number
  side: -1 | 1
  coverWidth: number
  guard: Location
  plate: Location
  plateLength: number
  wingPlateAcross?: boolean
  shot: Location
}

function bankPatrol(flank: number): PatrolDeployment {
  const rover = patrol(flank, -10.2, 0, ['patrolCenter', 'patrolSouth', 'patrolNorth'])
  return {
    ...rover,
    pursuit: {
      ...config.missions[1].enemies[1].pursuit,
      tactics: { openings: ['approach', 'direct', 'patrolCenter', 'patrolSouth', 'flankExit', 'bank', 'guardShot', 'southExit'] },
    },
  }
}

function bank({ name, halfWidth, halfDepth, side, coverWidth, guard, plate, plateLength, shot, wingPlateAcross = false }: BankSite): StageCandidate {
  const flank = -side * (coverWidth / 2 + 3.3)
  const stage: StageDefinition = {
    name: '壁越しの跳弾',
    instruction: '鋼板で奥を狙うか、巡回が近づく前に土嚢の端を回る',
    halfWidth, halfDepth, surroundingHeight: -0.98,
    walls: [
      { x: 0, z: -2.2, width: coverWidth, depth: 1.4, height: 2.45, material: 'breakable' },
      { x: side * plate.x, z: plate.z, width: 0.64, depth: plateLength, height: 3.1, material: 'reflective' },
      { x: side * 7.3, z: 7.3, width: 3.8, depth: 1.1, height: 2, material: 'breakable' },
      { x: -side * 3.15, z: 8.6, width: 3.3, depth: 0.9, height: 1.8, material: 'breakable' },
      { x: side * 9.8, z: -7.2, width: 3.2, depth: 1.05, height: 1.85, material: 'breakable' },
      { x: -side * 4.4, z: -11.7, width: 2.4, depth: 1.05, height: 1.8, material: 'breakable' },
    ],
    navigation: {
      points: {
        bank: { x: side * shot.x, z: shot.z },
        breachExit: { x: side * shot.x, z: -5.04 },
        centerEntry: { x: side * shot.x, z: 12.35 },
        flankExit: { x: flank, z: 12.35 },
        approach: { x: flank, z: shot.z },
        direct: { x: flank, z: -5.7 },
        patrolCenter: { x: flank, z: 0.5 },
        patrolSouth: { x: flank, z: 9.6 },
        patrolNorth: { x: flank, z: -8.7 },
        southExit: { x: side * 11, z: 13 },
        guardShot: { x: side * 11, z: 10.6 },
      },
      links: [
        { from: 'centerEntry', to: 'bank' }, { from: 'centerEntry', to: 'flankExit' },
        { from: 'flankExit', to: 'patrolSouth' }, { from: 'centerEntry', to: 'southExit' },
        { from: 'bank', to: 'approach' }, { from: 'approach', to: 'direct' },
        { from: 'direct', to: 'breachExit' },
        { from: 'approach', to: 'patrolSouth' }, { from: 'direct', to: 'patrolNorth' },
        { from: 'patrolCenter', to: 'patrolSouth' }, { from: 'patrolCenter', to: 'patrolNorth' },
        { from: 'southExit', to: 'guardShot' },
      ],
    },
    markings: {},
  }
  const candidate: StageCandidate = {
    name, destinations: ['bank', 'direct', 'southExit', 'guardShot'],
    mission: {
      number: 0, label: '生成訓練', stage,
      playerSpawn: { x: -side * 0.65, z: 13, heading: Math.PI },
      enemies: [
        sentry(side * guard.x, guard.z, -side * 0.22),
        bankPatrol(flank),
        sentry(side * 11, 4.5, -side * 0.85),
      ],
    },
  }
  return expandBattle({
    ...candidate, breach: { wall: 0, from: stage.navigation.points.bank, to: stage.navigation.points.breachExit },
  }, {
    halfWidth: halfWidth + 5, halfDepth: halfDepth + 3, roles: ['ricochet'],
    walls: [
      { x: side * 19, z: -5.3, width: 1.05, depth: 5.4, height: 2.3, material: 'breakable' },
      { x: -side * 12, z: -1.1, width: 1.1, depth: 4.2, height: 2.15, material: 'breakable' },
      { x: -side * (wingPlateAcross ? 20.5 : 19.2), z: -5.65, width: wingPlateAcross ? 6.6 : 0.7, depth: wingPlateAcross ? 0.7 : 7.1, height: 3.05, material: 'reflective' },
    ],
    wings: [
      {
        role: 'rush', spawn: { x: -side * 15.5, z: -9.6, heading: side * 0.6 },
        stops: [{ x: -side * 15.2, z: -6.5 }, { x: -side * 15.2, z: -0.1 },
          { x: -side * 15.2, z: 6.6 }], opening: 'patrolSouth',
      },
      {
        role: 'layer', spawn: { x: side * 21.8, z: -6.7, heading: -side * 0.65 },
        stops: [{ x: side * 21.8, z: -2 }, { x: side * 19.8, z: 3.8 },
          { x: side * 18.7, z: 9.7 }], opening: 'southExit',
      },
    ],
  })
}

function muzzleBase(game: GameState): Point3 {
  const { x, z } = game.player
  return { x, z, y: vehicles[game.loadout.vehicle].gun.height }
}

function targetPoint(enemy: EnemyState): Point3 {
  return { x: enemy.x, y: 1.04, z: enemy.z }
}

function checkCrossfire(game: GameState): string[] {
  const { stage } = game.mission
  const { exposed, westCover, eastCover, westRear, eastRear } = stage.navigation.points
  const [west, east, westPatrol, eastPatrol] = game.enemies
  if (west?.kind !== 'sentry' || east?.kind !== 'sentry' ||
    westPatrol?.kind !== 'patrol' || eastPatrol?.kind !== 'patrol') return ['見張り型と巡回型が両側に必要']
  if (game.enemies.some((enemy) => visiblePlayer(game, enemy))) return ['出撃地点に射線が通る']
  Object.assign(game.player, exposed)
  const directions = [west, east].map((enemy) => Math.atan2(enemy.x - exposed.x, enemy.z - exposed.z))
  if (!visiblePlayer(game, west) || !visiblePlayer(game, east) ||
    Math.cos(directions[0] - directions[1]) > Math.cos(Math.PI / 6)) {
    return ['開口部で二方向の射線が重ならない']
  }
  for (const [cover, visible, screened, flanker, rear] of [
    [westCover, west, east, westPatrol, westRear],
    [eastCover, east, west, eastPatrol, eastRear],
  ] as const) {
    const path = findDrivePath(stage, exposed, cover, vehicles.heavy.radius, tankBlockers(game, game.player))
    Object.assign(game.player, cover)
    const aim = traceAim(game, muzzleBase(game), targetPoint(visible))
    if (!path.length || visiblePlayer(game, screened) || !visiblePlayer(game, visible) ||
      planShot(game, aim, 0)?.legs[0]?.enemyId !== visible.id) {
      return [`土嚢で ${screened.id} の射線だけを切って戦えない`]
    }
    const initial = { x: flanker.x, z: flanker.z }
    Object.assign(flanker, rear)
    const canFlank = visiblePlayer(game, flanker)
    Object.assign(flanker, initial)
    if (!canFlank) return [`巡回型 ${flanker.id} が側道から土嚢際を狙えない`]
  }
  return []
}

const idle = { throttle: 0, turn: 0 }

function checkBank(game: GameState): string[] {
  const { stage } = game.mission
  const plate = stage.walls.find((wall) => wall.material === 'reflective')
  const [guard, rover, sideGuard] = game.enemies
  if (!plate || guard?.kind !== 'sentry' || rover?.kind !== 'patrol' ||
    sideGuard?.kind !== 'sentry') return ['鋼板、見張り型2台、巡回型1台が必要']
  if (game.enemies.some((enemy) => visiblePlayer(game, enemy))) return ['出撃地点に射線が通る']
  const { bank: shot, direct, patrolCenter } = stage.navigation.points
  if (!findDrivePath(stage, shot, direct, vehicles.heavy.radius, tankBlockers(game, game.player)).length) {
    return ['射点から回り込み先へ行けない']
  }
  Object.assign(game.player, shot)
  Object.assign(rover, patrolCenter)
  if (!visiblePlayer(game, sideGuard) || !visiblePlayer(game, rover)) return ['両側から跳弾の射点を狙えない']
  // Isolate the intended target while checking the predicted and live rounds.
  game.enemies = [guard]
  guard.reloadLeft = 10
  const origin = muzzleBase(game)
  const target = targetPoint(guard)
  const blocked = traceAim(game, origin, target)
  if (blocked.contact !== 'wall' || blocked.wall.material !== 'breakable' || visiblePlayer(game, guard)) {
    return ['射点で直射が土嚢に止まらない']
  }
  fire(game, blocked)
  if (!advance(game, idle, config.shell.lifetime).some((hit) => hit.contact === 'wall') || guard.hp !== config.enemy.maxHp) {
    return ['直射の実弾が土嚢に止まらない']
  }

  Object.assign(game.player, shot)
  const face = plate.x - Math.sign(plate.x) * plate.width / 2
  const ratio = (face - origin.x) / (2 * face - origin.x - target.x)
  const point = { x: face, y: origin.y + (target.y - origin.y) * ratio, z: origin.z + (target.z - origin.z) * ratio }
  const aim = traceAim(game, origin, point)
  const legs = planShot(game, aim, 1)?.legs
  if (aim.contact !== 'wall' || aim.wall !== plate || legs?.length !== 2 ||
    legs[0].contact !== 'bounce' || legs[1].enemyId !== guard.id) return ['狙った鋼板で一反射の弾道が通らない']
  fire(game, aim)
  const hits = advance(game, idle, config.shell.lifetime)
  if (!hits.some((hit) => hit.contact === 'enemy' && hit.enemyId === guard.id && hit.legIndex === 1) ||
    guard.hp !== config.enemy.maxHp - 1) return ['跳弾の実弾と予測が一致しない']

  Object.assign(game.player, direct)
  const directAim = traceAim(game, muzzleBase(game), target)
  if (planShot(game, directAim, 0)?.legs[0]?.enemyId !== guard.id) return ['回り込み先で直射が通らない']
  fire(game, directAim)
  if (!advance(game, idle, config.shell.lifetime).some((hit) => hit.enemyId === guard.id && hit.legIndex === 0)) {
    return ['回り込み先の直射の実弾が当たらない']
  }
  const opened = { ...stage, walls: stage.walls.slice(1) }
  game.stage = opened
  Object.assign(game.player, shot)
  const openedAim = traceAim(game, muzzleBase(game), target)
  if (planShot(game, openedAim, 0)?.legs[0]?.enemyId !== guard.id) return ['主遮蔽を破壊しても跳弾の射点から直射が通らない']
  return []
}

const westSite: CrossfireSite = {
  name: '西寄りの土嚢', halfWidth: 19, halfDepth: 17, entryX: -2,
  gapX: [-4.4, 4.4], coverEnds: [4.1, 3.6], guards: [{ x: -10, z: -9 }, { x: 10.2, z: -8.6 }],
}
const crossWest = crossfire(westSite)
const crossEast = crossfire({
  name: '東寄りの土嚢', halfWidth: 20, halfDepth: 17, entryX: 2.4,
  gapX: [-4.4, 4.4], coverEnds: [3.55, 4.15], guards: [{ x: -10.7, z: -10.3 }, { x: 9.5, z: -8 }],
})
const crossOffset = crossfire({
  name: '東にずれた開口', halfWidth: 21, halfDepth: 18, entryX: 0.6, wingCoverAcross: true,
  gapX: [-5.1, 6.6], coverEnds: [4.25, 4.45], guards: [{ x: -11.6, z: -9.6 }, { x: 9.4, z: -10.1 }],
})

const eastSite: BankSite = {
  name: '右奥の鋼板', halfWidth: 19, halfDepth: 16, side: 1, coverWidth: 10, wingPlateAcross: true,
  guard: { x: 0.5, z: -9.2 }, plate: { x: 15.5, z: -2 }, plateLength: 10, shot: { x: 1.65, z: 5.2 },
}
const bankEast = bank(eastSite)
const bankWest = bank({
  name: '左奥の鋼板', halfWidth: 20, halfDepth: 17, side: -1, coverWidth: 10.8,
  guard: { x: 0.9, z: -9.9 }, plate: { x: 14.4, z: -2.8 }, plateLength: 10.4, shot: { x: 2.6, z: 5.9 },
})
const bankLong = bank({
  name: '幅の広い土嚢', halfWidth: 21, halfDepth: 18, side: 1, coverWidth: 12,
  guard: { x: -1.2, z: -10.8 }, plate: { x: 16.3, z: -3.7 }, plateLength: 12.6, shot: { x: 2.3, z: 4.7 },
})

export const generatedConcepts = [
  {
    id: 'generated-crossfire',
    candidates: [crossWest, crossEast, crossOffset, crossfire({ ...westSite, name: '狭い開口', gapX: [-1.8, 1.8] })],
    fallback: crossWest,
    check: checkCrossfire,
  },
  {
    id: 'generated-bank',
    candidates: [bankEast, bankWest, bankLong, bank({ ...eastSite, name: '手前の短い鋼板', plate: { x: 15.5, z: 4.5 }, plateLength: 6 })],
    fallback: bankEast,
    check: checkBank,
  },
  pursuitConcept,
] as const satisfies readonly StageConcept[]

const pursuitRosters = [
  { name: '突撃主体', roles: { 4: 'rush' } },
  { name: '跳弾・敷設主体', roles: { 0: 'ricochet', 4: 'layer', 6: 'marksman' } },
] as const

export function pursuitComparison(lineup: string | null, positions: string | null): StageConcept {
  const roster = pursuitRosters[lineup === 'bank' ? 1 : 0]
  const deployment = positions === 'advanced' ? advancedDeployment : standardDeployment
  const candidate = applyEncounter(pursuitConcept.fallback, deployment, roster)
  return {
    ...pursuitConcept, id: 'formation-comparison', candidates: [candidate], fallback: candidate,
  }
}

const originalBankCampaign = encounterConcept(generatedConcepts[1], [standardDeployment, advancedDeployment], [
  { name: '鋼板を守る', roles: {} }, { name: '射点へ急襲', roles: { 1: 'rush', 3: 'marksman' } },
])

function reviseBankExit(candidate: StageCandidate): StageCandidate {
  const { mission } = candidate
  const { stage } = mission
  const side = Math.sign(stage.navigation.points.southExit.x)
  const walls = stage.walls.map((wall, index) => index === 2
    ? { ...wall, x: side * 6.8, z: 9, width: 4.2 } : wall)
  return { ...candidate, mission: { ...mission, stage: { ...stage, walls } } }
}

const bankExitTerrain: StageConcept = {
  ...originalBankCampaign,
  candidates: originalBankCampaign.candidates.map(reviseBankExit),
  fallback: reviseBankExit(originalBankCampaign.fallback),
}

function enableCounterfire(candidate: StageCandidate): StageCandidate {
  const { mission } = candidate
  const enemies = mission.enemies.map((enemy, index) => {
    if ((index !== 1 && index !== 4) || enemy.kind !== 'patrol' || !enemy.pursuit?.tactics) return enemy
    return { ...enemy, pursuit: { ...enemy.pursuit, tactics: { ...enemy.pursuit.tactics, group: 'bankFlanks' } } }
  })
  return { ...candidate, mission: { ...mission, enemies, counterfire: true } }
}

const bankExitCounterfire: StageConcept = {
  ...bankExitTerrain,
  candidates: bankExitTerrain.candidates.map(enableCounterfire),
  fallback: enableCounterfire(bankExitTerrain.fallback),
}

export function compareBankExit(revision: string | null): StageConcept {
  return revision === 'before' ? originalBankCampaign : revision === 'terrain' ? bankExitTerrain : bankExitCounterfire
}

function withCrossfirePlate(candidate: StageCandidate): StageCandidate {
  const { mission } = candidate
  const { stage } = mission
  const entry = mission.playerSpawn.x
  const x = Math.abs(entry) < 1 ? 8.5 : -Math.sign(entry) * 5.4
  const plate = { x, z: 11, width: 4.5, depth: 0.68, height: 3.1, material: 'reflective' } as const
  const flank = x < 0 ? 'westPass' : 'eastPass'
  const points = { ...stage.navigation.points, crossfireBank: stage.navigation.points[flank] }
  return {
    ...candidate,
    destinations: [...candidate.destinations, 'crossfireBank'],
    mission: { ...mission, stage: { ...stage, walls: [...stage.walls, plate], navigation: { ...stage.navigation, points } } },
  }
}

const crossfireCampaign: StageConcept = {
  ...generatedConcepts[0],
  candidates: generatedConcepts[0].candidates.map(withCrossfirePlate),
  fallback: withCrossfirePlate(generatedConcepts[0].fallback),
  check: (game) => {
    const start = { ...game.player }
    const issues = checkCrossfire(game)
    if (issues.length) return issues
    const player = { ...start, ...game.stage.navigation.points.crossfireBank }
    const probe = { ...game, player }
    const local = game.stage.walls.at(-1)!
    const tacticalBank = game.enemies.slice(0, 2).some((enemy) => {
      const aim = traceAim(probe, muzzleBase(probe), targetPoint(enemy))
      if (planShot(probe, aim, 0)?.legs[0]?.enemyId === enemy.id) return false
      const shot = planPlayerBankShot(probe, enemy)
      return shot && Math.abs(shot.point.x - local.x) <= local.width / 2 &&
        Math.abs(shot.point.z - local.z) <= local.depth / 2 + 1e-6
    })
    return tacticalBank ? [] : ['側道手前の鋼板で遮られた方の見張りを狙えない']
  },
}

const campaignVariants: Readonly<Record<string, StageConcept>> = {
  'generated-bank': bankExitCounterfire,
  'generated-crossfire': encounterConcept(crossfireCampaign, [standardDeployment, advancedDeployment], [
    { name: '側道の高速直射', roles: {} }, { name: '開口への二重突撃', roles: { 2: 'rush', 5: 'marksman' } },
  ]),
  'generated-pursuit': encounterConcept(pursuitConcept, [standardDeployment, advancedDeployment], [
    { name: '混成', roles: {} }, ...pursuitRosters,
  ]),
}

export function campaignConcept(id: string): StageConcept | undefined {
  return campaignVariants[id] ?? lateMissionConcepts.find((concept) => concept.id === id)
    ?? finalMissionConcepts.find((concept) => concept.id === id)
}

export function resolveMission(entry: CampaignMission, seed: number, practice?: StageConcept, classic = false) {
  const concept = 'conceptId' in entry ? campaignConcept(entry.conceptId) : practice
  if (!concept) {
    if ('conceptId' in entry) throw new Error(`未登録の生成コンセプト: ${entry.conceptId}`)
    return { mission: entry, generation: undefined }
  }
  const generation = generateStage(concept, seed)
  const definition = generation.candidate.mission
  const hasTactics = definition.enemies.some((enemy) => enemy.kind === 'patrol' && enemy.pursuit?.tactics)
  const variants = generation.candidate.variants
  const practiceMission = hasTactics ? {
    ...definition,
    label: variants && !classic ? `${variants.roster}・${variants.deployment}` : classic ? '比較訓練・旧AI' : '比較訓練・新AI',
    enemies: classic ? definition.enemies.map((enemy) =>
      enemy.kind === 'patrol' && enemy.pursuit?.tactics
        ? { ...enemy, pursuit: { ...enemy.pursuit, tactics: undefined } } : enemy) : definition.enemies,
  } : definition
  const mission = entry.number === 0
    ? practiceMission
    : { ...definition, number: entry.number, label: undefined }
  return { mission, generation: { concept: concept.id, ...generation } }
}
