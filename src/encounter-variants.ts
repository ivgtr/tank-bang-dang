import type { MissionDefinition, PatrolRole } from './config.ts'
import { assignRole } from './encounters.ts'
import type { StageCandidate, StageConcept } from './stage-generator.ts'

export interface Roster {
  name: string
  roles: Readonly<Partial<Record<number, PatrolRole>>>
}

export interface Deployment {
  name: string
  arrange(mission: MissionDefinition): MissionDefinition['enemies']
}

export const standardDeployment: Deployment = {
  name: '標準配置',
  arrange: (mission) => mission.enemies,
}

export function applyEncounter(layout: StageCandidate, deployment: Deployment, roster: Roster): StageCandidate {
  const enemies = deployment.arrange(layout.mission).map((enemy, index) => {
    const role = roster.roles[index]
    return enemy.kind === 'patrol' && role ? assignRole(enemy, role) : enemy
  })
  return {
    ...layout,
    name: [layout.name, deployment.name, roster.name].join(' / '),
    variants: { layout: layout.name, deployment: deployment.name, roster: roster.name },
    mission: { ...layout.mission, enemies },
  }
}

export function encounterConcept(concept: StageConcept, deployments: readonly Deployment[], rosters: readonly Roster[]): StageConcept {
  return {
    ...concept,
    candidates: concept.candidates.flatMap((layout) =>
      deployments.flatMap((deployment) => rosters.map((roster) => applyEncounter(layout, deployment, roster)))),
    fallback: applyEncounter(concept.fallback, deployments[0], rosters[0]),
  }
}

export const advancedDeployment: Deployment = {
  name: '側道から前進',
  arrange: ({ stage, enemies }) => enemies.map((enemy, index) => {
    if (enemy.kind !== 'patrol' || index < 3) return enemy
    const first = stage.navigation.points[enemy.stops[enemy.startStop]]
    const amount = index % 2 === 0 ? 0.55 : 0.35
    const { x, z } = enemy.spawn
    return { ...enemy, spawn: { ...enemy.spawn, x: x + (first.x - x) * amount, z: z + (first.z - z) * amount } }
  }),
}
