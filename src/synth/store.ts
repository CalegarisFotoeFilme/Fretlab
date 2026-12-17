import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { PitchClass, ScaleId } from '../theory/notes'
import { DEFAULT_SOUND, type SoundParams } from './engine'
import { DEFAULT_BUTTONS, type ButtonMap } from './input'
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
      set: (p) => set(p),
    }),
    { name: 'fretlab-synth' },
  ),
)
