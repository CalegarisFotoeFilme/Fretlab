import { describe, expect, it } from 'vitest'
import { arrowsDirection, buttonChanges, deadzone, stickDirection } from './input'

describe('Synth Lab: entradas', () => {
  it('analógico em 8 direções, com zona morta', () => {
    expect(stickDirection(0, 0)).toBeNull()
    expect(stickDirection(0.2, -0.2)).toBeNull()
    expect(stickDirection(0, -1)).toBe('up')
    expect(stickDirection(1, 0)).toBe('right')
    expect(stickDirection(0, 1)).toBe('down')
    expect(stickDirection(-1, 0)).toBe('left')
    expect(stickDirection(0.7, -0.7)).toBe('upright')
    expect(stickDirection(-0.7, 0.7)).toBe('downleft')
  })
  it('setas combinadas viram diagonais', () => {
    expect(arrowsDirection(new Set(['ArrowUp', 'ArrowRight']))).toBe('upright')
    expect(arrowsDirection(new Set(['ArrowDown']))).toBe('down')
    expect(arrowsDirection(new Set())).toBeNull()
  })
  it('botões apertados e soltos entre duas leituras', () => {
    expect(buttonChanges([false, true, false], [true, false, false])).toEqual({ down: [0], up: [1] })
  })
  it('rodas voltam a zero perto do centro', () => {
    expect(deadzone(0.05)).toBe(0)
    expect(deadzone(1)).toBeCloseTo(1)
    expect(deadzone(-1)).toBeCloseTo(-1)
  })
})

describe('Synth Lab: mapa de botões', () => {
  it('padrão: 8 teclas nos botões de frente e ombro, L3 = drone, R3 = sustentar', async () => {
    const { DEFAULT_BUTTONS, buttonFor } = await import('./input')
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => buttonFor(DEFAULT_BUTTONS, i))).toEqual(['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT'])
    expect(DEFAULT_BUTTONS[10]).toBe('drone')
    expect(DEFAULT_BUTTONS[11]).toBe('sustain')
  })
})

describe('Synth Lab: MIDI', () => {
  it('decodifica nota, nota com velocidade 0, bend e modulação', async () => {
    const { parseMidi } = await import('./midi')
    expect(parseMidi([0x90, 60, 100])).toEqual({ kind: 'on', note: 60, vel: 100 })
    expect(parseMidi([0x91, 60, 0])).toEqual({ kind: 'off', note: 60, vel: 0 })
    expect(parseMidi([0xe0, 0, 64])).toEqual({ kind: 'bend', value: 0 })
    expect(parseMidi([0xb0, 1, 127])).toEqual({ kind: 'mod', value: 1 })
    expect(parseMidi([0xb0, 7, 127])).toBeNull()
  })
})

describe('Synth Lab: Learn', () => {
  it('o botão aprendido passa a fazer a função; o antigo dela fica livre', async () => {
    const { DEFAULT_BUTTONS, learnButton, buttonsFor } = await import('./input')
    // L3 (10) era drone; aprender "drone" no botão A (0)
    const m = learnButton(DEFAULT_BUTTONS, 'drone', 0)
    expect(m[0]).toBe('drone')
    expect(m[10]).toBeUndefined()
    expect(buttonsFor(m, 'drone')).toEqual(['A'])
    // a tecla 1 perdeu o botão A
    expect(buttonsFor(m, 0)).toEqual([])
  })
})

describe('Synth Lab: modulation nos pedais', () => {
  it('vai do valor do botão até o máximo', async () => {
    const { modulated, FX_DEFS, parseFxTarget, fxTarget } = await import('./fx')
    const mix = FX_DEFS.delay.params.find((p) => p.key === 'mix')!
    expect(modulated(mix, 0.2, 0)).toBe(0.2)
    expect(modulated(mix, 0.2, 1)).toBeCloseTo(1)
    const tone = FX_DEFS.delay.params.find((p) => p.key === 'tone')!
    expect(modulated(tone, 1000, 1)).toBeCloseTo(12000)
    expect(parseFxTarget(fxTarget('delay-ab', 'mix'))).toEqual({ id: 'delay-ab', key: 'mix' })
    expect(parseFxTarget('vibrato')).toBeNull()
  })
})
