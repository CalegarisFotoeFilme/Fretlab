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
  /** nome do preset em uso (se veio de um) */
  preset?: string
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
  /** último som ajustado de cada timbre (envelope, filtro…) */
  patchSounds: Record<string, SoundParams>
  /** variação da força de cada toque (0 = sempre igual, 1 = bem variada) */
  humanize: number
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
      patchSounds: {},
      humanize: 0.5,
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

// ---------- som de cada timbre ----------

/** Envelope e filtro típicos de cada família do General MIDI (programa 0..127). */
function gmSound(program: number, base: SoundParams): SoundParams {
  const f = Math.floor(program / 8)
  const s = (p: Partial<SoundParams>) => ({ ...base, cutoff: 16000, resonance: 1, ...p })
  switch (f) {
    case 0: // pianos
      return s({ attack: 0.003, decay: 1.6, sustain: 0.25, release: 0.6 })
    case 1: // percussão cromática (vibrafone, sinos…)
      return s({ attack: 0.002, decay: 1.2, sustain: 0.15, release: 0.9 })
    case 2: // órgãos
      return s({ attack: 0.01, decay: 0.1, sustain: 0.95, release: 0.12 })
    case 3: // violões e guitarras
      return s({ attack: 0.003, decay: 1.3, sustain: 0.3, release: 0.4 })
    case 4: // baixos
      return s({ attack: 0.003, decay: 0.7, sustain: 0.5, release: 0.12 })
    case 5:
    case 6: // cordas e conjuntos
      return s({ attack: 0.12, decay: 0.4, sustain: 0.85, release: 0.6 })
    case 7: // metais
      return s({ attack: 0.04, decay: 0.3, sustain: 0.8, release: 0.25 })
    case 8:
    case 9: // palhetas e flautas
      return s({ attack: 0.03, decay: 0.3, sustain: 0.85, release: 0.2 })
    case 10: // synth lead
      return s({ attack: 0.005, decay: 0.3, sustain: 0.8, release: 0.15 })
    case 11: // synth pad
      return s({ attack: 0.5, decay: 0.8, sustain: 0.9, release: 1.5 })
    default:
      return s({})
  }
}

/** Som inicial de um timbre: o envelope que combina com ele (motores externos: filtro aberto). */
export function defaultSoundFor(patchId: string, mode: SynthMode): SoundParams {
  const base = MODE_DEFAULTS[mode].sound
  if (patchId.startsWith('sf:')) return gmSound(Number(patchId.slice(3)), base)
  // Dexed e firmwares do FM-1 têm envelope e filtro próprios: o nosso fica neutro
  if (patchId.startsWith('dx7:') || patchId.startsWith('fm1:')) return { ...base, attack: 0.001, decay: 0.01, sustain: 1, release: 0.01, cutoff: 16000, resonance: 1 }
  if (patchId === MODE_DEFAULTS[mode].patchId) return base
  const osc: Record<string, Partial<SoundParams>> = {
    'osc:sawtooth': { attack: 0.005, decay: 0.2, sustain: 0.8, release: 0.15, cutoff: 4500, resonance: 3 },
    'osc:supersaw': { attack: 0.02, decay: 0.4, sustain: 0.8, release: 0.4, cutoff: 6000, resonance: 1.5 },
    'osc:square': { attack: 0.005, decay: 0.2, sustain: 0.75, release: 0.15, cutoff: 3500, resonance: 2 },
    'osc:triangle': { attack: 0.005, decay: 0.3, sustain: 0.8, release: 0.2, cutoff: 9000, resonance: 1 },
    'osc:sine': { attack: 0.005, decay: 0.3, sustain: 0.9, release: 0.12, cutoff: 9000, resonance: 1 },
    'osc:fm': { attack: 0.01, decay: 0.6, sustain: 0.6, release: 0.5, cutoff: 7000, resonance: 1 },
  }
  return { ...base, ...osc[patchId] }
}

/** Motores com envelope próprio (o ADSR daqui não se aplica). */
export const hasOwnEnvelope = (patchId: string) => patchId.startsWith('dx7:') || patchId.startsWith('fm1:')

/**
 * Troca o timbre de um modo: vem o som que esse timbre tinha (o último ajuste dele) ou o padrão
 * dele. O volume e o portamento do modo continuam.
 */
export function selectPatch(patchId: string, mode = useSynth.getState().mode, sound?: SoundParams, preset?: string) {
  const s = useSynth.getState()
  const cur = s.sounds[mode]
  const next = sound ?? s.patchSounds?.[patchId] ?? defaultSoundFor(patchId, mode)
  s.set({
    sounds: {
      ...s.sounds,
      [mode]: { patchId, preset, sound: { ...next, volume: cur.sound.volume, portamento: cur.sound.portamento, glide: cur.sound.glide } },
    },
  })
}

/** Ajusta o som do modo atual e guarda como o som desse timbre. */
export function setModeSound(p: Partial<SoundParams>) {
  const s = useSynth.getState()
  const ms = s.sounds[s.mode]
  const sound = { ...ms.sound, ...p }
  s.set({ sounds: { ...s.sounds, [s.mode]: { ...ms, sound } }, patchSounds: { ...s.patchSounds, [ms.patchId]: sound } })
}
