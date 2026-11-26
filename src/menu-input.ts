export type MenuDirection = 'up' | 'down' | 'left' | 'right'
export type MenuAction = MenuDirection | 'confirm' | 'back' | 'first' | 'last' | 'pause'

const keyboardActions: Partial<Record<string, MenuAction>> = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Enter: 'confirm', NumpadEnter: 'confirm', Space: 'confirm',
  Escape: 'back', Home: 'first', End: 'last',
}

export function keyboardMenuAction(code: string): MenuAction | undefined {
  return keyboardActions[code]
}

export function horizontalStep(action: MenuAction) {
  return action === 'left' ? -1 : action === 'right' ? 1 : 0
}

export function verticalStep(action: MenuAction) {
  return action === 'up' ? -1 : action === 'down' ? 1 : 0
}

export function menuItem(node: Element | null | undefined): node is HTMLElement {
  return node instanceof HTMLElement &&
    !node.closest('[hidden], [inert]') && !node.matches(':disabled, [aria-disabled="true"]') &&
    node.getClientRects().length > 0
}

export function moveMenuFocus(items: readonly HTMLElement[], step: number) {
  const usable = items.filter(menuItem)
  if (!usable.length || !step) return
  const index = usable.findIndex((item) => item === document.activeElement)
  const next = index < 0 ? 0 : (index + step + usable.length) % usable.length
  const target = usable[next]
  if (target === document.activeElement) return
  target.focus({ preventScroll: true })
  return target
}

export function confirmMenu(root: HTMLElement, first?: HTMLElement) {
  const focused = document.activeElement
  if (menuItem(focused) && root.contains(focused) &&
      focused.matches('button, a[href], input[type="radio"], input[type="checkbox"]')) {
    focused.click()
  } else if (menuItem(first)) {
    first.focus({ preventScroll: true })
  }
}

type MenuPad = Pick<Gamepad, 'id' | 'index' | 'axes' | 'buttons'>
const directionButtons = ['up', 'down', 'left', 'right'] as const
const confirmButton = 1
const backButton = 2
const pauseButton = 4
const pressThreshold = 0.54
const releaseThreshold = 0.35

function padDirection(pad: MenuPad, previous: MenuDirection | undefined) {
  const dpad = directionButtons.findIndex((_, index) => pad.buttons[index + 12]?.pressed)
  if (dpad >= 0) return directionButtons[dpad]

  const [x = 0, y = 0] = pad.axes
  const threshold = previous ? releaseThreshold : pressThreshold
  if (Math.max(Math.abs(x), Math.abs(y)) < threshold) return undefined
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right'
  return y < 0 ? 'up' : 'down'
}

export function createMenuPad() {
  let device: string | undefined
  let context: string | undefined
  let direction: MenuDirection | undefined
  let buttons = 0
  let needsNeutral = false
  let repeatAt = Infinity

  function poll(pad: MenuPad | undefined, scope: string | undefined, now: number): MenuAction | undefined {
    if (!pad) {
      device = context = direction = undefined
      buttons = 0
      needsNeutral = false
      repeatAt = Infinity
      return
    }
    const id = `${pad.index}:${pad.id}`
    const aim = padDirection(pad, direction)
    const pressed = (pad.buttons[0]?.pressed ? confirmButton : 0) |
      (pad.buttons[1]?.pressed ? backButton : 0) |
      (pad.buttons[9]?.pressed ? pauseButton : 0)
    const fresh = pressed & ~buttons
    buttons = pressed
    if (device !== id || context !== scope || !scope) {
      device = id
      context = scope
      direction = aim
      needsNeutral = !!aim
      repeatAt = Infinity
      return
    }

    if (!aim) needsNeutral = false
    const turned = aim !== direction
    direction = aim
    if (turned) repeatAt = now + 330
    if (fresh & pauseButton) return 'pause'
    if (fresh & backButton) return 'back'
    if (fresh & confirmButton) return 'confirm'
    if (aim && !needsNeutral && (turned || now >= repeatAt)) {
      if (!turned) repeatAt = now + 112
      return aim
    }
  }

  return { poll }
}

const cursorControls = 'button, a[href], input:not([type="file"]):not([type="hidden"])'

export function createMenuCursor(arena: HTMLElement, currentMenu: () => HTMLElement | undefined, titleDefault: HTMLElement) {
  let scope: HTMLElement | undefined
  let active: HTMLElement | undefined
  let pointerMode = false
  let pointed: Element | null = null

  function sync() {
    const root = currentMenu()
    if (root !== scope) {
      scope = root
      pointerMode = false
      pointed = null
    }
    const target = pointerMode ? pointed : document.activeElement
    const focused = target?.matches(cursorControls) && menuItem(target) && root?.contains(target) ? target : undefined
    const fallback = !pointerMode && root?.contains(titleDefault) && menuItem(titleDefault) ? titleDefault : undefined
    const next = focused ?? fallback
    if (next === active) return
    active?.removeAttribute('data-menu-cursor')
    active = next
    active?.setAttribute('data-menu-cursor', '')
  }

  function point(target: EventTarget | null) {
    if (currentMenu() !== scope) sync()
    if (!scope) return
    arena.removeAttribute('data-pad-menu')
    pointerMode = true
    const element = target instanceof Element ? target : null
    pointed = element?.closest(cursorControls) ?? element?.closest('label')?.querySelector('input') ?? null
    sync()
  }

  function focus(pad = false, confirm = false) {
    updateScope()
    const command = confirm && pointerMode && active?.matches('button, a[href]') && menuItem(active) ? active : undefined
    arena.toggleAttribute('data-pad-menu', pad)
    pointerMode = false
    command?.focus({ preventScroll: true })
    sync()
  }

  function updateScope() {
    if (currentMenu() !== scope) sync()
  }

  return { sync, point, focus, updateScope }
}
