import { deepEqual, equal, match, notDeepEqual, ok, throws } from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reviewArena } from './arena-review.ts'
import { campaign, fixedPolicy, openDraw } from './campaign.ts'
import { config } from './config.ts'
import { drivePathClear, findDrivePath, moveTank, tankBlockers, wallBounds, wallImpact } from './course.ts'
import { advance, createGame, fire, planShot, retry, traceAim, useAuxiliary } from './game.ts'
import type { Point } from './game.ts'
import { parseSeed, campaignSortie, customEntry, getCampaignEntry, officialStage, readCustomStage, redrawSortie, selectSortie } from './mission-loading.ts'
import { stepShells } from './projectiles.ts'
import { parseStageDocument, stageCandidate } from './stage-data.ts'
import { checkCandidate } from './stage-generator.ts'
import { resolveMission } from './stage-concepts.ts'
import { defaultLoadout, vehicles } from './vehicles.ts'
import type { Shell } from './weapons.ts'
import { fireWeapon, planBankShot, planPlayerBankShot, rememberPlayer, visiblePlayer } from './weapons.ts'

const example = readFileSync(new URL('../public/stages/workshop.json', import.meta.url), 'utf8')
const idle = { throttle: 0, turn: 0 }

test('all twenty authored arenas have their own geometry and fixed starting conditions', () => {
  deepEqual(campaign.map(({ number }) => number), Array.from({ length: 20 }, (_, index) => index + 1))
  const legacy = [...config.missions, ...config.generatedMissions]
  for (const entry of campaign) {
    const canonical = campaignSortie(entry, 0)
    const second = campaignSortie(entry, 0xffffffff)
    deepEqual(second.mission, canonical.mission)
    equal(canonical.mission.aiSeed, entry.aiSeed)
    equal(canonical.mission.number, entry.number)
    equal(canonical.selection.stage, entry.fixed.stage)
    ok(entry.decision.endsWith('。'))
    const { walls, floorAreas, navigation } = canonical.mission.stage
    const previous = legacy[entry.number - 1]
    if (previous) {
      const original = resolveMission(previous, entry.aiSeed).mission
      notDeepEqual(walls.map(({ id: _id, form: _form, ...wall }) => wall), original.stage.walls)
      notDeepEqual(canonical.mission.playerSpawn, original.playerSpawn)
      equal(canonical.mission.enemies.length, original.enemies.length)
    }
    ok(floorAreas && floorAreas.length >= 3)
    ok(navigation.points.rest)
    const document = officialStage(entry.fixed.stage)
    ok(document.validation?.tacticalReview)
    for (const ref of document.candidates ?? [document.fixed]) {
      const candidate = { ...stageCandidate(document, { stage: document.id, ...ref }), terrainAccess: true }
      const concept = { id: document.id, check: (game: ReturnType<typeof createGame>) => reviewArena(game, document.validation),
        candidates: [candidate], fallback: candidate }
      deepEqual(checkCandidate(concept, candidate, entry.aiSeed), [], candidate.name)
    }
  }
})

test('authored arenas leave five units between wall faces and the arena perimeter', () => {
  for (const entry of campaign) {
    const { stage } = campaignSortie(entry, 0).mission
    for (const wall of stage.walls) {
      const { min, max } = wallBounds(wall)
      const clearance = Math.min(stage.halfWidth + min.x, stage.halfWidth - max.x,
        stage.halfDepth + min.z, stage.halfDepth - max.z)
      ok(clearance >= 5, `Mission ${entry.number}, ${wall.id}: perimeter clearance ${clearance}`)
    }
  }
})

// Nearest edges when the ranges are separated, otherwise the middle of their shared span.
function openingBetween(aMin: number, aMax: number, bMin: number, bMax: number) {
  if (aMax < bMin) return [aMax, bMin]
  if (bMax < aMin) return [aMin, bMax]
  const shared = (Math.max(aMin, bMin) + Math.min(aMax, bMax)) / 2
  return [shared, shared]
}

test('narrow gaps between upright walls in official arenas have a visible barrier', () => {
  for (const entry of campaign) {
    const { stage } = campaignSortie(entry, 0).mission
    const tallWalls = stage.walls.filter(({ height }) => height >= 1)
    for (const [index, first] of tallWalls.entries()) {
      const a = wallBounds(first)
      for (const second of tallWalls.slice(index + 1)) {
        const b = wallBounds(second)
        const [x1, x2] = openingBetween(a.min.x, a.max.x, b.min.x, b.max.x)
        const [z1, z2] = openingBetween(a.min.z, a.max.z, b.min.z, b.max.z)
        const width = Math.hypot(x2 - x1, z2 - z1)
        if (width <= 0.001 || width >= 5) continue
        const adjoiningWalls = { ...stage, walls: stage.walls.filter((wall) => wall !== first && wall !== second) }
        ok(wallImpact(adjoiningWalls, { x: x1, y: 0.3, z: z1 }, { x: x2, y: 0.3, z: z2 }),
          `Mission ${entry.number}: ${first.id} → ${second.id} has an open ${width.toFixed(2)}-unit gap`)
      }
    }
  }
})

test('marked ground routes in official arenas can be followed end to end by a heavy tank', () => {
  for (const entry of campaign) {
    const { stage } = campaignSortie(entry, 0).mission
    for (const [id, { points }] of Object.entries(stage.markings)) {
      const [start, ...route] = points.map(([x, z]) => ({ x, z }))
      ok(drivePathClear(stage, start, [start, ...route], vehicles.heavy.radius, []),
        `Mission ${entry.number}: ground route ${id} is blocked`)
    }
  }
})

test('the inspection lane fits a heavy tank and the nearby breastwork blocks a hull but lets a shell pass', () => {
  const { mission } = campaignSortie(getCampaignEntry(2)!, 0)
  const game = createGame(undefined, mission)
  const { boothLaneSouth, boothLaneNorth } = game.stage.navigation.points
  ok(drivePathClear(game.stage, boothLaneSouth, [boothLaneNorth], vehicles.heavy.radius, []))

  const firingPosition = { x: 0, z: -8.8, heading: Math.PI / 2 }
  Object.assign(game.player, firingPosition)
  for (let step = 0; step < 30; step++) moveTank(game, game.player, 0.2, 0)
  ok(game.player.x > 0 && game.player.x < 1)

  Object.assign(game.player, firingPosition)
  const target = { x: 5.65, y: vehicles.medium.gun.height, z: firingPosition.z }
  const aim = traceAim(game, { ...firingPosition, y: target.y }, target)
  equal(aim.contact, null)
  ok(fire(game, aim))
  const shell = game.shells[0]
  const flight = (target.x - shell.x) / shell.speed
  const hits: ReturnType<typeof advance> = []
  const live = stepShells(game, flight, hits)
  equal(live.length, 1)
  ok(shell.x >= target.x - 0.001)
  deepEqual(hits, [])
})

test('a heavy tank can drive behind the mission one berm without crossing the arena boundary', () => {
  const { mission } = campaignSortie(getCampaignEntry(1)!, 0)
  const game = createGame({ ...defaultLoadout, vehicle: 'heavy' }, mission)
  const { northRimWest, northRimEast } = game.stage.navigation.points
  Object.assign(game.player, northRimWest)
  const steps = 100
  const dx = (northRimEast.x - northRimWest.x) / steps
  for (let step = 0; step < steps; step++) moveTank(game, game.player, dx, 0)
  ok(Math.abs(game.player.x - northRimEast.x) < 1e-6)
  equal(game.player.z, northRimEast.z)

  for (let step = 0; step < 10; step++) moveTank(game, game.player, 0, -0.2)
  equal(game.player.z, -game.stage.halfDepth + vehicles.heavy.radius)
})

test('fixed, fixed-ground and open draws preserve different axes and are independently reproducible', () => {
  const entry = getCampaignEntry(12)!
  const fixed = selectSortie(entry, 'fixed', 0)
  const drawn = selectSortie(entry, 'random', 0)
  const open = selectSortie(entry, 'open', 36)
  equal(drawn.selection.stage, fixed.selection.stage)
  notDeepEqual(drawn.selection.roster, fixed.selection.roster)
  equal(drawn.selection.deployment, fixed.selection.deployment)
  notDeepEqual(open.selection.stage, fixed.selection.stage)
  deepEqual(fixed.mission.stage, drawn.mission.stage)
  deepEqual(drawn, selectSortie(entry, 'random', 0))
  equal(open.mission.aiSeed, fixed.mission.aiSeed)
  const alternatives = new Set<string>()
  for (const seed of [0, 1, 2, 4, 36, 42, 0xffffffff]) {
    const draw = selectSortie(entry, 'random', seed)
    alternatives.add(`${draw.selection.roster}/${draw.selection.deployment}`)
    equal(draw.selection.stage, fixed.selection.stage)
    equal(createGame(undefined, draw.mission, seed).enemies.find((enemy) => enemy.patrol)?.patrol?.randomState, entry.aiSeed)
  }
  equal(alternatives.size, 4)
  const redraw = redrawSortie(entry, 'random', drawn.selection, 0)
  notDeepEqual(redraw.selection, drawn.selection)
  deepEqual(selectSortie(entry, 'random', redraw.seed).selection, redraw.selection)
  const partitions = getCampaignEntry(13)!
  deepEqual(selectSortie(partitions, 'random', 2).mission, selectSortie(partitions, 'fixed', 0).mission)
})

test('later campaign rules can reuse eligible earlier stages or author a fixed milestone', () => {
  const circuit = getCampaignEntry(12)!
  const unlocked = { ...circuit, unlocks: circuit.stages }
  const episode = { ...circuit, number: 21, campaignDraw: openDraw, unlockedOnly: true }
  throws(() => campaignSortie(episode, 36, []), /予備配置の盤面が解放されていません/)
  equal(campaignSortie(episode, 36, [circuit]).selection.stage, circuit.fixed.stage)
  const open = campaignSortie(episode, 36, [unlocked])
  ok(circuit.stages.includes(open.selection.stage))
  notDeepEqual(open.selection.stage, circuit.fixed.stage)
  equal(open.mission.number, 21)

  const checkpoint = { ...circuit, number: 25, campaignDraw: circuit.draw }
  const alternative = campaignSortie(checkpoint, 0)
  equal(alternative.selection.stage, circuit.fixed.stage)
  notDeepEqual(alternative.selection.roster, circuit.fixed.roster)
  const authored = { ...circuit, number: 30, campaignDraw: fixedPolicy }
  deepEqual(campaignSortie(authored, 0).selection, campaignSortie(authored, 42).selection)
  const placementOnly = { ...circuit, draw: { ...fixedPolicy, deployment: 'random' as const } }
  const placements = Array.from({ length: 8 }, (_, seed) => selectSortie(placementOnly, 'random', seed).selection)
  ok(placements.every(({ roster }) => roster === circuit.fixed.roster))
  equal(new Set(placements.map(({ deployment }) => deployment)).size, 2)
})

test('invalid references, an unsupported version and overlaps are reported before sortie with stable IDs', () => {
  const base = JSON.parse(example)
  throws(() => readCustomStage('{'), /JSON/)
  throws(() => parseStageDocument({ ...base, version: 2 }), /stage.version/)
  base.navigation.links[0].to = 'missing'
  throws(() => parseStageDocument(base), /workshop.navigation.links\[0\].to.*missing/)
  base.navigation.links[0].to = 'retreat'
  base.walls[0].material = 'paper'
  throws(() => parseStageDocument(base), /workshop.walls.east-plate.material/)
  base.walls[0].material = 'reflective'
  base.deployments[0].enemies[0].spawn = { x: 7, z: 0, heading: 0 }
  throws(() => readCustomStage(JSON.stringify(base)), /出撃位置 watch が壁/)
})

test('bounded selection reports the invalid candidates and returns the fixed eligible deployment', () => {
  const source = JSON.parse(example)
  const initial = source.deployments[0]
  for (let index = 0; index < 6; index++) {
    const id = `obstructed-${index}`
    source.deployments.push({ id, name: id, enemies: [{ ...initial.enemies[0], spawn: { x: 7, z: index - 2, heading: 0 } }] })
  }
  source.candidates = source.deployments.slice(1).map(({ id }: { id: string }) => ({ roster: 'guard', deployment: id }))
  const document = readCustomStage(JSON.stringify(source))
  const entry = { ...customEntry(document), draw: { ...fixedPolicy, deployment: 'random' as const } }
  const rolls = Array.from({ length: 20 }, (_, seed) => selectSortie(entry, 'random', seed, document))
  const fallback = rolls.find(({ diagnostics }) => diagnostics.usedFallback)
  ok(fallback)
  equal(fallback.diagnostics.rejected.length, 4)
  for (const rejected of fallback.diagnostics.rejected) match(rejected.reasons.join(''), /watch/)
  equal(fallback.canRedraw, false)
  equal(fallback.selection.roster, 'guard')
  equal(fallback.selection.deployment, 'standard')
  deepEqual(fallback.mission.stage.walls, document.walls)
})

test('edited JSON changes the wall and enemy independently and a combat retry keeps the saved result', () => {
  const source = JSON.parse(example)
  source.walls[0].x = 8
  source.deployments[0].enemies[0].spawn.x = -4
  const document = readCustomStage(JSON.stringify(source))
  const sortie = selectSortie(customEntry(document), 'fixed', 0, document)
  const game = createGame(undefined, sortie.mission, sortie.seed)
  equal(game.stage.walls[0].x, 8)
  equal(game.enemies[0].x, -4)
  const original = structuredClone(game)
  for (let tick = 0; tick < 140 && game.outcome === 'playing'; tick++) {
    const { x, z } = game.enemies[0]
    if (game.player.reloadLeft === 0) ok(fire(game, { point: { x, z, y: 1.05 }, contact: null }))
    advance(game, idle, 0.05)
  }
  equal(game.outcome, 'won')
  retry(game)
  deepEqual(game, original)
})

test('destroying the official central wall leaves the document intact and retry restores battle state', () => {
  const sortie = selectSortie(getCampaignEntry(13)!, 'fixed', 0)
  const game = createGame({ ...defaultLoadout, hullPart: 'armor' }, sortie.mission, sortie.seed)
  const original = structuredClone(game)
  const { breakFrom, southLink } = game.stage.navigation.points
  Object.assign(game.player, breakFrom)
  equal(useAuxiliary(game), 'mine')
  Object.assign(game.player, southLink)
  advance(game, idle, 0.4)
  const mine = game.equipment.mine!
  const aim = traceAim(game, { ...game.player, y: 1.25 }, { ...mine, y: 0.22 })
  equal(aim.contact, 'mine')
  ok(fire(game, aim))
  const hits: ReturnType<typeof advance> = []
  stepShells(game, 0.4, hits)
  ok(hits.some(({ contact, owner }) => contact === 'mine' && owner === 'player'))
  equal(game.stage.walls.some(({ id }) => id === 'center-gate'), false)
  equal(sortie.mission.stage.walls.some(({ id }) => id === 'center-gate'), true)
  retry(game)
  deepEqual(game, original)
})

test('the official plaza still supports a bank hit, reflection interception and self impact', () => {
  const { mission } = selectSortie(getCampaignEntry(11)!, 'fixed', 0)
  const game = createGame(undefined, mission)
  Object.assign(game.player, game.stage.navigation.points.bankPost)
  const bank = planPlayerBankShot(game, game.enemies[0])
  ok(bank && fire(game, { point: bank.point, contact: null }))
  const hits: ReturnType<typeof advance> = []
  stepShells(game, config.shell.lifetime, hits)
  deepEqual(hits.map(({ contact }) => contact), ['bounce', 'enemy'])
  equal(hits[1].enemyId, 0)

  for (const intercept of [false, true]) {
    retry(game)
    Object.assign(game.player, { x: 6.8, z: -2.8, heading: Math.PI / 2 })
    const y = vehicles.medium.gun.height
    const aim = { point: { x: 11.8, y, z: -2.8 }, contact: null } as const
    deepEqual(planShot(game, aim)?.legs.map(({ contact }) => contact), ['bounce', 'player'])
    ok(fire(game, aim))
    if (intercept) {
      const start = { x: 8.1, z: -2.8, y }
      const incoming: Shell = { id: game.nextShellId++, owner: 0, ...start, start, bends: [],
        direction: { x: 1, y: 0, z: 0 }, speed: 25, age: 0, reflectionsLeft: 0 }
      game.shells.push(incoming)
    }
    const events: ReturnType<typeof advance> = []
    stepShells(game, 0.4, events)
    deepEqual(events.map(({ contact }) => contact), ['bounce', intercept ? 'interception' : 'player'])
  }
})

test('the gallery can change its rear threat without changing its ground or deployment', () => {
  const entry = getCampaignEntry(17)!
  const fixed = selectSortie(entry, 'fixed', 42)
  const drawn = selectSortie(entry, 'random', 42)
  equal(drawn.selection.roster, 'pressure')
  equal(fixed.selection.roster, 'garrison')
  equal(drawn.selection.deployment, fixed.selection.deployment)
  deepEqual(drawn.mission.stage, fixed.mission.stage)
  deepEqual(drawn.mission.enemies.map(({ spawn }) => spawn), fixed.mission.enemies.map(({ spawn }) => spawn))
  deepEqual(selectSortie(entry, 'random', 42), drawn)
  equal(selectSortie(entry, 'random', 37).selection.roster, fixed.selection.roster)
  const game = createGame(undefined, drawn.mission, drawn.seed)
  const original = structuredClone(game)
  advance(game, idle, 1)
  retry(game)
  deepEqual(game, original)
})

test('the calibration plate and checkpoint return plate send live rounds past a screen into the bank tank', () => {
  for (const [number, post, axis, face, target] of [
    [16, 'bankPost', 'x', -11.6, 'inner-bank'],
    [20, 'westPeek', 'z', 14, 'east-mirror'],
  ] as const) {
    const { mission } = campaignSortie(getCampaignEntry(number)!, 0)
    const game = createGame(undefined, mission)
    Object.assign(game.player, game.stage.navigation.points[post])
    const enemy = game.enemies.find(({ deployment }) => deployment.dataId === target)!
    const shot = planPlayerBankShot(game, enemy)
    ok(shot && fire(game, { point: shot.point, contact: null }))
    const hits: ReturnType<typeof advance> = []
    stepShells(game, config.shell.lifetime, hits)
    deepEqual(hits.map(({ contact }) => contact), ['bounce', 'enemy'])
    ok(Math.abs(hits[0][axis] - face) < 1e-6)
    equal(hits[1].enemyId, enemy.id)
  }
})

test('opposite plates give the gallery enemies separate bank paths into the same covered junction', () => {
  const { mission } = campaignSortie(getCampaignEntry(17)!, 0)
  for (const [id, plate] of [['west-mirror', -14.6], ['east-mirror', 14.6]] as const) {
    const game = createGame(undefined, mission)
    const shooter = game.enemies.find(({ deployment }) => deployment.dataId === id)!
    Object.assign(game.player, game.stage.navigation.points.sharedCover)
    const shot = planBankShot(game, shooter, rememberPlayer(game, { ...game.player, y: 0.92 }), 36)
    ok(shot && fireWeapon(game, shooter, shot.point, 2))
    const hits: ReturnType<typeof advance> = []
    stepShells(game, config.shell.lifetime, hits)
    deepEqual(hits.map(({ contact }) => contact), ['bounce', 'player'])
    equal(hits[1].owner, shooter.id)
    ok(Math.abs(hits[0].x - plate) < 1e-6)
  }
})

test('a shared sighting puts a live bank shot through the checkpoint retreat and leaves a way out', () => {
  const { mission } = campaignSortie(getCampaignEntry(20)!, 0)
  const dt = 0.05
  const { radius, speed, reverseSpeed, turnSpeed } = vehicles.medium

  function run(waitInLane: boolean) {
    const game = createGame(undefined, mission)
    const { player, stage } = game
    const bank = game.enemies.find(({ deployment }) => deployment.dataId === 'east-mirror')!
    const scout = game.enemies.find(({ deployment }) => deployment.dataId === 'gate-rush')!
    let posts = ['westGate', 'westTurn', 'westWait', 'westInside', 'westPeek', 'westInside', 'crossing']
    let route: Point[] = []
    let warning: { at: number; z: number } | undefined
    let responded = false
    const hits: ReturnType<typeof advance> = []
    const distance = (point: Point) => Math.hypot(point.x - player.x, point.z - player.z)

    while (game.elapsed < 12.4 && game.outcome === 'playing') {
      if (warning && !responded) {
        posts = waitInLane ? [] : ['westInside', 'westWait']
        route = []
        responded = true
      }
      if (route[0] && distance(route[0]) < 0.42) route.shift()
      if (!route.length && posts.length) {
        const post = stage.navigation.points[posts.shift()!]
        route = findDrivePath(stage, player, post, radius, tankBlockers(game, player))
        ok(route.length)
      }
      const goal = route[0]
      let controls = idle
      if (goal) {
        const heading = Math.atan2(goal.x - player.x, goal.z - player.z)
        const relative = heading - player.heading
        const backing = Math.abs(Math.atan2(Math.sin(relative), Math.cos(relative))) > Math.PI * 0.68
        const angle = relative + (backing ? Math.PI : 0)
        const delta = Math.atan2(Math.sin(angle), Math.cos(angle))
        const turn = Math.max(-1, Math.min(1, delta / (turnSpeed * dt)))
        const travel = Math.max(0.3, Math.min(1, distance(goal) / ((backing ? reverseSpeed : speed) * dt)))
        controls = { throttle: Math.abs(delta) > 0.2 ? 0 : (backing ? -travel : travel), turn }
      }
      hits.push(...advance(game, controls, dt, (enemy, usesBank) => {
        if (!usesBank || enemy !== bank || warning) return
        equal(visiblePlayer(game, bank), null)
        equal(bank.patrol?.pursuit?.tactics?.shared?.observer, scout.id)
        const turn = bank.warningPath?.legs.find(({ contact }) => contact === 'bounce')
        ok(turn)
        warning = { at: game.elapsed, z: turn.point.z }
      }))
    }
    ok(warning)
    const bounce = hits.find(({ owner, contact }) => owner === bank.id && contact === 'bounce')
    ok(bounce)
    const struck = hits.some(({ shellId, contact, legIndex }) =>
      shellId === bounce.shellId && contact === 'player' && legIndex > 0)
    return { warning, bounce, struck, game }
  }

  const stayed = run(true)
  const sheltered = run(false)
  deepEqual(stayed.warning, sheltered.warning)
  ok(Math.abs(stayed.bounce.z - 14) < 1e-6)
  ok(stayed.struck)
  equal(sheltered.struck, false)
  ok(sheltered.game.player.hp > stayed.game.player.hp)
})

test('a return shot on the 16th arena can be intercepted or hit its shooter', () => {
  const { mission } = campaignSortie(getCampaignEntry(16)!, 0)
  for (const intercept of [false, true]) {
    const game = createGame(undefined, mission)
    Object.assign(game.player, game.stage.navigation.points.bankPost, { heading: -Math.PI / 2 })
    const { z } = game.player
    const y = vehicles.medium.gun.height
    const aim = { point: { x: -11.6, y, z }, contact: null } as const
    deepEqual(planShot(game, aim)?.legs.map(({ contact }) => contact), ['bounce', 'player'])
    ok(fire(game, aim))
    if (intercept) {
      const start = { x: -10.35, y, z }
      const incoming: Shell = { id: game.nextShellId++, owner: 0, ...start, start, bends: [],
        direction: { x: -1, y: 0, z: 0 }, speed: 18, age: 0, reflectionsLeft: 0 }
      game.shells.push(incoming)
    }
    const hits: ReturnType<typeof advance> = []
    stepShells(game, 0.4, hits)
    deepEqual(hits.map(({ contact }) => contact), ['bounce', intercept ? 'interception' : 'player'])
  }
})

test('each freight-yard shutter opens separately and retry restores both', () => {
  const sortie = selectSortie(getCampaignEntry(19)!, 'fixed', 0)
  for (const [wall, other, near, far] of [
    ['freight-door', 'sight-door', 'freightNear', 'freightFar'],
    ['sight-door', 'freight-door', 'sightNear', 'sightFar'],
  ]) {
    const game = createGame(undefined, sortie.mission, sortie.seed)
    const original = structuredClone(game)
    const { points } = game.stage.navigation
    const { radius } = vehicles.heavy
    equal(drivePathClear(game.stage, points[near], [points[far]], radius, []), false)
    Object.assign(game.player, points[near])
    equal(useAuxiliary(game), 'mine')
    Object.assign(game.player, { z: game.player.z + 4.5 })
    advance(game, idle, 0.4)
    const mine = game.equipment.mine!
    ok(fire(game, { point: { ...mine, y: 0.22 }, contact: 'mine', mine }))
    const hits: ReturnType<typeof advance> = []
    stepShells(game, 0.4, hits)
    ok(hits.some(({ contact, owner }) => contact === 'mine' && owner === 'player'))
    equal(game.stage.walls.some(({ id }) => id === wall), false)
    equal(game.stage.walls.some(({ id }) => id === other), true)
    equal(drivePathClear(game.stage, points[near], [points[far]], radius, []), true)
    retry(game)
    deepEqual(game, original)
  }
})

test('a mine laid by the door-layer can bring down the eastern shutter', () => {
  const { mission } = campaignSortie(getCampaignEntry(19)!, 0)
  const game = createGame(undefined, mission)
  const layer = game.enemies.find(({ deployment }) => deployment.dataId === 'door-layer')!
  Object.assign(game.player, { x: 1.1, z: -3.5 })
  for (let step = 0; step < 30 && game.enemyMines.length === 0; step++) {
    advance(game, idle, 0.05)
    if (step >= 13) moveTank(game, game.player, 0, 0.22)
  }
  const mine = game.enemyMines[0]
  ok(mine)
  equal(mine.owner, layer.id)

  // Wait off the shooting line while the mine arms, then move to a clear angle.
  Object.assign(game.player, { x: 2, z: -3 })
  advance(game, idle, config.equipment.mine.enemyArmTime + 0.01)
  moveTank(game, game.player, 0.05, -1.6)
  moveTank(game, layer, 3.15, -0.1)
  equal(game.outcome, 'playing')
  ok(fire(game, { point: { ...mine, y: 0.22 }, contact: 'mine', mine }))
  const hits: ReturnType<typeof advance> = []
  stepShells(game, 0.45, hits)
  ok(hits.some(({ contact, owner }) => contact === 'mine' && owner === layer.id))
  equal(game.stage.walls.some(({ id }) => id === 'sight-door'), false)
  equal(game.stage.walls.some(({ id }) => id === 'freight-door'), true)
})

test('the sortie seed accepts only unsigned 32-bit decimal integers', () => {
  equal(parseSeed('0'), 0)
  equal(parseSeed('00037'), 37)
  equal(parseSeed('4294967295'), 4294967295)
  for (const text of ['', '4294967296', '37\n', ' 37', '-1', '+1', '1.2', '1e2', '0xff']) {
    equal(parseSeed(text), undefined, JSON.stringify(text))
  }
})
