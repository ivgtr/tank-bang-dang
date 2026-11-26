import { config } from './config.ts'
import type { MissionDefinition, StageDefinition } from './config.ts'
import { assignRole } from './encounters.ts'

export const projectileDrillSeed = 37

const interceptLane: StageDefinition = {
  name: '迎撃の開口',
  instruction: 'Wで破線に沿って進み、最初の射撃予告で止まる。敵の発射に合わせて撃ち、反対側の土嚢へ渡る',
  halfWidth: 16, halfDepth: 17, surroundingHeight: -0.98,
  walls: [
    { x: -5.6, z: 6.25, width: 6.7, depth: 1.15, height: 2.2, material: 'breakable' },
    { x: 5.6, z: 6.25, width: 6.7, depth: 1.15, height: 2.2, material: 'breakable' },
  ],
  navigation: {
    points: {
      fastPost: { x: 0, z: -4 }, farPost: { x: 0, z: -9 },
      burstPost: { x: 0, z: 5.3 }, secondPost: { x: 0, z: 0.9 },
    },
    links: [{ from: 'fastPost', to: 'farPost' }, { from: 'burstPost', to: 'secondPost' }],
  },
  markings: {
    crossing: { color: '#669c99', points: [[-5.8, 10.5], [0, 10.5], [5.8, 10.5]] },
    axis: { color: '#b88a60', points: [[0, 10.5], [0, 7.6], [0, 4.7], [0, 1.1], [0, -3.1]] },
  },
}

const returnLane: StageDefinition = {
  name: '戻ってくる弾',
  instruction: '青緑の鋼板の正面を水平に撃つ。留まる場合と、発射直後にWで横へずれる場合を比べる',
  halfWidth: 16, halfDepth: 13, surroundingHeight: -0.98,
  walls: [
    { x: 0, z: 7.2, width: 12.8, depth: 0.65, height: 3, material: 'reflective' },
    { x: -4.8, z: 1.1, width: 0.95, depth: 4.45, height: 2.2, material: 'breakable' },
  ],
  navigation: { points: {}, links: [] },
  markings: {
    recoilAxis: { color: '#b78963', points: [[0, -1.5], [0, 1.3], [0, 4], [0, 6.65]] },
    sidestep: { color: '#669c99', points: [[0, 0], [3.6, 0]] },
  },
}

export function projectilePractice(practice: string | null): MissionDefinition | undefined {
  if (practice === 'self-bank') {
    return {
      number: 0, label: '反射自弾の比較', stage: returnLane,
      playerSpawn: { x: 0, z: 0, heading: Math.PI / 2 },
      enemies: [{ kind: 'sentry', spawn: { x: -8.8, z: 2.5, heading: Math.PI / 2 }, shotInterval: 3.4 }],
    }
  }
  if (practice !== 'intercept' && practice !== 'intercept-burst') return undefined
  const burst = practice === 'intercept-burst'
  const stops = burst ? ['burstPost', 'secondPost'] : ['fastPost', 'farPost']
  const spawn = { ...interceptLane.navigation.points[stops[0]], heading: 0 }
  const turret = assignRole({
    ...config.missions[1].enemies[1],
    spawn, stops, startStop: 0, stopTime: 8,
  }, burst ? 'rush' : 'marksman')
  return {
    number: 0, label: burst ? '三連射の迎撃' : '高速直射の迎撃', stage: interceptLane,
    playerSpawn: { x: -5.8, z: 10.5, heading: Math.PI / 2 }, enemies: [turret],
  }
}
