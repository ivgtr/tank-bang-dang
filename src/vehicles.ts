interface VehicleDefinition {
  name: string
  handling: string
  speed: number
  reverseSpeed: number
  turnSpeed: number
  radius: number
  hull: { width: number; length: number; height: number; trackWidth: number; trackHeight: number }
  turret: { halfWidth: number; depthScale: number; height: number }
  gun: { height: number; length: number; bore: number; muzzleRadius: number; muzzleSides: number }
}

export const vehicles = {
  light: {
    name: '軽戦車', handling: '軽快な旋回',
    speed: 7.3, reverseSpeed: 4.8, turnSpeed: 2.85, radius: 1.47,
    hull: { width: 1.28, length: 2.42, height: 0.42, trackWidth: 0.32, trackHeight: 0.4 },
    turret: { halfWidth: 0.59 * 0.91, depthScale: 1.1, height: 0.33 },
    gun: { height: 0.93, length: 1.71, bore: 0.082, muzzleRadius: 0.105, muzzleSides: 8 },
  },
  medium: {
    name: '中戦車', handling: 'バランス型',
    speed: 5.8, reverseSpeed: 3.8, turnSpeed: 2.35, radius: 1.66,
    hull: { width: 1.68, length: 2.71, height: 0.52, trackWidth: 0.42, trackHeight: 0.46 },
    turret: { halfWidth: 0.75 * 0.91, depthScale: 1.1, height: 0.44 },
    gun: { height: 1.12, length: 2.12, bore: 0.104, muzzleRadius: 0.145, muzzleSides: 8 },
  },
  heavy: {
    name: '重戦車', handling: 'ゆったりした操舵',
    speed: 4.4, reverseSpeed: 3.0, turnSpeed: 1.75, radius: 1.98,
    hull: { width: 2.06, length: 3.14, height: 0.62, trackWidth: 0.51, trackHeight: 0.53 },
    turret: { halfWidth: 1.12 * Math.SQRT1_2, depthScale: 1.16, height: 0.6 },
    gun: { height: 1.34, length: 2.65, bore: 0.14, muzzleRadius: 0.216, muzzleSides: 4 },
  },
} as const satisfies Record<string, VehicleDefinition>

export interface PaintDefinition {
  name: string
  base: number
  trim: number
  swatch: string
  pattern?: string
  decal?: { asset: string; placement: 'roof' | 'cheek' }
    | { placement: 'fenders'; left: string; right: string; aspect: number }
}

export const paints = {
  forest: { name: '森林', base: 0x4d9889, trim: 0x90c8a9, swatch: '#4d9889' },
  sand: { name: '砂漠', base: 0xb28b54, trim: 0xe0bc79, swatch: '#b28b54' },
  slate: { name: '鋼青', base: 0x557ba4, trim: 0x9eb6d6, swatch: '#557ba4' },
  brick: { name: '煉瓦', base: 0xa45247, trim: 0xe09274, swatch: '#a45247' },
} as const

export type VehicleId = keyof typeof vehicles
export type PaintId = keyof typeof paints

export const playerPaints = {
  ...paints,
  woodland: { name: '林地迷彩', base: 0x4b5440, trim: 0x7e7961, swatch: '#596047', pattern: 'woodland.png' },
  pitCrew: {
    name: '整備班・アカネ', base: 0x903f52, trim: 0xd99c84, swatch: '#9f414e',
    pattern: 'pit-crew.png', decal: { asset: 'akane.png', placement: 'roof' },
  },
  maid: {
    name: 'アキバメイド', base: 0x334765, trim: 0xb2d9d8, swatch: '#344360',
    pattern: 'maid-livery.png',
    decal: {
      placement: 'fenders',
      left: 'maid-quilt-linen.png', right: 'maid-rest-linen.png', aspect: 244 / 768,
    },
  },
  jirai: {
    name: '地雷系・ロゼ', base: 0x3a2939, trim: 0xb54c78, swatch: '#bc5276',
    pattern: 'jirai-livery.png', decal: { asset: 'jirai.png', placement: 'cheek' },
  },
} satisfies Record<string, PaintDefinition>

export type PlayerPaintId = keyof typeof playerPaints

export const paintFamilies = {
  standard: { name: '標準', choices: ['forest', 'sand', 'slate', 'brick'] },
  woodland: { name: playerPaints.woodland.name, choices: ['woodland'] },
  anime: { name: 'ANIME', choices: ['maid', 'jirai', 'pitCrew'] },
} as const satisfies Record<string, { name: string; choices: readonly [PlayerPaintId, ...PlayerPaintId[]] }>

export type PaintFamilyId = keyof typeof paintFamilies

function deriveLayout({ hull, turret }: VehicleDefinition) {
  const bodyY = hull.trackHeight * 0.88 + hull.height * 0.31
  return {
    ...hull,
    bodyY,
    bodyHalfLength: hull.length * 0.455,
    trackX: hull.width / 2 + hull.trackWidth * 0.27,
    turretBase: bodyY + hull.height / 2,
    turretHeight: turret.height,
    turretHalfWidth: turret.halfWidth,
    turretHalfDepth: turret.halfWidth * turret.depthScale,
  }
}

const vehicleLayouts = {
  light: deriveLayout(vehicles.light),
  medium: deriveLayout(vehicles.medium),
  heavy: deriveLayout(vehicles.heavy),
} satisfies Record<VehicleId, ReturnType<typeof deriveLayout>>

export function vehicleLayout(id: VehicleId) {
  return vehicleLayouts[id]
}

export const hullParts = {
  stabilizers: { name: '安定脚', detail: '停止中の反動を抑える' },
  armor: { name: '前面装甲', detail: '最初の正面被弾を防ぐ' },
} as const

export const auxiliaries = {
  mine: { name: 'マイン', detail: '追ってくる敵を待ち伏せ' },
  smoke: { name: '煙幕', detail: '敵の視界を遮る' },
} as const

export type HullPartId = keyof typeof hullParts
export type AuxiliaryId = keyof typeof auxiliaries

export interface Loadout {
  vehicle: VehicleId
  paint: PlayerPaintId
  hullPart: HullPartId
  auxiliary: AuxiliaryId
}

export type LoadoutSelection = Pick<Loadout, 'vehicle' | 'paint'> & Partial<Pick<Loadout, 'hullPart' | 'auxiliary'>>

export const defaultLoadout: Loadout = { vehicle: 'medium', paint: 'forest', hullPart: 'stabilizers', auxiliary: 'mine' }

// Chassis determine mounting height. The player's cannon itself is shared.
export const mainGun = vehicles.medium.gun
