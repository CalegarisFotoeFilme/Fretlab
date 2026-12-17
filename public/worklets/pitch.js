// Pitch bend e vibrato por fora de um motor que não os trata (Dexed/webdx7).
// Vibrato: atraso curto modulado por uma senoide. Bend: deslocador de altura de duas cabeças de
// leitura com crossfade; com bend zero, passa o som direto (sem coloração).
class FretlabPitch extends AudioWorkletProcessor {
  constructor() {
    super()
    this.size = 1 << 15
    this.bufs = [new Float32Array(this.size), new Float32Array(this.size)]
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
  read(buf, d) {
    const pos = this.w - d
    const i = Math.floor(pos)
    const f = pos - i
    const m = this.size - 1
    return buf[i & m] * (1 - f) + buf[(i + 1) & m] * f
  }
  process(inputs, outputs) {
    const outs = outputs[0]
    if (!outs[0]) return true
    const ins = inputs[0] || []
    const chans = Math.min(outs.length, 2)
    const sr = sampleRate
    const base = sr * 0.004
    // vibrato: amplitude do atraso para a profundidade pedida
    const w = 2 * Math.PI * this.rate
    const amp = ((this.vib * Math.LN2) / 1200 / w) * sr
    const n = outs[0].length
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < chans; c++) {
        const src = ins[c] || ins[0]
        this.bufs[c][this.w & (this.size - 1)] = src ? src[i] : 0
      }
      this.cur += (this.bend - this.cur) * 0.002
      const wantWet = Math.abs(this.cur) > 0.5 ? 1 : 0
      this.wet += (wantWet - this.wet) * 0.002
      this.lfo += w / sr
      if (this.lfo > 2 * Math.PI) this.lfo -= 2 * Math.PI
      const vd = base + amp * (1 + Math.sin(this.lfo))
      let p1 = 0
      let p2 = 0
      if (this.wet > 0.0005) {
        const r = Math.pow(2, this.cur / 1200)
        this.phase += (1 - r) / this.win
        this.phase -= Math.floor(this.phase)
        p1 = this.phase
        p2 = (this.phase + 0.5) % 1
      }
      for (let c = 0; c < chans; c++) {
        const buf = this.bufs[c]
        const dry = this.read(buf, vd)
        let y = dry
        if (this.wet > 0.0005) {
          const g1 = Math.sin(Math.PI * p1)
          const g2 = Math.sin(Math.PI * p2)
          const s = this.read(buf, vd + p1 * this.win + 2) * g1 * g1 + this.read(buf, vd + p2 * this.win + 2) * g2 * g2
          y = dry * (1 - this.wet) + s * this.wet
        }
        outs[c][i] = y
      }
      this.w++
    }
    return true
  }
}
registerProcessor('fretlab-pitch', FretlabPitch)
