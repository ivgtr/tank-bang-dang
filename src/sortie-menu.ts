import type { MenuCue } from './audio.ts'
import { campaign } from './campaign.ts'
import type { CampaignEntry } from './campaign.ts'
import type { MissionDefinition } from './config.ts'
import { customEntry, parseSeed, readCustomStage, selectSortie } from './mission-loading.ts'
import { confirmMenu, horizontalStep, moveMenuFocus, verticalStep } from './menu-input.ts'
import type { MenuAction } from './menu-input.ts'
import type { SortieMode, StageDocument } from './stage-data.ts'

export type SortieScreen = 'official' | 'custom'

export interface SortieRequest {
  entry: CampaignEntry
  mode: SortieMode
  document?: StageDocument
  seed?: number
}

interface SortieCondition {
  mode: SortieMode
  seed: string
}

const fixedCondition: SortieCondition = { mode: 'fixed', seed: '' }
const seedError = 'シードは0〜4294967295の十進整数で入力してください。'

export function createSortieMenu(params: URLSearchParams, onChange: () => void, playCue: (cue: MenuCue) => void) {
  const panel = document.querySelector<HTMLElement>('#sortie-settings')!
  const title = panel.querySelector<HTMLElement>('#sortie-title')!
  const stageSwitch = panel.querySelector<HTMLElement>('#sortie-stage-switch')!
  const previous = panel.querySelector<HTMLButtonElement>('#sortie-prev')!
  const next = panel.querySelector<HTMLButtonElement>('#sortie-next')!
  const position = panel.querySelector<HTMLElement>('#sortie-position')!
  const orders = panel.querySelector<HTMLDialogElement>('#sortie-orders')!
  const modePage = orders.querySelector<HTMLElement>('#sortie-mode-page')!
  const ordersTitle = orders.querySelector<HTMLElement>('#sortie-orders-title')!
  const modeOpen = panel.querySelector<HTMLButtonElement>('#sortie-mode-open')!
  const modeList = orders.querySelector<HTMLElement>('#sortie-mode')!
  const seedPage = orders.querySelector<HTMLFormElement>('#sortie-seed-page')!
  const drawTitle = orders.querySelector<HTMLElement>('#sortie-draw-title')!
  const seed = orders.querySelector<HTMLInputElement>('#sortie-seed')!
  const orderError = orders.querySelector<HTMLElement>('#sortie-order-error')!
  const apply = orders.querySelector<HTMLButtonElement>('#sortie-mode-apply')!
  const orderBack = orders.querySelector<HTMLButtonElement>('#sortie-mode-back')!
  const custom = panel.querySelector<HTMLElement>('#sortie-file')!
  const file = panel.querySelector<HTMLInputElement>('#stage-file')!
  const fileMessage = panel.querySelector<HTMLElement>('#sortie-file-message')!
  const decision = panel.querySelector<HTMLElement>('#sortie-decision')!
  const error = panel.querySelector<HTMLElement>('#sortie-error')!
  const name = panel.querySelector<HTMLElement>('#sortie-stage-name')!
  const baseline = panel.querySelector<HTMLElement>('#sortie-map-meta')!
  const figure = panel.querySelector<HTMLElement>('#sortie-figure')!
  const actions = panel.querySelector<HTMLElement>('#sortie-actions')!
  let loaded: StageDocument | undefined
  let current: CampaignEntry | undefined
  let preview: MissionDefinition | undefined
  let fileError = ''
  let readingFile = false
  let pendingFile = 0
  let screen: SortieScreen | undefined

  const requested = params.get('stage')
  const requestedIndex = campaign.findIndex(({ number }) => number === Number(requested))
  const initial: SortieScreen | undefined = requested === 'custom' ? 'custom' : requestedIndex >= 0 ? 'official' : undefined
  let index = Math.max(0, requestedIndex)
  const remembered = { official: fixedCondition, custom: fixedCondition }
  const requestedMode = params.get('mode')
  if (initial) {
    const mode = requestedMode === 'random' || requestedMode === 'open' ? requestedMode : 'fixed'
    remembered[initial] = { mode, seed: params.get('seed') ?? '' }
  }
  let condition = fixedCondition
  let pendingMode: SortieMode | undefined
  let choices: { value: SortieMode; label: string }[] = []

  function status(message: string) {
    error.textContent = message
  }

  function refreshCondition() {
    const { mode, seed: value } = condition
    const selected = choices.find(({ value }) => value === mode)
    modeOpen.textContent = choices.length <= 1 || mode === 'fixed'
      ? '配置を選ぶ'
      : `配置　${selected?.label}`
    const invalid = mode !== 'fixed' && value !== '' && parseSeed(value) === undefined
    status(invalid ? seedError : '')
    baseline.hidden = mode !== 'open' && (mode !== 'random' || current?.draw.stage !== 'random')
  }

  function validateSeed() {
    const invalid = !!seed.value && parseSeed(seed.value) === undefined
    seed.setAttribute('aria-invalid', String(invalid))
    orderError.textContent = invalid ? seedError : ''
    apply.disabled = invalid
    return !invalid
  }

  function chooseCondition(mode: SortieMode, value: string) {
    condition = { mode, seed: value }
    refreshCondition()
    orders.close()
    modeOpen.focus({ preventScroll: true })
    onChange()
    playCue('confirm')
  }

  function showModePage() {
    pendingMode = undefined
    seedPage.hidden = true
    modePage.hidden = false
    orders.setAttribute('aria-labelledby', ordersTitle.id)
  }

  function showSeedPage(mode: SortieMode, label: string) {
    pendingMode = mode
    drawTitle.textContent = label
    seed.value = condition.seed
    validateSeed()
    modePage.hidden = true
    seedPage.hidden = false
    orders.setAttribute('aria-labelledby', drawTitle.id)
    const first = apply.disabled ? seed : apply
    first.focus({ preventScroll: true })
  }

  function openOrders() {
    showModePage()
    modeList.replaceChildren(...choices.map(({ value, label }) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'command'
      button.textContent = label
      if (value === condition.mode) button.setAttribute('aria-current', 'true')
      button.addEventListener('click', () => {
        if (value === 'fixed') chooseCondition(value, condition.seed)
        else {
          showSeedPage(value, label)
          playCue('confirm')
        }
      })
      return button
    }))
    orders.showModal()
    modeList.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true })
    playCue('confirm')
  }

  function backFromOrders() {
    if (pendingMode) {
      const selected = choices.findIndex(({ value }) => value === pendingMode)
      showModePage()
      modeList.querySelectorAll<HTMLButtonElement>('button')[selected]?.focus({ preventScroll: true })
    } else {
      orders.close()
      modeOpen.focus({ preventScroll: true })
    }
    playCue('back')
  }

  function refreshStage() {
    const isCustom = screen === 'custom'
    panel.dataset.sortie = isCustom ? 'custom' : 'official'
    title.textContent = isCustom ? '自作面テスト' : '単面出撃'
    stageSwitch.hidden = isCustom
    custom.hidden = !isCustom
    current = isCustom ? loaded && customEntry(loaded) : campaign[index]
    preview = current && selectSortie(current, 'fixed', current.aiSeed, isCustom ? loaded : undefined).mission

    choices = [{ value: 'fixed', label: '固定配置' }]
    if (current) {
      const labels = { stage: '盤面', roster: '編成', deployment: '配置' } as const
      const axes = (Object.keys(labels) as (keyof typeof labels)[]).filter((key) => current?.draw[key] === 'random')
      if (axes.length && (!isCustom || loaded?.candidates?.length)) {
        choices.push({ value: 'random', label: `${axes.map((key) => labels[key]).join('・')}を抽選` })
        if (current.stages.length > 1 && axes.length < 3) choices.push({ value: 'open', label: '盤面も抽選' })
      }
    }
    modeOpen.hidden = choices.length === 1
    if (!choices.some(({ value }) => value === condition.mode)) condition = { ...condition, mode: 'fixed' }

    previous.setAttribute('aria-disabled', String(index === 0))
    next.setAttribute('aria-disabled', String(index === campaign.length - 1))
    position.textContent = `面 ${String(campaign[index].number).padStart(2, '0')} / ${campaign.length}`
    const parts = preview?.stage.name.split('・') ?? []
    name.replaceChildren(...parts.map((part, partIndex) => {
      const word = document.createElement('span')
      word.textContent = partIndex === parts.length - 1 ? part : `${part}・`
      return word
    }))
    name.hidden = !preview
    decision.textContent = current?.decision ?? ''
    decision.hidden = !current
    fileMessage.textContent = fileError || (readingFile ? '読み込み中…' : '')
    figure.hidden = actions.hidden = !preview
    refreshCondition()
  }

  function setScreen(value: SortieScreen | undefined) {
    if (orders.open) orders.close()
    if (screen) remembered[screen] = condition
    screen = value
    if (!screen) return
    condition = remembered[screen]
    refreshStage()
  }

  function chooseStage(target: number) {
    if (index === target || !campaign[target]) return
    index = target
    condition = { ...condition, mode: 'fixed' }
    refreshStage()
    onChange()
    playCue('focus')
  }

  async function load(read: () => Promise<string>) {
    const reading = ++pendingFile
    loaded = undefined
    fileError = ''
    readingFile = true
    condition = { ...condition, mode: 'fixed' }
    refreshStage()
    onChange()
    try {
      const stage = readCustomStage(await read())
      if (reading === pendingFile) loaded = stage
    } catch (problem) {
      if (reading === pendingFile) fileError = problem instanceof Error ? problem.message : '読み込みに失敗しました。'
    }
    if (reading !== pendingFile) return
    readingFile = false
    if (screen === 'custom') {
      refreshStage()
      onChange()
      if (loaded) playCue('confirm')
    }
  }

  previous.addEventListener('click', () => chooseStage(index - 1))
  next.addEventListener('click', () => chooseStage(index + 1))
  modeOpen.addEventListener('click', openOrders)
  orderBack.addEventListener('click', backFromOrders)
  orders.addEventListener('cancel', (event) => {
    event.preventDefault()
    backFromOrders()
  })
  seed.addEventListener('input', validateSeed)
  seedPage.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!pendingMode || !validateSeed()) return
    chooseCondition(pendingMode, seed.value)
  })
  panel.querySelector('#stage-file-open')!.addEventListener('click', () => {
    if (navigator.userActivation?.isActive === false) {
      fileMessage.textContent = 'JSONを開くには、クリックするかキーボードで決定してください。'
      return
    }
    file.click()
  })
  file.addEventListener('change', () => {
    const selected = file.files?.[0]
    if (selected) void load(() => selected.text())
    file.value = ''
  })
  panel.querySelector('#stage-example')!.addEventListener('click', () => void load(async () => {
    const response = await fetch('./stages/workshop.json')
    if (!response.ok) throw new Error('見本を読み込めませんでした。')
    return response.text()
  }))
  function navigate(action: MenuAction) {
    if (orders.open) {
      if (action === 'back') {
        backFromOrders()
        return true
      }
      if (action === 'confirm') {
        confirmMenu(orders, pendingMode ? apply : modeList.querySelector('button') ?? orderBack)
        return true
      }
      const step = verticalStep(action) || horizontalStep(action)
      if (!step) return false
      const controls = pendingMode ? [seed, apply, orderBack] : [...modeList.querySelectorAll('button'), orderBack]
      if (moveMenuFocus(controls, step)) playCue('focus')
      return true
    }

    if (action === 'confirm') {
      const primary = preview ? actions.querySelector<HTMLElement>('.sortie-launch') : custom.querySelector<HTMLElement>('#stage-file-open')
      confirmMenu(panel, primary ?? undefined)
      return true
    }
    const across = horizontalStep(action)
    if (screen === 'official' && (across || action === 'first' || action === 'last')) {
      chooseStage(action === 'first' ? 0 : action === 'last' ? campaign.length - 1 : index + across)
      return true
    }
    const step = verticalStep(action) || (screen === 'custom' ? across : 0)
    if (!step) return false
    const fileActions = custom.querySelectorAll<HTMLElement>('button, a[href]')
    const sortieActions = actions.querySelectorAll<HTMLElement>('button')
    const viewControls = panel.querySelectorAll<HTMLElement>('#sortie-focus, #sortie-back')
    if (moveMenuFocus([...fileActions, ...sortieActions, modeOpen, ...viewControls], step)) playCue('focus')
    return true
  }

  setScreen(initial)

  return {
    get screen() { return screen },
    get editing() { return orders.open ? pendingMode ? 'seed' : 'conditions' : undefined },
    get valid() { return !!current && !error.textContent },
    setScreen,
    navigate,
    show(visible: boolean, focus: boolean) {
      panel.hidden = !visible
      if (visible && focus) title.focus({ preventScroll: true })
    },
    request(): SortieRequest | undefined {
      if (!screen || !current || error.textContent) return
      return { entry: current, mode: condition.mode, document: screen === 'custom' ? loaded : undefined, seed: parseSeed(condition.seed) }
    },
    preview() {
      return screen ? preview : undefined
    },
    status,
  }
}
