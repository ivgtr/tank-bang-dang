import { stepShells } from './projectiles.ts'
import type { ShellPassListener } from './projectiles.ts'
import { createManeuver } from './enemy-roles.ts'
import type { EnemyManeuver } from './enemy-roles.ts'
import { stepMines } from './mines.ts'
import type { Mine } from './mines.ts'
import type { StageDefinition } from './config.ts'
import { config } from './config.ts'
import { campaign } from './campaign.ts'
import type { CampaignEntry } from './campaign.ts'
import type { EnemyKind, MissionDefinition } from './config.ts'
import { moveTank } from './course.ts'
import { createEquipment, stepEquipment } from './equipment.ts'
import type { EquipmentState } from './equipment.ts'
import { collectTacticalOrders, turnPatrolTowardHit, updateEnemy } from './enemy-ai.ts'
import type { EnemyActions } from './enemy-ai.ts'
import type { DirectTrack } from './enemy-fire.ts'
import { createPatrol } from './enemy-patrol.ts'
import type { PatrolState } from './enemy-patrol.ts'
import { aimGun, bankFlightPreview, clearWarning, fireWeapon, tickReload, visiblePlayer } from './weapons.ts'
import type { Hit, Shell, ShotPath } from './weapons.ts'
import { defaultLoadout, vehicles } from './vehicles.ts'
import type { Loadout, LoadoutSelection } from './vehicles.ts'

export { aimTurret, fire, planShot, traceAim } from './weapons.ts'
export { useAuxiliary } from './equipment.ts'
export type { Aim, Hit, ShotPath } from './weapons.ts'

export interface Point {
  x: number
  z: number
}

export interface Point3 extends Point {
  y: number
}

interface Controls {
  throttle: number
  turn: number
}

export type EnemyId = number
export type TankId = 'player' | EnemyId

export interface TankState extends Point {
  hp: number
  heading: number
  turretHeading: number
  gunPitch: number
  reloadLeft: number
}

export interface EnemyState extends TankState {
  readonly id: EnemyId
  kind: EnemyKind
  deployment: MissionDefinition['enemies'][number]
  patrol: PatrolState | null
  maneuver: EnemyManeuver
  scanPhase: number
  scanHoldUntil: number
  returnPoint: Point | null
  warningLeft: number
  warningImminent: boolean
  warningPoint: Point3 | null
  warningPath: ShotPath | null
  directTrack: DirectTrack | null
}

export interface GameState {
  loadout: Loadout
  equipment: EquipmentState
  mission: MissionDefinition
  stage: StageDefinition
  enemyMines: Mine[]
  seed: number
  elapsed: number
  formation?: string
  player: TankState
  enemies: EnemyState[]
  shells: Shell[]
  outcome: 'playing' | 'won' | 'lost'
  nextShellId: number
}

export const simulationStep = 1 / 120

function spawnTank(spawn: Point & { heading: number }, hp: number): TankState {
  return { ...spawn, hp, turretHeading: spawn.heading, gunPitch: 0, reloadLeft: 0 }
}

function chooseFormation(seed: number, formations: MissionDefinition['formations']) {
  if (!formations) return
  // Mix the seed without advancing the patrol's random state.
  let roll = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b)
  roll = Math.imul(roll ^ (roll >>> 16), 0x45d9f3b)
  return formations[((roll ^ (roll >>> 16)) >>> 0) % formations.length]
}

export function createGame(selection: LoadoutSelection = defaultLoadout, mission: MissionDefinition = config.missions[0], seed = 0): GameState {
  seed >>>= 0
  const loadout = { ...defaultLoadout, ...selection }
  const formation = chooseFormation(seed, mission.formations)
  return {
    loadout,
    equipment: createEquipment(loadout),
    mission,
    stage: mission.stage,
    enemyMines: [],
    seed,
    elapsed: 0,
    formation: formation?.name,
    player: spawnTank(mission.playerSpawn, mission.playerMaxHp ?? config.player.maxHp),
    enemies: mission.enemies.map((base, id) => {
      const spawn = formation?.spawns[id]
      const deployment = spawn ? { ...base, spawn } : base
      return {
        ...spawnTank(deployment.spawn, mission.enemyMaxHp ?? config.enemy.maxHp), id, kind: deployment.kind, deployment,
        maneuver: createManeuver(),
        patrol: deployment.kind === 'patrol' ? createPatrol(mission.stage, deployment, mission.aiSeed ?? seed) : null,
        scanPhase: 0, scanHoldUntil: 0, returnPoint: null,
        warningLeft: 0, warningImminent: false, warningPoint: null, warningPath: null, directTrack: null,
      }
    }),
    shells: [],
    outcome: 'playing',
    nextShellId: 0,
  }
}

export function retry(game: GameState): void {
  Object.assign(game, createGame(game.loadout, game.mission, game.seed))
}

export function followingMission(missionNumber: number): CampaignEntry | undefined {
  const index = campaign.findIndex((mission) => mission.number === missionNumber)
  if (index < 0) return undefined
  return campaign[index + 1]
}

export function nextMission(game: GameState): CampaignEntry | undefined {
  if (game.outcome === 'won') return followingMission(game.mission.number)
}

const enemyActions: EnemyActions = {
  move: moveTank,
  aim: aimGun,
  shoot: fireWeapon,
  visibleTarget: visiblePlayer,
}

interface CombatAudio {
  enemyShot?: (origin: Point3) => void
  shellPass?: ShellPassListener
  warnBeforeShot?: EnemyActions['warnBeforeShot']
}

export function advance(game: GameState, controls: Controls, dt: number, onWarning?: EnemyActions['warn'],
  beforeLastStep?: (game: GameState) => void, audio?: CombatAudio): Hit[] {
  const hits: Hit[] = []
  if (dt <= 0 || game.outcome !== 'playing') return hits
  const steps = Math.max(1, Math.ceil(dt / simulationStep - 1e-9))
  const step = dt / steps
  const onEnemyShot = audio?.enemyShot
  const warnBeforeShot = audio?.warnBeforeShot
  const actions = onWarning || onEnemyShot || warnBeforeShot
    ? { ...enemyActions, warn: onWarning, warnBeforeShot }
    : enemyActions
  if (onEnemyShot) {
    actions.shoot = (...args) => {
      if (!fireWeapon(...args)) return false
      const shell = args[0].shells.at(-1)
      if (shell) onEnemyShot(shell.start)
      return true
    }
  }
  for (let index = 0; index < steps && game.outcome === 'playing'; index++) {
    if (index === steps - 1) beforeLastStep?.(game)
    const { player } = game
    const vehicle = vehicles[game.loadout.vehicle]
    const speed = controls.throttle < 0 ? vehicle.reverseSpeed : vehicle.speed
    player.heading += controls.turn * vehicle.turnSpeed * step
    const distance = controls.throttle * speed * step
    if (distance !== 0) moveTank(game, player, Math.sin(player.heading) * distance, Math.cos(player.heading) * distance)
    stepEquipment(game, step, distance !== 0 || controls.turn !== 0)
    tickReload(player, step)
    game.elapsed += step
    for (const enemy of game.enemies) if (enemy.hp > 0) turnPatrolTowardHit(enemy, step)
    const orders = collectTacticalOrders(game, actions)
    for (const enemy of game.enemies) if (enemy.hp > 0) updateEnemy(game, enemy, step, actions, orders?.get(enemy.id))

    const before = game.stage
    stepMines(game, step, hits)

    game.shells = stepShells(game, step, hits, game.shells, audio?.shellPass)
    if (before !== game.stage) {
      for (const enemy of game.enemies) {
        if (enemy.warningPath && enemy.warningPoint) {
          enemy.warningPath = bankFlightPreview(game, enemy, { point: enemy.warningPoint, path: enemy.warningPath })
        }
      }
    }
    if (game.outcome !== 'playing') {
      game.shells = []
      for (const enemy of game.enemies) clearWarning(enemy)
    }
  }
  return hits
}
