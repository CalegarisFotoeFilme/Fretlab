import { mod12, pcName, SCALES, type PitchClass, type ScaleId } from '../theory/notes'

/*
  Teoria do Synth Lab: os acordes das 8 teclas (7 graus da escala + a tônica uma oitava acima),
  o tipo de acorde escolhido pelo analógico (8 direções) e as notas dos modos lead e bass.
  Puro, sem áudio, para testar.
*/

/** Tipos de acorde do instrumento (intervalos a partir da fundamental). */
export const SYNTH_CHORDS = {
  maj: { symbol: '', name: 'Maior', formula: [0, 4, 7] },
  min: { symbol: 'm', name: 'Menor', formula: [0, 3, 7] },
  dim: { symbol: '°', name: 'Diminuto', formula: [0, 3, 6] },
  aug: { symbol: '+', name: 'Aumentado', formula: [0, 4, 8] },
  sus2: { symbol: 'sus2', name: 'Sus2', formula: [0, 2, 7] },
  sus4: { symbol: 'sus4', name: 'Sus4', formula: [0, 5, 7] },
  six: { symbol: '6', name: 'Com sexta', formula: [0, 4, 7, 9] },
  m6: { symbol: 'm6', name: 'Menor com sexta', formula: [0, 3, 7, 9] },
  dom7: { symbol: '7', name: 'Com sétima', formula: [0, 4, 7, 10] },
  maj7: { symbol: '7M', name: 'Sétima maior', formula: [0, 4, 7, 11] },
  min7: { symbol: 'm7', name: 'Menor com sétima', formula: [0, 3, 7, 10] },
  m7b5: { symbol: 'm7(b5)', name: 'Meio-diminuto', formula: [0, 3, 6, 10] },
  dim7: { symbol: '°7', name: 'Diminuto com sétima', formula: [0, 3, 6, 9] },
  add9: { symbol: 'add9', name: 'Com nona', formula: [0, 4, 7, 14] },
  madd9: { symbol: 'm(add9)', name: 'Menor com nona', formula: [0, 3, 7, 14] },
  pow: { symbol: '5', name: 'Power chord', formula: [0, 7, 12] },
} as const
export type SynthChord = keyof typeof SYNTH_CHORDS

/** As 8 direções do analógico, no sentido horário a partir de cima. */
export const DIRECTIONS = ['up', 'upright', 'right', 'downright', 'down', 'downleft', 'left', 'upleft'] as const
export type Direction = (typeof DIRECTIONS)[number]
export const DIRECTION_ARROW: Record<Direction, string> = { up: '↑', upright: '↗', right: '→', downright: '↘', down: '↓', downleft: '↙', left: '←', upleft: '↖' }

/** Família do acorde da tecla (decide qual mapa do analógico vale). */
export type ChordFamily = 'maj' | 'min' | 'dim'
export type JoystickMap = Record<ChordFamily, Record<Direction, SynthChord>>

/** Mapa padrão do analógico: cada família de acorde ganha 8 variações. */
export const DEFAULT_JOYSTICK: JoystickMap = {
  maj: { up: 'min', upright: 'dom7', right: 'six', downright: 'maj7', down: 'sus4', downleft: 'add9', left: 'sus2', upleft: 'aug' },
  min: { up: 'maj', upright: 'dom7', right: 'dim', downright: 'min7', down: 'sus4', downleft: 'madd9', left: 'sus2', upleft: 'aug' },
  dim: { up: 'min', upright: 'dom7', right: 'dim7', downright: 'm7b5', down: 'sus4', downleft: 'maj', left: 'sus2', upleft: 'aug' },
}

export const familyOf = (q: SynthChord): ChordFamily => (q === 'dim' || q === 'dim7' || q === 'm7b5' ? 'dim' : (SYNTH_CHORDS[q].formula as readonly number[]).includes(3) ? 'min' : 'maj')

/** Escalas de 7 notas (as que formam campo harmônico de tríades). */
export const CHORD_SCALES = (Object.keys(SCALES) as ScaleId[]).filter((s) => SCALES[s].steps.length === 7)

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']

export interface KeyChord {
  /** 0..7 (7 = tônica uma oitava acima) */
  index: number
  roman: string
  root: PitchClass
  quality: SynthChord
}

/** Os 8 acordes diatônicos da escala (tríades), com a tônica repetida no fim. */
export function scaleChords(key: PitchClass, scale: ScaleId): KeyChord[] {
  const steps = SCALES[scale].steps as readonly number[]
  const n = steps.length
  const at = (i: number) => steps[i % n] + 12 * Math.floor(i / n)
  return Array.from({ length: 8 }, (_, index) => {
    const i = index % 7
    const third = at(i + 2) - at(i)
    const fifth = at(i + 4) - at(i)
    const quality: SynthChord = fifth === 6 ? 'dim' : fifth === 8 ? 'aug' : third === 3 ? 'min' : 'maj'
    const base = quality === 'maj' || quality === 'aug' ? ROMAN[i] : ROMAN[i].toLowerCase()
    return { index, roman: base + (quality === 'dim' ? '°' : quality === 'aug' ? '+' : '') + (index === 7 ? "'" : ''), root: mod12(key + steps[i]), quality }
  })
}

/** Tipo do acorde com o analógico numa direção (ou o da própria tecla, no centro). */
export function modifiedQuality(base: SynthChord, dir: Direction | null, map: JoystickMap = DEFAULT_JOYSTICK): SynthChord {
  return dir ? map[familyOf(base)][dir] : base
}

export const chordLabel = (root: PitchClass, q: SynthChord, flats = false) => pcName(root, flats) + SYNTH_CHORDS[q].symbol

/**
 * Notas MIDI do acorde perto de `center` (condução de vozes: a inversão mais próxima do acorde
 * anterior). `bass` acrescenta a fundamental uma oitava abaixo do acorde.
 */
export function voiceChord(root: PitchClass, q: SynthChord, center: number, bass = true): number[] {
  const f = SYNTH_CHORDS[q].formula as readonly number[]
  let best: number[] = []
  let bestCost = Infinity
  // todas as inversões em volta do centro; escolhe a de notas mais próximas dele
  const c = Math.round(center)
  for (let base = c - 18; base <= c + 6; base++) {
    if (mod12(base) !== root) continue
    for (let inv = 0; inv < f.length; inv++) {
      const notes = f.map((s, i) => base + s + (i < inv ? 12 : 0)).sort((a, b) => a - b)
      const mid = (notes[0] + notes[notes.length - 1]) / 2
      const cost = Math.abs(mid - center)
      if (cost < bestCost) {
        bestCost = cost
        best = notes
      }
    }
  }
  if (bass) {
    let b = best[0] - 12
    while (mod12(b) !== root) b--
    return [b, ...best]
  }
  return best
}

/** Nota do grau `index` (0..7…) da escala, a partir da tônica na oitava `baseMidi`. Escalas menores que 7 notas continuam na oitava de cima. */
export function scaleNote(key: PitchClass, scale: ScaleId, index: number, baseMidi: number): number {
  const steps = SCALES[scale].steps as readonly number[]
  const n = steps.length
  const root = baseMidi + mod12(key - mod12(baseMidi))
  return root + steps[index % n] + 12 * Math.floor(index / n)
}

/** Grau e nome curto da nota no modo lead/bass, para a tecla (ex.: "1", "b3"). */
export function degreeLabel(scale: ScaleId, index: number): string {
  const steps = SCALES[scale].steps as readonly number[]
  const s = steps[index % steps.length]
  const names = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7']
  return index >= steps.length && s === 0 ? '8' : names[s]
}
