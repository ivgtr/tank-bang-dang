import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { config } from './config.ts'
import type { MissionDefinition } from './config.ts'
import { advance, createGame, fire, planShot, retry } from './game.ts'
import type { EnemyState } from './game.ts'
import { campaignSortie, getCampaignEntry } from './mission-loading.ts'
import { gunAngles, visiblePlayer } from './weapons.ts'

const dt = 1 / 60

function fixedMission(number: number) {
  const entry = getCampaignEntry(number)!
  return campaignSortie(entry, entry.aiSeed).mission
}

function directAim(enemy: EnemyState) {
  return { point: { x: enemy.x, y: 1, z: enemy.z }, contact: null } as const
}

function driveAndReturn(seed: number, mission: MissionDefinition) {
  const game = createGame(undefined, mission, seed)
  let throttle = 1
  let hits = 0
  while (game.elapsed < 8 && game.outcome === 'playing') {
    if (game.player.z <= -2.5) throttle = -1
    if (game.player.z >= 4.5) throttle = 1
    hits += advance(game, { throttle, turn: 0 }, dt).filter(({ contact }) => contact === 'player').length
  }
  return hits
}

const first = fixedMission(1)
const duel: MissionDefinition = {
  ...first,
  stage: { ...first.stage, walls: [] },
  playerSpawn: { x: 0, z: 4.5, heading: Math.PI },
  enemies: [{ ...first.enemies[0], kind: 'sentry', spawn: { x: 10, z: -3, heading: -Math.PI / 2 }, relocate: false }],
}

test('a sighted target that repeats the same forward and reverse input takes hits with late aiming', () => {
  equal(driveAndReturn(528, { ...duel, enemyAim: 'fixed' }), 0)
  ok(driveAndReturn(528, duel) >= 2)
})

test('the final warning keeps its lead and a player who reverses at that cue can evade', () => {
  const game = createGame(undefined, duel, 528)
  const [enemy] = game.enemies
  let locked: NonNullable<EnemyState['warningPoint']> | undefined
  let locks = 0
  for (let frame = 0; frame < 60 && !locked; frame++) {
    advance(game, { throttle: 1, turn: 0 }, dt, undefined, undefined, {
      warnBeforeShot: (shooter) => {
        locks++
        ok(shooter.warningPoint)
        ok(shooter.warningPoint.z < game.player.z - 1)
        locked = { ...shooter.warningPoint }
      },
    })
  }
  ok(locked)
  const angles = gunAngles(game, enemy, locked)!
  for (let frame = 0; frame < 60 && enemy.warningPoint; frame++) {
    deepEqual(enemy.warningPoint, locked)
    advance(game, { throttle: -1, turn: 0 }, dt)
  }
  equal(locks, 1)
  const [shot] = game.shells
  ok(shot && Math.cos(Math.atan2(shot.direction.x, shot.direction.z) - angles.turretHeading) > 1 - 1e-9)
  advance(game, { throttle: -1, turn: 0 }, 0.45)
  equal(game.player.hp, config.player.maxHp)
  retry(game)
  deepEqual(game, createGame(undefined, duel, 528))
})

test('the left corner allows a first shot, but waiting out the response avoids the hit on re-entry', () => {
  for (const wait of [false, true]) {
    const game = createGame(undefined, first, 528)
    const [enemy] = game.enemies
    Object.assign(game.player, { x: -10, z: 2.2, heading: Math.PI })
    let returning = false
    let shots = 0
    let earlyWarnings = 0
    let warnings = 0
    let waitUntil = 0
    while (game.elapsed < 5 && game.outcome === 'playing') {
      if (returning && game.player.z >= 2.06 && game.player.reloadLeft <= dt && game.elapsed >= waitUntil) returning = false
      const throttle = returning ? -Number(game.player.z < 2.2) : Number(game.player.z > -1)
      advance(game, { throttle, turn: 0 }, dt, () => {
        warnings++
        if (shots === 0) earlyWarnings++
        if (wait) waitUntil = game.elapsed + 1.35
      })
      if (returning || game.player.reloadLeft > 0) continue
      const aim = directAim(enemy)
      if (planShot(game, aim, 0)?.legs[0].enemyId === enemy.id && fire(game, aim)) {
        shots++
        returning = true
      }
    }
    equal(earlyWarnings, 0)
    ok(warnings > 0)
    equal(game.outcome, 'won')
    equal(game.player.hp, config.player.maxHp - Number(!wait))
  }
})

test('a sentry pre-aims only the repeated sighting and fires once while the player stays behind the wall', () => {
  const game = createGame(undefined, first, 528)
  const idle = { throttle: 0, turn: 0 }
  const corner = { x: -10, z: -0.5 }
  const cover = { x: -10, z: 2.2 }
  let warned = 0
  const onWarning = (guard: EnemyState) => {
    equal(visiblePlayer(game, guard), null)
    equal(guard.warningLeft, config.enemy.warningTime)
    equal(guard.warningPoint?.x, corner.x)
    equal(guard.warningPoint?.z, corner.z)
    warned++
  }
  for (const position of [corner, cover, corner, cover]) {
    Object.assign(game.player, position)
    advance(game, idle, 0.025, onWarning)
  }
  equal(warned, 0)
  advance(game, idle, 2.5, onWarning)
  equal(warned, 1)
  equal(game.nextShellId, 1)
  equal(game.player.hp, config.player.maxHp)
})

test('a checkpoint flanker keeps a side route through brief visibility and can fire from the better angle', () => {
  const mission = fixedMission(20)
  const game = createGame(undefined, mission, 941)
  Object.assign(game.player, game.stage.navigation.points.westInside, { heading: Math.PI })
  const marksman = game.enemies.find(({ deployment }) => deployment.dataId === 'gate-marksman')!
  const pursuit = marksman.patrol!.pursuit!
  const tactics = pursuit.tactics!
  let returning = false
  let sawReacquisitionOnRoute = false
  let movedThroughInRange = false

  while (game.elapsed < 4 && !marksman.warningPoint && game.outcome === 'playing') {
    if (returning && game.player.z >= 10.26 && game.player.reloadLeft <= dt) returning = false
    const throttle = returning ? -Number(game.player.z < 10.4) : Number(game.player.z > 4.8)
    const previous = tactics.plan
    const before = { x: marksman.x, z: marksman.z }
    advance(game, { throttle, turn: 0 }, dt)
    if (pursuit.mode === 'chasing' && previous?.opening === 'eastPeek' && tactics.plan === previous) {
      sawReacquisitionOnRoute = true
      if (tactics.flankVisibleTime > 0 && Math.hypot(marksman.x - before.x, marksman.z - before.z) > 0.02) {
        movedThroughInRange = true
      }
    }
    if (returning || game.player.reloadLeft > 0) continue
    const targets = game.enemies.filter((enemy) => enemy.hp > 0).sort((a, b) =>
      Math.hypot(a.x - game.player.x, a.z - game.player.z) - Math.hypot(b.x - game.player.x, b.z - game.player.z))
    for (const enemy of targets) {
      const aim = directAim(enemy)
      if (planShot(game, aim, 0)?.legs[0].enemyId === enemy.id && fire(game, aim)) {
        returning = true
        break
      }
    }
  }
  ok(sawReacquisitionOnRoute && movedThroughInRange)
  ok(marksman.warningPoint)
  ok(marksman.z - marksman.deployment.spawn.z > 5)
})
