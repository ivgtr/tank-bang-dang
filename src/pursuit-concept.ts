import { expandBattle } from './encounters.ts'
import { config } from './config.ts'
import type { Location, StageDefinition } from './config.ts'
import { findDrivePath, tankBlockers } from './course.ts'
import { advance, planShot, traceAim } from './game.ts'
import type { EnemyState, GameState } from './game.ts'
import type { StageCandidate, StageConcept } from './stage-generator.ts'
import { vehicles } from './vehicles.ts'
import { planBankShot, visiblePlayer } from './weapons.ts'

interface PursuitSite {
  name: string
  direction: -1 | 1
  halfWidth: number
  halfDepth: number
  halfWall: number
  end: number
  guard: Location
}

function pursuit({ name, direction, halfWidth, halfDepth, halfWall, end, guard }: PursuitSite): StageCandidate {
  const point = (x: number, z: number) => ({ x, z: direction * z })
  const stage: StageDefinition = {
    name: '追跡からの切り返し',
    instruction: '巡回型に見つかったら土嚢の端で視線を切り、反対の開口へ。見張り型の予告にも注意',
    halfWidth, halfDepth, surroundingHeight: -0.98,
    walls: [
      { ...point(0, 0), width: 1.25, depth: halfWall * 2, height: 2.65, material: 'breakable' },
      { ...point(-10.6, -halfWall / 2), width: 1.2, depth: halfWall + 1.9, height: 2.3, material: 'breakable' },
      { ...point(-11.2, 3.85), width: 1.2, depth: 2.3, height: 2.05, material: 'breakable' },
      { ...point(9.5, 0), width: 3.6, depth: 1.1, height: 2.4, material: 'breakable' },
      { ...point(10.6, -end - 2.35), width: 4.4, depth: 1.1, height: 2.25, material: 'breakable' },
      { ...point(-6, -end - 3.55), width: 3.5, depth: 1, height: 2.1, material: 'breakable' },
    ],
    navigation: {
      points: {
        nearEast: point(5.5, end),
        nearWest: point(-6.5, end),
        westMid: point(-6.5, -0.6),
        farWest: point(-6.5, -end),
        shelter: point(5.5, 3.2),
        farEast: point(5.5, -end),
        counter: point(-2.85, -end),
        outerNear: point(15.1, end),
        outerMid: point(14.1, 3.1),
        outerFar: point(14.1, -halfWall),
        screenedRear: point(-1.7, -end - 2.8),
      },
      links: [
        { from: 'nearEast', to: 'nearWest' },
        { from: 'nearWest', to: 'westMid' },
        { from: 'westMid', to: 'farWest' },
        { from: 'nearEast', to: 'shelter' },
        { from: 'shelter', to: 'farEast' },
        { from: 'farEast', to: 'counter' },
        { from: 'counter', to: 'farWest' },
        { from: 'nearEast', to: 'outerNear' },
        { from: 'outerNear', to: 'outerMid' },
        { from: 'outerMid', to: 'outerFar' },
        { from: 'farEast', to: 'outerFar' },
        { from: 'counter', to: 'screenedRear' },
      ],
    },
    markings: {},
  }
  const patrol = config.missions[1].enemies[1]
  return {
    name, destinations: ['nearWest', 'nearEast', 'shelter', 'farEast', 'counter', 'outerNear', 'screenedRear'],
    mission: {
      number: 0, label: '生成訓練', stage,
      playerSpawn: { ...stage.navigation.points.nearEast, heading: direction === 1 ? Math.PI : 0 },
      enemies: [
        {
          ...patrol, spawn: { ...point(-6.5, -3.5), heading: direction === 1 ? 0 : Math.PI },
          stops: ['westMid', 'nearWest', 'farWest'], startStop: 0,
        },
        { kind: 'sentry', spawn: { ...point(guard.x, guard.z), heading: direction === 1 ? 0.95 : Math.PI - 0.95 }, shotInterval: 2.8 },
        { kind: 'sentry', spawn: { ...point(-15, 2.6), heading: direction === 1 ? 0.85 : Math.PI - 0.85 }, shotInterval: 2.8 },
        {
          ...patrol, spawn: { ...point(13.7, -4.2), heading: direction === 1 ? 0 : Math.PI },
          stops: ['outerMid', 'outerNear', 'outerFar'], startStop: 0,
        },
      ],
    },
  }
}

function directHit(game: GameState, enemy: EnemyState): boolean {
  const start = { ...game.player, y: vehicles[game.loadout.vehicle].gun.height }
  const aim = traceAim(game, start, { x: enemy.x, z: enemy.z, y: enemy.kind === 'patrol' ? 0.73 : 1.04 })
  return planShot(game, aim, 0)?.legs[0]?.enemyId === enemy.id
}

function checkPursuit(game: GameState): string[] {
  const { stage } = game.mission
  const { nearWest, shelter, farWest, counter, outerNear, outerMid } = stage.navigation.points
  const [patrol, guard, nearGuard, flank] = game.enemies
  if (!patrol?.patrol?.pursuit || guard?.kind !== 'sentry' ||
    nearGuard?.kind !== 'sentry' || !flank?.patrol?.pursuit) return ['巡回型2台と見張り型2台が必要']

  const blockers = tankBlockers(game, game.player)
  const path = (from: Location, to: Location) =>
    findDrivePath(stage, from, to, vehicles.heavy.radius, blockers).length > 0
  if (!path(nearWest, shelter) || !path(shelter, counter)) return ['退避先または別の開口へ進めない']
  if (game.enemies.some((enemy) => visiblePlayer(game, enemy))) return ['出撃地点に敵の射線が通る']
  Object.assign(game.player, nearWest)
  if (!visiblePlayer(game, patrol)) return ['手前の開口で巡回型の射線が通らない']
  if (visiblePlayer(game, guard)) return ['手前でも見張り型の射線が通る']
  if (!visiblePlayer(game, nearGuard)) return ['入口の待ち撃ちに別方向から射線が通らない']
  const idle = { throttle: 0, turn: 0 }
  advance(game, idle, 0.1)
  if (patrol.patrol.pursuit.mode !== 'chasing') return ['手前の開口で巡回型がプレイヤーを発見できない']

  Object.assign(game.player, shelter)
  if (visiblePlayer(game, patrol) || visiblePlayer(game, nearGuard) || visiblePlayer(game, guard)) {
    return ['長い土嚢で西側の射線を切れない']
  }
  advance(game, idle, 0.1)
  if (game.enemies[0].patrol?.pursuit?.mode !== 'searching') return ['遮蔽で巡回型が捜索へ移らない']

  Object.assign(patrol, farWest)
  Object.assign(game.player, counter)
  if (!directHit(game, patrol)) return ['反対側の開口から巡回型を直射できない']
  if (!visiblePlayer(game, guard) || !directHit(game, guard)) return ['反対側の開口で見張り型との射線が重ならない']
  Object.assign(flank, outerNear)
  Object.assign(game.player, shelter)
  if (!visiblePlayer(game, flank)) return ['側道の巡回型が退避先を脅かせない']
  const bank = planBankShot(game, { ...flank, ...outerMid }, {
    point: { ...nearWest, y: 0.94 }, heading: -Math.PI / 2, turretHeading: -Math.PI / 2,
  }, config.missions[1].enemies[1].pursuit.bankRange)
  if (!bank) return ['側道から出撃側の鋼板を経由する跳弾が通らない']
  return []
}

export const southPursuit = pursuit({
  name: '南から北へ切り返す', direction: 1, halfWidth: 20, halfDepth: 16,
  halfWall: 6.15, end: 9.3, guard: { x: -13.8, z: -13 },
})
const northEntry = pursuit({
  name: '北から南へ切り返す', direction: -1, halfWidth: 22, halfDepth: 18,
  halfWall: 7.55, end: 10.7, guard: { x: -15.2, z: -14.2 },
})

function withFlankers(candidate: StageCandidate): StageCandidate {
  const { mission } = candidate
  const { z } = mission.playerSpawn
  const stage: StageDefinition = {
    ...mission.stage,
    walls: [...mission.stage.walls, {
      x: 1, z: z + Math.sign(z) * 4.95, width: 15, depth: 0.65, height: 3, material: 'reflective',
    }],
  }
  return {
    ...candidate,
    mission: {
      ...mission, stage,
      enemies: mission.enemies.map((enemy, index) => {
        if (enemy.kind !== 'patrol' || !enemy.pursuit) return enemy
        const outerFar = stage.navigation.points.outerFar
        return {
          ...enemy,
          ...(index === 3 ? {
            spawn: { ...outerFar, z: outerFar.z - Math.sign(z) * 1.15, heading: z > 0 ? 0 : Math.PI },
            startStop: 2,
          } : {}),
          pursuit: {
            ...enemy.pursuit,
            tactics: {
              group: 'pursuit',
              openings: ['nearWest', 'nearEast', 'westMid', 'farWest', 'shelter', 'farEast', 'counter', 'outerNear', 'outerMid', 'outerFar'],
            },
          },
        }
      }),
    },
  }
}

function expandPursuit(candidate: StageCandidate): StageCandidate {
  const battle = withFlankers(candidate)
  const { stage, playerSpawn } = battle.mission
  const direction = Math.sign(playerSpawn.z)
  const point = (x: number, z: number) => ({ x, z: z * direction })
  return expandBattle({ ...battle, destinations: [...battle.destinations, 'outerMid'], breach: { wall: 0, from: point(-5.6, 3.2), to: point(5.5, 3.2) } }, {
    halfWidth: stage.halfWidth + 5, halfDepth: stage.halfDepth + 3,
    roles: ['rush', 'ricochet'],
    walls: [
      { ...point(19, -1.8), width: 1.05, depth: 5.2, height: 2, material: 'breakable' },
      { ...point(-14.5, -0.2), width: 3.4, depth: 1.1, height: 2.05, material: 'breakable' },
      { ...point(-19, -7.1), width: direction > 0 ? 4.2 : 1.05, depth: direction > 0 ? 1.05 : 4.2, height: 1.85, material: 'breakable' },
    ],
    wings: [
      {
        role: 'marksman', spawn: { ...point(18.7, -13), heading: direction > 0 ? 0 : Math.PI },
        stops: [point(19.1, -10.5), point(23.1, -9.9), point(23, -6.25)], opening: 'outerNear',
      },
      {
        role: 'layer', spawn: { ...point(-20, -2.2), heading: direction > 0 ? Math.PI / 2 : -Math.PI / 2 },
        stops: [point(-20, 7.1), point(-17.9, 11.8), point(-12, 12.7)], opening: 'nearWest',
      },
      {
        role: 'rush', spawn: { ...point(22, -2.4), heading: direction > 0 ? 0 : Math.PI },
        stops: [point(22.2, 0.5), point(21.9, 4.9), point(19, 9.2)], opening: 'outerNear',
      },
    ],
  })
}

const southBattle = expandPursuit(southPursuit)
const northBattle = expandPursuit(northEntry)

export const pursuitConcept = {
  id: 'generated-pursuit', candidates: [southBattle, northBattle], fallback: southBattle, check: checkPursuit,
} satisfies StageConcept
