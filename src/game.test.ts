import { stepShells } from './projectiles.ts'
import { projectilePractice } from './projectile-drills.ts'
import type { Shell } from './weapons.ts'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Box3 } from 'three'
import { bankWindowMission, bankWindowSeed } from './bank-window.ts'
import { createChaseCamera } from './camera.ts'
import { config } from './config.ts'
import type { MissionDefinition, StageWall } from './config.ts'
import { drivePathClear, findDrivePath, overlapsWall, wallImpact } from './course.ts'
import { advance, createGame, fire, nextMission, planShot, retry, traceAim, useAuxiliary } from './game.ts'
import type { EnemyState, GameState, Point3, TankId } from './game.ts'
import { assignRole, expansionPractice } from './encounters.ts'
import { createGarageCamera } from './garage-camera.ts'
import { campaignConcept, compareBankExit, generatedConcepts, pursuitComparison, resolveMission } from './stage-concepts.ts'
import { chooseTacticalPlan } from './tactical-ai.ts'
import { campaignSortie, getCampaignEntry, selectSortie } from './mission-loading.ts'
import { checkCandidate, generateStage } from './stage-generator.ts'
import { makeTank } from './vehicle-models.ts'
import { auxiliaries, defaultLoadout, hullParts, mainGun, vehicles } from './vehicles.ts'
import type { VehicleId } from './vehicles.ts'
import { aimGun, bankFlightPreview, damageTank, fireWeapon, gunAngles, planBankShot, planPlayerBankShot, visiblePlayer } from './weapons.ts'

const idle = { throttle: 0, turn: 0 }

test('garage camera orbits the tank and retargets from the displayed position', () => {
  const view = createGarageCamera()
  const rear = { ...defaultLoadout, hullPart: 'stabilizers' } as const
  const front = { ...defaultLoadout, hullPart: 'armor' } as const
  view.focus('hull', rear, false)
  const start = view.camera.position.clone()
  view.focus('hull', front, true)
  ok(view.camera.position.equals(start))
  ok(view.update(0.24, false))
  const mid = view.camera.position.clone()
  ok(mid.x > 6 && Math.abs(mid.z) < 0.5)
  ok(view.lightZ > -1 && view.lightZ < 1)

  view.focus('vehicle', front, true)
  ok(view.camera.position.equals(mid))
  ok(view.update(0.20, false))
  view.focus('vehicle', { ...front, paint: 'sand' }, true)
  ok(view.update(0.28, false))
  ok(!view.moving)
  ok(view.camera.position.distanceTo({ x: 4.7, y: 3.2, z: -6.6 }) < 0.0001)
  ok(!view.update(0.1, false))
})

test('garage camera finishes instantly for reduced motion and clears movement at the title', () => {
  const view = createGarageCamera()
  const front = { ...defaultLoadout, hullPart: 'armor' } as const
  view.focus('vehicle', front, false)
  view.focus('hull', front, true)
  ok(view.update(0.03, true))
  ok(!view.moving)
  ok(view.camera.position.distanceTo({ x: 3.3, y: 2.6, z: 5.6 }) < 0.0001)

  view.focus('auxiliary', front, true)
  view.showTitle(config.missions[0].playerSpawn)
  const titlePosition = view.camera.position.clone()
  ok(!view.update(1, false))
  ok(view.camera.position.equals(titlePosition))
})

test('bespoke vehicle models keep the gameplay muzzle and share the player equipment mounts', () => {
  for (const id of Object.keys(vehicles) as VehicleId[]) {
    const player = makeTank(id, true)
    const enemy = makeTank(id)
    try {
      for (const [model, length] of [[player, mainGun.length], [enemy, vehicles[id].gun.length]] as const) {
        equal(model.gun.position.y, vehicles[id].gun.height)
        ok(Math.abs(new Box3().setFromObject(model.gun).max.z - length) < 0.0001)
      }
      ok(player.parts)
      equal(enemy.parts, null)
      player.parts.update({ ...defaultLoadout, vehicle: id, hullPart: 'armor', auxiliary: 'smoke' })
      const { armor, smoke, stabilizers, mine } = player.parts.mounted
      ok(armor.visible && smoke.visible)
      ok(!stabilizers.visible && !mine.visible)
    } finally {
      player.dispose()
      enemy.dispose()
    }
  }
})
const [missionOne, missionTwo, missionThree] = config.missions
const trial = config.practiceMissions[0].mission
const formation = config.practiceMissions[2].mission
const sentryPair = { ...formation, enemies: formation.enemies.slice(0, 2) }
const [sentry] = missionOne.enemies
const sentryTracking = 'tracking' in sentry ? sentry.tracking : undefined
ok(sentryTracking)
const stage = missionOne.stage
const drillPoints = [{ x: -7.1, z: -12 }, { x: 11.9, z: -12.8 }] as const
const patrol = {
  kind: 'patrol',
  spawn: { x: 0, z: -14.5, heading: -Math.PI / 2 },
  stops: ['drillWest', 'drillEast'],
  startStop: 0,
  returnWeight: 0.2,
  speed: 5,
  stopTime: 2.1,
  shotInterval: 2.35,
} as const
const patrolDrill = {
  number: 0,
  playerSpawn: missionOne.playerSpawn,
  stage: {
    ...stage,
    navigation: {
      points: { drillWest: drillPoints[0], drillEast: drillPoints[1] },
      links: [{ from: 'drillWest', to: 'drillEast' }],
    },
  },
  enemies: [patrol],
} satisfies MissionDefinition
const leftFlank = { x: -17.7, z: -15.55 }
const rightFront = { x: 15.6, z: 3.5 }
const rightRear = { x: 15.2, z: -3.2 }

function stationaryEnemy(game: GameState, x: number, z: number) {
  Object.assign(game.enemies[0], { x, z, reloadLeft: 30, warningPoint: null })
  return game
}

function directGame(game = createGame(undefined, missionOne)) {
  Object.assign(game.player, { x: -8, z: 3 })
  return stationaryEnemy(game, -8, -6.5)
}

function bankGame(game = createGame(undefined, missionOne)) {
  Object.assign(game.player, rightFront)
  return stationaryEnemy(game, sentry.spawn.x, sentry.spawn.z)
}

function traceTo(game: GameState, point: Point3) {
  const { player } = game
  const start = { x: player.x, y: vehicles[game.loadout.vehicle].gun.height, z: player.z }
  return traceAim(game, start, point)
}

function aimAtEnemy(game: GameState) {
  return traceTo(game, { ...game.enemies[0], y: 1.04 })
}

function aimAtReflector(game: GameState) {
  const wall = stage.walls.find((part) => part.material === 'reflective' && part.x > 20)!
  const face = wall.x - wall.width / 2
  const { player } = game
  const { x, z } = sentry.spawn
  const fraction = (face - player.x) / (2 * face - x - player.x)
  const point = { x: face + 0.0001, y: 1.07, z: player.z + (z - player.z) * fraction }
  return traceTo(game, point)
}

test('the cover stops both the tank and a shell fired from spawn', () => {
  const game = stationaryEnemy(createGame(undefined, missionOne), patrol.spawn.x, patrol.spawn.z)
  const aim = aimAtEnemy(game)
  equal(aim.contact, 'wall')
  equal(fire(game, aim), true)
  deepEqual(advance(game, { throttle: 1, turn: 0 }, 1.6).map((hit) => hit.contact), ['wall'])
  equal(game.enemies[0].hp, config.enemy.maxHp)
  ok(game.player.z > 0.4)
  equal(overlapsWall(stage, game.player, vehicles.medium.radius), false)
})

test('a live shell starting exactly on the cover face is still blocked', () => {
  const game = stationaryEnemy(createGame(undefined, missionOne), patrol.spawn.x, patrol.spawn.z)
  equal(fire(game, aimAtEnemy(game)), true)
  const cover = stage.walls.find((wall) => wall.material === 'breakable')!
  Object.assign(game.shells[0], { x: 0, y: 1.1, z: cover.z + cover.depth / 2 })
  deepEqual(advance(game, idle, 0.01).map((hit) => hit.contact), ['wall'])
  equal(game.shells.length, 0)
  equal(game.enemies[0].hp, config.enemy.maxHp)
})

test('the side lane allows a direct hit, with one damage event per shell', () => {
  const game = directGame()
  const aim = aimAtEnemy(game)
  equal(aim.contact, 'enemy')
  equal(fire(game, aim), true)
  deepEqual(advance(game, idle, 1).map((hit) => hit.contact), ['enemy'])
  equal(game.enemies[0].hp, config.enemy.maxHp - config.shell.damage)
  equal(game.shells.length, 0)
  deepEqual(advance(game, idle, 1), [])
})

test('a shell bounces only after reaching the wall and then hits the enemy', () => {
  const game = bankGame()
  const aim = aimAtReflector(game)
  deepEqual(planShot(game, aim)?.legs.map((leg) => leg.contact), ['bounce', 'enemy'])
  equal(fire(game, aim), true)
  deepEqual(advance(game, idle, 0.06), [])
  equal(game.shells[0].bends.length, 0)
  deepEqual(advance(game, idle, 0.13).map((hit) => hit.contact), ['bounce'])
  equal(game.shells[0].bends.length, 1)
  ok(game.shells[0].direction.x < 0)
  equal(game.enemies[0].hp, config.enemy.maxHp)
  deepEqual(advance(game, idle, 0.55).map((hit) => hit.contact), ['enemy'])
  equal(game.enemies[0].hp, config.enemy.maxHp - config.shell.damage)
})

test('the preview obeys the same configurable reflection limit', () => {
  const game = bankGame()
  deepEqual(planShot(game, aimAtReflector(game), 0)?.legs.map((leg) => leg.contact), ['wall'])
})

test('the enemy leaving the live path before impact avoids a predicted hit', () => {
  for (const bank of [false, true]) {
    const game = bank ? bankGame() : directGame()
    const aim = bank ? aimAtReflector(game) : aimAtEnemy(game)
    equal(planShot(game, aim)?.legs.at(-1)?.contact, 'enemy')
    equal(fire(game, aim), true)
    advance(game, idle, bank ? 0.29 : 0.07)
    equal(game.shells.length, 1)
    game.enemies[0].x += bank ? -3 : -2.5

    const hits = advance(game, idle, 0.9)
    equal(hits.some((hit) => hit.contact === 'enemy'), false)
    equal(game.enemies[0].hp, config.enemy.maxHp)
  }
})

test('the enemy entering the live path before impact is hit despite an initial miss preview', () => {
  for (const bank of [false, true]) {
    const game = bank ? bankGame() : directGame()
    const x = game.enemies[0].x
    const aim = bank ? aimAtReflector(game) : traceTo(game, { x, y: 1.04, z: game.enemies[0].z - 4 })
    game.enemies[0].x -= bank ? 3 : 2.5
    equal(planShot(game, aim)?.legs.at(-1)?.contact === 'enemy', false)
    equal(fire(game, aim), true)
    advance(game, idle, bank ? 0.29 : 0.07)
    equal(game.shells.length, 1)
    game.enemies[0].x = x

    const hits = advance(game, idle, 0.9)
    equal(hits.filter((hit) => hit.contact === 'enemy').length, 1)
    equal(game.enemies[0].hp, config.enemy.maxHp - config.shell.damage)
  }
})

test('the sentry sweeps its turret but stays fixed behind a blocked sight line', () => {
  const game = createGame(undefined, missionOne)
  Object.assign(game.player, missionTwo.playerSpawn)
  const initialTurret = game.enemies[0].turretHeading
  advance(game, idle, 0.5)
  equal(game.enemies[0].x, sentry.spawn.x)
  equal(game.enemies[0].z, sentry.spawn.z)
  equal(game.enemies[0].heading, sentry.spawn.heading)
  ok(Math.abs(game.enemies[0].turretHeading - initialTurret) > 0.1)
  equal(game.enemies[0].warningPoint, null)
  equal(game.shells.length, 0)
})

test('mission one sentry rotates into tolerance before starting its warning', () => {
  const game = createGame(undefined, missionOne)
  const [enemy] = game.enemies
  Object.assign(game.player, leftFlank)
  const target = visiblePlayer(game, enemy)
  ok(target)
  const aim = gunAngles(game, enemy, target)!
  const turnSpeed = sentryTracking.turnDegreesPerSecond * Math.PI / 180
  const tolerance = sentryTracking.aimToleranceDegrees * Math.PI / 180
  const dt = 1 / 120
  let warnings = 0
  const error = () => Math.hypot(aim.turretHeading - enemy.turretHeading, aim.gunPitch - enemy.gunPitch)

  const startingError = error()
  ok(startingError > Math.PI / 3)
  for (let time = 0; time < 1 && !enemy.warningPoint; time += dt) {
    const before = error()
    advance(game, idle, dt, () => warnings++)
    ok(error() < before && before - error() <= turnSpeed * dt + 1e-9)
    if (error() > tolerance) {
      equal(enemy.warningPoint, null)
      equal(warnings, 0)
    }
  }
  deepEqual(enemy.warningPoint, target)
  equal(enemy.warningLeft, config.enemy.warningTime)
  equal(warnings, 1)
  equal(game.shells.length, 0)
})

test('the sentry gives a full warning before a direct shot and obeys its firing interval', () => {
  const game = createGame(undefined, missionOne)
  Object.assign(game.player, leftFlank)
  const target = visiblePlayer(game, game.enemies[0])
  ok(target)
  aimGun(game, game.enemies[0], target)
  game.enemies[0].reloadLeft = config.enemy.warningTime + 0.12
  advance(game, idle, 0.1)
  equal(game.enemies[0].warningPoint, null)
  advance(game, idle, 0.02)
  equal(game.enemies[0].warningLeft, config.enemy.warningTime)
  advance(game, idle, 0.36)
  ok(game.enemies[0].warningPoint)
  equal(game.shells.length, 0)
  advance(game, idle, 0.42)
  equal(game.enemies[0].warningPoint, null)
  const [shot] = game.shells
  equal(shot.owner, game.enemies[0].id)
  equal(shot.reflectionsLeft, 0)
  deepEqual(shot.bends, [])
  const issued = game.nextShellId

  advance(game, idle, sentry.shotInterval - 0.14)
  equal(game.nextShellId, issued)
  advance(game, idle, 0.3)
  equal(game.nextShellId, issued + 1)
  equal(game.enemies[0].x, sentry.spawn.x)
  equal(game.enemies[0].z, sentry.spawn.z)
})

test('a sentry sounds its second warning once shortly before firing and retries clear it', () => {
  const game = createGame(undefined, missionOne)
  const cues: { name: string; time: number }[] = []
  const mark = (name: string) => cues.push({ name, time: game.elapsed })
  const audio = {
    warnBeforeShot: (_enemy: EnemyState, bank: boolean, followUp: boolean) => {
      equal(bank, false)
      equal(followUp, false)
      mark('imminent')
    },
    enemyShot: () => mark('shot'),
  }
  function openFiringLine() {
    Object.assign(game.player, leftFlank)
    const [enemy] = game.enemies
    const target = visiblePlayer(game, enemy)
    ok(target)
    aimGun(game, enemy, target)
  }
  const step = (dt: number) => advance(game, idle, dt, () => mark('start'), undefined, audio)
  openFiringLine()
  step(0.36)
  deepEqual(cues.map(({ name }) => name), ['start'])
  equal(game.enemies[0].warningImminent, false)
  step(0.41)
  deepEqual(cues.map(({ name }) => name), ['start', 'imminent', 'shot'])
  ok(Math.abs(cues[2].time - cues[1].time - config.enemy.warningLeadTime) < 1 / 120)
  equal(game.enemies[0].warningImminent, false)

  retry(game)
  openFiringLine()
  step(0.36)
  damageTank(game, game.enemies[0], config.enemy.maxHp)
  step(1)
  deepEqual(cues.map(({ name }) => name), ['start', 'imminent', 'shot', 'start'])
  equal(game.enemies[0].warningImminent, false)
})

test('a rush sounds one final warning per shot without changing its burst interval', () => {
  const drill = projectilePractice('intercept-burst')!
  const game = createGame(undefined, { ...drill, playerSpawn: { x: 0, z: 10.5, heading: 0 } })
  const cues: { name: string; time: number }[] = []
  const mark = (name: string) => cues.push({ name, time: game.elapsed })
  const audio = {
    warnBeforeShot: (_enemy: EnemyState, bank: boolean, followUp: boolean) => {
      equal(bank, false)
      mark(followUp ? 'follow-up' : 'imminent')
    },
    enemyShot: () => mark('shot'),
  }
  for (let frame = 0; frame < 80 && game.nextShellId < 3; frame++) {
    advance(game, idle, 1 / 30, () => mark('start'), undefined, audio)
  }
  deepEqual(cues.map(({ name }) => name), ['start', 'imminent', 'shot', 'follow-up', 'shot', 'follow-up', 'shot'])
  for (const shot of [2, 4, 6]) {
    ok(Math.abs(cues[shot].time - cues[shot - 1].time - config.enemy.warningLeadTime) < 1 / 120)
    if (shot > 2) ok(Math.abs(cues[shot].time - cues[shot - 2].time - config.enemy.maneuvers.rush.burstInterval) < 1 / 120)
  }
})

test('the mission one sandbag tip clears the shoulder view when the sentry has a firing line', () => {
  const playerPosition = { x: -17.7, z: -12.6, heading: Math.PI }
  const gunMount = { ...sentry.spawn, y: vehicles[config.enemy.types.sentry.vehicle].gun.height }
  const dx = gunMount.x - playerPosition.x
  const dz = gunMount.z - playerPosition.z
  const yaw = Math.atan2(dx, dz) + Math.asin(config.camera.shoulderOffset / Math.hypot(dx, dz))
  const chase = createChaseCamera()

  for (const mission of [missionOne, missionTwo]) {
    const game = createGame(undefined, mission)
    Object.assign(game.player, playerPosition)
    chase.reset(game)
    chase.turn(playerPosition.heading + config.camera.yawOffset - yaw)

    ok(visiblePlayer(game, game.enemies[0]))
    const obstruction = wallImpact(mission.stage, chase.camera.position, gunMount)
    if (mission === missionOne) equal(obstruction, null)
    else equal(obstruction?.wall.height, 3.3)
  }
})

test('a sentry fires once at its warned aim after the player ducks behind cover', () => {
  const game = createGame(undefined, missionOne)
  const [enemy] = game.enemies
  const peek = { x: -17.7, z: -12.7 }
  const cover = { x: -17.7, z: -11.1 }
  const dt = 1 / 120
  const maxTurn = sentryTracking.turnDegreesPerSecond * Math.PI / 180 * dt
  let warnings = 0
  Object.assign(game.player, peek)
  advance(game, idle, 0.85, () => warnings++)
  const point = enemy.warningPoint
  ok(point)
  const aim = gunAngles(game, enemy, point)!
  const beforeCover = enemy.turretHeading
  Object.assign(game.player, cover)
  equal(visiblePlayer(game, enemy), null)
  advance(game, idle, dt)
  deepEqual(enemy.warningPoint, point)
  ok(enemy.warningLeft > 0)
  ok(Math.abs(enemy.turretHeading - beforeCover) <= maxTurn + 1e-9)
  equal(game.nextShellId, 0)

  advance(game, idle, enemy.warningLeft + dt)
  equal(enemy.warningPoint, null)
  equal(game.nextShellId, 1)
  const [shot] = game.shells
  equal(shot.owner, enemy.id)
  ok(Math.cos(Math.atan2(shot.direction.x, shot.direction.z) - aim.turretHeading) > 1 - 1e-9)
  advance(game, idle, config.shell.lifetime, () => warnings++)
  equal(game.player.hp, config.player.maxHp)
  equal(game.nextShellId, 1)
  equal(warnings, 1)
})

test('sentries hold their firing direction after losing sight, then resume their sweep smoothly', () => {
  for (const tracking of [sentryTracking, undefined]) {
    const mission: MissionDefinition = { ...missionOne, enemies: [{ ...sentry, tracking, relocate: false }] }
    const game = createGame(undefined, mission)
    const [enemy] = game.enemies
    const dt = 1 / 120
    Object.assign(game.player, { x: -17.7, z: -12.7 })
    for (let frame = 0; frame < 120 && !enemy.warningPoint; frame++) advance(game, idle, dt)
    ok(enemy.warningPoint)
    Object.assign(game.player, { x: -17.7, z: -11.1 })
    equal(visiblePlayer(game, enemy), null)
    advance(game, idle, enemy.warningLeft + dt)
    equal(game.nextShellId, 1)

    const locked = { heading: enemy.turretHeading, pitch: enemy.gunPitch, scanPhase: enemy.scanPhase }
    const left = enemy.scanHoldUntil - game.elapsed
    ok(Math.abs(left - config.enemy.types.sentry.postShotHold) < 2 * dt)
    advance(game, idle, left - 0.05)
    deepEqual({ heading: enemy.turretHeading, pitch: enemy.gunPitch, scanPhase: enemy.scanPhase }, locked)
    equal(game.player.hp, config.player.maxHp)

    advance(game, idle, 0.075)
    const turn = Math.abs(enemy.turretHeading - locked.heading)
    const speed = tracking?.turnDegreesPerSecond ?? config.enemy.types.sentry.scanTurnDegreesPerSecond
    ok(turn > 0 && turn <= speed * Math.PI / 180 * 0.075)
    ok(enemy.scanPhase !== locked.scanPhase)
    equal(game.nextShellId, 1)
    retry(game)
    equal(game.enemies[0].scanHoldUntil, 0)
  }
})

test('the patrol visits both stops and returns, with shots and warning only while parked', () => {
  const game = createGame(undefined, patrolDrill)
  Object.assign(game.player, leftFlank)
  const route = game.enemies[0].patrol
  ok(route)
  const visits: number[] = []
  const issuedAt: number[] = []
  for (let frame = 0; frame < 840 && visits.length < 3; frame++) {
    const shots = game.nextShellId
    advance(game, idle, 0.016667)
    if (route.stopLeft === 0) {
      equal(game.enemies[0].warningPoint, null)
      equal(game.nextShellId, shots)
      continue
    }
    ok(route.currentStop !== null)
    const point = drillPoints[route.currentStop]
    ok(Math.hypot(game.enemies[0].x - point.x, game.enemies[0].z - point.z) <= config.shell.recoilDistance + 0.006)
    if (visits.at(-1) !== route.currentStop) visits.push(route.currentStop)
    if (game.nextShellId > shots) {
      equal(game.nextShellId, shots + 1)
      issuedAt.push(route.currentStop)
    }
  }
  deepEqual(visits, [0, 1, 0])
  deepEqual(issuedAt, [0, 1])
})

test('the patrol ignores a clear line during transit and holds still through its warning', () => {
  const game = createGame(undefined, patrolDrill)
  Object.assign(game.player, leftFlank)
  advance(game, idle, 0.8)
  ok(game.enemies[0].x < patrol.spawn.x)
  equal(game.enemies[0].patrol?.stopLeft, 0)
  equal(game.enemies[0].warningPoint, null)
  equal(game.nextShellId, 0)
  const approach = Math.hypot(drillPoints[0].x - patrol.spawn.x, drillPoints[0].z - patrol.spawn.z) / patrol.speed
  advance(game, idle, approach - 0.8 + 0.07)
  ok(game.enemies[0].warningPoint)
  const fixed = { x: game.enemies[0].x, z: game.enemies[0].z }
  advance(game, idle, 0.26)
  equal(game.enemies[0].x, fixed.x)
  equal(game.enemies[0].z, fixed.z)
  equal(game.nextShellId, 0)
  const hits = advance(game, idle, 1)
  equal(game.nextShellId, 1)
  deepEqual(hits.map((hit) => hit.contact), ['player'])
})

test('both player routes result in victory followed by a fresh game', () => {
  for (const bank of [false, true]) {
    const game = bank ? bankGame() : directGame()
    for (let shot = 0; shot < config.enemy.maxHp; shot++) {
      equal(fire(game, bank ? aimAtReflector(game) : aimAtEnemy(game)), true)
      advance(game, idle, 0.9)
    }
    equal(game.outcome, 'won')
    equal(game.enemies[0].hp, 0)
    equal(fire(game, aimAtEnemy(game)), false)
    retry(game)
    deepEqual(game, createGame(undefined, missionOne))
  }
})

test('defeat clears the match and retry retains the vehicle, paint, and opponent', () => {
  const loadout = { vehicle: 'heavy', paint: 'slate' } as const
  for (const mission of [missionOne, patrolDrill]) {
    const game = createGame(loadout, mission)
    Object.assign(game.player, leftFlank)
    const hits = advance(game, idle, 32)
    equal(hits.filter((hit) => hit.contact === 'player').length, config.player.maxHp)
    equal(hits.at(-1)?.destroyed, true)
    equal(game.outcome, 'lost')
    equal(game.player.hp, 0)
    equal(game.shells.length, 0)
    retry(game)
    deepEqual(game, createGame(loadout, mission))
  }
})

test('retry removes a shell already in flight along a reflected path', () => {
  const game = bankGame()
  fire(game, aimAtReflector(game))
  advance(game, idle, 0.29)
  equal(game.shells[0].bends.length, 1)
  retry(game)
  deepEqual(game, createGame(undefined, missionOne))
})

test('all vehicle selections launch from the common cannon on their chassis mount', () => {
  for (const vehicle of Object.keys(vehicles) as VehicleId[]) {
    const game = directGame(createGame({ vehicle, paint: 'forest' }, missionOne))
    const before = { ...game.player }
    equal(fire(game, aimAtEnemy(game)), true)
    const [shell] = game.shells
    ok(Math.abs(Math.hypot(
      shell.x - before.x, shell.y - vehicles[vehicle].gun.height, shell.z - before.z,
    ) - mainGun.length) < 0.0001)
    deepEqual(advance(game, idle, 1).map((hit) => hit.contact), ['enemy'])
  }
})

test('a successful shot recoils before the next aim, and reload blocks repeat clicks while driving stays enabled', () => {
  const game = directGame(createGame({ ...defaultLoadout, hullPart: 'armor' }))
  const originalZ = game.player.z
  const aim = aimAtEnemy(game)
  equal(fire(game, aim), true)
  ok(Math.abs(game.player.z - originalZ - config.shell.recoilDistance) < 0.00001)
  const afterShot = { ...game.player }
  equal(game.player.reloadLeft, config.shell.reloadTime)
  equal(fire(game, aim), false)
  deepEqual(game.player, afterShot)
  advance(game, { throttle: -1, turn: 1 }, 0.4)
  ok(game.player.z > afterShot.z)
  ok(game.player.heading > afterShot.heading)
  equal(fire(game, aimAtEnemy(game)), false)
  advance(game, idle, config.shell.reloadTime - 0.4)
  equal(fire(game, aimAtEnemy(game)), true)
  equal(game.nextShellId, 2)
})

test('recoil respects walls, vehicle clearance and the field edge', () => {
  const game = createGame({ ...defaultLoadout, hullPart: 'armor' }, trial)
  const radius = vehicles.medium.radius
  const eastShot = { point: { x: 8, y: 1.12, z: 0 }, contact: null } as const
  Object.assign(game.player, { x: 0.5 + radius + 0.14, z: 0 })
  equal(fire(game, eastShot), true)
  ok(game.player.x < 0.5 + radius + 0.14)
  equal(overlapsWall(trial.stage, game.player, radius), false)

  retry(game)
  const xLimit = -trial.stage.halfWidth + radius
  Object.assign(game.player, { x: xLimit + 0.1, z: 0 })
  equal(fire(game, eastShot), true)
  equal(game.player.x, xLimit)

  retry(game)
  Object.assign(game.player, { x: -3.6, z: 0 })
  const other = game.enemies[0]
  const gap = radius + vehicles.light.radius
  Object.assign(other, { x: game.player.x - gap - 0.14, z: 0 })
  equal(fire(game, eastShot), true)
  ok(game.player.x < -3.6)
  ok(game.player.x - other.x >= gap)
})

test('a flying shell keeps its launch direction after the player turns and moves', () => {
  const game = bankGame()
  equal(fire(game, aimAtReflector(game)), true)
  advance(game, { throttle: 1, turn: 1 }, 0.07)
  ok(game.player.z < rightFront.z)
  deepEqual(advance(game, idle, 0.9).map((hit) => hit.contact), ['bounce', 'enemy'])
})

test('the chase camera preserves world direction when the hull turns and follows position', () => {
  const game = createGame(undefined, missionOne)
  const chase = createChaseCamera()
  chase.reset(game)
  const start = chase.camera.position.clone()
  const orientation = chase.camera.quaternion.clone()

  advance(game, { throttle: 0, turn: 1 }, 0.25)
  chase.update(game, 0.25)
  deepEqual(chase.camera.quaternion.toArray(), orientation.toArray())
  deepEqual(chase.camera.position.toArray(), start.toArray())

  advance(game, { throttle: 1, turn: 0 }, 0.25)
  chase.update(game, 0.25)
  ok(chase.camera.position.distanceTo(start) > 0.5)
  ok(chase.camera.quaternion.angleTo(orientation) < 0.000001)

  chase.rotate(30, 10)
  ok(chase.camera.quaternion.angleTo(orientation) > 0.04)
})

test('the spawn stays under cover in every mission as routes are chosen', () => {
  for (const mission of config.missions) {
    const game = createGame(undefined, mission)
    advance(game, idle, 8)
    equal(game.player.hp, config.player.maxHp)
    equal(game.nextShellId, 0)
  }
})

test('the same sentry can be hit from the left flank and both right-side bank positions', () => {
  const game = createGame({ vehicle: 'heavy', paint: 'slate' }, missionOne)
  Object.assign(game.player, leftFlank)
  equal(planShot(game, aimAtEnemy(game))?.legs.at(-1)?.contact, 'enemy')

  for (const position of [rightFront, rightRear]) {
    Object.assign(game.player, position)
    equal(aimAtEnemy(game).contact, 'wall')
    deepEqual(planShot(game, aimAtReflector(game))?.legs.map((leg) => leg.contact), ['bounce', 'enemy'])
  }
  Object.assign(game.player, { x: rightFront.x, z: rightFront.z - 1.25 })
  ok(planShot(game, aimAtReflector(game))?.legs.at(-1)?.contact !== 'enemy')
})

test('the central-left route exposes the west patrol stop while the east stop stays sheltered', () => {
  const game = createGame(undefined, patrolDrill)
  Object.assign(game.player, { x: -7.8, z: -4.4 })
  Object.assign(game.enemies[0], drillPoints[0])
  equal(aimAtEnemy(game).contact, 'enemy')
  Object.assign(game.enemies[0], drillPoints[1])
  equal(aimAtEnemy(game).contact, 'wall')
})

test('all marked routes and the transverse link have clearance for a heavy tank', () => {
  const radius = vehicles.heavy.radius
  for (const marking of Object.values(stage.markings)) {
    for (let index = 1; index < marking.points.length; index++) {
      const [x, z] = marking.points[index - 1]
      const [endX, endZ] = marking.points[index]
      const steps = Math.ceil(Math.hypot(endX - x, endZ - z) / 0.1)
      for (let part = 0; part <= steps; part++) {
        const position = { x: x + (endX - x) * part / steps, z: z + (endZ - z) * part / steps }
        ok(Math.abs(position.x) <= stage.halfWidth - radius)
        ok(Math.abs(position.z) <= stage.halfDepth - radius)
        equal(overlapsWall(stage, position, radius), false)
      }
    }
  }
})

test('the shoulder camera pulls in at a high wall, then recovers smoothly on turning away', () => {
  const game = createGame({ vehicle: 'heavy', paint: 'slate' }, missionOne)
  Object.assign(game.player, { x: -15.55, z: 8.6, heading: -Math.PI / 2 - config.camera.yawOffset })
  const chase = createChaseCamera()
  chase.reset(game)
  const anchor = { x: game.player.x, y: config.camera.height, z: game.player.z }
  const distance = () => Math.hypot(chase.camera.position.x - anchor.x, chase.camera.position.z - anchor.z)
  const shortened = distance()
  ok(shortened < config.camera.distance * 0.65)
  equal(wallImpact(stage, anchor, chase.camera.position, config.camera.wallClearance), null)
  chase.turn(Math.PI)
  ok(Math.abs(distance() - shortened) < 0.0001)
  chase.update(game, 0.4)
  ok(distance() > config.camera.distance * 0.94)
})

test('the patrol can reach all three stops while maintaining clearance from the sentry and walls', () => {
  const game = createGame(undefined, missionTwo)
  const [guard, rover] = game.enemies
  const clearance = vehicles.heavy.radius + vehicles.light.radius
  const stops = new Set<number>()
  for (let step = 0; step < 4200; step++) {
    advance(game, idle, 0.01)
    ok(Math.hypot(guard.x - rover.x, guard.z - rover.z) > clearance)
    equal(overlapsWall(stage, rover, vehicles.light.radius), false)
    if (rover.patrol!.stopLeft > 0) stops.add(rover.patrol!.currentStop!)
  }
  deepEqual([...stops].sort(), [0, 1, 2])
})

test('the same seed and timed inputs replay the full patrol after retry', () => {
  const game = createGame(undefined, missionTwo, 37)
  function play() {
    const visits: number[] = []
    for (let step = 0; step < 1800; step++) {
      const controls = { throttle: step < 12 ? 1 : 0, turn: step >= 12 && step < 25 ? -1 : 0 }
      advance(game, controls, 1 / 60)
      const stop = game.enemies[1].patrol!.currentStop
      if (stop !== null && stop !== visits.at(-1)) visits.push(stop)
    }
    ok(visits.length >= 4)
    return { visits, state: structuredClone(game) }
  }
  const original = play()
  retry(game)
  equal(game.seed, 37)
  equal(game.enemies[1].patrol!.randomState, 37)
  deepEqual(play(), original)
})

test('different seeds choose different open sides and prefer a new stop over doubling back', () => {
  const setup = missionTwo.enemies[1]
  ok(setup.kind === 'patrol')
  const destinations = [7, 1].map((seed) => {
    const game = createGame(undefined, missionTwo, seed)
    advance(game, idle, 5.7)
    return game.enemies[1].patrol!.route?.to
  })
  deepEqual(destinations, [1, 2])

  let backtracks = 0
  for (let seed = 0; seed < 120; seed++) {
    const game = createGame(undefined, missionTwo, seed)
    const rover = game.enemies[1]
    Object.assign(rover, missionTwo.stage.navigation.points.westSouth)
    Object.assign(rover.patrol!, { route: null, currentStop: 0, previousStop: 1 })
    advance(game, idle, 0.01)
    if (rover.patrol!.route?.to === 1) backtracks++
  }
  ok(backtracks > 0 && backtracks < 30, `returned on ${backtracks} of 120 seeds`)
})

test('an allied tank entering the selected patrol path causes a retreat and a different open route', () => {
  const game = createGame({ vehicle: 'heavy', paint: 'slate' }, missionTwo, 7)
  const rover = game.enemies[1]
  advance(game, idle, 5.95)
  equal(rover.patrol!.route?.to, 1)
  ok(rover.z < 3)
  Object.assign(game.player, { x: 18, z: 14 })
  Object.assign(game.enemies[0], { x: -16.8, z: -3 })
  advance(game, idle, 0.05)
  equal(rover.patrol!.route?.retreat, true)
  equal(rover.warningPoint, null)
  advance(game, idle, 3.1)
  equal(rover.patrol!.currentStop, 2)
  equal(rover.patrol!.previousStop, 0)
  ok(rover.patrol!.stopLeft > 0)
})

test('a blocked patrol waits silently, then takes the sole open link even if it leads back', () => {
  const game = createGame(undefined, missionTwo, 1)
  const [guard, rover] = game.enemies
  const setup = rover.deployment
  ok(setup.kind === 'patrol')
  Object.assign(rover, missionTwo.stage.navigation.points.westSouth)
  Object.assign(rover.patrol!, { route: null, currentStop: 0, previousStop: 1 })
  Object.assign(game.player, { x: -16.8, z: 0 })
  Object.assign(guard, { x: -12.8, z: 3.5 })
  advance(game, idle, 0.4)
  equal(rover.patrol!.route?.to ?? null, null)
  equal(rover.warningPoint, null)
  Object.assign(game.player, missionTwo.playerSpawn)
  advance(game, idle, 0.35)
  equal(rover.patrol!.route?.to, 1)
})

test('direct fire hits the nearer tank, resumes combat after the first kill, and resets the duo after victory', () => {
  const loadout = { vehicle: 'heavy', paint: 'slate' } as const
  const duel = { ...missionTwo, enemies: missionTwo.enemies.slice(0, 2) }
  const game = directGame(createGame(loadout, duel))
  const [guard, rover] = game.enemies
  guard.hp = 1
  Object.assign(rover, { x: -8, z: -2.5, hp: 1, reloadLeft: 30 })
  rover.patrol!.stopLeft = 10

  const aim = traceTo(game, { ...guard, y: 0.56 })
  equal(aim.contact === 'enemy' && aim.enemyId, rover.id)
  equal(fire(game, aim), true)
  equal(advance(game, idle, 0.7).at(-1)?.enemyId, rover.id)
  deepEqual(game.enemies.map((enemy) => enemy.hp), [1, 0])
  equal(game.outcome, 'playing')
  advance(game, idle, config.shell.reloadTime - 0.7)

  equal(fire(game, aimAtEnemy(game)), true)
  equal(advance(game, idle, 0.7).at(-1)?.enemyId, guard.id)
  equal(game.outcome, 'won')
  retry(game)
  deepEqual(game, createGame(loadout, duel))
})

test('formation seeds choose consistent layouts without changing the patrol seed or the other deployments', () => {
  const a = createGame(undefined, formation, 37)
  const b = createGame(undefined, formation, 38)
  equal(a.formation, 'A')
  equal(b.formation, 'B')
  equal(createGame(undefined, formation, 0).formation, 'A')
  equal(createGame(undefined, formation, 0xffffffff).formation, 'B')
  deepEqual(createGame(undefined, formation, 37), a)
  deepEqual(createGame(undefined, formation, 38), b)
  deepEqual(a.enemies.map(({ id, kind }) => [id, kind]), b.enemies.map(({ id, kind }) => [id, kind]))
  deepEqual(a.enemies[0].deployment, formation.enemies[0])
  deepEqual(b.enemies.slice(1).map((e) => e.deployment), formation.enemies.slice(1))
  ok(a.enemies[0].x !== b.enemies[0].x && a.enemies[0].heading !== b.enemies[0].heading)
  const fixed: MissionDefinition = { ...formation, formations: undefined }
  for (const game of [a, b]) {
    deepEqual(game.enemies[2].patrol, createGame(undefined, fixed, game.seed).enemies[2].patrol)
    equal(game.enemies[2].patrol?.randomState, game.seed)
  }
})

function playBankWindow(bankEnabled: boolean, maxHp: 1 | 4, exit: 'inner' | 'stop' | 'wait' | 'outer') {
  const game = createGame(undefined, bankWindowMission(bankEnabled, maxHp), bankWindowSeed)
  const dt = 1 / 120
  const player = game.player
  const hits: ReturnType<typeof advance> = []
  const warnings: NonNullable<GameState['enemies'][number]['warningPath']>[] = []
  const directWarnings: number[] = []
  let time = 0
  let lastHitTime = 0
  let bounceTime = 0
  let crossed = false
  function step(controls = idle) {
    time += dt
    const impacts = advance(game, controls, dt, (enemy, bank) => {
      if (bank && enemy.warningPath) warnings.push(enemy.warningPath)
      if (!bank && enemy.kind === 'sentry') directWarnings.push(enemy.id)
    })
    if (impacts.some(({ contact }) => contact === 'player')) lastHitTime = time
    if (impacts.some(({ contact }) => contact === 'bounce')) bounceTime = time
    hits.push(...impacts)
    crossed ||= game.shells.some((shell) => shell.owner === 0 && shell.bends.length === 1 && shell.z < 3.15)
  }
  function driveUntil(controls: typeof idle, reached: () => boolean) {
    for (let tick = 0; tick < 720 && game.outcome === 'playing' && !reached(); tick++) step(controls)
    if (game.outcome === 'playing') ok(reached(), `control stopped at ${player.x}, ${player.z}`)
  }
  driveUntil({ turn: 0, throttle: 1 }, () => player.x <= -4)
  driveUntil({ turn: 0, throttle: -1 }, () => player.x >= (exit === 'outer' ? 8.5 : 3.8))
  if (exit === 'wait') driveUntil(idle, () => time >= 5.55)
  driveUntil({ turn: -1, throttle: 0 }, () => player.heading <= -Math.PI + 0.01)
  const stoppingZ = exit === 'stop' ? 6.0 : 3.2
  driveUntil({ turn: 0, throttle: 1 }, () => player.z <= stoppingZ)
  const arrival = time
  driveUntil(idle, () => time >= arrival + 0.35)
  return { game, hits, warnings, directWarnings, crossed, lastHitTime, bounceTime }
}

test('the patrol warns at the real reflector and its live bank hits the inner withdrawal ramp', () => {
  const old = playBankWindow(false, 4, 'inner')
  const live = playBankWindow(true, 4, 'inner')
  equal(old.game.mission.stage, live.game.mission.stage)
  const candidate = {
    name: 'bank-window',
    mission: live.game.mission,
    destinations: ['nearWest', 'innerMouth', 'innerLane', 'outerMouth', 'outerLane', 'farEast'],
  }
  const concept = { id: candidate.name, candidates: [candidate], fallback: candidate, check: () => [] }
  deepEqual(checkCandidate(concept, candidate, bankWindowSeed), [])
  ok(old.directWarnings.length && live.directWarnings.length)
  equal(old.warnings.length, 0)
  equal(old.game.player.hp, 4)
  equal(live.warnings.length, 1)
  const [turn, end] = live.warnings[0].legs
  const bounce = live.hits.find(({ contact }) => contact === 'bounce')
  const impact = live.hits.find(({ contact }) => contact === 'player')
  ok(bounce && impact)
  equal(turn.contact, 'bounce')
  ok(Math.hypot(bounce.x - turn.point.x, bounce.y - turn.point.y, bounce.z - turn.point.z) < 0.001)
  ok(Math.abs(bounce.z - 13.975) < 0.001)
  ok(end.point.z < impact.z)
  deepEqual([bounce.owner, impact.owner, impact.legIndex], [0, 0, 1])
  equal(bounce.shellId, impact.shellId)
  ok(live.lastHitTime > live.bounceTime)
  equal(live.game.player.hp, 3)
  const stopped = playBankWindow(true, 4, 'stop')
  equal(stopped.game.player.hp, 3)
  ok(stopped.hits.some(({ owner, contact, legIndex }) => owner === 0 && contact === 'player' && legIndex === 1))
})

test('waiting for the reflected round or using the outer exit avoids it at either starting HP', () => {
  for (const hp of [4, 1] as const) {
    for (const exit of ['wait', 'outer'] as const) {
      const { game, crossed, warnings } = playBankWindow(true, hp, exit)
      equal(warnings.length, 1)
      equal(crossed, true)
      equal(game.player.hp, hp)
      equal(game.outcome, 'playing')
    }
  }
  const { game } = playBankWindow(true, 1, 'inner')
  equal(game.outcome, 'lost')
  equal(game.player.hp, 0)
  const initial = createGame(undefined, game.mission, bankWindowSeed)
  retry(game)
  deepEqual(game, initial)
  equal(game.mission.stage, initial.mission.stage)
})

test('a bank warning uses the full muzzle-to-expiry flight instead of the search range', () => {
  const game = createGame(undefined, bankWindowMission(true, 4), bankWindowSeed)
  const [enemy] = game.enemies
  const dt = 1 / 120
  const moveUntil = (throttle: number, reached: () => boolean) => {
    for (let tick = 0; tick < 600 && !reached(); tick++) advance(game, { throttle, turn: 0 }, dt)
    ok(reached())
  }
  moveUntil(1, () => game.player.x <= -4)
  moveUntil(-1, () => game.player.x >= 3.8)
  moveUntil(0, () => !!enemy.warningPath)
  const preview = enemy.warningPath!
  moveUntil(0, () => game.shells.some((shell) => shell.owner === enemy.id && shell.reflectionsLeft === 1))
  const round = structuredClone(game.shells.find((shell) => shell.owner === enemy.id && shell.reflectionsLeft === 1)!)
  const staticGame = { ...game, enemies: [], player: { ...game.player, hp: 0 } }
  const hits: ReturnType<typeof advance> = []
  while (stepShells(staticGame, dt, hits, [round]).length) { /* Follow the live projectile through to its expiry. */ }
  const proximity = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  deepEqual(hits.map(({ contact }) => contact), ['bounce'])
  ok(proximity(preview.legs[0].point, hits[0]) < 0.001)
  ok(proximity(preview.legs.at(-1)!.point, round) < 0.001)
  const travel = proximity(preview.start, hits[0]) + proximity(hits[0], round)
  ok(Math.abs(travel - config.enemy.shellSpeed * config.shell.lifetime) < 0.001)
})

const pursuitDrill = generatedConcepts.find(({ id }) => id === 'generated-pursuit')!

function tacticsAtMouth(seed: number) {
  const { mission } = resolveMission(pursuitDrill.fallback.mission, seed, pursuitDrill)
  const game = createGame(undefined, mission, seed)
  const direction = Math.sign(game.player.z)
  const dt = 1 / 120
  const snapshots: { at: number; id: number; role: string | null; action?: string; opening?: string; observer?: number }[] = []
  const cues: { at: number; owner: number; bank: boolean }[] = []
  const tick = (turn: number, throttle: number) => {
    advance(game, { turn, throttle }, dt, (e, bank) => cues.push({ at: game.elapsed, owner: e.id, bank }))
    for (const enemy of game.enemies) {
      const state = enemy.patrol?.pursuit?.tactics
      if (!state?.role) continue
      snapshots.push({ at: game.elapsed, id: enemy.id, role: state.role, action: state.plan?.action,
        opening: state.plan?.opening, observer: state.shared?.observer })
    }
  }
  while (Math.abs(Math.atan2(Math.sin(game.player.heading + Math.PI / 2), Math.cos(game.player.heading + Math.PI / 2))) > 0.02) {
    tick(direction, 0)
  }
  for (let i = 0; i < 280 && game.player.x > -6.45 && game.outcome === 'playing'; i++) tick(0, 1)
  for (let i = 0; i < 105 && game.outcome === 'playing'; i++) tick(0, 0)
  return { game, snapshots, cues }
}

test('two patrols split the approach, keep the observer ID and replay the same assignments and shots', () => {
  for (const seed of [37, 42]) {
    const first = tacticsAtMouth(seed)
    const second = tacticsAtMouth(seed)
    deepEqual(first, second)
    const { game, snapshots, cues } = first
    ok(snapshots.some((state) => state.id === 0 && state.role === 'pursuer' && state.observer === 0))
    ok(snapshots.some((state) => state.id === 3 && state.role === 'flanker' && state.observer === 0 &&
      (state.action === 'bank' || state.action === 'reposition') && (state.opening === 'farEast' || state.opening?.startsWith('outer'))))
    ok(cues.length, JSON.stringify({ seed, cues }))
    const scout = game.enemies[0]
    const flank = game.enemies[3]
    damageTank(game, scout, scout.hp)
    advance(game, idle, 1.3)
    const state = flank.patrol?.pursuit?.tactics
    equal(state?.role, 'pursuer')
    ok(state?.shared)
    retry(game)
    deepEqual(game, createGame(undefined, game.mission, seed))
  }
})

test('the last visible movement can select a bank or a different firing position on the same field', () => {
  const concept = generatedConcepts.find(({ id }) => id === 'generated-bank')!
  for (const [seed, direction, x] of [[37, 1, 11], [39, -1, -7]] as const) {
    const game = createGame(undefined, resolveMission(concept.fallback.mission, seed, concept).mission, seed)
    const rover = game.enemies[1]
    ok(rover.deployment.kind === 'patrol' && rover.deployment.pursuit)
    Object.assign(rover, game.mission.stage.navigation.points.direct)
    const order = { visible: null, report: null, role: 'pursuer', partner: null } as const
    const observation = {
      observer: rover.id, at: 0, point: { x, y: 0.94, z: 1 }, heading: Math.PI, turretHeading: Math.PI,
    }
    const settings = rover.deployment.pursuit
    const plan = (sign: number) => chooseTacticalPlan(game, rover, settings,
      { ...observation, movement: { x: direction * sign * 5, z: 0 } }, order, null, false)
    const bank = plan(1)
    const direct = plan(-1)
    equal(bank?.action, 'bank')
    ok(direct?.action === 'reposition' || direct?.action === 'bank')
    ok(bank?.path.length && direct?.path.length)
    ok(bank.target.point.x !== direct.target.point.x)
  }
})

test('a blocked firing lane leads to the other opening, and a sealed route ends in patrol', () => {
  const points = {
    home: { x: -7, z: 0 }, westNorth: { x: -5, z: -7 }, westSouth: { x: -5, z: 7 },
    northGap: { x: 0, z: -7 }, southGap: { x: 0, z: 7 }, northShot: { x: 5, z: -7 }, southShot: { x: 5, z: 7 },
  }
  const wall = { x: 0, z: 0, width: 1.5, depth: 9, height: 2.6, material: 'breakable' } as const
  const stage = {
    name: 'tactical route drill', instruction: '', halfWidth: 16, halfDepth: 13, surroundingHeight: -1,
    walls: [wall], markings: {},
    navigation: { points, links: [
      { from: 'westNorth', to: 'northGap' }, { from: 'northGap', to: 'northShot' },
      { from: 'westSouth', to: 'southGap' }, { from: 'southGap', to: 'southShot' },
    ] },
  }
  const patrol = config.missions[1].enemies[1]
  const mission: MissionDefinition = {
    number: 0, stage, playerSpawn: { x: 6.5, z: 2, heading: 0 },
    enemies: [
      { ...patrol, spawn: { ...points.home, heading: -Math.PI / 2 }, stops: ['home'],
        pursuit: { ...patrol.pursuit, bankRange: 0, tactics: { openings: ['northShot', 'southShot'] } } },
      { kind: 'sentry', spawn: { x: -13, z: -7, heading: 0 }, shotInterval: 4 },
    ],
  }
  for (const sealed of [false, true]) {
    const game = createGame(undefined, sealed ? { ...mission, stage: { ...stage, walls: [{ ...wall, depth: 26 }],
      navigation: { points: { home: points.home }, links: [] } } } : mission, 17)
    const [rover, ally] = game.enemies
    const pursuit = rover.patrol!.pursuit!
    const state = pursuit.tactics!
    state.observed = { observer: rover.id, at: 0, point: { x: 6.5, z: 0, y: 0.94 },
      heading: 0, turretHeading: 0, movement: { x: 0, z: 0 } }
    ally.reloadLeft = 20
    advance(game, idle, 0.025)
    if (sealed) {
      equal(state.plan?.action, 'search')
      advance(game, idle, 4.3)
      equal(pursuit.mode, 'patrol')
      equal(state.plan, null)
    } else {
      equal(state.plan?.opening, 'northShot')
      const [waypoint] = pursuit.path
      const dx = waypoint.x - rover.x
      const dz = waypoint.z - rover.z
      const ratio = 3.6 / Math.hypot(dx, dz)
      Object.assign(ally, { x: rover.x + dx * ratio, z: rover.z + dz * ratio })
      advance(game, idle, 0.58)
      equal(state.plan?.opening, 'southShot')
      deepEqual(state.avoid?.goal, points.northShot)
    }
  }
})

test('classic practice changes patrol decisions while preserving the deployment and numbered missions use tactics', () => {
  for (const [number, id, seed] of [[4, 'generated-bank', 39], [6, 'generated-pursuit', 42]] as const) {
    const concept = generatedConcepts.find((entry) => entry.id === id)!
    const entry = concept.fallback.mission
    const modern = resolveMission(entry, seed, concept).mission
    const classic = resolveMission(entry, seed, concept, true).mission
    const campaign = resolveMission({ number, conceptId: id }, seed, undefined, true).mission
    const campaignPractice = resolveMission(entry, seed, campaignConcept(id)).mission
    equal(classic.stage, modern.stage)
    equal(campaignPractice.stage, campaign.stage)
    deepEqual(campaignPractice.enemies, campaign.enemies)
    deepEqual(classic.playerSpawn, modern.playerSpawn)
    deepEqual(classic.enemies.map((enemy) => [enemy.kind, enemy.spawn]), modern.enemies.map((enemy) => [enemy.kind, enemy.spawn]))
    equal(createGame(undefined, classic, seed).enemies.some((enemy) => enemy.patrol?.pursuit?.tactics), false)
    ok(createGame(undefined, campaign, seed).enemies.some((enemy) => enemy.patrol?.pursuit?.tactics))
  }
})

test('a hidden player does not steer the next tactical route until there is a new sighting', () => {
  const { mission } = resolveMission(pursuitDrill.fallback.mission, 37, pursuitDrill)
  const game = createGame(undefined, { ...mission, enemies: [mission.enemies[0]] }, 37)
  const west = game.enemies[0]
  Object.assign(west, { ...mission.stage.navigation.points.westMid, turretHeading: 0 })
  Object.assign(game.player, { x: -2, z: 9.3 })
  advance(game, idle, 0.15)
  const recorded = west.patrol?.pursuit?.tactics?.observed
  ok(recorded)
  const compare = structuredClone(game)
  Object.assign(game.player, { x: 5.5, z: 3.2 })
  Object.assign(compare.player, { x: 7.8, z: -3.2 })
  equal(visiblePlayer(game, west), null)
  equal(visiblePlayer(compare, compare.enemies[0]), null)
  advance(game, idle, 0.4)
  advance(compare, idle, 0.4)
  deepEqual(game.enemies, compare.enemies)
  equal(west.patrol?.pursuit?.tactics?.observed, recorded)
  Object.assign(game.player, { x: -4, z: 8.5 })
  west.turretHeading = Math.atan2(game.player.x - west.x, game.player.z - west.z)
  advance(game, idle, 0.04)
  const fresh = west.patrol?.pursuit?.tactics?.observed
  ok(fresh && fresh.at > recorded.at)
  equal(fresh.point.x, -4)
})

test('the extra campaign sentries leave the heavy passages and the original patrol loops clear', () => {
  for (const [mission, destinations, contested] of [
    [missionTwo, ['southLane', 'southCover', 'westLink', 'northLane'], missionTwo.stage.navigation.points.southCover],
    [missionThree, ['westApproach', 'westGate', 'eastTurn', 'eastShot', 'eastRear'], missionThree.stage.navigation.points.eastShot],
  ] as const) {
    const candidate = { name: mission.stage.name, mission, destinations }
    const concept = { id: 'campaign-passages', candidates: [candidate], fallback: candidate, check: () => [] }
    deepEqual(checkCandidate(concept, candidate, 37), [])
    const game = createGame(undefined, mission, 37)
    const sentry = game.enemies[2]
    equal(sentry.kind, 'sentry')
    equal(visiblePlayer(game, sentry), null)
    Object.assign(game.player, contested)
    ok(visiblePlayer(game, sentry))
  }
})

test('generated concepts pass their physical and tactical checks over consecutive and boundary seeds', () => {
  const seeds = [...Array.from({ length: 128 }, (_, seed) => seed), 0x80000000, 0xfffffffe, 0xffffffff]
  for (const concept of generatedConcepts) {
    const selected = new Set()
    for (const seed of seeds) {
      const result = generateStage(concept, seed)
      equal(result.usedFallback, false)
      deepEqual(checkCandidate(concept, result.candidate, seed), [], `${concept.id}, seed ${seed}`)
      deepEqual(generateStage(concept, seed), result)
      selected.add(result.candidate)
    }
    const comparison = concept.id === 'generated-pursuit' ? [37, 42] : [37, 38, 39]
    equal(selected.size, comparison.length)
    const examples = comparison.map((seed) => generateStage(concept, seed).candidate.mission)
    equal(new Set(examples.map(({ stage }) => stage.halfWidth)).size, comparison.length)
    equal(new Set(examples.map(({ stage }) => JSON.stringify(stage.walls))).size, comparison.length)
  }
})

test('generated concepts stop trying invalid candidates and validate the fallback before use', () => {
  for (const concept of generatedConcepts) {
    const seed = 37
    const { mission } = concept.fallback
    const rejected = concept.candidates.find((candidate) => checkCandidate(concept, candidate, seed).length > 0) ?? {
      ...concept.fallback,
      mission: { ...mission, stage: { ...mission.stage, halfWidth: 0 } },
    }
    const constrained = { ...concept, candidates: Array.from({ length: 6 }, () => rejected) }
    const result = generateStage(constrained, seed)
    equal(result.rejected.length, 4)
    ok(result.rejected.every(({ reasons }) => reasons.length > 0))
    equal(result.usedFallback, true)
    equal(result.candidate, concept.fallback)
    deepEqual(checkCandidate(concept, result.candidate, seed), [])
  }
})

test('mission six comparison varies only its named roster or deployment and repeats on retry', () => {
  const rush = pursuitComparison('rush', 'standard')
  const bank = pursuitComparison('bank', 'standard')
  const advanced = pursuitComparison('rush', 'advanced')
  const [rushGame, bankGame, advancedGame] = [rush, bank, advanced].map((concept) =>
    createGame(defaultLoadout, resolveMission(concept.fallback.mission, 37, concept).mission, 37))
  const spawns = (game: GameState) => game.enemies.map(({ deployment }) => deployment.spawn)
  const roles = (game: GameState) => game.enemies.map(({ deployment }) =>
    deployment.kind === 'patrol' ? deployment.role : deployment.kind)
  equal(rushGame.stage, bankGame.stage)
  equal(rushGame.stage, advancedGame.stage)
  deepEqual(rushGame.mission.playerSpawn, bankGame.mission.playerSpawn)
  deepEqual(rushGame.mission.playerSpawn, advancedGame.mission.playerSpawn)
  deepEqual(spawns(rushGame), spawns(bankGame))
  equal(rushGame.enemies.length, 7)
  equal(bankGame.enemies.length, 7)
  ok(roles(rushGame).filter((role) => role === 'rush').length > roles(bankGame).filter((role) => role === 'rush').length)
  ok(roles(bankGame).filter((role) => role === 'ricochet' || role === 'layer').length >= 4)
  deepEqual(roles(rushGame), roles(advancedGame))
  ok(spawns(rushGame).some((spawn, id) => spawn.x !== spawns(advancedGame)[id].x || spawn.z !== spawns(advancedGame)[id].z))
  const original = structuredClone(advancedGame)
  advance(advancedGame, { throttle: 1, turn: 0 }, 1.2)
  retry(advancedGame)
  deepEqual(advancedGame, original)
})

test('campaign seeds select valid independent layout, placement and roster variants through mission fifteen', () => {
  const seeds = [...Array.from({ length: 64 }, (_, seed) => seed), 0x80000000, 0xfffffffe, 0xffffffff]
  for (const entry of config.generatedMissions) {
    const concept = campaignConcept(entry.conceptId)!
    const all = new Map<string, Map<string, Set<string>>>()
    const roleCounts = new Set<string>()
    for (const seed of seeds) {
      const { mission, generation } = resolveMission(entry, seed)
      ok(generation)
      const { candidate } = generation
      const { layout, deployment, roster } = candidate.variants!
      const layouts = all.get(layout) ?? new Map<string, Set<string>>()
      const deployments = layouts.get(deployment) ?? new Set<string>()
      deployments.add(roster)
      layouts.set(deployment, deployments)
      all.set(layout, layouts)
      const rosterSignature = mission.enemies.map((enemy) => enemy.kind === 'patrol' ? enemy.role : enemy.kind).sort().join(',')
      roleCounts.add(rosterSignature)
      equal(generation.usedFallback, false)
      deepEqual(checkCandidate(concept, candidate, seed), [])
      deepEqual(resolveMission(entry, seed).mission, mission)
      equal(createGame(undefined, mission, seed).enemies.find((enemy) => enemy.patrol)?.patrol?.randomState, seed)
    }
    ok(all.size >= 2)
    ok(roleCounts.size >= 2)
    ok([...all.values()].some((layout) => layout.size >= 2 && [...layout.values()].some((rosters) => rosters.size >= 2)))
    const fallback = concept.fallback
    const invalid = { ...fallback, mission: { ...fallback.mission, playerSpawn: { x: 0, z: 1000, heading: 0 } } }
    const result = generateStage({ ...concept, candidates: Array.from({ length: 5 }, () => invalid) }, 42)
    equal(result.rejected.length, 4)
    ok(result.rejected.every(({ reasons }) => reasons.some((reason) => reason.includes('出撃位置'))))
    equal(result.candidate, fallback)
    equal(result.usedFallback, true)
  }
})

test('a candidate with a patrol uses its deployment seed and rejects an obstructed first stop', () => {
  const mission = config.practiceMissions[0].mission
  const fallback = { name: 'patrol', mission, destinations: [] }
  const concept = { id: 'patrol-check', candidates: [fallback], fallback, check: () => [] }
  const seed = 0xffffffff
  const { candidate } = generateStage(concept, seed)
  equal(createGame(undefined, candidate.mission, seed).enemies[0].patrol?.randomState, seed)

  const { stage } = mission
  const blocked = {
    ...candidate,
    mission: {
      ...mission,
      stage: { ...stage, navigation: {
        ...stage.navigation,
        points: { ...stage.navigation.points, watchSouth: { x: 0, z: 0 } },
      } },
    },
  }
  ok(checkCandidate(concept, blocked, seed).some((reason) => reason.includes('最初の経由点')))
})

test('holding the former shooting positions still exposes the player to another attacker', () => {
  const cases = [
    ['generated-bank', [37, 39], 'bank'],
    ['generated-crossfire', [38, 39], 'westCover'],
    ['generated-pursuit', [37, 42], 'nearWest'],
  ] as const
  for (const [id, seeds, point] of cases) {
    const concept = generatedConcepts.find((entry) => entry.id === id)!
    for (const seed of seeds) {
      const { mission } = generateStage(concept, seed).candidate
      const game = createGame(undefined, mission, seed)
      for (let tick = 0; tick < (point === 'nearWest' ? 120 : 0); tick++) advance(game, idle, 1 / 60)
      const position = mission.stage.navigation.points[point]
      Object.assign(game.player, position, { z: position.z + (point === 'westCover' ? -0.5 : 0) })
      // Remove the first target to check that it is unsafe even after winning that exchange.
      damageTank(game, game.enemies[0], game.enemies[0].hp)
      let hit = false
      for (let tick = 0; !hit && tick < 480 && game.outcome === 'playing'; tick++) {
        hit = advance(game, idle, 1 / 60).some(({ owner, contact }) =>
          contact === 'player' && owner !== 0 && owner !== 'player')
      }
      ok(hit, `${id}, seed ${seed}: another attacker should hit the old shooting position`)
    }
  }
})

test('generated battles retain their resolved stage object and equipment after a win or loss', () => {
  const loadout = { vehicle: 'heavy', paint: 'slate', hullPart: 'armor', auxiliary: 'smoke' } as const
  for (const concept of generatedConcepts) {
    for (const seed of [37, 38, 39, 42]) {
      const { mission } = generateStage(concept, seed).candidate
      const initial = createGame(loadout, mission, seed)
      const game = createGame(loadout, mission, seed)
      useAuxiliary(game)
      for (const enemy of game.enemies) damageTank(game, enemy, enemy.hp)
      equal(game.outcome, 'won')
      equal(nextMission(game), undefined)
      retry(game)
      equal(game.mission.stage, mission.stage)
      deepEqual(game, initial)
      damageTank(game, game.player, game.player.hp)
      equal(game.outcome, 'lost')
      retry(game)
      equal(game.mission.stage, mission.stage)
      deepEqual(game, initial)
    }
  }
})

test('both formations spawn with clearance and send the patrol toward its first stop', () => {
  const { stage } = formation
  for (const seed of [37, 38]) {
    const game = createGame({ vehicle: 'heavy', paint: 'slate' }, formation, seed)
    const tanks = [
      { ...game.player, radius: vehicles.heavy.radius },
      ...game.enemies.map((enemy) => ({ ...enemy, radius: vehicles[config.enemy.types[enemy.kind].vehicle].radius })),
    ]
    for (const [index, tank] of tanks.entries()) {
      equal(overlapsWall(stage, tank, tank.radius), false)
      ok(Math.abs(tank.x) <= stage.halfWidth - tank.radius && Math.abs(tank.z) <= stage.halfDepth - tank.radius)
      for (const other of tanks.slice(index + 1)) {
        ok(Math.hypot(tank.x - other.x, tank.z - other.z) >= tank.radius + other.radius)
      }
    }
    const patrol = game.enemies[2]
    const spawnZ = patrol.z
    advance(game, idle, 0.5)
    ok(patrol.z > spawnZ)
    equal(patrol.patrol?.route?.to, 0)
  }
})

test('the original sandbag corner exposes a second sentry only in formation B', () => {
  for (const seed of [37, 38]) {
    const game = createGame(undefined, formation, seed)
    const [relocated, west] = game.enemies
    equal(visiblePlayer(game, relocated), null)
    equal(visiblePlayer(game, west), null)
    for (const corner of [{ x: -6.6, z: 12.45 }, { x: -8, z: 10.5 }]) {
      Object.assign(game.player, corner)
      ok(visiblePlayer(game, west))
      equal(Boolean(visiblePlayer(game, relocated)), seed === 38)
    }
    Object.assign(game.player, { x: -17.7, z: 10.25 })
    equal(visiblePlayer(game, relocated), null)
    ok(visiblePlayer(game, game.enemies[2]))
  }
})

test('formation retries rebuild the roster, directions, equipment and patrol after either outcome', () => {
  const loadout = { vehicle: 'heavy', paint: 'slate', hullPart: 'armor', auxiliary: 'smoke' } as const
  for (const seed of [37, 38]) {
    const initial = createGame(loadout, formation, seed)
    const game = createGame(loadout, formation, seed)
    const [first, second, third] = game.enemies
    advance(game, idle, 0.5)
    ok(game.enemies[2].z !== initial.enemies[2].z)
    equal(useAuxiliary(game), 'smoke')
    damageTank(game, second, second.hp)
    equal(game.outcome, 'playing')
    damageTank(game, first, first.hp)
    equal(game.outcome, 'playing')
    damageTank(game, third, third.hp)
    equal(game.outcome, 'won')
    retry(game)
    deepEqual(game, initial)

    damageTank(game, game.player, game.player.hp)
    equal(game.outcome, 'lost')
    retry(game)
    deepEqual(game, initial)
  }
})

test('direct fire kills only the first of two sentries and leaves the other active', () => {
  const game = directGame(createGame(undefined, sentryPair))
  const [rear, front] = game.enemies
  Object.assign(front, { x: -8, z: -2.5, hp: 1, reloadLeft: 30 })
  ok(front.id !== rear.id)
  const aim = traceTo(game, { ...rear, y: 1.04 })
  equal(aim.contact === 'enemy' && aim.enemyId, front.id)
  equal(fire(game, aim), true)
  const impact = advance(game, idle, 0.4).at(-1)
  equal(impact?.enemyId, front.id)
  equal(impact?.destroyed, true)
  equal(front.hp, 0)
  equal(rear.hp, config.enemy.maxHp)
  equal(game.outcome, 'playing')

  rear.reloadLeft = 0
  advance(game, idle, 0.1)
  ok(rear.warningPoint)
  equal(front.warningPoint, null)
  retry(game)
  deepEqual(game, createGame(undefined, sentryPair))
})

test('an enemy entering a reflected leg takes the hit even when it is the same kind as the predicted target', () => {
  for (const mission of [missionTwo, sentryPair]) {
    const game = bankGame(createGame(undefined, mission))
    const [guard, blocker] = game.enemies
    blocker.reloadLeft = 30
    if (blocker.patrol) blocker.patrol.stopLeft = 4
    const aim = aimAtReflector(game)
    equal(planShot(game, aim)?.legs.at(-1)?.enemyId, guard.id)
    equal(fire(game, aim), true)
    equal(advance(game, idle, 0.13)[0]?.contact, 'bounce')
    const { bends: [bounce], direction } = game.shells[0]
    Object.assign(blocker, { x: bounce.x + direction.x * 8, z: bounce.z + direction.z * 8 })
    const impact = advance(game, idle, 0.5).at(-1)
    equal(impact?.enemyId, blocker.id)
    equal(guard.hp, config.enemy.maxHp)
    equal(blocker.hp, config.enemy.maxHp - 1)
  }
})

test('an enemy shell ignores its own sentry and stops on another sentry without friendly damage', () => {
  const game = directGame(createGame(undefined, sentryPair))
  const [shooter, ally] = game.enemies
  Object.assign(ally, { x: -4.2, z: -2.5, reloadLeft: 30 })
  shooter.reloadLeft = 0
  const aim = visiblePlayer(game, shooter)
  ok(aim)
  equal(fireWeapon(game, shooter, aim), true)
  equal(game.shells[0].owner, shooter.id)

  ally.x = -8
  equal(visiblePlayer(game, shooter), null)
  const [impact] = advance(game, idle, 0.65)
  equal(impact?.contact, 'armor')
  equal(impact?.owner, shooter.id)
  equal(impact?.enemyId, ally.id)
  equal(impact?.destroyed, false)
  equal(game.shells.length, 0)
  equal(ally.hp, config.enemy.maxHp)
  equal(shooter.hp, config.enemy.maxHp)
  equal(game.player.hp, config.player.maxHp)
})

test('both enemies can warn independently and defeat clears both warnings before retry', () => {
  const game = createGame(undefined, missionTwo)
  const [guard, rover] = game.enemies
  Object.assign(game.player, { x: -8, z: 3, hp: 1 })
  Object.assign(guard, { x: -9.7, z: -3 })
  Object.assign(rover, { x: -6.5, z: -3, reloadLeft: 0.92 })
  rover.patrol!.stopLeft = 3
  advance(game, idle, 0.1)
  ok(guard.warningPoint)
  equal(rover.warningPoint, null)
  advance(game, idle, 0.3)
  ok(guard.warningPoint && rover.warningPoint)
  ok(guard.warningLeft < rover.warningLeft)
  advance(game, idle, 1)
  equal(game.outcome, 'lost')
  equal(game.shells.length, 0)
  ok(game.enemies.every((enemy) => !enemy.warningPoint && enemy.warningLeft === 0))
  retry(game)
  deepEqual(game, createGame(undefined, missionTwo))
})

test('victories advance through twenty fixed missions with the same loadout', () => {
  const loadout = { vehicle: 'heavy', paint: 'slate', hullPart: 'armor', auxiliary: 'smoke' } as const
  const start = campaignSortie(getCampaignEntry(1)!, 528).mission
  const first = directGame(createGame(loadout, start, 528))
  equal(first.mission, start)
  equal(nextMission(first), undefined)
  equal(nextMission({ ...first, outcome: 'lost' }), undefined)

  for (let shot = 0; shot < config.enemy.maxHp; shot++) {
    equal(fire(first, aimAtEnemy(first)), true)
    advance(first, idle, 0.9)
  }
  equal(first.outcome, 'won')
  const next = nextMission(first)
  ok(next)
  equal(next.number, 2)
  const second = createGame(first.loadout, campaignSortie(next, 37).mission, 37)
  deepEqual(second.loadout, { ...defaultLoadout, ...loadout })
  deepEqual(second.enemies.map((enemy) => enemy.kind).sort(), ['patrol', 'sentry', 'sentry'])
  equal(second.player.hp, config.player.maxHp)
  equal(second.shells.length, 0)
  equal(nextMission(second), undefined)
  equal(nextMission({ ...second, outcome: 'lost' }), undefined)
  const thirdEntry = nextMission({ ...second, outcome: 'won' })
  ok(thirdEntry)
  equal(thirdEntry.number, 3)
  const third = createGame(second.loadout, campaignSortie(thirdEntry, 73).mission, 73)
  equal(third.mission.stage.name, '荷積みドック')
  deepEqual(third.loadout, loadout)
  deepEqual(third.enemies.map((enemy) => enemy.kind).sort(), ['patrol', 'sentry', 'sentry'])
  equal(third.equipment.armorReady, true)
  equal(third.equipment.used, false)
  equal(nextMission(third), undefined)

  let current = third
  const entries = [
    [4, 'generated-bank', 37], [5, 'generated-crossfire', 38], [6, 'generated-pursuit', 42],
    [7, 'generated-first-strike', 36], [8, 'generated-districts', 42],
    [9, 'generated-escape', 36], [10, 'generated-overlap', 42],
    [11, 'generated-plaza', 36], [12, 'generated-circuit', 42], [13, 'generated-partitions', 36],
    [14, 'generated-pocket', 42], [15, 'generated-junction', 36],
    [16, undefined, 37], [17, undefined, 42], [18, undefined, 36],
    [19, undefined, 42], [20, undefined, 37],
  ] as const
  const counts = [5, 6, 7, 8, 9, 10, 10, 8, 9, 9, 4, 11, 5, 5, 6, 7, 6]
  for (const [number, id, seed] of entries) {
    for (const enemy of current.enemies) damageTank(current, enemy, enemy.hp)
    equal(current.outcome, 'won')
    const entry = nextMission(current)
    ok(entry)
    equal(entry.number, number)
    equal(entry.conceptId, id)
    const { mission } = campaignSortie(entry, seed)
    equal(mission.number, number)
    equal(mission.enemies.length, counts[number - 4])
    const standalone = selectSortie(entry, 'fixed', seed)
    equal(standalone.mission.number, 0)
    deepEqual(standalone.mission.stage, mission.stage)
    equal(nextMission({ ...createGame(loadout, standalone.mission, seed), outcome: 'won' }), undefined)

    current = createGame(current.loadout, mission, seed)
    const initial = createGame(loadout, mission, seed)
    deepEqual(current, initial)
    useAuxiliary(current)
    damageTank(current, current.player, current.player.hp)
    equal(nextMission(current), undefined)
    retry(current)
    equal(current.mission.stage, mission.stage)
    deepEqual(current, initial)
  }
  const finalDeployment = structuredClone(current)
  for (const enemy of current.enemies) damageTank(current, enemy, enemy.hp)
  equal(current.outcome, 'won')
  equal(nextMission(current), undefined)
  retry(current)
  deepEqual(current, finalDeployment)
})

test('heavy tanks fit through the supply yard links and the patrol reaches all four stops', () => {
  const { stage } = missionThree
  const { points, links } = stage.navigation
  for (const { from, to } of links) {
    ok(drivePathClear(stage, points[from], [points[to]], vehicles.heavy.radius, []), `${from} → ${to}`)
  }
  const cover = wallImpact(stage, { ...points.eastGate, y: 1 }, { ...points.eastShot, y: 1 })
  equal(cover?.wall.material, 'breakable')

  const game = createGame({ vehicle: 'heavy', paint: 'slate' }, missionThree, 73)
  const patrol = game.enemies[1].patrol
  ok(patrol)
  const visited = new Set<number>()
  for (let tick = 0; tick < 350; tick++) {
    advance(game, idle, 0.1)
    if (patrol.currentStop !== null) visited.add(patrol.currentStop)
  }
  deepEqual([...visited].sort(), [0, 1, 2, 3])
})

test('the supply yard bank hits the sentry and the last kill wins before a same-seed retry', () => {
  const loadout = { vehicle: 'heavy', paint: 'slate' } as const
  const game = createGame(loadout, missionThree, 73)
  const [guard, patrol, sideGuard] = game.enemies
  const { eastShot, westApproach, westBend } = missionThree.stage.navigation.points
  Object.assign(game.player, eastShot)
  const reflector = missionThree.stage.walls.find((wall) => wall.material === 'reflective')!
  const face = reflector.x - reflector.width / 2
  patrol.reloadLeft = 30

  equal(visiblePlayer(game, guard), null)
  ok(visiblePlayer(game, sideGuard))
  for (let shot = 0; shot < config.enemy.maxHp; shot++) {
    equal(fire(game, traceTo(game, { ...sideGuard, y: 1.04 })), true)
    ok(advance(game, idle, config.shell.reloadTime).some(({ enemyId }) => enemyId === sideGuard.id))
  }
  equal(sideGuard.hp, 0)
  equal(game.outcome, 'playing')
  equal(guard.hp, config.enemy.maxHp)
  for (let shot = 0; shot < config.enemy.maxHp; shot++) {
    const { x, z } = game.player
    const fraction = (face - x) / (2 * face - x - guard.x)
    const aim = traceTo(game, {
      x: face + 0.0001, y: vehicles.heavy.gun.height, z: z + (guard.z - z) * fraction,
    })
    const path = planShot(game, aim)
    equal(path?.legs[0].contact, 'bounce')
    equal(path?.legs.at(-1)?.enemyId, guard.id)
    equal(fire(game, aim), true)
    advance(game, idle, config.shell.reloadTime)
  }
  equal(guard.hp, 0)
  equal(game.outcome, 'playing')
  equal(patrol.hp, config.enemy.maxHp)

  Object.assign(game.player, westApproach)
  Object.assign(patrol, westBend)
  patrol.patrol!.pursuit!.mode = 'chasing'
  for (let shot = 0; shot < config.enemy.maxHp; shot++) {
    equal(fire(game, traceTo(game, { ...patrol, y: 0.83 })), true)
    advance(game, idle, config.shell.reloadTime)
  }
  equal(game.outcome, 'won')
  equal(nextMission(game)?.number, 4)
  retry(game)
  deepEqual(game, createGame(loadout, missionThree, 73))
})

test('the trial stage supplies its spawn, field limits and walls for aiming and driving', () => {
  const game = createGame(undefined, { ...trial, enemies: [] })
  deepEqual({ x: game.player.x, z: game.player.z }, { x: trial.playerSpawn.x, z: trial.playerSpawn.z })
  const ray = traceAim(game, { x: -4, y: 1, z: 0 }, { x: 4, y: 1, z: 0 })
  ok(ray.contact === 'wall')
  equal(ray.wall, trial.stage.walls[0])
  Object.assign(game.player, { x: -6, z: -7, heading: -Math.PI / 2 })
  advance(game, { throttle: 1, turn: 0 }, 3)
  equal(game.player.x, -trial.stage.halfWidth + vehicles.medium.radius)
  Object.assign(game.player, { x: 2.65, z: 0, heading: Math.PI / 2 })
  const chase = createChaseCamera()
  chase.reset(game)
  ok(chase.camera.position.x > 0.5)
  ok(chase.camera.position.x < game.player.x)
})

test('navigation uses the configured bypass and chooses the other end when a vehicle blocks it', () => {
  const { stage } = trial
  const radius = vehicles.light.radius
  const start = stage.navigation.points.watchSouth
  const goal = stage.navigation.points.eastPass
  const south = findDrivePath(stage, start, goal, radius, [])
  ok(south.some((point) => point.z > 8))
  const north = findDrivePath(stage, start, goal, radius, [{ x: -3, z: 8.6, radius: vehicles.heavy.radius }])
  ok(north.some((point) => point.z < -7))
  deepEqual(north.at(-1), goal)
})

test('patrol detection requires a target inside the range, cone and clear sight', () => {
  for (const player of [{ x: -9.8, z: 10.3 }, { x: -5.8, z: -8.9 }, { x: 2.7, z: 1.4 }]) {
    const game = createGame(undefined, trial, 3)
    Object.assign(game.player, player)
    advance(game, idle, 0.008)
    equal(game.enemies[0].patrol?.pursuit?.mode, 'patrol')
  }
  const game = createGame(undefined, trial, 3)
  advance(game, idle, 0.008)
  equal(game.enemies[0].patrol?.pursuit?.mode, 'chasing')
})

test('a patrol turns toward a rear hit before detecting and warning at the attacker', () => {
  const [deployment] = trial.enemies
  for (const tactical of [false, true]) {
    const mission: MissionDefinition = {
      ...trial,
      playerSpawn: { x: -5.8, z: -9.2, heading: 0 },
      enemies: [{ ...deployment, pursuit: {
        ...deployment.pursuit, tactics: tactical ? { openings: [] } : undefined,
      } }],
    }
    const game = createGame(undefined, mission, 3)
    const [rover] = game.enemies
    const patrol = rover.patrol!
    const pursuit = patrol.pursuit!
    patrol.stopLeft = 5
    const initial = { x: rover.x, z: rover.z }
    const angle = (heading: number) => Math.atan2(Math.sin(heading), Math.cos(heading))
    advance(game, idle, 0.08)
    equal(pursuit.lastSeen, null)
    const before = rover.turretHeading
    ok(fire(game, traceTo(game, { ...rover, y: 0.8 })))
    for (let tick = 0; tick < 80 && rover.hp === config.enemy.maxHp; tick++) advance(game, idle, 1 / 120)
    equal(rover.hp, config.enemy.maxHp - 1)
    ok(pursuit.hitCheck)
    ok(Math.abs(angle(pursuit.hitCheck.heading - Math.PI)) < 0.001)

    advance(game, idle, 0.12)
    const turned = Math.abs(angle(rover.turretHeading - before))
    ok(turned > 0.3 && turned < Math.PI / 2)
    equal(rover.warningPoint, null)
    equal(pursuit.lastSeen, null)
    deepEqual({ x: rover.x, z: rover.z }, initial)

    advance(game, idle, 0.45)
    equal(pursuit.hitCheck, null)
    equal(pursuit.mode, 'chasing')
    equal(rover.patrol?.pursuit?.lastSeen?.point.z, game.player.z)
    ok(rover.warningPoint)
  }
})

test('a patrol alerted by a long-range hit keeps tracking a visible attacker beyond its normal detection range', () => {
  const [deployment] = trial.enemies
  for (const tactical of [false, true]) {
    const mission: MissionDefinition = {
      ...trial,
      playerSpawn: { x: -5.8, z: -25, heading: 0 },
      stage: { ...trial.stage, halfDepth: 28 },
      enemies: [{ ...deployment, pursuit: {
        ...deployment.pursuit, tactics: tactical ? { openings: [] } : undefined,
      } }],
    }
    const game = createGame({ ...defaultLoadout, auxiliary: 'smoke' }, mission, 3)
    const [rover] = game.enemies
    const pursuit = rover.patrol!.pursuit!
    rover.patrol!.stopLeft = 5
    const initial = { x: rover.x, z: rover.z }
    ok(visiblePlayer(game, rover))
    ok(fire(game, traceTo(game, { ...rover, y: 0.8 })))
    advance(game, idle, 0.25)
    equal(pursuit.lastSeen, null)
    advance(game, idle, 0.85)
    equal(rover.hp, config.enemy.maxHp - 1)
    equal(pursuit.mode, 'chasing')
    equal(pursuit.hitFocus, true)
    equal(rover.patrol?.pursuit?.lastSeen?.point.z, game.player.z)
    ok(Math.hypot(rover.x - game.player.x, rover.z - game.player.z) > deployment.pursuit.detectionRange)
    ok(rover.z < initial.z - 0.5)

    equal(useAuxiliary(game), 'smoke')
    advance(game, idle, 0.04)
    equal(pursuit.mode, 'searching')
    equal(pursuit.hitFocus, false)
  }
})

test('counterfire extends a hit check across an open lane and still loses a shooter behind smoke', () => {
  const [deployment] = trial.enemies
  for (const counterfire of [false, true]) {
    const mission = {
      ...trial, counterfire,
      playerSpawn: { x: -5.8, z: -40, heading: 0 },
      stage: { ...trial.stage, halfDepth: 45 },
      enemies: [{ ...deployment, pursuit: { ...deployment.pursuit, tactics: { openings: [] } } }],
    }
    const game = createGame({ ...defaultLoadout, auxiliary: 'smoke' }, mission, 3)
    const enemy = game.enemies[0]
    const pursuit = enemy.patrol!.pursuit!
    enemy.patrol!.stopLeft = 5
    ok(fire(game, traceTo(game, { ...enemy, y: 0.8 })))
    advance(game, idle, 1.65)
    equal(enemy.hp, config.enemy.maxHp - 1)
    equal(Boolean(pursuit.lastSeen), counterfire)
    if (!counterfire) continue
    equal(pursuit.mode, 'chasing')
    const seen = pursuit.tactics?.observed
    equal(useAuxiliary(game), 'smoke')
    advance(game, idle, 0.1)
    equal(pursuit.mode, 'searching')
    equal(pursuit.tactics?.observed, seen)
  }
})

test('a reflected hit makes the patrol check the incoming leg without exposing the hidden attacker', () => {
  const mission: MissionDefinition = {
    ...trial,
    playerSpawn: { x: 5, z: -2, heading: 0 },
    stage: { ...trial.stage, walls: [
      { x: 0, z: -2, width: 1.4, depth: 5, height: 2.6, material: 'breakable' },
      { x: 0, z: 6.5, width: 14, depth: 1, height: 3, material: 'reflective' },
    ] },
    enemies: [{ ...trial.enemies[0], spawn: { x: -5, z: -2, heading: Math.PI } }],
  }
  const game = createGame(undefined, mission, 3)
  const [rover] = game.enemies
  const pursuit = rover.patrol!.pursuit!
  rover.patrol!.stopLeft = 5
  equal(visiblePlayer(game, rover), null)
  const aim = traceTo(game, { x: 0, z: 6.0001, y: (vehicles.medium.gun.height + 0.82) / 2 })
  deepEqual(planShot(game, aim)?.legs.map(({ contact }) => contact), ['bounce', 'enemy'])
  ok(fire(game, aim))
  for (let tick = 0; tick < 240 && rover.hp === config.enemy.maxHp; tick++) advance(game, idle, 1 / 120)
  equal(rover.hp, config.enemy.maxHp - 1)
  ok(pursuit.hitCheck)
  const expected = Math.atan2(5, 8)
  ok(Math.abs(pursuit.hitCheck.heading - expected) < 0.001)

  const initial = { x: rover.x, z: rover.z }
  advance(game, idle, 1.1)
  ok(Math.abs(rover.turretHeading - expected) < 0.001)
  equal(pursuit.lastSeen, null)
  equal(rover.warningPoint, null)
  deepEqual({ x: rover.x, z: rover.z }, initial)

  advance(game, idle, 0.95)
  ok(pursuit.hitCheck)
  const dx = rover.x - initial.x
  const dz = rover.z - initial.z
  ok(Math.hypot(dx, dz) > 0.8)
  ok(Math.abs(Math.atan2(dx, dz) - expected) < 0.001)
  equal(pursuit.lastSeen, null)
  equal(rover.warningPoint, null)

  advance(game, idle, 0.75)
  equal(pursuit.hitCheck, null)
  equal(pursuit.mode, 'patrol')
  retry(game)
  deepEqual(game, createGame(undefined, mission, 3))
})

test('the pursuing patrol closes the gap, then warns and fires from a stop', () => {
  const game = createGame(undefined, trial, 3)
  const [rover] = game.enemies
  advance(game, idle, 0.5)
  equal(rover.patrol?.pursuit?.mode, 'chasing')
  ok(rover.z > rover.deployment.spawn.z + 1)
  equal(rover.warningPoint, null)
  equal(game.shells.length, 0)
  advance(game, idle, 0.7)
  ok(rover.warningPoint)
  const stopped = rover.z
  advance(game, idle, 0.3)
  equal(rover.z, stopped)
  equal(game.shells.length, 0)
  for (let step = 0; step < 60 && game.shells.length === 0; step++) advance(game, idle, 1 / 120)
  ok(Math.abs(rover.z - stopped + config.shell.recoilDistance) < 0.00001)
  equal(rover.reloadLeft, rover.deployment.shotInterval)
  equal(game.shells[0]?.owner, game.enemies[0].id)
})

test('a patrol completes its warning, checks the last seen position and resumes patrol with the original seed', () => {
  const game = createGame(undefined, trial, 91)
  function run() {
    const [rover] = game.enemies
    const pursuit = rover.patrol!.pursuit!
    advance(game, idle, 1.2)
    const locked = rover.warningPoint
    ok(locked)
    Object.assign(game.player, { x: 2.7, z: -3.5 })
    advance(game, idle, 0.1)
    deepEqual(rover.warningPoint, locked)
    equal(game.nextShellId, 0)
    advance(game, idle, rover.warningLeft + 0.05)
    equal(pursuit.mode, 'searching')
    equal(rover.warningPoint, null)
    equal(game.nextShellId, 1)
    const lastSeen = pursuit.lastSeen!.point
    deepEqual({ x: lastSeen.x, z: lastSeen.z }, { x: trial.playerSpawn.x, z: trial.playerSpawn.z })
    advance(game, idle, 2.1)
    ok(Math.hypot(lastSeen.x - rover.x, lastSeen.z - rover.z) < 0.2)
    equal(game.nextShellId, 1)
    equal(game.player.hp, config.player.maxHp)
    advance(game, idle, 2.1)
    equal(pursuit.mode, 'returning')
    for (let step = 0; step < 90 && pursuit.mode === 'returning'; step++) advance(game, idle, 1 / 60)
    equal(pursuit.mode, 'patrol')
    return structuredClone(game)
  }
  const first = run()
  retry(game)
  equal(game.seed, 91)
  deepEqual(run(), first)
})

test('a patrol that sees the player again during its search resumes pursuit', () => {
  const game = createGame(undefined, trial, 7)
  const pursuit = game.enemies[0].patrol!.pursuit!
  advance(game, idle, 0.55)
  equal(pursuit.mode, 'chasing')
  Object.assign(game.player, { x: 2.7, z: 1.4 })
  advance(game, idle, 0.1)
  equal(pursuit.mode, 'searching')
  Object.assign(game.player, { x: -5.6, z: 7.5 })
  advance(game, idle, 0.1)
  equal(pursuit.mode, 'chasing')
  const lastSeen = pursuit.lastSeen!.point
  deepEqual({ x: lastSeen.x, z: lastSeen.z }, { x: -5.6, z: 7.5 })
})

test('the patrol repositions to bank behind cover, with one warning and a dodgeable fixed path', () => {
  const mission = config.practiceMissions[1].mission
  for (const dodge of [false, true]) {
    const game = createGame({ vehicle: 'medium', paint: 'slate' }, mission, 8)
    const [enemy] = game.enemies
    const cues: boolean[] = []
    const finalBanks: number[] = []
    const shots: number[] = []
    const audio = {
      warnBeforeShot: (_enemy: EnemyState, bank: boolean) => {
        if (bank) finalBanks.push(game.elapsed)
      },
      enemyShot: () => shots.push(game.elapsed),
    }
    const step = (dt: number, throttle = 0, turn = 0) =>
      advance(game, { throttle, turn }, dt, (source, bank) => {
        equal(source, enemy)
        cues.push(bank)
      }, undefined, audio)
    step(1.5)
    deepEqual(cues, [false])
    step(Math.PI / 2 / vehicles.medium.turnSpeed, 0, -1)
    for (let frame = 0; frame < 500 && !enemy.warningPath; frame++) step(1 / 120, game.player.x < 7 ? 1 : 0)

    const path = enemy.warningPath
    ok(path)
    equal(visiblePlayer(game, enemy), null)
    deepEqual(cues, [false, true])
    deepEqual(path.legs.map((leg) => leg.contact), ['bounce', null])
    equal(enemy.warningLeft, config.enemy.bankWarningTime)
    const x = enemy.x
    const z = enemy.z
    const before = game.player.hp
    equal(step(0.9, dodge ? -1 : 0).length, 0)
    deepEqual(finalBanks, [])
    deepEqual({ x: enemy.x, z: enemy.z }, { x, z })
    equal(enemy.warningPath, path)
    const hits = step(2)
    deepEqual(hits.map((hit) => hit.contact), dodge ? ['bounce'] : ['bounce', 'player'])
    equal(game.player.hp, before - Number(!dodge))
    equal(finalBanks.length, 1)
    ok(Math.abs(shots.at(-1)! - finalBanks[0] - config.enemy.warningLeadTime) < 1 / 120)
    deepEqual(cues, [false, true])
  }
})

test('the central steel plate supports banks from two positions in both missions', () => {
  const plate = stage.walls.find((wall) => wall.x === 8.25)!
  const face = plate.x - plate.width / 2
  for (const mission of [missionOne, missionTwo]) {
    for (const x of [4.5, 5.5]) {
      const game = createGame(undefined, mission)
      Object.assign(game.player, { x, z: -4.3 })
      game.enemies[0].reloadLeft = 20
      const target = game.enemies[0]
      const fraction = (face - x) / (2 * face - target.x - x)
      const aim = { point: { x: face, y: 1.12, z: game.player.z + (target.z - game.player.z) * fraction }, contact: null } as const
      deepEqual(planShot(game, aim)?.legs.map((leg) => leg.contact), ['bounce', 'enemy'])
      equal(fire(game, aim), true)
      deepEqual(advance(game, idle, 0.5).filter((hit) => hit.shellId === 0).map((hit) => hit.contact), ['bounce', 'enemy'])
    }
  }
})

test('the legs only reduce recoil after the stopped vehicle braces', () => {
  const shot = { point: { x: -8, y: 1.12, z: -6.5 }, contact: null } as const
  const a = directGame(createGame(defaultLoadout, missionOne, 35))
  const b = directGame(createGame({ ...defaultLoadout, hullPart: 'armor' }, missionOne, 35))
  equal(fire(a, shot), true)
  equal(fire(b, shot), true)
  deepEqual(a.shells[0].start, b.shells[0].start)
  ok(Math.abs(a.player.z - 3 - config.shell.recoilDistance * config.equipment.stabilizers.recoilMultiplier) < 0.0001)
  ok(Math.abs(b.player.z - 3 - config.shell.recoilDistance) < 0.0001)
  advance(a, { throttle: 1, turn: 0 }, config.shell.reloadTime)
  equal(a.equipment.legs, 0)
  equal(a.equipment.braced, false)
  advance(a, idle, config.equipment.stabilizers.deployTime + 0.02)
  equal(a.equipment.braced, true)
})

test('front armor falls off on the first frontal hit and ignores a side hit', () => {
  for (const frontal of [true, false]) {
    const game = createGame({ ...defaultLoadout, hullPart: 'armor' }, missionOne)
    const enemy = game.enemies[0]
    Object.assign(enemy, { x: -8, z: -8 })
    Object.assign(game.player, { x: -8, z: 0, heading: frontal ? Math.PI : Math.PI / 2 })
    const aim = { x: -8, z: 0, y: 0.76 }
    equal(fireWeapon(game, enemy, aim), true)
    const first = advance(game, idle, 0.65)
    equal(first.at(-1)?.contact, frontal ? 'shield' : 'player')
    equal(game.player.hp, frontal ? 4 : 3)
    equal(game.equipment.armorReady, !frontal)
    if (!frontal) continue
    enemy.reloadLeft = 0
    equal(fireWeapon(game, enemy, aim), true)
    equal(advance(game, idle, 0.65).at(-1)?.contact, 'player')
    equal(game.player.hp, 3)
    retry(game)
    equal(game.equipment.armorReady, true)
  }
})

test('an armed mine damages a pursuing enemy and spends the mounting once per mission', () => {
  const game = createGame(defaultLoadout, trial, 38)
  advance(game, { throttle: 1, turn: 0 }, 1.1)
  equal(useAuxiliary(game), 'mine')
  equal(useAuxiliary(game), null)
  equal(game.equipment.mine?.armLeft, config.equipment.mine.armTime)
  const hits = advance(game, { throttle: -1, turn: 0 }, 2.2)
  equal(hits.filter((hit) => hit.source === 'mine' && hit.contact === 'enemy').length, 1)
  equal(game.enemies[0].hp, config.enemy.maxHp - config.equipment.mine.damage)
  equal(game.equipment.mine, null)
  equal(useAuxiliary(game), null)
})

test('smoke breaks sight but the announced shot still passes through it', () => {
  const game = createGame({ ...defaultLoadout, auxiliary: 'smoke' }, trial, 38)
  const [enemy] = game.enemies
  advance(game, idle, 1.2)
  const target = enemy.warningPoint
  ok(target)
  equal(useAuxiliary(game), 'smoke')
  equal(useAuxiliary(game), null)
  equal(visiblePlayer(game, enemy), null)
  advance(game, idle, 0.05)
  deepEqual(enemy.warningPoint, target)
  const hits = advance(game, idle, 1.25)
  equal(enemy.patrol?.pursuit?.mode, 'searching')
  deepEqual(enemy.patrol?.pursuit?.lastSeen?.point, target)
  equal(hits.at(-1)?.contact, 'player')
  ok(game.equipment.smoke)
  advance(game, idle, config.equipment.smoke.duration)
  equal(game.equipment.smoke, null)
})

test('all four part combinations persist across mission progression and same-seed retry with fresh equipment', () => {
  for (const hullPart of Object.keys(hullParts) as (keyof typeof hullParts)[]) {
    for (const auxiliary of Object.keys(auxiliaries) as (keyof typeof auxiliaries)[]) {
      const loadout = { ...defaultLoadout, hullPart, auxiliary, paint: 'slate' } as const
      const first = createGame(loadout, missionOne, 573)
      equal(useAuxiliary(first), auxiliary)
      first.outcome = 'won'
      const next = nextMission(first)
      ok(next)
      equal(next.number, 2)
      const { mission } = campaignSortie(next, 897)
      const second = createGame(first.loadout, mission, 897)
      deepEqual(second.loadout, loadout)
      equal(second.equipment.used, false)
      equal(second.equipment.armorReady, hullPart === 'armor')
      equal(useAuxiliary(second), auxiliary)
      retry(second)
      deepEqual(second, createGame(loadout, mission, 897))
    }
  }
})

test('shot-controlled mine opens a wall for sight and heavy driving, leaves steel intact and restores it on retry', () => {
  const mission = expansionPractice('breach', null)!
  const walls = [...mission.stage.walls,
    { x: 3.8, z: 7.1, width: 0.62, depth: 1, height: 2, material: 'reflective' as const }]
  const stage = { ...mission.stage, walls }
  const game = createGame({ ...defaultLoadout, vehicle: 'heavy' }, { ...mission, stage }, 37)
  const guard = game.enemies[0]
  guard.reloadLeft = 20
  const from = { x: 0, z: 8 }
  const to = { x: 0, z: 1 }
  const origin = { ...game.player, y: 1.25 }
  const target = { ...guard, y: 1.04 }
  equal(visiblePlayer(game, guard), null)
  equal(drivePathClear(game.stage, from, [to], vehicles.heavy.radius, []), false)
  equal(fire(game, traceAim(game, origin, target)), true)
  ok(advance(game, idle, 1).some((hit) => hit.contact === 'wall'))
  equal(game.stage, stage)
  Object.assign(game.player, { x: 0, z: 6.7 })
  equal(useAuxiliary(game), 'mine')
  Object.assign(game.player, { x: 0, z: 10.4 })
  advance(game, idle, 0.45)
  const mine = game.equipment.mine!
  const aim = traceAim(game, { ...game.player, y: 1.25 }, { ...mine, y: 0.22 })
  equal(aim.contact, 'mine')
  equal(planShot(game, aim)?.legs[0].contact, 'mine')
  equal(fire(game, aim), true)
  const blast = advance(game, idle, 0.4).find((hit) => hit.contact === 'mine' && hit.owner === 'player')
  ok(blast)
  deepEqual(blast.collapsedWalls, [{ x: walls[0].x, z: walls[0].z }])
  deepEqual(game.stage.walls, walls.slice(1))
  equal(stage.walls.length, 3)
  ok(visiblePlayer(game, guard))
  ok(drivePathClear(game.stage, from, [to], vehicles.heavy.radius, []))
  advance(game, { throttle: 1, turn: 0 }, 1.5)
  ok(game.player.z < 4.4)
  retry(game)
  equal(game.stage, stage)
  equal(game.seed, 37)
  equal(game.equipment.used, false)
  equal(game.enemyMines.length, 0)
})

test('enemy mine gives a fuse warning, breaks the same kind of walls and can be evaded', () => {
  const mission = expansionPractice('breach', null)!
  const game = createGame(undefined, mission, 37)
  Object.assign(game.player, { x: 0, z: 8.65 })
  game.enemies[0].reloadLeft = 10
  game.enemyMines = [{ x: 0, z: 6.6, owner: 0, armLeft: 0, fuse: null }]
  const warning = advance(game, idle, 0.1)
  ok(warning.some((hit) => hit.contact === 'mine-warning' && hit.owner === 0))
  equal(game.stage, mission.stage)
  const blast = advance(game, { throttle: -1, turn: 0 }, 1.1)
  const detonation = blast.find((hit) => hit.contact === 'mine' && hit.owner === 0)
  ok(detonation)
  deepEqual(detonation.collapsedWalls, [{ x: mission.stage.walls[0].x, z: mission.stage.walls[0].z }])
  equal(game.player.hp, config.player.maxHp)
  equal(game.stage.walls.length, 1)
  equal(game.stage.walls[0].material, 'reflective')
})

test('a sentry stays until it sees the player, selects a nearby post and warns there', () => {
  const game = createGame(undefined, expansionPractice('roles', 'sentry')!, 37)
  const guard = game.enemies[0]
  const before = { x: guard.x, z: guard.z }
  advance(game, idle, 1.25)
  deepEqual({ x: guard.x, z: guard.z }, before)
  Object.assign(game.player, { x: -6, z: 0.9 })
  advance(game, idle, 0.25)
  ok(guard.maneuver.changedPost)
  ok(Math.hypot(guard.x - before.x, guard.z - before.z) > 0.2)
  const cues: number[] = []
  advance(game, idle, 2, () => cues.push(Math.hypot(guard.x - before.x, guard.z - before.z)))
  ok(cues.some((distance) => distance > 2 && distance < 7))
})

test('rush attacks with one warning and three closely spaced rounds, then reloads', () => {
  const game = createGame(undefined, expansionPractice('roles', 'rush')!, 37)
  const enemy = game.enemies[0]
  Object.assign(game.player, { x: 6, z: 7.1 })
  const warnings: number[] = []
  const fireTimes: number[] = []
  for (let i = 0; i < 300; i++) {
    const count = game.nextShellId
    advance(game, idle, 1 / 90, () => warnings.push(game.elapsed))
    if (game.nextShellId > count) fireTimes.push(game.elapsed)
    if (fireTimes.length === 3) break
  }
  equal(warnings.length, 1)
  equal(fireTimes.length, 3)
  for (let i = 1; i < 3; i++) ok(Math.abs(fireTimes[i] - fireTimes[i - 1] - 0.26) < 0.03)
  ok(enemy.reloadLeft > 3)
})

test('a marksman sees and sidesteps a shell in the open and returns a faster straight shot', () => {
  const game = createGame(undefined, expansionPractice('roles', 'marksman')!, 37)
  const enemy = game.enemies[0]
  Object.assign(game.player, { x: 6, z: 7.1 })
  equal(fire(game, traceAim(game, { ...game.player, y: 1.14 }, { ...enemy, y: 0.82 })), true)
  for (let step = 0; step < 180 && game.nextShellId < 2; step++) advance(game, idle, 1 / 90)
  ok(Math.abs(enemy.x - 6) > 1)
  equal(enemy.hp, config.enemy.maxHp)
  const reply = game.shells.find(({ owner }) => owner === enemy.id)
  equal(reply?.speed, 40)
  equal(reply?.reflectionsLeft, 0)
})

test('layer signals its deployment and leaves independently owned mines at navigation points', () => {
  const game = createGame(undefined, expansionPractice('roles', 'layer')!, 37)
  const layer = game.enemies[0]
  Object.assign(game.player, { x: 6, z: 7.1 })
  const notices: number[] = []
  for (let step = 0; step < 300 && !game.enemyMines.length; step++) {
    advance(game, idle, 1 / 90, (enemy) => { if (enemy.maneuver.layerLeft > 0) notices.push(game.elapsed) })
  }
  equal(notices.length, 1)
  equal(game.enemyMines[0]?.owner, layer.id)
  ok(game.elapsed - notices[0] >= 0.64)
  retry(game)
  equal(game.enemyMines.length, 0)
  equal(game.enemies[0].maneuver.minesPlaced, 0)
})

test('a ricochet role plans and fires two matching reflections when a single reflection misses', () => {
  const mission = expansionPractice('roles', 'ricochet')!
  const walls = [
    { x: 5, z: 0, width: 0.62, depth: 12, height: 2.6, material: 'reflective' },
    { x: -5, z: 0, width: 0.62, depth: 12, height: 2.6, material: 'reflective' },
    { x: 3.85, z: -0.77, width: 1.3, depth: 0.7, height: 1.65, material: 'breakable' },
    { x: -3.85, z: -0.77, width: 1.3, depth: 0.7, height: 1.65, material: 'breakable' },
  ] as const
  const stage = { ...mission.stage, walls }
  const patrol = assignRole(config.missions[1].enemies[1], 'ricochet')
  const battle = { ...mission, stage, playerSpawn: { x: 0, z: 5, heading: 0 },
    enemies: [{ ...patrol, spawn: { x: 0, z: -5, heading: 0 } }] }
  const game = createGame(undefined, battle, 37)
  const enemy = game.enemies[0]
  const target = { point: { ...game.player, y: 0.94 }, heading: 0, turretHeading: 0 }
  const plan = planBankShot(game, enemy, target, 35)
  ok(plan)
  const preview = bankFlightPreview(game, enemy, plan)
  equal(fireWeapon(game, enemy, plan.point, 2), true)
  const live = [...game.shells]
  const impacts: ReturnType<typeof advance> = []
  for (const shell of live) {
    while (stepShells(game, 1 / 120, impacts, [shell]).length) { /* Follow the committed round. */ }
  }
  deepEqual(impacts.map((hit) => hit.contact), ['bounce', 'bounce', 'player'])
  for (let index = 0; index < 2; index++) {
    const { point } = preview.legs[index]
    const hit = impacts[index]
    ok(Math.hypot(hit.x - point.x, hit.y - point.y, hit.z - point.z) < 0.001)
  }
})

function projectileFixture(walls: StageWall[] = []) {
  const mission: MissionDefinition = {
    ...missionOne,
    stage: { ...missionOne.stage, walls },
    playerSpawn: { x: -11, z: 11, heading: 0 },
    enemies: [{ kind: 'sentry', spawn: { x: 11, z: -10, heading: 0 }, shotInterval: 30 }],
  }
  return createGame(undefined, mission, 37)
}

function round(id: number, owner: TankId, x: number, z: number, direction: Point3, speed: number, y = 1): Shell {
  return { id, owner, x, z, y, start: { x, z, y }, direction, speed, age: 0, bends: [], reflectionsLeft: 0 }
}

test('a close, fast round reports its pass at the closest travelled point across updates', () => {
  for (const steps of [[0.25], [0.075, 0.05, 0.125]]) {
    const game = projectileFixture()
    Object.assign(game.player, { x: 0, z: 0 })
    game.shells = [round(0, 0, -5, 2.15, { x: 1, y: 0, z: 0 }, 40, 1.12)]
    const hits: ReturnType<typeof advance> = []
    const passes: Point3[] = []
    for (const dt of steps) game.shells = stepShells(game, dt, hits, game.shells, (point) => passes.push(point))
    deepEqual(passes, [{ x: 0, y: 1.12, z: 2.15 }])
    deepEqual(hits, [])
  }
})

test('pass cues exclude distant rounds, hits, slow rounds, outgoing self-fire and blocked flight', () => {
  for (const scenario of ['distant', 'hit', 'slow', 'own', 'wall', 'shielded', 'clash'] as const) {
    const wall = { x: -2, z: 2.15, width: 0.25, depth: 2, height: 2.5, material: 'breakable' } as const
    const shield = { ...wall, x: 0, z: 1.5, width: 7, depth: 0.25 }
    const game = projectileFixture(scenario === 'wall' ? [wall] : scenario === 'shielded' ? [shield] : [])
    Object.assign(game.player, { x: 0, z: 0 })
    const z = scenario === 'hit' ? 0 : scenario === 'distant' ? 3.5 : 2.15
    const owner = scenario === 'own' ? 'player' : 0
    game.shells = [round(0, owner, -5, z, { x: 1, y: 0, z: 0 }, scenario === 'slow' ? 25 : 40, 1.12)]
    if (scenario === 'clash') game.shells.push(round(1, 'player', 1, z, { x: -1, y: 0, z: 0 }, 44, 1.12))
    const hits: ReturnType<typeof advance> = []
    const passes: Point3[] = []
    stepShells(game, 0.25, hits, game.shells, (point) => passes.push(point))
    deepEqual(passes, [], scenario)
    if (scenario === 'hit') equal(hits[0]?.contact, 'player')
    if (scenario === 'wall') equal(hits[0]?.contact, 'wall')
    if (scenario === 'clash') equal(hits[0]?.contact, 'interception')
  }
})

test('a fast self-fired round can report a pass after it really reflects', () => {
  const plate = { x: -3, z: 2.15, width: 0.25, depth: 2, height: 2.5, material: 'reflective' } as const
  const game = projectileFixture([plate])
  Object.assign(game.player, { x: 0, z: 0 })
  const shell = round(0, 'player', -1, 2.15, { x: -1, y: 0, z: 0 }, 44, 1.12)
  shell.reflectionsLeft = 1
  const hits: ReturnType<typeof advance> = []
  const passes: Point3[] = []
  stepShells(game, 0.22, hits, [shell], (point) => passes.push(point))
  deepEqual(hits.map(({ contact }) => contact), ['bounce'])
  deepEqual(passes, [{ x: 0, y: 1.12, z: 2.15 }])
})

test('head-on shells cancel at first contact independently of array order and step partition', () => {
  const run = (reverse: boolean, windows: readonly number[]) => {
    const game = projectileFixture()
    const pair = [round(0, 'player', 0, -10, { x: 0, y: 0, z: 1 }, 44),
      round(1, 0, 0, 10, { x: 0, y: 0, z: -1 }, 40)]
    game.shells = reverse ? pair.reverse() : pair
    const hits: ReturnType<typeof advance> = []
    for (const dt of windows) game.shells = stepShells(game, dt, hits)
    deepEqual(game.shells, [])
    equal(hits.length, 1)
    equal(hits[0].contact, 'interception')
    equal(hits[0].intercepted?.shellId, 1)
    const firstContact = (20 - 2 * config.shell.radius) / 84
    ok(Math.abs(hits[0].z - 2 * firstContact) < 1e-8)
    return hits[0].z
  }
  const reference = run(false, [0.25])
  ok(Math.abs(run(true, [0.05, 0.07, 0.13]) - reference) < 1e-8)
})

test('the aiming ray picks an incoming shell only before an obstacle', () => {
  const wall = { x: 0, z: 4, width: 4, depth: 1, height: 2, material: 'breakable' } as const
  const game = projectileFixture([wall])
  const enemyRound = round(0, 0, 0.12, 2, { x: 0, y: 0, z: -1 }, 40)
  game.shells = [enemyRound]
  const start = { x: 0, y: 1, z: 0 }
  const end = { x: 0, y: 1, z: 8 }
  deepEqual(traceAim(game, start, end), { contact: 'shell', point: { x: 0.12, y: 1, z: 2 } })
  enemyRound.z = 5
  equal(traceAim(game, start, end).contact, 'wall')
})

test('swept contact catches fast crossing shells and separates different heights and times', () => {
  for (const [z, y, expected] of [[-8, 1, true], [-12, 1, false], [-8, 1.46, false]] as const) {
    const game = projectileFixture()
    const shells = [round(0, 'player', -10, 0, { x: 1, y: 0, z: 0 }, 100),
      round(1, 0, 0, z, { x: 0, y: 0, z: 1 }, 80, y)]
    const hits: ReturnType<typeof advance> = []
    const stillFlying = stepShells(game, 0.2, hits, shells)
    equal(stillFlying.length, expected ? 0 : 2)
    equal(hits[0]?.contact, expected ? 'interception' : undefined)
  }
})

test('opposing shells can clash in the same step after either one or both reflect', () => {
  const reflector = { x: 4.5, z: 0, width: 0.3, depth: 9, height: 2.5, material: 'reflective' } as const
  for (const both of [false, true]) {
    const game = projectileFixture(both ? [reflector, { ...reflector, x: -4.5 }] : [reflector])
    const a = round(0, 'player', 2, 0, { x: 1, y: 0, z: 0 }, 100)
    const b = round(1, 0, -2, 0, { x: both ? -1 : 1, y: 0, z: 0 }, both ? 100 : 40)
    a.reflectionsLeft = b.reflectionsLeft = 1
    const hits: ReturnType<typeof advance> = []
    equal(stepShells(game, 0.1, hits, [b, a]).length, 0)
    deepEqual(hits.map(({ contact }) => contact), both ? ['bounce', 'bounce', 'interception'] : ['bounce', 'interception'])
    equal(hits.at(-1)?.legIndex, 1)
    equal(hits.at(-1)?.intercepted?.legIndex, both ? 1 : 0)
  }
})

test('wall, vehicle and mine impacts compete with an interception in time order', () => {
  for (const kind of ['wall', 'vehicle', 'mine'] as const) {
    for (const first of [false, true]) {
      const wallX = first ? -1.6 : 2.1
      const wall = { x: wallX, z: 0, width: 0.4, depth: 3, height: 2, material: 'breakable' } as const
      const game = projectileFixture(kind === 'wall' ? [wall] : [])
      if (kind === 'vehicle') Object.assign(game.enemies[0], { x: first ? -2 : 2.6, z: 0 })
      if (kind === 'mine') game.enemyMines.push({ x: wallX, z: 0, owner: 0, armLeft: 0, fuse: null })
      const y = kind === 'mine' ? 0.2 : 0.9
      const a = round(0, 'player', -4, 0, { x: 1, y: 0, z: 0 }, 44, y)
      // Approaching from the crossing side avoids hitting the obstacle first when it is beyond the encounter.
      const b = round(1, 0, 0, -4, { x: 0, y: 0, z: 1 }, 44, y)
      const hits: ReturnType<typeof advance> = []
      const survivors = stepShells(game, 0.16, hits, [b, a])
      equal(hits[0]?.contact, first ? kind === 'vehicle' ? 'enemy' : kind : 'interception')
      equal(hits.some(({ contact }) => contact === 'interception'), !first)
      equal(game.enemyMines.length, kind === 'mine' && !first ? 1 : 0)
      if (kind === 'vehicle') equal(game.enemies[0].hp, config.enemy.maxHp - Number(first))
      if (!first) equal(survivors.length, 0)
    }
  }
})

test('only a reflected shell can hit its shooter, including a return within the same update', () => {
  const drill = projectilePractice('self-bank')!
  for (const armor of [false, true]) {
    const game = createGame({ ...defaultLoadout, hullPart: armor ? 'armor' : 'stabilizers' }, {
      ...drill, playerSpawn: { x: 0, z: 0, heading: 0 },
      stage: { ...drill.stage, walls: [{ ...drill.stage.walls[0], z: 2.45 }] },
    }, 37)
    const aim = traceTo(game, { x: 0, y: vehicles.medium.gun.height, z: 2.45 })
    const path = planShot(game, aim)
    deepEqual(path?.legs.map(({ contact }) => contact), ['bounce', 'player'])
    ok(fire(game, aim))
    const hits: ReturnType<typeof advance> = []
    equal(stepShells(game, 0.13, hits).length, 0)
    deepEqual(hits.map(({ contact }) => contact), ['bounce', armor ? 'shield' : 'player'])
    equal(hits[1].source, 'self')
    ok(Math.hypot(path!.legs[1].point.x - hits[1].x, path!.legs[1].point.z - hits[1].z) < 1e-6)
    equal(game.player.hp, config.player.maxHp - Number(!armor))
  }
})

test('the same returning shot damages a parked player and misses after a sidestep', () => {
  for (const dodge of [false, true]) {
    const game = createGame(undefined, projectilePractice('self-bank')!, 37)
    const aim = traceTo(game, { x: 0, y: vehicles.medium.gun.height, z: 7.2 })
    ok(fire(game, aim))
    const hits = advance(game, { throttle: Number(dodge), turn: 0 }, 0.4)
    equal(hits.some(({ contact }) => contact === 'bounce'), true)
    equal(hits.some(({ source }) => source === 'self'), !dodge)
    equal(game.player.hp, config.player.maxHp - Number(!dodge))
  }
})

test('an enemy ricochet can defeat its own shooter while another enemy round only stops on the armor', () => {
  const game = projectileFixture([{ x: 0, z: 4.8, width: 10, depth: 0.5, height: 3, material: 'reflective' }])
  const deployment = assignRole(config.missions[1].enemies[1], 'ricochet')
  const battle = createGame(undefined, { ...game.mission, enemies: [
    { ...deployment, spawn: { x: 0, z: 0, heading: 0 } },
    { kind: 'sentry', spawn: { x: 0, z: -7, heading: 0 }, shotInterval: 30 },
  ] })
  const [shooter, other] = battle.enemies
  ok(fireWeapon(battle, other, { x: 0, y: 1.04, z: 1 }))
  let hits: ReturnType<typeof advance> = []
  battle.shells = stepShells(battle, 0.45, hits)
  equal(hits.at(-1)?.contact, 'armor')
  equal(shooter.hp, config.enemy.maxHp)
  shooter.hp = 1
  ok(fireWeapon(battle, shooter, { x: 0, y: vehicles.heavy.gun.height, z: 4.8 }))
  hits = []
  battle.shells = stepShells(battle, 0.6, hits)
  deepEqual(hits.map(({ contact }) => contact), ['bounce', 'enemy'])
  equal(hits[1].source, 'self')
  equal(hits[1].enemyId, shooter.id)
  equal(shooter.hp, 0)
  equal(other.hp, config.enemy.maxHp)
  equal(battle.outcome, 'playing')
})

test('practice HP and projectile flags survive retry without changing campaign durability', () => {
  const mission = { ...projectilePractice('self-bank')!, playerMaxHp: 1, enemyMaxHp: 1, projectileRules: 'interception' as const }
  const game = createGame(undefined, mission, 37)
  equal(game.player.hp, 1)
  equal(game.enemies[0].hp, 1)
  const aim = traceTo(game, { x: 0, y: vehicles.medium.gun.height, z: 7.2 })
  ok(fire(game, aim))
  equal(advance(game, idle, 0.42).some(({ source }) => source === 'self'), false)
  retry(game)
  deepEqual(game, createGame(undefined, mission, 37))
  equal(createGame().player.hp, 4)
  equal(createGame().enemies[0].hp, 3)
})

test('the west exit comparison changes terrain and counterfire independently', () => {
  const make = (revision: string | null) => {
    const concept = compareBankExit(revision)
    return resolveMission(concept.fallback.mission, 37, concept).mission
  }
  const [before, terrain, revised] = [make('before'), make('terrain'), make(null)]
  deepEqual(before.enemies, terrain.enemies)
  deepEqual(terrain.enemies.map((enemy) => enemy.spawn), revised.enemies.map((enemy) => enemy.spawn))
  deepEqual(terrain.stage, revised.stage)
  ok(before.stage.walls[2].z !== terrain.stage.walls[2].z)
  equal(revised.counterfire, true)

  const game = createGame(undefined, revised, 37)
  const spawn = structuredClone(game)
  advance(game, { throttle: 1, turn: 0 }, 1)
  retry(game)
  deepEqual(game, spawn)
})

test('new approach plates give mission seven covered player shots that survive a small position change', () => {
  for (const [seed, id] of [[36, 7], [42, 0]]) {
    const { mission } = resolveMission(config.generatedMissions[3], seed)
    for (const offset of [-0.25, 0.25]) {
      const game = createGame(undefined, mission, seed)
      const { bankCorner, bankPeek } = game.stage.navigation.points
      const target = game.enemies[id]
      Object.assign(game.player, bankPeek)
      const aim = { point: { x: target.x, y: 1, z: target.z }, contact: null } as const
      equal(planShot(game, aim, 0)?.legs[0].enemyId, id)
      Object.assign(game.player, bankCorner, { z: bankCorner.z + offset })
      ok(planShot(game, aim, 0)?.legs[0].enemyId !== id)
      const bank = planPlayerBankShot(game, target)
      ok(bank)
      ok(Math.abs(Math.abs(bank.point.x) - 20.16) < 0.001)
      ok(fire(game, { point: bank.point, contact: null }))
      const hits: ReturnType<typeof advance> = []
      stepShells(game, config.shell.lifetime, hits)
      deepEqual(hits.map((hit) => hit.contact), ['bounce', 'enemy'])
      equal(hits[1].enemyId, id)
      ok(Math.hypot(hits[0].x - bank.point.x, hits[0].z - bank.point.z) < 0.001)
    }
  }
})

test('the inside face of a new steel plate can return a shot to its shooter or into an opposing round', () => {
  const { mission } = resolveMission(config.generatedMissions[3], 36)
  for (const intercept of [false, true]) {
    const game = createGame(undefined, mission, 36)
    Object.assign(game.player, { x: 14.7, z: 0, heading: Math.PI / 2 })
    const y = vehicles.medium.gun.height
    const aim = { point: { x: 20.16, y, z: 0 }, contact: null } as const
    deepEqual(planShot(game, aim)?.legs.map((leg) => leg.contact), ['bounce', 'player'])
    ok(fire(game, aim))
    if (intercept) game.shells.push(round(game.nextShellId++, 7, 16, 0, { x: 1, y: 0, z: 0 }, 25, y))
    const hits: ReturnType<typeof advance> = []
    equal(stepShells(game, 0.4, hits).length, 0)
    deepEqual(hits.map((hit) => hit.contact), ['bounce', intercept ? 'interception' : 'player'])
    equal(hits[1].legIndex, 1)
    equal(hits[1].source, intercept ? undefined : 'self')
  }
})

test('the plaza bank preview and the actual shell reach the covered sentry in both layouts', () => {
  for (const seed of [36, 42]) {
    const { mission } = resolveMission(config.generatedMissions.find(({ number }) => number === 11)!, seed)
    const game = createGame(undefined, mission, seed)
    const { bankPost, eastPeek } = game.stage.navigation.points
    const sentry = game.enemies[0]
    const aim = { point: { x: sentry.x, y: 1, z: sentry.z }, contact: null } as const
    Object.assign(game.player, eastPeek)
    equal(planShot(game, aim, 0)?.legs[0].enemyId, sentry.id)
    Object.assign(game.player, bankPost)
    ok(planShot(game, aim, 0)?.legs[0].enemyId !== sentry.id)
    const bank = planPlayerBankShot(game, sentry)
    ok(bank)
    ok(fire(game, { point: bank.point, contact: null }))
    const hits: ReturnType<typeof advance> = []
    stepShells(game, config.shell.lifetime, hits)
    deepEqual(hits.map(({ contact }) => contact), ['bounce', 'enemy'])
    equal(hits[1].enemyId, sentry.id)
    ok(Math.hypot(hits[0].x - bank.point.x, hits[0].z - bank.point.z) < 0.001)
  }
})

test('the plaza steel allows interception and self-impact after the same reflection', () => {
  const { mission } = resolveMission(config.generatedMissions.find(({ number }) => number === 11)!, 42)
  for (const intercept of [false, true]) {
    const game = createGame(undefined, mission, 42)
    Object.assign(game.player, { x: 10.15, z: 0.6, heading: Math.PI / 2 })
    const y = vehicles.medium.gun.height
    const aim = { point: { x: 15.65, y, z: 0.6 }, contact: null } as const
    deepEqual(planShot(game, aim)?.legs.map(({ contact }) => contact), ['bounce', 'player'])
    ok(fire(game, aim))
    if (intercept) game.shells.push(round(game.nextShellId++, 0, 11.45, 0.6, { x: 1, y: 0, z: 0 }, 25, y))
    const hits: ReturnType<typeof advance> = []
    equal(stepShells(game, 0.4, hits).length, 0)
    deepEqual(hits.map(({ contact }) => contact), ['bounce', intercept ? 'interception' : 'player'])
    equal(hits[1].legIndex, 1)
    equal(hits[1].source, intercept ? undefined : 'self')
  }
})
