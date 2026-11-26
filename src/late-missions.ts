import { config } from './config.ts'
import type { Location, PatrolDeployment, StageDefinition, StageLink, StageWall } from './config.ts'
import { drivePathClear, findDrivePath, pathLength, tankBlockers, vehicleId } from './course.ts'
import { encounterConcept, standardDeployment } from './encounter-variants.ts'
import type { Deployment, Roster } from './encounter-variants.ts'
import { assignRole } from './encounters.ts'
import type { GameState } from './game.ts'
import type { StageCandidate } from './stage-generator.ts'
import { vehicles } from './vehicles.ts'
import { bankFlightPreview, directShotAvailable, planBankShot, planPlayerBankShot, planShot, visiblePlayer } from './weapons.ts'

interface EncounterBrief {
  id: string
  name: string
  instruction: string
  patrols: number
  halfWidth: number
  halfDepth: number
  dividers: readonly StageWall[]
  reflectiveDividers?: boolean
  shareSightAcrossDepth?: boolean
  rosters: readonly Roster[]
  check?(game: GameState): string[]
}

function screen(x: number, z: number, width: number, depth: number, height = 2.5): StageWall {
  return { x, z, width, depth, height, material: 'breakable' }
}

function plate(x: number, z: number, width: number, depth: number): StageWall {
  return { x, z, width, depth, height: 3.15, material: 'reflective' }
}

const approachPlateX = 20.5
const approachPlateWidth = 0.68

const shiftedPosts: Deployment = {
  name: '前衛を入れ替える',
  arrange: ({ enemies }) => {
    // Change which role uses each front circuit, keeping the posts and navigation intact.
    return [enemies[0], enemies[1], enemies[5], enemies[4], enemies[3], enemies[2], ...enemies.slice(6)]
  },
}

function buildLayout(brief: EncounterBrief, wide: boolean): StageCandidate {
  const halfWidth = brief.halfWidth + (wide ? 2 : 0)
  const halfDepth = brief.halfDepth + (wide ? 1.5 : 0)
  const entryX = wide ? -1.6 : 1.6
  const gapZ = wide ? 7.5 : 9.1
  const nearZ = gapZ - 3
  const nearBank = brief.id === 'generated-first-strike' || brief.id === 'generated-districts'
  const walls = [
    screen(entryX, gapZ, wide ? 15.6 : 13.6, 1.25),
    (brief.reflectiveDividers && wide ? plate : screen)(-7.4, -3.75, 1.2, wide ? 12.4 : 10.6),
    (brief.reflectiveDividers && !wide ? plate : screen)(7.4, -3.75, 1.2, wide ? 10.6 : 12.4),
    screen(-7.6, 13, 5.5, 1.1, 2),
    screen(7.6, 13, 5.5, 1.1, 2),
    screen(-18.9, 8, 1.05, 4.2, 2.05),
    screen(18.9, 8, 1.05, 4.2, 2.05),
    plate(-halfWidth + 1.1, 2, 0.65, wide ? 18 : 16),
    plate(halfWidth - 1.1, -2, 0.65, wide ? 15 : 18),
    ...brief.dividers,
    ...(nearBank ? [-1, 1].map((side) => plate(side * approachPlateX, -1, approachPlateWidth, 6.5)) : []),
  ]
  const points: Record<string, Location> = {
    entry: { x: entryX, z: wide ? 18.9 : 18 },
    launchCover: { x: entryX, z: gapZ + 3 },
    breachExit: { x: entryX, z: nearZ },
    westRetreat: { x: -14.2, z: 17 }, eastRetreat: { x: 14.2, z: 17 },
    westMouth: { x: -14.2, z: nearZ }, eastMouth: { x: 14.2, z: nearZ },
    westInside: { x: -3.55, z: nearZ }, eastInside: { x: 3.55, z: nearZ },
    westCenter: { x: -3.55, z: -6.6 }, eastCenter: { x: 3.55, z: -6.6 },
    westOuter: { x: -22.7, z: 11.9 }, eastOuter: { x: 22.7, z: 11.9 },
    westRim: { x: -23.1, z: 0.3 }, eastRim: { x: 23.1, z: 0.3 },
    westPass: { x: -16.4, z: 1 }, eastPass: { x: 16.4, z: 1 },
    westRear: { x: -17.1, z: -12.6 }, eastRear: { x: 17.1, z: -12.6 },
    farPass: { x: 0, z: -20.1 },
    westBack: { x: -15.8, z: -20.1 }, eastBack: { x: 15.8, z: -20.1 },
  }
  const links: StageLink[] = []
  function connect(...route: string[]) {
    for (let i = 1; i < route.length; i++) links.push({ from: route[i - 1], to: route[i] })
  }
  connect('westRetreat', 'entry', 'eastRetreat')
  connect('westMouth', 'westInside', 'breachExit', 'eastInside', 'eastMouth')
  connect('westBack', 'farPass', 'eastBack')
  for (const side of ['west', 'east']) {
    connect(side + 'Retreat', side + 'Mouth', side + 'Pass', side + 'Rear', side + 'Back')
    connect(side + 'Retreat', side + 'Outer', side + 'Rim')
    connect(side + 'Inside', side + 'Center')
  }
  const bankSide = wide ? 1 : -1
  const bankFlank = bankSide === 1 ? 'east' : 'west'
  if (nearBank) {
    points.bankCorner = { x: bankSide * 13, z: wide ? 7.7 : nearZ }
    points.bankPeek = wide ? points.eastMouth : { x: -6, z: nearZ }
    connect(bankFlank + 'Retreat', 'bankCorner', bankFlank + 'Mouth')
    connect('bankCorner', 'bankPeek', bankFlank + 'Inside')
    for (const [flank, sign] of [['west', -1], ['east', 1]] as const) {
      points[flank + 'Apron'] = { x: sign * 13.6, z: 10 }
      connect(flank + 'Retreat', flank + 'Apron', flank + 'Mouth')
    }
  }

  const patrols: PatrolDeployment[] = []
  const lanes = [
    { spawn: [11.9, -4.6], stops: [[12.9, -1.1], [13.1, 2.4], [15, 7.7]], lead: 'Mouth' },
    { spawn: [23.1, -5.9], stops: [[23.3, -2.7], [23.2, 1.9], [22.8, 7.6]], lead: 'Outer' },
    { spawn: [11.9, -15.9], stops: [[11.9, -13.6], [13.1, -11.7], [14.9, -8.9]], lead: 'Rear' },
    { spawn: [23.1, -18.2], stops: [[23.1, -15.3], [22.5, -12.5], [23.1, -10.8]], lead: 'Rear' },
  ]
  for (const [laneIndex, lane] of lanes.entries()) {
    for (const side of wide && brief.patrols === 7 ? [1, -1] : [-1, 1]) {
      if (patrols.length === brief.patrols) break
      const flank = side === -1 ? 'west' : 'east'
      const location = ([x, z]: number[]) => ({ x: x * side, z })
      const spawn = location(lane.spawn)
      const stops = lane.stops.map((point, index) => {
        const name = `patrol${patrols.length}Stop${index}`
        points[name] = location(point)
        return name
      })
      const opening = flank + lane.lead
      const front = laneIndex < 2
      const group = brief.shareSightAcrossDepth
        ? flank + (laneIndex === 0 || laneIndex === 3 ? 'InnerPair' : 'OuterPair')
        : flank + (front ? 'Front' : 'Rear')
      connect(...stops, opening)
      const first = points[stops[0]]
      patrols.push(assignRole({
        ...config.missions[1].enemies[1],
        spawn: { ...spawn, heading: Math.atan2(first.x - spawn.x, first.z - spawn.z) },
        stops, startStop: 0, stopTime: 1.65 + 0.17 * patrols.length,
        pursuit: {
          ...config.missions[1].enemies[1].pursuit,
          tactics: { group,
            flankByReflection: nearBank,
            openings: [opening, ...stops, flank + 'Pass', flank + 'Inside', flank + 'Rear', flank + 'Mouth',
              ...(nearBank ? ['bankCorner'] : [])] },
        },
      }, 'rush'))
    }
  }

  const stage: StageDefinition = {
    name: brief.name, instruction: brief.instruction,
    halfWidth, halfDepth, surroundingHeight: -0.98, walls,
    navigation: { points, links },
    markings: nearBank ? {
      bankRoute: { color: '#608f88', points: [points[bankFlank + 'Retreat'], points.bankCorner].map(({ x, z }) => [x, z]) },
    } : {},
  }
  return {
    name: wide ? '西寄りの広い開口' : '東寄りの短い開口',
    destinations: ['launchCover', 'breachExit', 'westMouth', 'eastMouth', 'westOuter', 'eastOuter', 'westRim', 'eastRim', 'westRear', 'eastRear', 'farPass',
      ...(nearBank ? ['bankCorner', 'bankPeek'] : [])],
    breach: { wall: 0, from: points.launchCover, to: points.breachExit },
    mission: {
      number: 0, stage, playerSpawn: { ...points.entry, heading: Math.PI },
      enemies: [
        { kind: 'sentry', relocate: true, spawn: { x: -4.5, z: wide ? -13.3 : -15.4, heading: 0.22 }, shotInterval: 2.9 },
        { kind: 'sentry', relocate: true, spawn: { x: 4.5, z: wide ? -15.4 : -13.3, heading: -0.22 }, shotInterval: 3.15 },
        ...patrols,
      ],
    },
  }
}

function checkEngagement(game: GameState): string[] {
  const { stage } = game
  const points = stage.navigation.points
  const { launchCover, westMouth, eastMouth, westRear, eastRear, westBack, eastBack, farPass } = points
  const issues: string[] = []
  const immediateThreats = game.enemies.filter((enemy) => {
    const { deployment } = enemy
    const range = deployment.kind === 'patrol' ? (deployment.pursuit?.detectionRange ?? 0) : Infinity
    return Math.hypot(enemy.x - game.player.x, enemy.z - game.player.z) <= range && visiblePlayer(game, enemy)
  })
  if (immediateThreats.length) issues.push('出撃地点に開幕の射線が通る')

  const radius = vehicles.heavy.radius
  for (const mouth of [westMouth, eastMouth]) {
    if (!findDrivePath(stage, mouth, launchCover, radius, []).length) issues.push('退路を確保できない')
    if (!findDrivePath(stage, mouth, farPass, radius, []).length) issues.push('壁を残したまま奥へ届かない')
  }
  const blockers = tankBlockers(game, game.player)
  const firingPositions = [westMouth, eastMouth, westRear, eastRear, westBack, eastBack, farPass,
    points.westOuter, points.eastOuter, points.westRim, points.eastRim,
    points.westCenter, points.eastCenter, points.westInside, points.eastInside, points.westPass, points.eastPass]
    .filter((point) => findDrivePath(stage, game.player, point, radius, blockers).length > 0)
  const targets = firingPositions.map((point) => ({
    point: { ...point, y: vehicles.medium.gun.height - 0.18 }, heading: Math.PI, turretHeading: Math.PI,
  }))
  let bankLane = false
  for (const enemy of game.enemies) {
    const armor = vehicles[vehicleId(game, enemy)]
    const blockers = tankBlockers(game, enemy, false)
    const deployment = enemy.deployment
    const posts = [enemy, ...(deployment.kind === 'patrol' ? deployment.stops.map((stop) => points[stop]) : [])]
    const playerCanHit = firingPositions.some((point) => {
      const player = { ...game.player, ...point }
      const target = { x: enemy.x, z: enemy.z, y: armor.gun.height - 0.15 }
      const path = planShot({ ...game, player }, { contact: null, point: target }, 0)
      return path?.legs[0]?.enemyId === enemy.id
    })
    const range = deployment.kind === 'patrol' ? (deployment.pursuit?.fireRange ?? 12) : 27
    const canEnterFight = posts.some((post) => {
      if (post !== enemy && !findDrivePath(stage, enemy, post, armor.radius, blockers).length) return false
      return targets.some((target) => directShotAvailable(game, { ...enemy, ...post }, target, range))
    })
    if (deployment.kind === 'patrol' && deployment.role === 'ricochet' && !bankLane) {
      bankLane = posts.some((post) => targets.some((target) =>
        planBankShot(game, { ...enemy, ...post }, target, deployment.pursuit?.bankRange ?? 0)))
    }
    if (!playerCanHit || !canEnterFight) issues.push(`敵 ${enemy.id} と交戦できる射点がない`)
  }
  if (!bankLane) issues.push('跳弾を通せる鋼板と射点がない')
  return issues
}

function threatsAt(game: GameState, point: Location) {
  const probe = { ...game, player: { ...game.player, ...point } }
  return game.enemies.filter((enemy) => visiblePlayer(probe, enemy))
}

function checkNearBank(game: GameState): string[] {
  const { stage } = game
  const { bankCorner, bankPeek, westRetreat, eastRetreat } = stage.navigation.points
  if (!bankCorner) return []
  const radius = vehicles.heavy.radius
  const blockers = tankBlockers(game, game.player)
  if (!drivePathClear(stage, bankCorner, [bankPeek], radius, blockers)) return ['跳弾の射点から直射の開口へ渡れない']
  const probe = { ...game, player: { ...game.player, ...bankCorner } }
  const peek = { ...game, player: { ...game.player, ...bankPeek } }
  const bankTarget = game.enemies.some((enemy) => {
    const point = { x: enemy.x, z: enemy.z, y: vehicles[vehicleId(game, enemy)].gun.height - 0.18 }
    const aim = { point, contact: null } as const
    if (planShot(probe, aim, 0)?.legs[0]?.enemyId === enemy.id ||
      planShot(peek, aim, 0)?.legs[0]?.enemyId !== enemy.id) return false
    return [-0.25, 0, 0.25].every((offset) => {
      const player = { ...probe.player, z: probe.player.z + offset }
      const shot = planPlayerBankShot({ ...probe, player }, enemy)
      return shot && Math.abs(shot.point.x - Math.sign(bankCorner.x) * approachPlateX) <= approachPlateWidth / 2 + 1e-6 &&
        Math.hypot(shot.point.x - player.x, shot.point.z - player.z) <= 16
    })
  })
  if (!bankTarget) return ['開口手前の鋼板で狙える敵と、回り込んで直射できる位置が一致しない']

  const retreat = (point: Location) => point.x < 0 ? westRetreat : eastRetreat
  if (!findDrivePath(stage, bankCorner, retreat(bankCorner), radius, blockers).length) return ['跳弾の射点から手前へ退けない']
  const crossing = ['bankCorner', 'westApron', 'eastApron', 'westInside', 'eastInside', 'westOuter', 'eastOuter']
    .map((name) => stage.navigation.points[name])
    .filter((point) => findDrivePath(stage, game.player, point, radius, blockers).length &&
      findDrivePath(stage, point, retreat(point), radius, blockers).length)
  const coveredByBank = game.enemies.some((enemy) => {
    const { deployment } = enemy
    if (deployment.kind !== 'patrol' || deployment.role !== 'ricochet') return false
    const armor = vehicles[vehicleId(game, enemy)]
    const allies = tankBlockers(game, enemy, false)
    const names = new Set([...deployment.stops, ...(deployment.pursuit?.tactics?.openings ?? [])])
    return [enemy, ...Array.from(names, (name) => stage.navigation.points[name])].some((post) => {
      const shooter = { ...enemy, ...post }
      if (!post || (post !== enemy && !findDrivePath(stage, enemy, post, armor.radius, allies).length)) return false
      return crossing.some((point) => {
        const target = { point: { ...point, y: vehicles.medium.gun.height - 0.18 }, heading: Math.PI, turretHeading: Math.PI }
        if (directShotAvailable(probe, shooter, target, Infinity)) return false
        const bank = planBankShot(probe, shooter, target, deployment.pursuit?.bankRange ?? 0)
        if (!bank) return false
        const refuge = retreat(point)
        const flight = bankFlightPreview(probe, shooter, bank)
        const points = [flight.start, ...flight.legs.map((leg) => leg.point)]
        return points.slice(1).every((end, index) => {
          const start = points[index]
          const dx = end.x - start.x
          const dz = end.z - start.z
          const lengthSquared = dx * dx + dz * dz
          const along = lengthSquared > 0 ? ((refuge.x - start.x) * dx + (refuge.z - start.z) * dz) / lengthSquared : 0
          const t = Math.max(0, Math.min(1, along))
          return Math.hypot(refuge.x - start.x - t * dx, refuge.z - start.z - t * dz) > radius
        })
      })
    })
  })
  return coveredByBank ? [] : ['遮蔽された交戦区画に敵の跳弾と重戦車の退路を確保できない']
}

function checkDistricts(game: GameState): string[] {
  const { westCenter, eastCenter } = game.stage.navigation.points
  const west = threatsAt(game, westCenter)
  const east = threatsAt(game, eastCenter)
  return west.includes(game.enemies[0]) && !west.includes(game.enemies[1]) &&
    east.includes(game.enemies[1]) && !east.includes(game.enemies[0]) ? []
    : ['中央の仕切りで反対区画の見張りからの射線を切れない']
}

function checkEscape(game: GameState): string[] {
  const { stage } = game
  const { launchCover, breachExit } = stage.navigation.points
  const detour = findDrivePath(stage, launchCover, breachExit, vehicles.heavy.radius, tankBlockers(game, game.player))
  const directDistance = Math.hypot(launchCover.x - breachExit.x, launchCover.z - breachExit.z)
  return detour.length && pathLength(launchCover, detour) > directDistance + 8 ? []
    : ['主遮蔽を開けても退路が十分に短くならない']
}

function checkOverlap(game: GameState): string[] {
  const { westMouth, eastMouth, farPass } = game.stage.navigation.points
  const left = threatsAt(game, westMouth)
  const right = threatsAt(game, eastMouth)
  const back = threatsAt(game, farPass)
  const roles = new Set([...left, ...right, ...back].map(({ deployment }) =>
    deployment.kind === 'patrol' ? deployment.role : deployment.kind))
  return left.length >= 2 && right.length >= 2 && back.length >= 3 && roles.size >= 4 ? []
    : ['開口と奥の射点で異なる機体の射線が重ならない']
}

const briefs: readonly EncounterBrief[] = [
  {
    id: 'generated-first-strike', name: '最初の一台を選ぶ',
    instruction: '横土嚢の左と右で、先に来る敵を見比べる。近い突撃と奥の砲塔のどちらを止めるか',
    patrols: 6, halfWidth: 28, halfDepth: 22.5, shareSightAcrossDepth: true,
    dividers: [screen(0, -7.5, 4, 1.2, 1.8)],
    rosters: [
      { name: '二重突撃', roles: { 2: 'rush', 3: 'rush', 4: 'layer', 5: 'marksman', 6: 'marksman', 7: 'ricochet' } },
      { name: '奥の砲火', roles: { 2: 'marksman', 3: 'ricochet', 4: 'rush', 5: 'layer', 6: 'ricochet', 7: 'marksman' } },
    ],
  },
  {
    id: 'generated-districts', name: '二つの区画を攻略する',
    instruction: '中央の仕切りで反対側の射線を切り、手前と奥の連絡口を確認する',
    patrols: 7, halfWidth: 29, halfDepth: 23.5, check: checkDistricts,
    dividers: [
      screen(0, -3.9, 1.25, 12, 3),
      screen(-20.35, -6.8, 1.1, 4.3, 2.3), screen(20.35, -6.8, 1.1, 4.3, 2.3),
    ],
    rosters: [
      { name: '先に西を崩す', roles: { 2: 'rush', 3: 'marksman', 4: 'layer', 5: 'ricochet', 6: 'marksman', 7: 'rush', 8: 'ricochet' } },
      { name: '東から閉じる', roles: { 2: 'ricochet', 3: 'rush', 4: 'marksman', 5: 'layer', 6: 'layer', 7: 'ricochet', 8: 'rush' } },
    ],
  },
  {
    id: 'generated-escape', name: '退路を作り直す',
    instruction: '出撃側の横土嚢を開けるか、側道の壁を使って外回り。鋼板とマインの点滅を見て決める',
    patrols: 8, halfWidth: 30, halfDepth: 24.5, reflectiveDividers: true, check: checkEscape,
    dividers: [
      screen(-19.6, -1, 1.1, 5.2, 2.45), screen(19.6, -1, 1.1, 4.7, 2.45),
      plate(0, -23.05, 16.5, 0.6),
    ],
    rosters: [
      { name: '退路を跳弾で切る', roles: { 2: 'ricochet', 3: 'rush', 4: 'layer', 5: 'ricochet', 6: 'marksman', 7: 'layer', 8: 'rush', 9: 'ricochet' } },
      { name: '外回りを敷設で塞ぐ', roles: { 2: 'rush', 3: 'marksman', 4: 'layer', 5: 'layer', 6: 'ricochet', 7: 'rush', 8: 'marksman', 9: 'layer' } },
    ],
  },
  {
    id: 'generated-overlap', name: '複数の脅威が重なる',
    instruction: '最初の突撃をしのいだら、側道と奥の反射点を見直して撃破順を組み替える',
    patrols: 8, halfWidth: 31, halfDepth: 25.5, reflectiveDividers: true, shareSightAcrossDepth: true, check: checkOverlap,
    dividers: [
      screen(0, -12.2, 1.2, 6.1, 2.65),
      screen(-20.35, -2.8, 1.05, 4.7, 1.95), screen(20.35, -2.8, 1.05, 4.7, 1.95),
      plate(0, -23.15, 13.4, 0.65),
    ],
    rosters: [
      { name: '突撃の後に交差射線', roles: { 2: 'rush', 3: 'rush', 4: 'marksman', 5: 'ricochet', 6: 'marksman', 7: 'ricochet', 8: 'layer', 9: 'rush' } },
      { name: '高速直射と遅れて敷設', roles: { 2: 'marksman', 3: 'ricochet', 4: 'rush', 5: 'layer', 6: 'ricochet', 7: 'marksman', 8: 'rush', 9: 'layer' } },
    ],
  },
]

export const lateMissionConcepts = briefs.map((brief) => {
  const layouts = [buildLayout(brief, false), buildLayout(brief, true)]
  return encounterConcept({
    id: brief.id, candidates: layouts, fallback: layouts[0],
    check: (game) => [...checkEngagement(game), ...checkNearBank(game), ...(brief.check?.(game) ?? [])],
  }, [standardDeployment, shiftedPosts], brief.rosters)
})
