import { config, patrolRoles } from './config.ts'
import type { EnemyState, Hit, Point } from './game.ts'
import type { AuxiliaryId } from './vehicles.ts'

const samples = [
  'cannon', 'distant-cannon', 'ricochet', 'hull-impact', 'blast', 'earth-impact', 'interception', 'tracks',
  'warning', 'warning-bank', 'warning-final', 'reload-ready', 'shell-pass', 'cabin-impact', 'critical-hull',
  'mine-fuse', 'wall-collapse', 'menu-focus', 'menu-equip', 'menu-back', 'menu-confirm',
] as const
type Sample = typeof samples[number]
export type MenuCue = 'focus' | 'equip' | 'back' | 'confirm'

const menuSounds = {
  focus: { sample: 'menu-focus', level: 0.095, fallback: [410, 245, 0.043, 0.025] },
  equip: { sample: 'menu-equip', level: 0.19, fallback: [380, 190, 0.077, 0.040] },
  back: { sample: 'menu-back', level: 0.12, fallback: [305, 150, 0.073, 0.027] },
  confirm: { sample: 'menu-confirm', level: 0.15, fallback: [285, 475, 0.058, 0.034] },
} as const

interface Playback {
  position?: Point
  rate?: number
  delay?: number
}

export function createSoundEffects(classic = false) {
  let context: AudioContext | undefined
  let effectsBus: DynamicsCompressorNode | undefined
  let background: GainNode | undefined
  const buffers = new Map<Sample, AudioBuffer>()
  let listener: Point = { x: 0, z: 0 }
  let rightX = 1
  let rightZ = 0
  let variation = 0
  let tracks: { source: AudioBufferSourceNode; gain: GainNode } | undefined
  let trackEffort = 0
  let lastMenuFocus = -Infinity

  function prepareSamples(audio: AudioContext) {
    const bus = audio.createDynamicsCompressor()
    bus.threshold.value = -18
    bus.knee.value = 12
    bus.ratio.value = 4
    bus.connect(audio.destination)
    effectsBus = bus
    background = audio.createGain()
    background.connect(bus)
    for (const name of samples) {
      if (classic && !name.startsWith('menu-')) continue
      void fetch(`${import.meta.env.BASE_URL}audio/${name}.wav`)
        .then((response) => {
          if (!response.ok) throw new Error(`Audio request failed (${response.status})`)
          return response.arrayBuffer()
        })
        .then((data) => audio.decodeAudioData(data))
        .then((buffer) => buffers.set(name, buffer))
        .catch(() => {}) // The original cues still work if one asset fails to load.
    }
  }

  function listen(position: Point, x: number, z: number) {
    listener = position
    rightX = x
    rightZ = z
  }

  function duckBackground() {
    if (context?.state !== 'running' || !background) return
    const now = context.currentTime
    const gain = background.gain
    gain.cancelScheduledValues(now)
    gain.setTargetAtTime(0.52, now, 0.012)
    gain.setTargetAtTime(1, now + 0.18, 0.09)
  }

  function playSample(name: Sample, level: number, { position, rate, delay = 0 }: Playback = {}) {
    const buffer = buffers.get(name)
    if (context?.state !== 'running' || !effectsBus || !background || !buffer) return false
    const source = context.createBufferSource()
    const gain = context.createGain()
    const pan = context.createStereoPanner()
    const alert = name.startsWith('warning') || name === 'mine-fuse'
    source.buffer = buffer
    source.playbackRate.value = rate ?? (0.96 + (variation++ % 5) * 0.02)
    gain.gain.value = level
    let distance = 0
    if (position) {
      const dx = position.x - listener.x
      const dz = position.z - listener.z
      distance = Math.hypot(dx, dz)
      if (!alert) gain.gain.value *= 1 / (1 + (distance / 15) ** 1.6)
      const spread = alert ? 0.58 : 0.8
      pan.pan.value = (dx * rightX + dz * rightZ) / Math.max(3, distance) * spread
    }
    const isBackground = name === 'distant-cannon' || name === 'earth-impact' || (name === 'blast' && distance > 10)
    const destination = alert ? context.destination : isBackground ? background : effectsBus
    source.connect(gain).connect(pan).connect(destination)
    source.onended = () => { source.disconnect(); gain.disconnect(); pan.disconnect() }
    source.start(context.currentTime + delay)
    return true
  }

  function motion(effort: number) {
    if (!context || !background) return
    if (!tracks) {
      const buffer = buffers.get('tracks')
      if (effort === 0 || !buffer || context.state !== 'running') return
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = buffer
      source.loop = true
      gain.gain.value = 0
      source.connect(gain).connect(background)
      source.start()
      tracks = { source, gain }
    }
    if (effort === trackEffort || (effort > 0 && Math.abs(effort - trackEffort) < 0.03)) return
    trackEffort = effort
    tracks.gain.gain.setTargetAtTime(0.082 * effort, context.currentTime, effort > 0 ? 0.055 : 0.04)
    tracks.source.playbackRate.setTargetAtTime(0.8 + effort * 0.35, context.currentTime, 0.07)
  }

  function tone(from: number, to: number, duration: number, volume: number, type: OscillatorType = 'sine') {
    if (context?.state !== 'running') return
    const now = context.currentTime
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from, now)
    oscillator.frequency.exponentialRampToValueAtTime(to, now + duration)
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.007)
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    oscillator.connect(gain).connect(context.destination)
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
    oscillator.start(now)
    oscillator.stop(now + duration)
  }

  function unlock() {
    if (typeof AudioContext === 'undefined') return
    if (!context) {
      context = new AudioContext()
      prepareSamples(context)
    }
    if (context.state !== 'running') return context.resume().catch(() => {})
  }

  function shot() {
    const play = () => {
      if (!playSample('cannon', 0.4)) tone(265, 110, 0.085, 0.075, 'triangle')
    }
    const pending = unlock()
    if (pending) void pending.then(play)
    else play()
  }

  function enemyShot(origin: Point) {
    playSample('distant-cannon', 0.3, { position: origin })
  }

  function reloadReady() {
    playSample('reload-ready', 0.52)
  }

  function shellPass(position: Point) {
    playSample('shell-pass', 0.62, { position })
  }

  function criticalHull() {
    playSample('critical-hull', 0.32)
  }

  function warningPitch(enemy: EnemyState) {
    const role = enemy.deployment.kind === 'patrol' ? enemy.deployment.role : undefined
    return (role ? patrolRoles[role] : config.enemy.types[enemy.kind]).cue
  }

  function warning(enemy: EnemyState, bank: boolean) {
    const { fromHz, toHz } = warningPitch(enemy)
    const rate = 1 + (toHz - 690) / 10_000
    if (enemy.maneuver.layerLeft === 0 && playSample(bank ? 'warning-bank' : 'warning', 0.9, { position: enemy, rate })) return
    tone(fromHz, toHz, 0.24, 0.055, 'triangle')
    if (bank) tone(1250, 850, 0.34, 0.046, 'triangle')
  }

  function warnBeforeShot(enemy: EnemyState, bank: boolean, followUp: boolean) {
    const { toHz } = warningPitch(enemy)
    const rate = (1 + (toHz - 690) / 10_000) * (bank ? 0.75 : 1)
    duckBackground()
    if (!playSample('warning-final', followUp ? 0.78 : 1.02, { position: enemy, rate })) {
      tone(1610 * rate, 1610 * rate, 0.075, 0.065, 'triangle')
    }
  }

  function auxiliary(kind: AuxiliaryId) {
    if (kind === 'mine') tone(340, 155, 0.12, 0.078, 'square')
    else tone(940, 275, 0.36, 0.048, 'triangle')
  }

  function ui(cue: MenuCue | 'launch' | 'won' | 'lost') {
    const play = () => {
      if (context?.state !== 'running') return
      if (cue === 'launch') tone(195, 85, 0.08, 0.055, 'triangle')
      else if (cue === 'won') tone(275, 495, 0.24, 0.045, 'triangle')
      else if (cue === 'lost') tone(205, 96, 0.23, 0.045, 'triangle')
      else {
        if (cue === 'focus') {
          if (context.currentTime - lastMenuFocus < 0.14) return
          lastMenuFocus = context.currentTime
        }
        const { sample, level, fallback: [from, to, duration, volume] } = menuSounds[cue]
        if (!playSample(sample, level, { rate: 1 })) tone(from, to, duration, volume, 'triangle')
      }
    }
    const pending = unlock()
    if (pending) void pending.then(play)
    else play()
  }

  function impact(hit: Hit) {
    const { contact, source, destroyed } = hit
    if (contact === 'mine-warning') {
      duckBackground()
      if (playSample('mine-fuse', 0.81, { position: hit })) return
      tone(760, 1060, 0.23, 0.065, 'triangle')
      return
    }
    if (source === 'mine' && contact === 'mine') {
      if (hit.collapsedWalls?.length) {
        // One rubble tail marks the closest breach even when the blast removes several pieces.
        const distance = (wall: Point) => Math.hypot(wall.x - listener.x, wall.z - listener.z)
        const breach = hit.collapsedWalls.reduce((nearest, wall) => distance(wall) < distance(nearest) ? wall : nearest)
        playSample('wall-collapse', 0.54, { position: breach, delay: 0.14 })
      }
      if (playSample('blast', 0.46, { position: hit })) return
      tone(142, 48, 0.29, 0.105, 'triangle')
      return
    }
    if (contact === 'interception') {
      if (playSample('interception', 0.52, { position: hit })) return
      tone(2240, 860, 0.075, 0.073, 'triangle')
      tone(370, 190, 0.095, 0.045)
      return
    }
    if (source === 'self') tone(1060, 540, 0.12, 0.045, 'triangle')
    if (destroyed && source !== 'mine' && playSample('blast', 0.48, { position: contact === 'player' ? undefined : hit })) return
    if (contact === 'bounce') {
      if (playSample('ricochet', 0.34, { position: hit })) return
      tone(1320, 720, 0.19, 0.075, 'triangle')
      tone(1830, 1080, 0.125, 0.035)
    } else if (contact === 'enemy') {
      if (playSample('hull-impact', 0.38, { position: hit })) return
      tone(620, 230, 0.16, 0.085, 'triangle')
    } else if (contact === 'player') {
      if (playSample('cabin-impact', 0.58) || playSample('hull-impact', 0.42)) return
      tone(330, 115, 0.18, 0.095, 'triangle')
    } else if (contact === 'armor' || contact === 'shield') {
      tone(710, 280, 0.13, 0.065, 'triangle')
    } else {
      if (playSample('earth-impact', 0.27, { position: hit })) return
      tone(170, 80, 0.085, 0.047)
    }
  }

  return {
    unlock, listen, motion, shot, reloadReady, criticalHull, warning, impact, auxiliary, ui,
    combat: classic ? undefined : { enemyShot, shellPass, warnBeforeShot },
  }
}
