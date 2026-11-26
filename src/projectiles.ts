import { config } from './config.ts'
import type { GameState } from './game.ts'
import { sphereEntry } from './sphere-contact.ts'
import { resolveShellContact, traceShell } from './weapons.ts'
import type { Aim, Hit, Shell } from './weapons.ts'

type Event =
  | { kind: 'impact'; at: number; shell: Shell; hit: Aim }
  | { kind: 'expiry'; at: number; shell: Shell }
  | { kind: 'clash'; at: number; shell: Shell; other: Shell }

const tolerance = 1e-9
const priority = { impact: 0, expiry: 1, clash: 2 }

function firstEvent(game: GameState, live: readonly Shell[], dt: number): Event | undefined {
  let earliest: Event | undefined
  const consider = (candidate: Event) => {
    if (!earliest || candidate.at < earliest.at - tolerance || (
      Math.abs(candidate.at - earliest.at) <= tolerance &&
      (priority[candidate.kind] < priority[earliest.kind] ||
        (candidate.kind === earliest.kind && candidate.shell.id < earliest.shell.id))
    )) earliest = candidate
  }
  for (const shell of live) {
    const life = Math.max(0, config.shell.lifetime - shell.age)
    const hit = traceShell(game, shell, Math.min(life, dt + tolerance))
    if (hit.contact) {
      const at = Math.hypot(hit.point.x - shell.x, hit.point.y - shell.y, hit.point.z - shell.z) / shell.speed
      consider({ kind: 'impact', at: Math.min(dt, at), shell, hit })
    } else if (life <= dt + tolerance) {
      consider({ kind: 'expiry', at: Math.min(dt, life), shell })
    }
  }

  if (game.mission.projectileRules !== 'legacy') {
    const opposing = live.filter((shell) => shell.owner !== 'player')
    for (const shell of live) {
      if (shell.owner !== 'player') continue
      for (const other of opposing) {
        const bound = earliest?.at ?? dt
        const radius = config.shell.radius * 2
        const offset = { x: shell.x - other.x, y: shell.y - other.y, z: shell.z - other.z }
        if (Math.max(Math.abs(offset.x), Math.abs(offset.y), Math.abs(offset.z)) > (shell.speed + other.speed) * bound + radius) continue
        const velocity = {
          x: shell.direction.x * shell.speed - other.direction.x * other.speed,
          y: shell.direction.y * shell.speed - other.direction.y * other.speed,
          z: shell.direction.z * shell.speed - other.direction.z * other.speed,
        }
        const at = sphereEntry(offset, velocity, radius)
        if (at !== null && at <= bound) consider({ kind: 'clash', at, shell, other })
      }
    }
  }
  return earliest
}

export function stepShells(game: GameState, dt: number, hits: Hit[], shells = game.shells): Shell[] {
  let live = [...shells].sort((a, b) => a.id - b.id)
  let remaining = dt
  while (live.length && game.outcome === 'playing') {
    const event = firstEvent(game, live, remaining)
    const traveled = event?.at ?? remaining
    for (const shell of live) {
      shell.age += traveled
      const distance = shell.speed * traveled
      shell.x += shell.direction.x * distance
      shell.y += shell.direction.y * distance
      shell.z += shell.direction.z * distance
    }
    if (!event) break
    remaining = Math.max(0, remaining - traveled)
    const { shell } = event
    if (event.kind === 'impact') {
      if (!resolveShellContact(game, shell, event.hit, hits)) live = live.filter((round) => round !== shell)
    } else if (event.kind === 'clash') {
      const { other } = event
      hits.push({
        x: (shell.x + other.x) / 2, y: (shell.y + other.y) / 2, z: (shell.z + other.z) / 2,
        contact: 'interception', owner: shell.owner, destroyed: false,
        shellId: shell.id, legIndex: shell.bends.length,
        intercepted: { shellId: other.id, legIndex: other.bends.length, owner: other.owner },
      })
      live = live.filter((round) => round !== shell && round !== other)
    } else {
      live = live.filter((round) => round !== shell)
    }
  }
  return live
}
