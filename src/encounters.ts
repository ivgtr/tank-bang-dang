import { config, patrolDefaults } from './config.ts'
import type { Location, MissionDefinition, PatrolDeployment, PatrolRole, StageDefinition, StageWall } from './config.ts'
import type { StageCandidate } from './stage-generator.ts'

const settings = {
  rush: { fireRange: 6.4, detectionRange: 19, fieldOfView: 130, speed: 6.1, shotInterval: 3.4, bankRange: 0 },
  marksman: { fireRange: 15, detectionRange: 20, fieldOfView: 145, speed: 5, shotInterval: 2.65, bankRange: 0 },
  ricochet: { fireRange: 9.2, detectionRange: 18, fieldOfView: 115, speed: 4.4, shotInterval: 3, bankRange: 36 },
  layer: { fireRange: 8.3, detectionRange: 17, fieldOfView: 125, speed: 4.6, shotInterval: 3.15, bankRange: 0 },
} satisfies Record<PatrolRole, { fireRange: number; detectionRange: number; fieldOfView: number; speed: number; shotInterval: number; bankRange: number }>

export function assignRole(enemy: PatrolDeployment, role: PatrolRole): PatrolDeployment {
  const pursuit = enemy.pursuit ?? patrolDefaults.pursuit
  const { shotInterval, ...movement } = settings[role]
  return {
    ...enemy, role, shotInterval, speed: movement.speed * 0.65,
    pursuit: { ...pursuit, ...movement },
  }
}

interface Wing {
  role: PatrolRole
  spawn: PatrolDeployment['spawn']
  stops: readonly [Location, Location, Location]
  opening: string
}

interface Expansion {
  halfWidth: number
  halfDepth: number
  roles: readonly PatrolRole[]
  wings: readonly Wing[]
  walls?: readonly StageWall[]
}

export function expandBattle(candidate: StageCandidate, expansion: Expansion): StageCandidate {
  const { mission, destinations } = candidate
  const { stage } = mission
  const points = { ...stage.navigation.points }
  const links = [...stage.navigation.links]
  let roleIndex = 0
  const enemies = mission.enemies.map((enemy) => enemy.kind === 'sentry'
    ? { ...enemy, relocate: true }
    : assignRole(enemy, expansion.roles[roleIndex++]))
  for (const wing of expansion.wings) {
    const names = wing.stops.map((point, index) => {
      const name = `wing${enemies.length}Stop${index}`
      points[name] = point
      return name
    })
    links.push({ from: names[0], to: names[1] }, { from: names[1], to: names[2] }, { from: names[2], to: wing.opening })
    enemies.push(assignRole({
      ...config.missions[1].enemies[1], spawn: wing.spawn, stops: names, startStop: 0,
      pursuit: {
        ...config.missions[1].enemies[1].pursuit,
        tactics: { openings: [...names, wing.opening, ...destinations] },
      },
    }, wing.role))
  }
  return {
    ...candidate,
    mission: {
      ...mission, enemies,
      stage: {
        ...stage, halfWidth: expansion.halfWidth, halfDepth: expansion.halfDepth,
        walls: [...stage.walls, ...(expansion.walls ?? [])],
        navigation: { points, links },
      },
    },
  }
}

export function expansionPractice(practice: string | null, role: string | null): MissionDefinition | undefined {
  if (practice !== 'breach' && practice !== 'roles') return undefined
  const stage: StageDefinition = {
    name: '開口試験場',
    instruction: '角から直射。マインを土嚢の近くに置き、離れて撃つと中央に開口ができる',
    halfWidth: 19, halfDepth: 15, surroundingHeight: -0.98,
    walls: [
      { x: 0, z: 4.4, width: 7, depth: 1.2, height: 2.05, material: 'breakable' },
      { x: 13, z: 0, width: 0.65, depth: 22, height: 3.1, material: 'reflective' },
    ],
    navigation: {
      points: {
        east: { x: 6, z: 7 }, eastMid: { x: 6, z: 1 }, west: { x: -6, z: 7 },
        westMid: { x: -6, z: 1 }, north: { x: 0, z: -3 },
      },
      links: [
        { from: 'east', to: 'eastMid' }, { from: 'eastMid', to: 'north' },
        { from: 'west', to: 'westMid' }, { from: 'westMid', to: 'north' },
        { from: 'east', to: 'west' },
      ],
    },
    markings: {},
  }
  const guard = { kind: 'sentry', relocate: practice === 'roles', spawn: { x: 0, z: -6.8, heading: 0 }, shotInterval: 3.1 } as const
  const enemy = practice === 'roles' && (role === 'rush' || role === 'marksman' || role === 'ricochet' || role === 'layer')
    ? assignRole({
      ...config.missions[1].enemies[1], spawn: { x: 6, z: role === 'layer' ? -0.5 : -2.2, heading: 0 },
      stops: ['eastMid', 'east'], startStop: 0,
      pursuit: {
        ...config.missions[1].enemies[1].pursuit,
        tactics: { openings: ['east', 'eastMid', 'north', 'westMid', 'west'] },
      },
    }, role)
    : guard
  return {
    number: 0, label: '機体・開口訓練', stage,
    playerSpawn: { x: 0, z: 10.2, heading: Math.PI }, enemies: [enemy],
  }
}
