import { describe, expect, it } from 'vitest'
import { encodeWav } from './recorder'

describe('Synth Lab: WAV', () => {
  it('cabeçalho RIFF/WAVE estéreo 16 bits com o tamanho certo', () => {
    const l = [new Float32Array([0, 0.5, -1])]
    const r = [new Float32Array([0, -0.5, 1])]
    const wav = encodeWav(l, r, 48000)
    const v = new DataView(wav.buffer)
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE')
    expect(v.getUint16(22, true)).toBe(2)
    expect(v.getUint32(24, true)).toBe(48000)
    expect(wav.length).toBe(44 + 3 * 4)
    expect(v.getInt16(44 + 4, true)).toBe(Math.trunc(0.5 * 0x7fff))
    expect(v.getInt16(44 + 8, true)).toBe(-0x7fff)
  })
})
