/// <reference types="vite/client" />
import { projectileDrillSeed, projectilePractice } from './projectile-drills.ts'
import { expansionPractice } from './encounters.ts'
import { createSoundEffects } from './audio.ts'
import { bankWindowMission, bankWindowSeed } from './bank-window.ts'
import { createChaseCamera } from './camera.ts'
import { createThreatIndicators } from './threat-indicators.ts'
import { config } from './config.ts'
import { campaign } from './campaign.ts'
import type { CampaignEntry } from './campaign.ts'
import type { MissionDefinition } from './config.ts'
import { reflectsShells } from './course.ts'
import { advance, aimTurret, createGame, fire, followingMission, nextMission, planShot, retry, simulationStep, useAuxiliary } from './game.ts'
import type { GarageStation } from './garage-camera.ts'
import { createScene } from './scene.ts'
import { campaignConcept, compareBankExit, generatedConcepts, pursuitComparison, resolveMission } from './stage-concepts.ts'
import { campaignSortie, parseSeed, redrawSortie, selectSortie } from './mission-loading.ts'
import { createSortieMenu } from './sortie-menu.ts'
import type { SortieRequest, SortieScreen } from './sortie-menu.ts'
import { confirmMenu, createMenuCursor, createMenuPad, horizontalStep, keyboardMenuAction, menuItem, moveMenuFocus, verticalStep } from './menu-input.ts'
import type { MenuAction } from './menu-input.ts'
import { auxiliaries, defaultLoadout, hullParts, paintFamilies, playerPaints, vehicles } from './vehicles.ts'
import type { Loadout, PaintDefinition, PaintFamilyId, PlayerPaintId, VehicleId } from './vehicles.ts'
import { skinAssetUrl } from './tank-skins.ts'
import './style.css'

type InputMode = 'paused' | 'requesting' | 'locked' | 'free'

function start() {
  const arena = document.querySelector<HTMLElement>('.arena')!
  const transition = document.querySelector<HTMLElement>('#scene-transition')!
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const garage = document.querySelector<HTMLElement>('#garage')!
  const titleMenu = document.querySelector<HTMLElement>('#title-menu')!
  const titleTitle = document.querySelector<HTMLElement>('#title-title')!
  const standardDeploy = document.querySelector<HTMLButtonElement>('#standard-deploy')!
  const garageOpen = document.querySelector<HTMLButtonElement>('#garage-open')!
  const garageTitle = document.querySelector<HTMLElement>('#garage-title')!
  const sortieOpen = document.querySelector<HTMLButtonElement>('#sortie-open')!
  const customOpen = document.querySelector<HTMLButtonElement>('#custom-open')!
  const sortieDeploy = document.querySelector<HTMLButtonElement>('#sortie-deploy')!
  const sortieGarage = document.querySelector<HTMLButtonElement>('#sortie-garage')!
  const sortieMap = document.querySelector<HTMLElement>('#sortie-map')!
  const sortieFocus = document.querySelector<HTMLButtonElement>('#sortie-focus')!
  const titleCommands = [standardDeploy, garageOpen, sortieOpen, customOpen]
  const battle = document.querySelector<HTMLElement>('#battle')!
  const viewport = document.querySelector<HTMLElement>('#viewport')!
  const preview = document.querySelector<HTMLElement>('#vehicle-preview')!
  const loadoutForm = document.querySelector<HTMLFormElement>('#loadout')!
  const equipmentEffect = document.querySelector<HTMLElement>('#equipment-effect')!
  const deployButton = document.querySelector<HTMLButtonElement>('#deploy')!
  const pauseMission = document.querySelector<HTMLElement>('#pause-mission')!
  const pauseInstruction = document.querySelector<HTMLElement>('#pause-instruction')!
  const pauseProgress = document.querySelector<HTMLElement>('#pause-progress')!
  const missionSeed = document.querySelector<HTMLElement>('#mission-seed')!
  const result = document.querySelector<HTMLElement>('#match-result')!
  const resultTitle = document.querySelector<HTMLElement>('#result-title')!
  const resultCaption = document.querySelector<HTMLElement>('#result-caption')!
  const nextButton = document.querySelector<HTMLButtonElement>('#next-mission')!
  const replayButton = document.querySelector<HTMLButtonElement>('#play-again')!
  const reticle = document.querySelector<HTMLElement>('#reticle')!
  const captureNote = document.querySelector<HTMLElement>('#capture-note')!
  const resume = document.querySelector<HTMLElement>('#resume')!
  const resumeButton = document.querySelector<HTMLButtonElement>('#resume-button')!
  const sortieSettings = document.querySelector<HTMLElement>('#sortie-settings')!
  const orders = document.querySelector<HTMLElement>('#sortie-orders')!
  const menuRoots = { title: titleMenu, garage: loadoutForm, sortie: sortieSettings, conditions: orders, seed: orders, pause: resume, result }
  const menuCursor = createMenuCursor(arena, () => {
    const scope = menuScope()
    return scope ? menuRoots[scope] : undefined
  }, standardDeploy)
  const pad = createMenuPad()
  let canReadPad = typeof navigator.getGamepads === 'function'

  const controls = document.querySelector<HTMLTemplateElement>('#controls-template')!
  for (const host of document.querySelectorAll('[data-controls]')) host.append(controls.content.cloneNode(true))

  const params = new URLSearchParams(window.location.search)
  const chase = createChaseCamera()
  const threats = createThreatIndicators(document.querySelector<HTMLElement>('#threat-indicators')!, chase.camera)
  const sound = createSoundEffects(params.get('audio') === 'classic')
  const playWarning = sound.warning
  let view: ReturnType<typeof createScene>
  try {
    view = createScene(viewport, preview, chase.camera, sortieMap)
  } catch (error) {
    console.error(error)
    document.querySelector<HTMLElement>('#unavailable')!.hidden = false
    deployButton.disabled = standardDeploy.disabled = garageOpen.disabled = true
    return
  }

  const practice = params.get('practice')
  const practiceNumber = /^mission-(\d+)$/.exec(practice ?? '')?.[1]
  const practiceEntry = config.generatedMissions.find(({ number }) => number === Number(practiceNumber))
  const concept = practice === 'formation-comparison'
    ? pursuitComparison(params.get('lineup'), params.get('positions'))
    : practiceEntry?.number === 4 ? compareBankExit(params.get('layout'))
    : practiceEntry ? campaignConcept(practiceEntry.conceptId) : generatedConcepts.find(({ id }) => id === practice)
  const encounter = expansionPractice(practice, params.get('role'))
  const projectileDrill = projectilePractice(practice)
  const physics = params.get('physics')
  const projectileRules: MissionDefinition['projectileRules'] = physics === 'legacy' || physics === 'interception' ? physics : undefined
  const hp = params.get('hp')
  const enemyMaxHp = params.get('enemyHp') === '1' ? 1 : undefined
  const bankWindow = practice === 'bank-window' ? {
    ...bankWindowMission(params.get('bank') !== 'off', hp === '1' ? 1 : hp === '2' ? 2 : 4),
    enemyMaxHp, projectileRules,
  } : undefined
  const ballisticsPractice = projectileDrill ? {
    ...projectileDrill, playerMaxHp: hp === '1' ? 1 : hp === '2' ? 2 : undefined,
    enemyMaxHp, projectileRules,
  } : undefined
  const requestedSeed = concept || bankWindow || ballisticsPractice || encounter || practice === 'formation'
    ? parseSeed(params.get('seed') ?? '') : undefined
  const defaultPracticeSeed = ballisticsPractice ? projectileDrillSeed
    : bankWindow || practice === 'formation-comparison' ? bankWindowSeed : undefined
  const fixedSeed = requestedSeed ?? defaultPracticeSeed
  const legacyPractice = ballisticsPractice ?? encounter ?? bankWindow ?? concept?.fallback.mission
    ?? config.practiceMissions.find(({ id }) => id === practice)?.mission
  const firstEntry = campaign[0]
  const firstMission = legacyPractice ?? campaignSortie(firstEntry, firstEntry.aiSeed).mission
  let game = createGame(defaultLoadout, firstMission)
  let liveSortie: SortieRequest | undefined
  let canRedraw = false
  const drawButtons = document.querySelectorAll<HTMLButtonElement>('.draw-again')
  const sortieMenu = createSortieMenu(params, syncSortieMenu, sound.ui)
  const draft = { ...defaultLoadout }
  let station: GarageStation = 'hull'
  const keys = new Set<string>()
  const drivingKeys = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD'])
  let inputMode: InputMode = 'paused'
  let pointer: { x: number; y: number } | null = null
  let edgeTurn = 0
  let captureAttempt = 0
  let captureIsResume = false
  let resultDelay = 0
  let timeRemainder = 0
  let fallbackNoticeUntil = 0

  function showPreview(loadout: Loadout, mode: 'title' | 'garage') {
    view.showPreview(loadout, sortieMenu.preview() ?? game.mission, mode === 'title' ? 'title' : station)
    if (mode === 'garage') {
      const effects = {
        hull: hullParts[loadout.hullPart].detail,
        auxiliary: auxiliaries[loadout.auxiliary].detail,
        vehicle: vehicles[loadout.vehicle].handling,
        paint: '',
      }
      equipmentEffect.textContent = effects[station]
      equipmentEffect.hidden = !effects[station]
    }
  }

  const stations = Array.from(loadoutForm.querySelectorAll<HTMLButtonElement>('[data-station]'))
  const equipmentOptions = loadoutForm.querySelectorAll<HTMLFieldSetElement>('[data-options]')
  for (const button of stations) {
    button.addEventListener('click', () => {
      const selected = button.dataset.station as GarageStation
      if (station === selected) return
      station = selected
      for (const item of stations) item.setAttribute('aria-pressed', String(item === button))
      for (const group of equipmentOptions) group.hidden = group.dataset.options !== station
      showPreview(draft, 'garage')
      sound.ui('confirm')
    })

  }

  const hpValue = document.querySelector<HTMLElement>('#player-hp-value')!
  const hpPips = Array.from({ length: config.player.maxHp }, () => document.createElement('span'))
  document.querySelector('#player-hp-pips')!.append(...hpPips)
  let shownHp = -1
  let shownMaxHp = -1

  function syncHud() {
    const maxHp = game.mission.playerMaxHp ?? config.player.maxHp
    if (game.player.hp !== shownHp || maxHp !== shownMaxHp) {
      shownHp = game.player.hp
      shownMaxHp = maxHp
      hpValue.textContent = `自車 HP ${shownHp} / ${maxHp}`
      hpPips.forEach((pip, index) => {
        pip.hidden = index >= maxHp
        pip.classList.toggle('filled', index < shownHp)
      })
    }
    reticle.classList.toggle('loading', game.player.reloadLeft > 0)
    captureNote.hidden = inputMode !== 'free' || !isPlaying() || performance.now() >= fallbackNoticeUntil
  }

  function syncAim() {
    const aim = chase.aim(game)
    aimTurret(game, aim.point)
    const canReflect = aim.contact === 'wall' && reflectsShells(aim.wall)
    const path = inputEnabled() && canReflect ? planShot(game, aim) : null
    view.showGuide(path?.legs[0]?.contact === 'bounce' ? path : null)
    return aim
  }

  function choice(group: string, id: string, checked: boolean, onSelect: () => void) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = group
    input.value = id
    input.checked = checked
    input.addEventListener('change', () => {
      onSelect()
      sound.ui('equip')
    })
    label.append(input)
    return label
  }

  function partChoices<T extends string>(selector: string, parts: Record<T, { name: string; detail: string }>, current: T, select: (id: T) => void) {
    const container = document.querySelector(selector)!
    for (const id of Object.keys(parts) as T[]) {
      const label = choice(selector.slice(1), id, id === current, () => {
        select(id)
        showPreview(draft, 'garage')
      })
      const svgNamespace = 'http://www.w3.org/2000/svg'
      const icon = document.createElementNS(svgNamespace, 'svg')
      icon.classList.add('part-icon')
      icon.setAttribute('viewBox', '0 0 32 32')
      icon.setAttribute('aria-hidden', 'true')
      const symbol = document.createElementNS(svgNamespace, 'use')
      symbol.setAttribute('href', `#part-${id}`)
      icon.append(symbol)
      label.append(icon, parts[id].name)
      container.append(label)
    }
  }

  partChoices('#hull-choices', hullParts, draft.hullPart, (id) => { draft.hullPart = id })
  partChoices('#auxiliary-choices', auxiliaries, draft.auxiliary, (id) => { draft.auxiliary = id })

  const vehicleChoices = document.querySelector<HTMLElement>('#vehicle-choices')!
  for (const id of Object.keys(vehicles) as VehicleId[]) {
    const label = choice('vehicle', id, id === draft.vehicle, () => {
      draft.vehicle = id
      showPreview(draft, 'garage')
    })
    label.append(vehicles[id].name)
    vehicleChoices.append(label)
  }

  const familyRow = document.querySelector<HTMLElement>('#paint-families')!
  const variantRows = document.querySelector<HTMLElement>('#paint-variants')!
  const families = Object.keys(paintFamilies) as PaintFamilyId[]
  const lastPaint: Record<PaintFamilyId, PlayerPaintId> = {
    standard: defaultLoadout.paint, woodland: 'woodland', anime: paintFamilies.anime.choices[0],
  }

  function applyPaint(id: PlayerPaintId) {
    draft.paint = id
    showPreview(draft, 'garage')
  }

  function appendPaintSwatch(label: HTMLLabelElement, paint: PaintDefinition) {
    const swatch = document.createElement('span')
    swatch.className = 'swatch'
    swatch.setAttribute('aria-hidden', 'true')
    swatch.style.backgroundColor = paint.swatch
    const decal = paint.decal
    const sample = decal?.placement === 'fenders' ? decal.left : decal?.asset ?? paint.pattern
    if (sample) swatch.style.backgroundImage = 'url("' + skinAssetUrl(sample) + '")'
    if (decal?.placement === 'fenders') swatch.style.backgroundPosition = 'center 9%'
    label.append(swatch)
  }

  for (const id of families) {
    const { name, choices } = paintFamilies[id]
    const family = choice('paint-family', id, id === 'standard', () => {
      for (const row of variantRows.querySelectorAll<HTMLElement>('[data-family]')) row.hidden = row.dataset.family !== id
      applyPaint(lastPaint[id])
    })
    if (choices.length === 1) appendPaintSwatch(family, playerPaints[choices[0]])
    family.append(name)
    familyRow.append(family)
    if (choices.length === 1) continue

    const row = document.createElement('div')
    row.className = 'choices paint-variant-row'
    row.dataset.family = id
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', id === 'standard' ? '標準塗装の色' : 'アニメのスタイル')
    row.hidden = id !== 'standard'
    for (const paintId of choices) {
      const option = choice('paint-' + id, paintId, paintId === lastPaint[id], () => {
        lastPaint[id] = paintId
        applyPaint(paintId)
      })
      appendPaintSwatch(option, playerPaints[paintId])
      option.append(playerPaints[paintId].name)
      row.append(option)
    }
    variantRows.append(row)
  }

  function isPlaying() {
    return !battle.hidden && game.outcome === 'playing'
  }

  function isCaptured() {
    return document.pointerLockElement === viewport
  }

  function clearPointer() {
    pointer = null
    edgeTurn = 0
  }

  function clearInput() {
    keys.clear()
    clearPointer()
  }

  function inputEnabled() {
    return isPlaying() && (inputMode === 'free' || (inputMode === 'locked' && isCaptured()))
  }

  function syncInputUi() {
    const playing = isPlaying()
    viewport.dataset.pointerLock = isCaptured() ? 'locked' : 'unlocked'
    viewport.dataset.lookMode = inputMode
    resume.hidden = !playing || (inputMode !== 'paused' && inputMode !== 'requesting')
    resumeButton.disabled = inputMode === 'requesting'
    reticle.hidden = !inputEnabled()
    syncHud()
  }

  function setInputMode(mode: InputMode) {
    clearInput()
    sound.motion(0)
    timeRemainder = 0
    view.captureHulls(game)
    inputMode = mode
    syncInputUi()
    if (mode !== 'requesting') {
      if (captureIsResume && (mode === 'locked' || mode === 'free')) sound.ui('confirm')
      captureIsResume = false
    }
  }

  function pauseInput() {
    setInputMode('paused')
    if (isCaptured()) document.exitPointerLock()
    if (isPlaying() && document.hasFocus()) resumeButton.focus({ preventScroll: true })
  }

  function captureFailed(reason: string) {
    if (inputMode !== 'requesting' && inputMode !== 'free') return
    viewport.dataset.pointerLockError = reason
    if (inputMode !== 'requesting') return
    if (!document.hasFocus() || document.hidden) {
      pauseInput()
      return
    }
    fallbackNoticeUntil = performance.now() + 4200
    setInputMode('free')
    arena.focus({ preventScroll: true })
  }

  function requestCapture(resuming = false) {
    if (!isPlaying() || inputMode === 'requesting' || isCaptured()) return
    captureIsResume = resuming
    setInputMode('requesting')
    const attempt = ++captureAttempt
    delete viewport.dataset.pointerLockError
    function fail(error: unknown) {
      if (attempt !== captureAttempt) return
      captureFailed(error instanceof Error ? error.name : 'request-failed')
    }

    try {
      if (typeof viewport.requestPointerLock === 'function') {
        void viewport.requestPointerLock()?.catch(fail)
      } else {
        captureFailed('unsupported')
      }
    } catch (error) {
      fail(error)
    }
  }

  function navigateGarage(action: MenuAction) {
    const activeStation = stations.find((item) => item.dataset.station === station)
    const group = Array.from(equipmentOptions).find((item) => !item.hidden)
    const options = Array.from(group?.querySelectorAll<HTMLElement>('.choices:not([hidden])') ?? [])
      .map((row) => Array.from(row.querySelectorAll<HTMLInputElement>('input[type="radio"]')))
    const actions = Array.from(loadoutForm.querySelectorAll<HTMLButtonElement>('.garage-actions button'))
    const rows: HTMLElement[][] = [stations, ...options, actions]
    const row = rows.findIndex((items) => items.some((item) => item === document.activeElement))
    if (action === 'confirm') {
      confirmMenu(loadoutForm, activeStation)
      return true
    }

    const vertical = verticalStep(action)
    if (vertical) {
      const next = row < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, row + vertical))
      const destination = next === 0 ? activeStation : rows[next].find((item) => item.matches('input:checked')) ?? rows[next][0]
      if (menuItem(destination) && destination !== document.activeElement) {
        destination.focus({ preventScroll: true })
        sound.ui('focus')
      }
      return true
    }

    const horizontal = horizontalStep(action)
    if (!horizontal) return false
    const target = moveMenuFocus(rows[Math.max(0, row)], horizontal)
    if (target) {
      if (row < rows.length - 1) {
        if (target instanceof HTMLInputElement && target.checked) sound.ui('focus')
        else target.click()
      }
      else sound.ui('focus')
    }
    return true
  }

  function menuScope() {
    if (!garage.hidden) return !loadoutForm.hidden ? 'garage' : sortieMenu.screen ? sortieMenu.editing ?? 'sortie' : 'title'
    if (!result.hidden) return 'result'
    if (!resume.hidden) return 'pause'
  }

  function navigateMenu(action: MenuAction, scope: NonNullable<ReturnType<typeof menuScope>>) {
    if (scope === 'conditions' || scope === 'seed') return sortieMenu.navigate(action)
    if (action === 'back') {
      if (scope === 'garage') leaveGarage()
      else if (scope === 'sortie') closeSortie()
      else if (scope === 'pause') requestCapture(true)
      else return false
      return true
    }
    if (scope === 'garage') return navigateGarage(action)
    if (scope === 'sortie') return sortieMenu.navigate(action)
    if (scope === 'title') {
      if (action === 'confirm') {
        if (document.activeElement === titleTitle || document.activeElement === document.body) standardDeploy.click()
        else confirmMenu(titleMenu, standardDeploy)
        return true
      }
      const step = verticalStep(action)
      if (!step) return false
      if (moveMenuFocus(titleCommands, step)) sound.ui('focus')
      return true
    }

    const overlay = scope === 'pause' ? resume : result
    const commands = Array.from(overlay.querySelectorAll<HTMLButtonElement>('.result-actions button'))
    if (action === 'confirm') {
      confirmMenu(overlay, commands.find(menuItem))
      return true
    }
    const step = horizontalStep(action) || verticalStep(action)
    if (!step) return false
    if (moveMenuFocus(commands, step)) sound.ui('focus')
    return true
  }

  window.addEventListener('keydown', (event) => {
    const shortcut = event.ctrlKey || event.metaKey || event.altKey || event.isComposing
    const scope = menuScope()
    if (scope && !shortcut) {
      if (event.code === 'Tab') menuCursor.focus()
      const action = keyboardMenuAction(event.code)
      const field = event.target
      const editing = field instanceof HTMLElement &&
        (field.isContentEditable || field.matches('input:not([type="radio"]):not([type="checkbox"]), textarea, select'))
      if (editing && action !== 'back') {
        menuCursor.focus()
        if (action === 'confirm' && event.repeat) event.preventDefault()
        return
      }
      if (!action) return
      if (event.repeat && (action === 'confirm' || action === 'back')) {
        event.preventDefault()
        return
      }
      menuCursor.focus(false, action === 'confirm')
      if (navigateMenu(action, scope)) event.preventDefault()
      return
    }
    if (event.code === 'Escape' && isPlaying() && inputMode !== 'paused' && !shortcut) {
      pauseInput()
      return
    }
    if (!inputEnabled() || shortcut) return
    if (event.code === 'KeyQ' && !event.repeat) {
      const auxiliary = useAuxiliary(game)
      if (auxiliary) sound.auxiliary(auxiliary)
      return
    }
    if (!drivingKeys.has(event.code)) return
    event.preventDefault()
    if (!event.repeat) keys.add(event.code)
  })
  window.addEventListener('keyup', (event) => keys.delete(event.code))
  arena.addEventListener('focusin', menuCursor.sync)
  arena.addEventListener('pointermove', (event) => menuCursor.point(event.target))
  arena.addEventListener('pointerdown', (event) => menuCursor.point(event.target), { capture: true })
  arena.addEventListener('pointerleave', () => menuCursor.point(null))
  window.addEventListener('blur', () => {
    pad.poll(undefined, undefined, 0)
    pauseInput()
  })
  window.addEventListener('focus', () => {
    if (isPlaying() && inputMode === 'paused') resumeButton.focus({ preventScroll: true })
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pad.poll(undefined, undefined, 0)
      pauseInput()
    }
  })
  document.addEventListener('pointerlockerror', () => {
    if (inputMode === 'requesting') captureFailed('pointerlockerror')
  })
  document.addEventListener('pointerlockchange', () => {
    syncInputUi()
    if (isCaptured()) {
      if (inputMode === 'requesting' && isPlaying() && document.hasFocus() && !document.hidden) {
        setInputMode('locked')
        arena.focus({ preventScroll: true })
      } else if (inputMode !== 'locked') {
        document.exitPointerLock()
      }
    } else if (inputMode === 'locked') {
      pauseInput()
    }
  })
  document.addEventListener('mousemove', (event) => {
    if (!inputEnabled()) return
    if (inputMode === 'locked') {
      chase.rotate(event.movementX, event.movementY)
      return
    }

    const { left, right, top, bottom, width } = viewport.getBoundingClientRect()
    if (event.clientY < top || event.clientY >= bottom) {
      clearPointer()
      return
    }

    if (pointer) chase.rotate(event.clientX - pointer.x, event.clientY - pointer.y)
    pointer = { x: event.clientX, y: event.clientY }
    // Include the page gutters so the cursor can reach the browser edge and keep turning.
    const band = Math.min(config.camera.edgeTurnWidth, width / 4)
    const leftTurn = Math.min(1, Math.max(0, (left + band - event.clientX) / band))
    const rightTurn = Math.min(1, Math.max(0, (event.clientX - right + band) / band))
    edgeTurn = rightTurn - leftTurn
  })
  document.documentElement.addEventListener('mouseleave', clearPointer)
  window.addEventListener('resize', clearPointer)
  viewport.addEventListener('mousedown', (event) => {
    if (event.button !== 0 || !inputEnabled()) return
    if (fire(game, syncAim())) {
      view.showShot()
      sound.shot()
    }
  })
  resumeButton.addEventListener('click', () => requestCapture(true))

  function resetBattle() {
    timeRemainder = 0
    clearInput()
    resultDelay = 0
    result.hidden = true
    syncInputUi()
    view.resetEffects()
    chase.reset(game)
    syncHud()
    syncAim()
    view.draw(game, 0)
    if (inputMode === 'paused') resumeButton.focus({ preventScroll: true })
    else arena.focus({ preventScroll: true })
  }

  function restartMission() {
    retry(game)
    resetBattle()
  }

  function syncMissionLabel() {
    const label = game.mission.label ?? `ミッション${game.mission.number}`
    const title = `${label} / ${game.mission.stage.name}`
    pauseMission.textContent = title
    pauseInstruction.textContent = game.mission.stage.instruction
    const following = followingMission(game.mission.number)
    pauseProgress.hidden = game.mission.number === 0
    pauseProgress.textContent = following
      ? `クリア後はミッション${following.number}へ進みます`
      : `ミッション${campaign.at(-1)?.number}のクリアで本編終了`
    const decimalSeed = concept || bankWindow || ballisticsPractice || config.generatedMissions.some(({ number }) => number === game.mission.number)
    missionSeed.hidden = !game.mission.selection && !decimalSeed && !game.enemies.some((enemy) => enemy.patrol)
    for (const button of drawButtons) button.hidden = !canRedraw
    missionSeed.textContent = game.formation
      ? `配置${game.formation} / シード ${game.seed}`
      : `シード ${decimalSeed || game.mission.selection ? game.seed : game.seed.toString(16).padStart(8, '0').toUpperCase()}`
  }

  function syncSortieMenu() {
    sortieDeploy.disabled = sortieGarage.disabled = !sortieMenu.valid
    deployButton.disabled = !!sortieMenu.screen && !sortieMenu.valid
    menuCursor.sync()
    if (!garage.hidden && garage.dataset.screen === 'sortie') {
      const mission = sortieMenu.preview()
      sortieMap.setAttribute('aria-label', mission ? `${mission.stage.name}と自車の出撃地点` : '戦場の3Dプレビュー')
      if (view.showSortie(defaultLoadout, mission)) {
        updateSortieFocus(false)
        if (mission) fade(sortieMap, 0.37, 1, 170)
      }
    }
  }

  function updateSortieFocus(close: boolean) {
    sortieFocus.toggleAttribute('data-close', close)
    sortieFocus.textContent = close ? '全景に戻る' : '出撃地点を見る'
  }

  function fade(layer: HTMLElement, from: number, to: number, duration: number) {
    for (const animation of layer.getAnimations()) animation.cancel()
    if (reducedMotion.matches) return
    layer.animate([{ opacity: from }, { opacity: to }],
      { duration, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' })
  }

  function changeScene() {
    fade(transition, 0.92, 0, 235)
  }

  function showFrontScreen(focus = false) {
    const single = !!sortieMenu.screen
    loadoutForm.hidden = true
    titleMenu.hidden = single
    garage.dataset.screen = single ? 'sortie' : 'title'
    sortieMenu.show(single, focus)
    syncSortieMenu()
    if (!single) {
      showPreview(defaultLoadout, 'title')
      if (focus) titleTitle.focus({ preventScroll: true })
    }
  }

  function closeSortie() {
    const source = sortieMenu.screen === 'custom' ? customOpen : sortieOpen
    sortieMenu.setScreen(undefined)
    showFrontScreen()
    changeScene()
    sound.ui('back')
    source.focus({ preventScroll: true })
  }

  function openGarage() {
    titleMenu.hidden = true
    sortieMenu.show(false, false)
    loadoutForm.hidden = false
    garage.dataset.screen = 'garage'
    showPreview(draft, 'garage')
    changeScene()
    sound.ui('confirm')
    garageTitle.focus({ preventScroll: true })
  }

  function leaveGarage() {
    showFrontScreen()
    changeScene()
    const source = sortieMenu.screen ? sortieGarage : garageOpen
    sound.ui('back')
    source.focus({ preventScroll: true })
  }

  function returnTitle() {
    battle.hidden = true
    pauseInput()
    game = createGame(defaultLoadout, firstMission)
    liveSortie = undefined
    canRedraw = false
    garage.hidden = false
    sortieMenu.setScreen(undefined)
    view.resetEffects()
    syncMissionLabel()
    showFrontScreen(true)
    changeScene()
    sound.ui('back')
  }

  function launch(mission: MissionDefinition, loadout: Loadout, seed: number) {
    sound.ui('launch')
    game = createGame(loadout, mission, seed)
    syncMissionLabel()
    garage.hidden = true
    battle.hidden = false
    view.deploy(game)
    resetBattle()
    requestCapture()
    changeScene()
  }

  function freshSeed() {
    const [seed] = crypto.getRandomValues(new Uint32Array(1))
    return seed === game.seed ? (seed + 1) >>> 0 : seed
  }

  function deployPractice(entry: MissionDefinition, loadout: Loadout) {
    const seed = fixedSeed ?? freshSeed()
    const { mission, generation } = resolveMission(entry, seed, concept, params.get('ai') === 'classic')
    if (generation && import.meta.env.DEV) {
      const { concept, candidate, rejected, usedFallback } = generation
      console.debug('ステージ生成', { concept, seed, candidate: candidate.name, variants: candidate.variants, rejected, usedFallback })
    }
    launch(mission, loadout, seed)
  }

  function deployCampaign(entry: CampaignEntry, loadout: Loadout) {
    const selected = campaignSortie(entry, freshSeed())
    if (import.meta.env.DEV) console.debug('本編出撃', {
      mission: entry.number, seed: selected.seed, aiSeed: selected.mission.aiSeed, ...selected.selection, ...selected.diagnostics,
    })
    launch(selected.mission, loadout, selected.seed)
  }

  function deploySingle(request: SortieRequest, loadout: Loadout, redraw = false) {
    try {
      const { entry, mode, document } = request
      const selected = redraw && game.mission.selection
        ? redrawSortie(entry, mode, game.mission.selection, freshSeed(), document)
        : selectSortie(entry, mode, request.seed ?? (mode === 'fixed' ? entry.aiSeed : freshSeed()), document)
      if (import.meta.env.DEV) console.debug('単面出撃', { seed: selected.seed, aiSeed: selected.mission.aiSeed, ...selected.selection, ...selected.diagnostics })
      liveSortie = request
      canRedraw = selected.canRedraw
      launch(selected.mission, loadout, selected.seed)
    } catch (error) {
      const message = error instanceof Error ? error.message : '出撃できません。'
      if (!garage.hidden) {
        showFrontScreen(true)
        sortieMenu.status(message)
        syncSortieMenu()
      } else console.error(message)
    }
  }

  function deployFromTitle(loadout: Loadout) {
    if (sortieMenu.screen) {
      const request = sortieMenu.request()
      if (request) deploySingle(request, loadout)
      return
    }
    if (legacyPractice) deployPractice(legacyPractice, loadout)
    else deployCampaign(firstEntry, loadout)
  }

  loadoutForm.addEventListener('submit', (event) => {
    event.preventDefault()
    deployFromTitle(draft)
  })

  standardDeploy.addEventListener('click', () => deployFromTitle(defaultLoadout))
  for (const button of drawButtons) button.addEventListener('click', () => {
    if (liveSortie) deploySingle(liveSortie, game.loadout, true)
  })
  garageOpen.addEventListener('click', openGarage)
  sortieGarage.addEventListener('click', openGarage)
  sortieFocus.addEventListener('click', () => {
    const close = !sortieFocus.hasAttribute('data-close')
    updateSortieFocus(close)
    view.focusSortie(close)
    sound.ui(close ? 'confirm' : 'back')
  })
  sortieDeploy.addEventListener('click', () => deployFromTitle(defaultLoadout))
  function openSortie(screen: SortieScreen) {
    sortieMenu.setScreen(screen)
    showFrontScreen(true)
    changeScene()
    sound.ui('confirm')
  }
  sortieOpen.addEventListener('click', () => openSortie('official'))
  customOpen.addEventListener('click', () => openSortie('custom'))
  document.querySelector('#sortie-back')!.addEventListener('click', closeSortie)
  document.querySelector('#garage-back')!.addEventListener('click', leaveGarage)
  for (const button of document.querySelectorAll('.return-title')) button.addEventListener('click', returnTitle)
  document.querySelector('#reset')!.addEventListener('click', replayMission)
  nextButton.addEventListener('click', () => {
    const mission = nextMission(game)
    if (mission) deployCampaign(mission, game.loadout)
  })
  function replayMission() {
    sound.ui('launch')
    restartMission()
    requestCapture()
  }

  replayButton.addEventListener('click', replayMission)
  syncMissionLabel()
  showFrontScreen()

  function pollGamepad(now: number) {
    if (!canReadPad) return
    let controller: Gamepad | null | undefined
    try {
      controller = navigator.getGamepads().find((device) => device?.connected && device.mapping === 'standard')
    } catch {
      // The embedding page can disable the Gamepad API through Permissions Policy.
      canReadPad = false
      return
    }
    const scope = menuScope()
    const active = !document.hidden && document.hasFocus()
    const action = pad.poll(controller ?? undefined, active ? scope ?? 'driving' : undefined, now)
    if (!action) return
    if (action === 'pause') {
      if (scope === 'pause') requestCapture(true)
      else if (!scope && isPlaying()) pauseInput()
    } else if (scope) {
      menuCursor.focus(true, action === 'confirm')
      navigateMenu(action, scope)
    }
  }

  let previous = performance.now()
  function frame(now: number) {
    const elapsed = Math.max(0, (now - previous) / 1000)
    previous = now
    requestAnimationFrame(frame)
    pollGamepad(now)
    menuCursor.updateScope()
    if (battle.hidden) {
      view.updatePreview(elapsed)
      return
    }

    const dt = Math.min(elapsed, 0.05)
    const step = inputEnabled() || game.outcome !== 'playing' ? dt : 0
    timeRemainder = inputEnabled() ? timeRemainder + dt : 0
    const ticks = Math.floor((timeRemainder + 1e-9) / simulationStep)
    const simulated = ticks * simulationStep
    timeRemainder = Math.max(0, timeRemainder - simulated)
    const throttle = Number(keys.has('KeyW')) - Number(keys.has('KeyS'))
    const turn = Number(keys.has('KeyA')) - Number(keys.has('KeyD'))
    const { x, z, heading, reloadLeft, hp } = game.player
    const camera = chase.camera
    sound.listen(camera.position, camera.matrixWorld.elements[0], camera.matrixWorld.elements[2])
    const hits = advance(game, { throttle, turn }, simulated, playWarning, view.captureHulls, sound.combat)
    if (simulated > 0) {
      const linear = throttle ? Math.hypot(game.player.x - x, game.player.z - z) / simulated : 0
      const turning = Math.abs(game.player.heading - heading) / simulated
      sound.motion(Math.min(1, linear / vehicles.light.speed + turning / 5))
    }
    for (const hit of hits) {
      view.showHit(hit)
      sound.impact(hit)
    }
    if (game.outcome === 'playing') {
      if (reloadLeft > 0 && game.player.reloadLeft === 0) sound.reloadReady()
      if (hp > 1 && game.player.hp === 1) sound.criticalHull()
    }
    if (hits.length > 0 && game.outcome !== 'playing') {
      pauseInput()
      resultDelay = 0.38
    }

    // Draw between completed physics ticks, keeping the rendered hull and camera on the same timeline.
    const fraction = inputEnabled() ? timeRemainder / simulationStep : 1
    chase.update(game, step, view.hullPose(game.player, fraction))
    if (inputMode === 'free' && edgeTurn !== 0 && step > 0) {
      chase.turn(edgeTurn * config.camera.edgeTurnSpeed * step)
    }
    syncAim()
    syncHud()
    if (game.outcome !== 'playing' && result.hidden) {
      resultDelay -= dt
      if (resultDelay <= 0) {
        const won = game.outcome === 'won'
        result.dataset.outcome = game.outcome
        sound.ui(won ? 'won' : 'lost')
        const next = nextMission(game)
        const campaignCleared = won && game.mission.number !== 0 && !next
        result.toggleAttribute('data-campaign-cleared', campaignCleared)
        resultTitle.textContent = campaignCleared ? '本編クリア' : won ? 'クリア' : '敗北'
        const label = game.mission.label ?? `ミッション${game.mission.number}`
        resultCaption.textContent = game.mission.number || game.mission.selection ? `${label} / ${game.mission.stage.name}` : label
        nextButton.hidden = !next
        if (next) nextButton.textContent = `ミッション${next.number}へ進む`
        replayButton.hidden = !!next
        replayButton.textContent = won ? 'もう一度遊ぶ' : 'リトライ'
        result.hidden = false
        resultTitle.focus({ preventScroll: true })
      }
    }

    threats.update(game, inputEnabled())
    view.draw(game, step, fraction)
  }

  requestAnimationFrame(frame)
}

start()
