import type { MissionDefinition, StageDefinition } from './config.ts'
import { southPursuit } from './pursuit-concept.ts'

const pursuit = southPursuit.mission
const [patrol, farGuard, nearGuard, flank] = pursuit.enemies
if (patrol.kind !== 'patrol' || !patrol.pursuit || flank.kind !== 'patrol' || !flank.pursuit) {
  throw new Error('退避路の跳弾には西と東の巡回型が必要')
}
const westPatrol = patrol
const eastPatrol = flank
const westPursuit = patrol.pursuit
const eastPursuit = flank.pursuit
export const bankWindowSeed = 37
const stage: StageDefinition = {
  ...pursuit.stage,
  name: '退避路の跳弾',
  instruction: '長い土嚢の手前を西へ。橙の予告で戻り、紫の反射点から退避路を横切る弾を読む',
  walls: [
    ...pursuit.stage.walls,
    { x: 1, z: 14.3, width: 15, depth: 0.65, height: 3, material: 'reflective' },
    { x: 6.15, z: 3.1, width: 0.65, depth: 2.3, height: 1.25, material: 'breakable' },
  ],
  navigation: {
    points: {
      ...pursuit.stage.navigation.points,
      bankPost: { x: -6, z: 0 },
      bankRear: { x: -5, z: -1 },
      innerMouth: { x: 3.8, z: 9.3 },
      innerLane: { x: 3.8, z: 3.2 },
      innerFar: { x: 3.8, z: -3.2 },
      outerMouth: { x: 8.5, z: 9.3 },
      outerLane: { x: 8.5, z: 3.2 },
    },
    links: [
      ...pursuit.stage.navigation.links,
      { from: 'bankPost', to: 'bankRear' },
      { from: 'bankRear', to: 'westMid' },
      { from: 'nearWest', to: 'innerMouth' },
      { from: 'innerMouth', to: 'innerLane' },
      { from: 'innerLane', to: 'innerFar' },
      { from: 'innerFar', to: 'farEast' },
      { from: 'innerMouth', to: 'outerMouth' },
      { from: 'outerMouth', to: 'outerLane' },
      { from: 'outerMouth', to: 'outerNear' },
    ],
  },
  markings: {
    peek: { color: '#b78451', points: [[5.5, 9.3], [-4, 9.3]] },
    retreat: { color: '#549c9d', points: [[3.8, 8.4], [3.8, 3.2]] },
    bypass: { color: '#a5a18e', points: [[6, 9.3], [8.5, 9.3], [8.5, 3.2]] },
  },
}

export function bankWindowMission(enabled: boolean, playerMaxHp: 1 | 2 | 4): MissionDefinition {
  return {
    ...pursuit,
    stage,
    label: `比較訓練・跳弾${enabled ? 'あり' : 'なし'}・自車HP${playerMaxHp}`,
    playerSpawn: { ...pursuit.playerSpawn, heading: -Math.PI / 2 },
    playerMaxHp,
    enemyAim: 'fixed', // Keep the direct shot identical in both bank-shot comparison runs.
    enemies: [
      {
        ...westPatrol,
        spawn: { ...stage.navigation.points.bankPost, heading: 0 },
        stops: ['bankPost', 'bankRear', 'westMid', 'nearWest', 'farWest'],
        startStop: 0,
        stopTime: 10,
        pursuit: {
          ...westPursuit,
          fireRange: 14,
          bankMode: enabled ? undefined : 'suppress',
        },
      },
      farGuard,
      nearGuard,
      {
        ...eastPatrol,
        spawn: { x: 14.1, z: -7.2, heading: Math.PI },
        startStop: 2,
        stopTime: 8,
        pursuit: { ...eastPursuit, bankRange: 0 },
      },
    ],
  }
}
