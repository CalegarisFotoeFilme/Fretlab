// Pitch bend e vibrato por fora de um motor que não os trata (Dexed/webdx7).
// Vibrato: atraso curto modulado por uma senoide. Bend: deslocador de altura de duas cabeças de
// leitura com crossfade; com bend zero, passa o som direto (sem coloração).
class FretlabPitch extends AudioWorkletProcessor {
  constructor() {
    super()
    this.size = 1 << 15
    this.buf = new Float32Array(this.size)
    this.w = 0
    this.bend = 0 // cents (alvo)
    this.cur = 0 // cents (suavizado)
    this.vib = 0 // profundidade em cents
    this.rate = 5.5
    this.lfo = 0
    this.phase = 0
    this.wet = 0 // 0 = direto, 1 = deslocador
    this.win = Math.round(sampleRate * 0.06)
    this.port.onmessage = (e) => Object.assign(this, e.data)
  }
  read(d) {
    const pos = this.w - d
    const i = Math.floor(pos)
    const f = pos - i
    const m = this.size - 1
    return this.buf[i & m] * (1 - f) + this.buf[(i + 1) & m] * f
  }
  process(inputs, outputs) {
    const inp = inputs[0][0]
    const out = outputs[0][0]
    if (!out) return true
    const sr = sampleRate
    const base = sr * 0.004
    // vibrato: amplitude do atraso para a profundidade pedida
    const w = 2 * Math.PI * this.rate
    const amp = ((this.vib * Math.LN2) / 1200 / w) * sr
    for (let n = 0; n < out.length; n++) {
      this.buf[this.w & (this.size - 1)] = inp ? inp[n] : 0
      this.cur += (this.bend - this.cur) * 0.002
      const wantWet = Math.abs(this.cur) > 0.5 ? 1 : 0
      this.wet += (wantWet - this.wet) * 0.002
      this.lfo += w / sr
      if (this.lfo > 2 * Math.PI) this.lfo -= 2 * Math.PI
      const vd = base + amp * (1 + Math.sin(this.lfo))
      const dry = this.read(vd)
      let y = dry
      if (this.wet > 0.0005) {
        const r = Math.pow(2, this.cur / 1200)
        this.phase += (1 - r) / this.win
        this.phase -= Math.floor(this.phase)
        let s = 0
        for (const p of [this.phase, (this.phase + 0.5) % 1]) {
          const g = Math.sin(Math.PI * p)
          s += this.read(vd + p * this.win + 2) * g * g
        }
        y = dry * (1 - this.wet) + s * this.wet
      }
      out[n] = y
      this.w++
    }
    return true
  }
}
registerProcessor('fretlab-pitch', FretlabPitch)
