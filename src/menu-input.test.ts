import { equal } from 'node:assert/strict'
import { test } from 'node:test'
import { createMenuPad, keyboardMenuAction } from './menu-input.ts'

function controller() {
  const axes = [0, 0]
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
  return { index: 0, id: 'test pad', axes, buttons }
}

test('the left-hand keys and arrows produce the same menu directions', () => {
  for (const [leftHand, arrow] of [['KeyW', 'ArrowUp'], ['KeyA', 'ArrowLeft'], ['KeyS', 'ArrowDown'], ['KeyD', 'ArrowRight']]) {
    equal(keyboardMenuAction(leftHand), keyboardMenuAction(arrow))
  }
  equal(keyboardMenuAction('Space'), 'confirm')
  equal(keyboardMenuAction('Enter'), 'confirm')
  equal(keyboardMenuAction('Tab'), undefined)
})

test('held confirm is consumed once and cannot confirm in the next screen', () => {
  const pad = createMenuPad()
  const device = controller()
  equal(pad.poll(device, 'title', 0), undefined)
  device.buttons[0].pressed = true
  equal(pad.poll(device, 'title', 10), 'confirm')
  equal(pad.poll(device, 'garage', 25), undefined)
  equal(pad.poll(device, 'garage', 900), undefined)
  device.buttons[0].pressed = false
  equal(pad.poll(device, 'garage', 920), undefined)
  device.buttons[0].pressed = true
  equal(pad.poll(device, 'garage', 935), 'confirm')
})

test('stick drift is ignored and directional repeat stops at the new screen until neutral', () => {
  const pad = createMenuPad()
  const device = controller()
  device.axes[1] = -0.23
  equal(pad.poll(device, 'title', 0), undefined)
  equal(pad.poll(device, 'title', 20), undefined)
  device.axes[1] = 0.86
  equal(pad.poll(device, 'title', 40), 'down')
  equal(pad.poll(device, 'title', 369), undefined)
  equal(pad.poll(device, 'title', 370), 'down')
  equal(pad.poll(device, 'garage', 390), undefined)
  equal(pad.poll(device, 'garage', 800), undefined)
  device.axes[1] = 0
  equal(pad.poll(device, 'garage', 820), undefined)
  device.buttons[14].pressed = true
  equal(pad.poll(device, 'garage', 840), 'left')
})

test('connection and returning to a focused window wait for fresh button presses', () => {
  const pad = createMenuPad()
  const device = controller()
  device.buttons[1].pressed = true
  equal(pad.poll(device, 'sortie', 0), undefined)
  equal(pad.poll(device, 'sortie', 20), undefined)
  equal(pad.poll(undefined, undefined, 50), undefined)
  device.buttons[9].pressed = true
  equal(pad.poll(device, 'driving', 100), undefined)
  device.buttons[9].pressed = false
  equal(pad.poll(device, 'driving', 130), undefined)
  device.buttons[9].pressed = true
  equal(pad.poll(device, 'driving', 150), 'pause')
})
