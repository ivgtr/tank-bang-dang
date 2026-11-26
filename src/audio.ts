import { config, patrolRoles } from './config.ts'
import type { EnemyKind, PatrolRole } from './config.ts'
import type { Hit } from './game.ts'
import type { AuxiliaryId } from './vehicles.ts'

export function createSoundEffects() {
  let context: AudioContext | undefined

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
    context ??= new AudioContext()
    if (context.state !== 'running') return context.resume().catch(() => {})
  }

  function shot() {
    const pending = unlock()
    if (pending) void pending.then(() => tone(265, 110, 0.085, 0.075, 'triangle'))
    else tone(265, 110, 0.085, 0.075, 'triangle')
  }

  function warning(kind: EnemyKind, bank: boolean, role?: PatrolRole) {
    const { fromHz, toHz } = (role ? patrolRoles[role] : config.enemy.types[kind]).cue
    tone(fromHz, toHz, 0.24, 0.055, 'triangle')
    if (bank) tone(1250, 850, 0.34, 0.046, 'triangle')
  }

  function auxiliary(kind: AuxiliaryId) {
    if (kind === 'mine') tone(340, 155, 0.12, 0.078, 'square')
    else tone(940, 275, 0.36, 0.048, 'triangle')
  }

  function ui(cue: 'select' | 'launch' | 'won' | 'lost') {
    const play = () => {
      if (cue === 'select') tone(410, 245, 0.043, 0.035, 'triangle')
      else if (cue === 'launch') tone(195, 85, 0.08, 0.055, 'triangle')
      else if (cue === 'won') tone(275, 495, 0.24, 0.045, 'triangle')
      else tone(205, 96, 0.23, 0.045, 'triangle')
    }
    const pending = unlock()
    if (pending) void pending.then(play)
    else play()
  }

  function impact({ contact, source }: Hit) {
    if (contact === 'mine-warning') {
      tone(760, 1060, 0.23, 0.065, 'triangle')
      return
    }
    if (source === 'mine' && contact === 'mine') {
      tone(142, 48, 0.29, 0.105, 'triangle')
      return
    }
    if (contact === 'interception') {
      tone(2240, 860, 0.075, 0.073, 'triangle')
      tone(370, 190, 0.095, 0.045)
      return
    }
    if (source === 'self') tone(1060, 540, 0.12, 0.045, 'triangle')
    if (contact === 'bounce') {
      tone(1320, 720, 0.19, 0.075, 'triangle')
      tone(1830, 1080, 0.125, 0.035)
    } else if (contact === 'enemy') {
      tone(620, 230, 0.16, 0.085, 'triangle')
    } else if (contact === 'player') {
      tone(330, 115, 0.18, 0.095, 'triangle')
    } else if (contact === 'armor' || contact === 'shield') {
      tone(710, 280, 0.13, 0.065, 'triangle')
    } else {
      tone(170, 80, 0.085, 0.047)
    }
  }

  return { unlock, shot, warning, impact, auxiliary, ui }
}
