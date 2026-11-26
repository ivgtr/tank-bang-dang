import { reviewArena } from './arena-review.ts'
import { campaign, fixedPolicy, openDraw } from './campaign.ts'
import type { CampaignEntry, DrawPolicy } from './campaign.ts'
import type { MissionDefinition } from './config.ts'
import { campaignConcept } from './stage-concepts.ts'
import { checkCandidate, generateStage } from './stage-generator.ts'
import type { StageCandidate, StageConcept } from './stage-generator.ts'
import { parseStageDocument, stageCandidate, StageDataError } from './stage-data.ts'
import type { EncounterRef, SortieMode, StageDocument, StageSelection } from './stage-data.ts'
import circuitAndPartitions from './stages/circuit-and-partitions.json' with { type: 'json' }
import official from './stages/official.json' with { type: 'json' }

import authoredArenas from './stages/authored-arenas.json' with { type: 'json' }

const files = new Map([...official, ...circuitAndPartitions, ...authoredArenas].map((file) => [file.id, file]))
const documents = new Map<string, StageDocument>()

export function parseSeed(text: string): number | undefined {
  if (!text || /[^0-9]/.test(text)) return undefined
  const value = Number(text)
  return value <= 0xffffffff ? value : undefined
}

export function officialStage(id: string): StageDocument {
  const existing = documents.get(id)
  if (existing) return existing
  const file = files.get(id)
  if (!file) throw new StageDataError(id, '未登録のステージです')
  const document = parseStageDocument(file)
  documents.set(id, document)
  return document
}

export function readCustomStage(text: string): StageDocument {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new StageDataError('JSON', error instanceof Error ? error.message : '読み込めません')
  }
  const document = parseStageDocument(value)
  // Refuse a malformed fixed encounter before making the preview or starting the battle.
  selectSortie(customEntry(document), 'fixed', 0, document)
  return document
}

export function customEntry(document: StageDocument): CampaignEntry {
  return {
    number: 0, decision: document.instruction, aiSeed: 0,
    stages: [document.id], fixed: { stage: document.id, ...document.fixed },
    draw: { ...openDraw, stage: 'fixed' },
  }
}

function settingsKey(value: unknown) {
  return JSON.stringify(value, (_, part: unknown) => part && typeof part === 'object' && !Array.isArray(part)
    ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : part)
}

function eligibleEntries(entry: CampaignEntry, policy: DrawPolicy, get: (id: string) => StageDocument) {
  const fixed = entry.fixed
  const canonical = get(fixed.stage)
  const roster = settingsKey(canonical.rosters.find(({ id }) => id === fixed.roster)?.enemies)
  const deployment = settingsKey(canonical.deployments.find(({ id }) => id === fixed.deployment)?.enemies)
  return (policy.stage === 'fixed' ? [fixed.stage] : entry.stages).flatMap((stage) => {
    const document = get(stage)
    return (document.candidates ?? [document.fixed]).filter((candidate) => {
      if (policy.roster === 'fixed' && (candidate.roster !== fixed.roster ||
        settingsKey(document.rosters.find(({ id }) => id === candidate.roster)?.enemies) !== roster)) return false
      if (policy.deployment === 'fixed' && (candidate.deployment !== fixed.deployment ||
        settingsKey(document.deployments.find(({ id }) => id === candidate.deployment)?.enemies) !== deployment)) return false
      return true
    }).map((candidate) => ({ ...candidate, stage }))
  })
}

function key(ref: EncounterRef) {
  return JSON.stringify([ref.stage, ref.roster, ref.deployment])
}

function assemble(entry: CampaignEntry, mode: SortieMode, seed: number, localDocument?: StageDocument, progression = false) {
  const policy = progression ? entry.campaignDraw ?? fixedPolicy
    : mode === 'open' ? openDraw : mode === 'random' ? entry.draw : fixedPolicy
  const get = localDocument ? (id: string) => {
    if (id !== localDocument.id) throw new StageDataError(id, '編集中のデータにありません')
    return localDocument
  } : officialStage
  const checker = entry.conceptId ? campaignConcept(entry.conceptId) : undefined
  if (entry.conceptId && !checker) throw new StageDataError(entry.conceptId, '盤面固有の検査が見つかりません')
  function makeCandidate(ref: EncounterRef): StageCandidate {
    const document = get(ref.stage)
    return { ...stageCandidate(document, ref), terrainAccess: document.validation?.tacticalReview }
  }
  const fallback = makeCandidate(entry.fixed)
  const fixed = Object.values(policy).every((choice) => choice === 'fixed')
  const eligible = fixed ? [] : eligibleEntries(entry, policy, get)
  const byKey = new Map(eligible.map((ref) => [key(ref), ref]))
  byKey.set(key(entry.fixed), entry.fixed)
  const pairs = [...byKey.values()].map((ref) => ({
    ref, candidate: ref === entry.fixed ? fallback : makeCandidate(ref),
  }))
  const stages = new Map(pairs.map(({ ref, candidate }) => [candidate.mission.stage, ref.stage]))
  const concept: StageConcept = {
    id: entry.conceptId ?? entry.fixed.stage,
    candidates: pairs.map(({ candidate }) => candidate),
    fallback,
    check: (game) => {
      const id = stages.get(game.stage)
      const validation = id ? get(id).validation : undefined
      return validation?.tacticalReview ? reviewArena(game, validation) : checker?.check(game) ?? []
    },
  }
  const aiSeed = entry.aiSeed
  let selected = entry.fixed
  let candidate = fallback
  let rejected: ReturnType<typeof generateStage>['rejected'] = []
  let usedFallback = false
  if (fixed) {
    const issues = checkCandidate(concept, fallback, aiSeed)
    if (issues.length) throw new StageDataError(fallback.name, issues.join('、'))
  } else {
    const generated = generateStage(concept, seed, aiSeed)
    candidate = generated.candidate
    rejected = generated.rejected
    usedFallback = generated.usedFallback
    selected = pairs.find((pair) => pair.candidate === candidate)?.ref ?? entry.fixed
  }
  const selection: StageSelection = { ...selected, version: get(selected.stage).version, mode: fixed ? 'fixed' : mode }
  const mission: MissionDefinition = {
    ...candidate.mission,
    number: progression ? entry.number : 0,
    aiSeed,
    label: progression ? undefined : entry.number ? `単面 ${entry.number}・${fixed ? '固定' : 'ランダム'}` : '自作面',
    selection,
  }
  return {
    mission, seed: seed >>> 0, selection,
    canRedraw: !fixed && pairs.some((pair) => pair.candidate !== candidate && !checkCandidate(concept, pair.candidate, aiSeed).length),
    diagnostics: { selected: candidate.variants, rejected, usedFallback },
  }
}

export function selectSortie(entry: CampaignEntry, mode: SortieMode, seed: number, document?: StageDocument) {
  return assemble(entry, mode, seed, document)
}

export function campaignSortie(entry: CampaignEntry, seed: number, completed?: readonly CampaignEntry[]) {
  let available = entry
  if (entry.campaignDraw?.stage === 'random' && entry.unlockedOnly) {
    const earlier = completed ?? campaign.slice(0, Math.max(0, campaign.findIndex(({ number }) => entry.number === number)))
    const unlocked = new Set(earlier.flatMap((cleared) => cleared.unlocks ?? [cleared.fixed.stage]))
    const stages = entry.stages.filter((stage) => unlocked.has(stage))
    if (!stages.includes(entry.fixed.stage)) {
      throw new StageDataError(`campaign.${entry.number}.fixed.stage`, '予備配置の盤面が解放されていません')
    }
    available = { ...entry, stages }
  }
  return assemble(available, entry.campaignDraw ? 'random' : 'fixed', seed, undefined, true)
}

export function redrawSortie(entry: CampaignEntry, mode: SortieMode, previous: StageSelection, seed: number, document?: StageDocument) {
  const initial = selectSortie(entry, mode, seed, document)
  if (!initial.canRedraw || key(initial.selection) !== key(previous)) return initial
  // The displayed seed reproduces the outcome without a hidden exclusion list.
  for (let offset = 1; offset < 32; offset++) {
    const result = selectSortie(entry, mode, (seed + offset) >>> 0, document)
    if (key(result.selection) !== key(previous)) return result
  }
  return initial
}

export function getCampaignEntry(number: number) {
  return campaign.find((entry) => entry.number === number)
}
