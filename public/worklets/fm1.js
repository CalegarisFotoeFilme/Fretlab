// SPDX-License-Identifier: GPL-3.0-only
// Motores do M-VAVE FM-1 no Synth Lab: o firmware inteiro (OberVave ou FMini-1) compilado para WebAssembly,
// rodando num aparelho simulado. O firmware só roda a 44,1 kHz: este processador pede quadros a ele e
// converte para a taxa do AudioContext (interpolação linear). Notas, bend, modulation e troca de programa
// entram como mensagens MIDI. Baseado nos worklets dos próprios projetos (GPL-3.0).
const FS = 44100
const CHUNK = 256

class FretlabFm1 extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ex = null
    this.kind = ''
    this.l = new Float32Array(4096)
    this.r = new Float32Array(4096)
    this.have = 0 // quadros no buffer
    this.pos = 0 // posição fracionária de leitura
    this.port.onmessage = (e) => this.onMessage(e.data)
  }

  async onMessage(m) {
    if (m.type === 'load') {
      try {
        const { instance } = await WebAssembly.instantiate(m.wasm, {})
        const ex = instance.exports
        if (m.kind === 'obervave') {
          if (ex.sim_init(FS) !== 0) throw new Error('sim_init falhou')
          ex.sim_master(1024)
        } else {
          ex._initialize()
          ex.web_nor_erase()
          ex.web_master(1023)
          ex.web_boot()
        }
        this.kind = m.kind
        this.ex = ex
        // o firmware leva um tempo para ligar (tela de abertura, carregar o programa): roda ~0,6 s do
        // aparelho antes, para a primeira nota não se perder
        const boot = m.kind === 'obervave' ? 2.5 : 0.6
        for (let i = 0; i < Math.ceil((FS * boot) / 1024); i++) {
          this.pull(1024)
          this.have = 0
        }
        this.port.postMessage({ type: 'ready', boot })
      } catch (err) {
        this.port.postMessage({ type: 'error', message: String((err && err.message) || err) })
      }
      return
    }
    if (m.type === 'midi' && this.ex) {
      if (this.kind === 'obervave') this.ex.sim_midi(m.data[0], m.data[1], m.data[2])
      else this.ex.web_midi(m.data[0], m.data[1], m.data[2])
    }
  }

  /** Acrescenta `n` quadros do firmware ao buffer. */
  pull(n) {
    const ex = this.ex
    let pl, pr
    if (this.kind === 'obervave') {
      ex.sim_render(n)
      pl = ex.sim_out_l()
      pr = ex.sim_out_r()
    } else {
      ex.web_render(n)
      pl = ex.web_out_l()
      pr = ex.web_out_r()
    }
    const mem = ex.memory.buffer
    this.l.set(new Float32Array(mem, pl, n), this.have)
    this.r.set(new Float32Array(mem, pr, n), this.have)
    this.have += n
  }

  process(inputs, outputs) {
    const out = outputs[0]
    if (!this.ex || !out[0]) return true
    const n = out[0].length
    const step = FS / sampleRate
    // quadros necessários para este bloco (mais um para interpolar)
    const need = Math.ceil(this.pos + n * step) + 2
    while (this.have < need) this.pull(CHUNK)
    const L = out[0]
    const R = out[1] || null
    let p = this.pos
    for (let i = 0; i < n; i++) {
      const k = Math.floor(p)
      const f = p - k
      L[i] = this.l[k] + (this.l[k + 1] - this.l[k]) * f
      if (R) R[i] = this.r[k] + (this.r[k + 1] - this.r[k]) * f
      p += step
    }
    // descarta o que já foi lido
    const used = Math.floor(p)
    this.l.copyWithin(0, used, this.have)
    this.r.copyWithin(0, used, this.have)
    this.have -= used
    this.pos = p - used
    return true
  }
}
registerProcessor('fretlab-fm1', FretlabFm1)
