import { describe, expect, it } from 'vitest'
import { mod12 } from '../theory/notes'
import { DEFAULT_JOYSTICK, SYNTH_CHORDS, modifiedQuality, scaleChords, scaleNote, voiceChord, degreeLabel } from './theory'

describe('Synth Lab: teoria', () => {
  it('as 8 teclas de Dó maior: C Dm Em F G Am B° e C de novo', () => {
    const ch = scaleChords(0, 'major')
    expect(ch.map((c) => [c.root, c.quality])).toEqual([[0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [9, 'min'], [11, 'dim'], [0, 'maj']])
    expect(ch.map((c) => c.roman)).toEqual(['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°', "I'"])
  })
  it('Lá menor: i ii° III iv v VI VII', () => {
    expect(scaleChords(9, 'minor').slice(0, 7).map((c) => c.quality)).toEqual(['min', 'dim', 'maj', 'min', 'min', 'maj', 'maj'])
  })
  it('o analógico muda o tipo conforme a família do acorde', () => {
    expect(modifiedQuality('maj', null)).toBe('maj')
    expect(modifiedQuality('maj', 'down')).toBe('sus4')
    expect(modifiedQuality('min', 'up')).toBe('maj')
    expect(modifiedQuality('dim', 'downright')).toBe('m7b5')
    // todo mapa cobre as 8 direções com acordes que existem
    for (const fam of Object.values(DEFAULT_JOYSTICK)) for (const q of Object.values(fam)) expect(SYNTH_CHORDS[q]).toBeDefined()
  })
  it('voicing: só notas do acorde, perto do centro, com o baixo na fundamental', () => {
    for (let root = 0; root < 12; root++)
      for (const q of Object.keys(SYNTH_CHORDS) as (keyof typeof SYNTH_CHORDS)[]) {
        const notes = voiceChord(root, q, 62)
        expect(mod12(notes[0])).toBe(root)
        const pcs = (SYNTH_CHORDS[q].formula as readonly number[]).map((s) => mod12(root + s))
        for (const n of notes) expect(pcs).toContain(mod12(n))
        const upper = notes.slice(1)
        expect(Math.abs((upper[0] + upper[upper.length - 1]) / 2 - 62)).toBeLessThanOrEqual(7)
      }
  })
  it('acordes seguidos não saltam mais de uma oitava', () => {
    const a = voiceChord(0, 'maj', 62, false)
    const b = voiceChord(5, 'maj', (a[0] + a[a.length - 1]) / 2, false)
    expect(Math.abs(b[0] - a[0])).toBeLessThanOrEqual(12)
  })
  it('notas da escala para lead e bass, a 8ª tecla é a oitava', () => {
    expect([0, 1, 2, 7].map((i) => scaleNote(0, 'major', i, 60))).toEqual([60, 62, 64, 72])
    expect(scaleNote(9, 'minorPentatonic', 5, 48)).toBe(57 + 12)
    expect(degreeLabel('major', 7)).toBe('8')
    expect(degreeLabel('minor', 2)).toBe('b3')
  })
})
