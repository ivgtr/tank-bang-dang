import type { StageSelection } from './stage-data.ts'
import type { PaintId, VehicleId } from './vehicles.ts'

export interface Location {
  x: number
  z: number
}

export interface StageLink {
  from: string
  to: string
  via?: readonly Location[]
}

export interface StageWall extends Location {
  id?: string
  form?: 'barrier' | 'shutter'
  width: number
  depth: number
  height: number
  material: 'reflective' | 'breakable'
}

export interface FloorArea extends Location {
  id: string
  width: number
  depth: number
  material: 'concrete' | 'service'
}

export interface StageDefinition {
  name: string
  instruction: string
  halfWidth: number
  halfDepth: number
  surroundingHeight: number
  walls: readonly StageWall[]
  floorAreas?: readonly FloorArea[]
  navigation: {
    points: Readonly<Record<string, Location>>
    links: readonly StageLink[]
  }
  markings: Readonly<Record<string, { color: string; points: readonly (readonly [number, number])[] }>>
}

export type Spawn = Location & { heading: number }

interface FormationLayout {
  name: string
  spawns: Readonly<Partial<Record<number, Spawn>>>
}

export interface PursuitSettings {
  detectionRange: number
  fieldOfView: number
  fireRange: number
  bankRange: number
  bankMode?: 'suppress'
  tactics?: { group?: string; openings: readonly string[]; flankByReflection?: boolean }
  speed: number
  searchTime: number
  blockedTimeout: number
}

export interface SentryTracking {
  turnDegreesPerSecond: number
  aimToleranceDegrees: number
}

export const patrolRoles = {
  rush: { name: '突撃型', vehicle: 'medium', paint: 'brick', speed: 25, reflections: 0,
    cue: { color: '#ff5742', fromHz: 385, toHz: 630 } },
  marksman: { name: '高速直射型', vehicle: 'light', paint: 'slate', speed: 40, reflections: 0,
    cue: { color: '#6edcff', fromHz: 680, toHz: 1280 } },
  ricochet: { name: '跳弾型', vehicle: 'heavy', paint: 'forest', speed: 29, reflections: 2,
    cue: { color: '#b5a1ff', fromHz: 920, toHz: 690 } },
  layer: { name: '敷設型', vehicle: 'medium', paint: 'sand', speed: 23, reflections: 0,
    cue: { color: '#f7cc69', fromHz: 520, toHz: 390 } },
} as const satisfies Record<string, EnemyAppearance & { speed: number; reflections: number }>

export type PatrolRole = keyof typeof patrolRoles

export type EnemyDeployment = {
  dataId?: string
  spawn: Spawn
  shotInterval: number
} & (
  | { kind: 'sentry'; tracking?: SentryTracking; relocate?: boolean }
  | {
    kind: 'patrol'
    role?: PatrolRole
    stops: readonly string[]
    startStop: number
    returnWeight: number
    speed: number
    stopTime: number
    pursuit?: PursuitSettings
  }
)

export interface MissionDefinition {
  number: number
  label?: string
  stage: StageDefinition
  playerSpawn: Spawn
  playerMaxHp?: number
  enemyMaxHp?: number
  projectileRules?: 'legacy' | 'interception'
  counterfire?: boolean
  enemyAim?: 'fixed'
  enemies: readonly EnemyDeployment[]
  aiSeed?: number
  selection?: StageSelection
  formations?: readonly [FormationLayout, ...FormationLayout[]]
}

export type CampaignMission = MissionDefinition | { number: number; conceptId: string }

interface EnemyAppearance {
  name: string
  vehicle: VehicleId
  paint: PaintId
  cue: { color: string; fromHz: number; toHz: number }
}

const enemyTypes = {
  sentry: {
    name: '見張り型',
    vehicle: 'heavy',
    paint: 'sand',
    scanRange: 0.8,
    scanRate: 1.55,
    scanTurnDegreesPerSecond: 145,
    postShotHold: 2.5,
    cue: { color: '#ff8068', fromHz: 480, toHz: 605 },
  },
  patrol: {
    name: '巡回型',
    vehicle: 'light',
    paint: 'slate',
    cue: { color: '#b5a1ff', fromHz: 920, toHz: 690 },
  },
} satisfies Record<EnemyDeployment['kind'], EnemyAppearance & { scanRange?: number; scanRate?: number; scanTurnDegreesPerSecond?: number; postShotHold?: number }>

const westNorthSandbags = { x: -12.7, z: -8, width: 1.2, depth: 8.7, height: 3.3, material: 'breakable' } satisfies StageWall

export const stages = {
  reflectionRange: {
    name: '反射壁訓練場',
    instruction: '鋼板で跳弾、土嚢で射線を切り、連絡路で進路を変える',
    halfWidth: 24,
    halfDepth: 18,
    surroundingHeight: -0.98,
    walls: [
      { x: -0.7, z: 8.8, width: 8.6, depth: 1.4, height: 1.68, material: 'breakable' },
      { x: 3.4, z: -0.5, width: 8.4, depth: 1.4, height: 1.7, material: 'reflective' },
      { x: -1.6, z: -8.4, width: 7.2, depth: 1.4, height: 1.72, material: 'breakable' },
      { x: -12.7, z: 8.65, width: 1.2, depth: 5.9, height: 3.3, material: 'breakable' },
      westNorthSandbags,
      { x: 10.8, z: -5.6, width: 6, depth: 1.3, height: 1.72, material: 'breakable' },
      { x: 20.4, z: 1.1, width: 0.64, depth: 4.6, height: 3.3, material: 'reflective' },
      { x: 20.4, z: -9.6, width: 0.64, depth: 8, height: 3.3, material: 'reflective' },
      { x: 8.25, z: -9, width: 0.7, depth: 4, height: 2.65, material: 'reflective' },
    ],
    navigation: {
      points: {
        westSouth: { x: -16.8, z: 4.2 },
        westNorth: { x: -16.8, z: -12.1 },
        westLink: { x: -9, z: 2.8 },
        southLane: { x: -17.7, z: 13.7 },
        southCover: { x: -7.8, z: 12.2 },
        midLane: { x: -8.2, z: -5.1 },
        northLane: { x: -8.0, z: -14.7 },
        northFlank: { x: -17.2, z: -15 },
      },
      links: [
        { from: 'westSouth', to: 'westNorth' },
        { from: 'westSouth', to: 'westLink' },
        { from: 'westNorth', to: 'westLink', via: [{ x: -19.5, z: -8.0 }, { x: -19.5, z: 2.8 }] },
        { from: 'westSouth', to: 'southLane' },
        { from: 'southLane', to: 'southCover' },
        { from: 'southCover', to: 'westLink' },
        { from: 'westLink', to: 'midLane' },
        { from: 'midLane', to: 'northLane' },
        { from: 'northLane', to: 'northFlank' },
        { from: 'northFlank', to: 'westNorth' },
      ],
    },
    markings: {
      cross: { color: '#b7b09b', points: [[-17.7, 3.1], [16.3, 3.1]] },
      center: { color: '#898062', points: [[-1.0, 14], [-7.8, 12.2], [-7.8, 3.1], [-3.8, 3.1], [-3.8, -4.4], [5.1, -4.4], [5.1, -10.5]] },
      left: { color: '#ba8850', points: [[-3.2, 15.15], [-17.7, 14.4], [-17.7, -15.55], [-8.3, -15.55]] },
      right: { color: '#5a9999', points: [[2.7, 14.8], [15.6, 12.8], [15.6, 3.5], [15.2, -3.2]] },
    },
  },
  supplyYard: {
    name: '資材置き場（仮）',
    instruction: '左の曲がり角で巡回型を待つか、連絡口を渡って右の鋼板から見張り型を狙う',
    halfWidth: 20,
    halfDepth: 16,
    surroundingHeight: -0.98,
    walls: [
      { x: 0, z: -8.9, width: 1.2, depth: 14.2, height: 3.3, material: 'breakable' },
      { x: 0, z: 10.4, width: 1.2, depth: 11.2, height: 3.3, material: 'breakable' },
      { x: -10, z: 7.8, width: 7, depth: 1.25, height: 2.8, material: 'breakable' },
      { x: -10, z: -3, width: 1.2, depth: 8, height: 2.7, material: 'breakable' },
      { x: 7.8, z: -3.7, width: 8.8, depth: 1.35, height: 2.9, material: 'breakable' },
      { x: 5, z: 5.2, width: 8.8, depth: 1.2, height: 2.8, material: 'breakable' },
      { x: 18.5, z: -3.6, width: 0.64, depth: 12.2, height: 3.3, material: 'reflective' },
    ],
    navigation: {
      points: {
        entry: { x: -9.5, z: 12.2 },
        westApproach: { x: -16, z: 11 },
        westBend: { x: -16, z: 3.6 },
        westRear: { x: -16, z: -10.5 },
        stackRear: { x: -6.8, z: -10.5 },
        stackFront: { x: -6.8, z: 3.6 },
        gateApproach: { x: -3.6, z: 11 },
        westGate: { x: -3.6, z: 1.6 },
        eastGate: { x: 3.6, z: 1.6 },
        eastTurn: { x: 12, z: 1.6 },
        eastShot: { x: 12, z: 7.7 },
        eastBypass: { x: 15.2, z: 0 },
        eastRear: { x: 15.2, z: -8.5 },
      },
      links: [
        { from: 'entry', to: 'westApproach' },
        { from: 'entry', to: 'gateApproach' },
        { from: 'westApproach', to: 'westBend' },
        { from: 'westBend', to: 'westRear' },
        { from: 'westRear', to: 'stackRear' },
        { from: 'stackRear', to: 'stackFront' },
        { from: 'stackFront', to: 'westBend' },
        { from: 'stackFront', to: 'westGate' },
        { from: 'gateApproach', to: 'westGate' },
        { from: 'westGate', to: 'eastGate' },
        { from: 'eastGate', to: 'eastTurn' },
        { from: 'eastTurn', to: 'eastShot' },
        { from: 'eastShot', to: 'eastBypass' },
        { from: 'eastBypass', to: 'eastRear' },
      ],
    },
    markings: {
      west: { color: '#ba8850', points: [[-10, 12.6], [-15.7, 11.1], [-15.7, 4.1], [-15.7, -7.8]] },
      east: { color: '#5a9999', points: [[-8.7, 12.7], [-3.6, 11], [-3.6, 1.6], [12, 1.6], [12, 7.7]] },
    },
  },
  pursuitYard: {
    name: '追跡試験場',
    instruction: '長い壁を回り、巡回型の視線を切る',
    halfWidth: 11,
    halfDepth: 11,
    surroundingHeight: -0.75,
    walls: [
      { x: 0, z: 0.6, width: 1.0, depth: 11.4, height: 3.6, material: 'breakable' },
      { x: 6.9, z: 3.4, width: 4.8, depth: 1.15, height: 2.8, material: 'breakable' },
      { x: 10, z: -3.1, width: 0.65, depth: 6, height: 3.2, material: 'reflective' },
    ],
    navigation: {
      points: {
        watchNorth: { x: -5.8, z: -6.6 },
        watchSouth: { x: -5.8, z: 2.8 },
        westTip: { x: -3, z: 8.6 },
        eastTip: { x: 2.8, z: 8.6 },
        eastPass: { x: 2.7, z: 1.4 },
        eastNorth: { x: 3.2, z: -7.5 },
      },
      links: [
        { from: 'watchNorth', to: 'watchSouth' },
        { from: 'watchSouth', to: 'westTip' },
        { from: 'westTip', to: 'eastTip' },
        { from: 'eastTip', to: 'eastPass' },
        { from: 'eastPass', to: 'eastNorth' },
        { from: 'eastNorth', to: 'watchNorth', via: [{ x: -2.3, z: -7.5 }] },
      ],
    },
    markings: {
      bend: { color: '#b7b09b', points: [[-5.8, 8.6], [2.8, 8.6], [2.7, 1.4], [3.2, -7.5]] },
    },
  },
  bankYard: {
    name: '跳弾試験場',
    instruction: '横長の壁に隠れ、紫の反射点から伸びる予告線を避ける',
    halfWidth: 11,
    halfDepth: 11,
    surroundingHeight: -0.75,
    walls: [
      { x: 1.35, z: 3.6, width: 5.3, depth: 0.9, height: 2.6, material: 'breakable' },
      { x: 9.1, z: 3.9, width: 0.65, depth: 11, height: 3.3, material: 'reflective' },
    ],
    navigation: {
      points: {
        northWest: { x: -5.5, z: -4.5 },
        nearCover: { x: -5.5, z: 0.2 },
        eastPocket: { x: 6.2, z: 0.9 },
        southPocket: { x: 6.2, z: 7.7 },
        southWest: { x: -5.5, z: 7.7 },
      },
      links: [
        { from: 'northWest', to: 'nearCover' },
        { from: 'nearCover', to: 'eastPocket' },
        { from: 'eastPocket', to: 'southPocket' },
        { from: 'southPocket', to: 'southWest' },
        { from: 'southWest', to: 'nearCover' },
      ],
    },
    markings: {
      lane: { color: '#b7b09b', points: [[-5.5, 8.5], [6.2, 8.5]] },
    },
  },
} as const satisfies Record<string, StageDefinition>

const missionOneRange: StageDefinition = {
  ...stages.reflectionRange,
  walls: stages.reflectionRange.walls.flatMap((wall) => wall === westNorthSandbags ? [
    { ...westNorthSandbags, z: -6.9, depth: 6.5 },
    { ...westNorthSandbags, z: -11.25, depth: 2.2, height: 1.75 },
  ] : [wall]),
}

const rangeSpawn = { x: 0, z: 14, heading: Math.PI }
const pursuit = { detectionRange: 16, fieldOfView: 110, fireRange: 8.5, bankRange: 30, speed: 5.1, searchTime: 4.0, blockedTimeout: 1.2 }
export const patrolDefaults = {
  returnWeight: 0.2, speed: 4.5, stopTime: 3.2, shotInterval: 3, pursuit,
} as const

export const config = {
  player: {
    maxHp: 4,
  },
  equipment: {
    stabilizers: { deployTime: 0.28, retractTime: 0.14, recoilMultiplier: 0.24 },
    armor: { frontHalfAngle: 52 },
    mine: { armTime: 0.32, triggerRadius: 2.3, blastRadius: 3.5, enemyArmTime: 0.75, enemyFuse: 0.55, damage: 2 },
    smoke: { duration: 5.2, radius: 3.2, height: 2.6 },
  },
  enemy: {
    maxHp: 3,
    warningTime: 0.72,
    bankWarningTime: 1.1,
    warningLeadTime: 0.16,
    directAim: { sampleTime: 0.14, minSampleTime: 0.075, maxAhead: 2.3, maxSeconds: 0.55 },
    sentryWatch: { holdTime: 2.2, repeatDistance: 2.1 },
    flank: { minimumCommitment: 1.25, arrivalMargin: 0.35, retargetDistance: 5, visibleGraceTime: 0.28 },
    hitCheck: {
      turnDegreesPerSecond: 360,
      holdTime: 1.25,
      advanceTime: 1,
      advanceSpeed: 3.2,
      extraSightRange: 10,
      counterfireRangeBonus: 5,
    },
    maneuvers: {
      sentry: { postSpeed: 3.9, fallbackDistance: 3.8 },
      rush: { burstSize: 3, burstInterval: 0.26 },
      layer: { deployTime: 0.65, interval: 5, limit: 2 },
    },
    shellSpeed: 25,
    types: enemyTypes,
  },
  missions: [
    {
      number: 1,
      stage: missionOneRange,
      playerSpawn: rangeSpawn,
      enemies: [{
        kind: 'sentry', relocate: true,
        spawn: { x: 6.6, z: -13.2, heading: -0.3 },
        shotInterval: 2.05,
        tracking: { turnDegreesPerSecond: 145, aimToleranceDegrees: 3 },
      }],
    },
    {
      number: 2,
      stage: stages.reflectionRange,
      playerSpawn: rangeSpawn,
      enemies: [
        { kind: 'sentry', relocate: true, spawn: { x: 6.6, z: -13.2, heading: -0.3 }, shotInterval: 2.65 },
        {
          kind: 'patrol',
          spawn: { x: -16.8, z: -5.8, heading: 0 },
          stops: ['westSouth', 'westNorth', 'westLink'],
          startStop: 0,
          ...patrolDefaults,
        },
        { kind: 'sentry', relocate: true, spawn: { x: -4.5, z: 5.5, heading: -0.3 }, shotInterval: 3.1 },
      ],
    },
    {
      number: 3,
      stage: stages.supplyYard,
      playerSpawn: { ...stages.supplyYard.navigation.points.entry, heading: Math.PI },
      enemies: [
        { kind: 'sentry', relocate: true, spawn: { x: 7.2, z: -10.4, heading: 0 }, shotInterval: 2.65 },
        {
          kind: 'patrol',
          spawn: { ...stages.supplyYard.navigation.points.westRear, heading: 0 },
          stops: ['westBend', 'westRear', 'stackRear', 'stackFront'],
          startStop: 1,
          returnWeight: 0.2,
          speed: 4.5,
          stopTime: 1.9,
          shotInterval: 3,
          pursuit,
        },
        { kind: 'sentry', relocate: true, spawn: { x: 16, z: 9.4, heading: -1.75 }, shotInterval: 2.65 },
      ],
    },
  ] as const satisfies readonly MissionDefinition[],
  generatedMissions: [
    { number: 4, conceptId: 'generated-bank' },
    { number: 5, conceptId: 'generated-crossfire' },
    { number: 6, conceptId: 'generated-pursuit' },
    { number: 7, conceptId: 'generated-first-strike' },
    { number: 8, conceptId: 'generated-districts' },
    { number: 9, conceptId: 'generated-escape' },
    { number: 10, conceptId: 'generated-overlap' },
    { number: 11, conceptId: 'generated-plaza' },
    { number: 12, conceptId: 'generated-circuit' },
    { number: 13, conceptId: 'generated-partitions' },
    { number: 14, conceptId: 'generated-pocket' },
    { number: 15, conceptId: 'generated-junction' },
  ],
  practiceMissions: [{
    id: 'chase',
    mission: {
      number: 0,
      label: '追跡テスト',
      stage: stages.pursuitYard,
      playerSpawn: { x: -5.8, z: 8.6, heading: Math.PI },
      enemies: [{
        kind: 'patrol', spawn: { x: -5.8, z: -5.3, heading: 0 },
        stops: ['watchSouth', 'watchNorth'], startStop: 0,
        returnWeight: 0.2, speed: 4.5, stopTime: 2.8, shotInterval: 3.0, pursuit,
      }],
    } satisfies MissionDefinition,
  }, {
    id: 'bank',
    mission: {
      number: 0,
      label: '跳弾テスト',
      stage: stages.bankYard,
      playerSpawn: { x: -5.5, z: 8.5, heading: Math.PI },
      enemies: [{
        kind: 'patrol', spawn: { x: -5.5, z: -4.5, heading: 0 },
        stops: ['nearCover', 'northWest'], startStop: 0,
        returnWeight: 0.2, speed: 4.5, stopTime: 2.8, shotInterval: 3.0, pursuit,
      }],
    } satisfies MissionDefinition,
  }, {
    id: 'formation',
    mission: {
      number: 0,
      label: '編成テスト',
      stage: stages.reflectionRange,
      playerSpawn: rangeSpawn,
      formations: [
        { name: 'A', spawns: {} },
        { name: 'B', spawns: { 0: { x: -1.7, z: -4.1, heading: -0.27 } } },
      ],
      enemies: [
        { kind: 'sentry', spawn: { x: 6.6, z: -13.2, heading: -0.3 }, shotInterval: 2.65 },
        { kind: 'sentry', spawn: { x: -8.2, z: 3, heading: 0 }, shotInterval: 3.1 },
        {
          kind: 'patrol',
          spawn: { x: -16.8, z: -5.8, heading: 0 },
          stops: ['westSouth', 'westNorth', 'westLink'],
          startStop: 0,
          returnWeight: 0.2,
          speed: 4.5,
          stopTime: 3.2,
          shotInterval: 3,
          pursuit,
        },
      ],
    } satisfies MissionDefinition,
  }],
  camera: {
    distance: 4.15,
    height: 2.55,
    shoulderOffset: 0.88,
    fov: 53,
    followSpeed: 17,
    wallClearance: 0.3,
    wallReturnSpeed: 10,
    yawOffset: 0.064,
    pitch: -0.089,
    minPitch: -0.34,
    maxPitch: 0.06,
    yawSensitivity: 0.0022,
    pitchSensitivity: 0.0017,
    edgeTurnWidth: 52,
    edgeTurnSpeed: 2.4,
  },
  shell: {
    speed: 44,
    radius: 0.18,
    damage: 1,
    lifetime: 1.6,
    reloadTime: 0.9,
    recoilDistance: 0.34,
    maxReflections: 1,
  },
} as const

export type EnemyKind = keyof typeof enemyTypes
export type PatrolDeployment = Extract<EnemyDeployment, { kind: 'patrol' }>
