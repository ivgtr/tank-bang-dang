import data from './stages/campaign.json' with { type: 'json' }
import type { EncounterRef } from './stage-data.ts'

export interface DrawPolicy {
  stage: 'fixed' | 'random'
  roster: 'fixed' | 'random'
  deployment: 'fixed' | 'random'
}

export interface CampaignEntry {
  number: number
  decision: string
  aiSeed: number
  conceptId?: string
  fixed: EncounterRef
  stages: readonly string[]
  draw: DrawPolicy
  campaignDraw?: DrawPolicy
  unlockedOnly?: boolean
  unlocks?: readonly string[]
}

export const campaign: readonly CampaignEntry[] = data as CampaignEntry[]
export const fixedPolicy = { stage: 'fixed', roster: 'fixed', deployment: 'fixed' } as const satisfies DrawPolicy
export const openDraw = { stage: 'random', roster: 'random', deployment: 'random' } as const satisfies DrawPolicy
