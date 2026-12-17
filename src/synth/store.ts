import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { PitchClass, ScaleId } from '../theory/notes'
import { DEFAULT_SOUND, type SoundParams } from './engine'
import { DEFAULT_BUTTONS, type ButtonMap } from './input'
import { newFx, type FxSlot, type ModTarget } from './fx'
import { DEFAULT_JOYSTICK, type JoystickMap, type SynthChord } from './theory'

export type SynthMode = 'chords' | 'lead' | 'bass'
export const MODES: { value: SynthMode; label: string }[] = [
  { value: 'chords', label: 'Acordes' },
  { value: 'lead', label: 'Synth lead' },
  { value: 'bass', label: 'Synth bass' },
]

/** Som de cada modo (timbre e parâmetros), para trocar de modo sem perder o ajuste. */
export interface ModeSound {
  patchId: string
  sound: SoundParams
}

export const MODE_DEFAULTS: Record<SynthMode, ModeSound> = {
  chords: { patchId: 'osc:fm', sound: { ...DEFAULT_SOUND, attack: 0.01, decay: 0.6, sustain: 0.6, release: 0.5, cutoff: 7000, glide: 0 } },
  lead: { patchId: 'osc:sawtooth', sound: { ...DEFAULT_SOUND, attack: 0.005, decay: 0.2, sustain: 0.8, release: 0.15, cutoff: 4500, resonance: 3, glide: 0.08, portamento: true } },
  bass: { patchId: 'sf:38', sound: { ...DEFAULT_SOUND, attack: 0.003, decay: 0.25, sustain: 0.7, release: 0.08, cutoff: 1800, resonance: 4, glide: 0.04, portamento: true } },
}

interface SynthState {
  mode: SynthMode
  key: PitchClass
  scale: ScaleId
  /** oitava relativa (-2..+2) */
  octave: number
  /** acordes: fundamental uma oitava abaixo do acorde */
  bassNote: boolean
  sounds: Record<SynthMode, ModeSound>
  /** tipo de acorde de cada tecla (null = o do campo harmônico) */
  keyChords: (SynthChord | null)[]
  joystick: JoystickMap
  /** drone: um toque segura a nota/acorde; o segundo toque na mesma tecla some num fade */
  drone: boolean
  /** segundos do fade do drone */
  droneFade: number
  /** controle escolhido ("auto" = qualquer um que estiver conectado) */
  gamepad: string
  /** o que cada botão do controle faz */
  buttons: ButtonMap
  /** pedais de efeito, em ordem */
  fx: FxSlot[]
  /** MIDI (Windows): entrada ("all", "none" ou porta) e saída ("none" ou porta) */
  midiIn: string
  midiOut: string
  /** o que o modulation comanda */
  modTarget: ModTarget
  set: (p: Partial<Omit<SynthState, 'set'>>) => void
}

export const useSynth = create<SynthState>()(
  persist(
    (set) => ({
      mode: 'chords',
      key: 0,
      scale: 'major',
      octave: 0,
      bassNote: true,
      sounds: MODE_DEFAULTS,
      keyChords: Array(8).fill(null),
      joystick: DEFAULT_JOYSTICK,
      drone: false,
      droneFade: 2.5,
      gamepad: 'auto',
      buttons: DEFAULT_BUTTONS,
      fx: [newFx('reverb')],
      midiIn: 'all',
      midiOut: 'none',
      modTarget: 'vibrato',
      set: (p) => set(p),
    }),
    { name: 'fretlab-synth' },
  ),
)

/** O que um setup guarda (a escolha do controle e o mapa de botões ficam de fora: são do aparelho). */
export const SNAPSHOT_KEYS = ['mode', 'key', 'scale', 'octave', 'bassNote', 'sounds', 'keyChords', 'joystick', 'drone', 'droneFade', 'fx', 'modTarget'] as const
export type SynthSnapshot = Pick<SynthState, (typeof SNAPSHOT_KEYS)[number]>

export function snapshotSynth(): SynthSnapshot {
  const s = useSynth.getState()
  return structuredClone(Object.fromEntries(SNAPSHOT_KEYS.map((k) => [k, s[k]]))) as SynthSnapshot
}

/** Aplica um setup (só os campos conhecidos; setups antigos sem algum campo mantêm o atual). */
export function applySnapshot(data: Partial<SynthSnapshot>) {
  const p = Object.fromEntries(SNAPSHOT_KEYS.filter((k) => data[k] !== undefined).map((k) => [k, structuredClone(data[k])]))
  useSynth.getState().set(p)
}

/** Volta tudo (menos controle e botões) ao padrão de fábrica. */
export function resetSynth() {
  useSynth.getState().set({
    mode: 'chords', key: 0, scale: 'major', octave: 0, bassNote: true, sounds: MODE_DEFAULTS,
    keyChords: Array(8).fill(null), joystick: DEFAULT_JOYSTICK, drone: false, droneFade: 2.5, fx: [newFx('reverb')], modTarget: 'vibrato',
  })
}
