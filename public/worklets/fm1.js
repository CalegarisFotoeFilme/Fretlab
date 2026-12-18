// SPDX-License-Identifier: GPL-3.0-only
// Motores do M-VAVE FM-1 no Synth Lab: o firmware inteiro (OberVave ou FMini-1) compilado para WebAssembly,
// rodando num aparelho simulado. O firmware só roda a 44,1 kHz: este processador pede quadros a ele e
// converte para a taxa do AudioContext (interpolação linear). Notas, bend, modulation e troca de programa
// entram como mensagens MIDI. Baseado nos worklets dos próprios projetos (GPL-3.0).
const FS = 44100
const CHUNK = 256
// botões do painel, pelo nome impresso: índice no OberVave (sim_button) e bit no FMini-1 (web_buttons)
const BTN_OBV = { 'OCT-': 0, 'OCT+': 1, FX: 2, SEL: 3, ENV: 4, LFO: 5, EDIT: 6, GLO: 7, HOME: 8, SAVE: 9, ARP: 10, SEQ: 11, PLAY: 12, REC: 13 }
const BTN_FMI = { FX: 0, SEL: 1, ENV: 2, LFO: 3, EDIT: 4, GLO: 5, HOME: 6, SAVE: 7, ARP: 8, SEQ: 9, PLAY: 10, REC: 11, 'OCT-': 12, 'OCT+': 13 }
// knobs (encoders): OberVave sim_enc, FMini-1 web_enc (por função)
const ENC_OBV = { SELECT: 0, ALGORITHM: 1, 'KNOB 1': 2, 'KNOB 2': 3, 'KNOB 3': 4, 'KNOB 4': 5, PRESETS: 6 }
const ENC_FMI = { SELECT: 0, ALGORITHM: 1, PRESETS: 2, 'KNOB 1': 3, 'KNOB 2': 4, 'KNOB 3': 5, 'KNOB 4': 6 }
// FMini-1: a memória que a página guarda (setores do flash com dados do usuário)
const FMI_AREAS = [[0x97000, 0xe0000], [0xe5000, 0xe8000], [0xfc000, 0x100000]]
const HOLD_MS = 24

class FretlabFm1 extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ex = null
    this.kind = ''
    this.l = new Float32Array(4096)
    this.r = new Float32Array(4096)
    this.have = 0 // quadros no buffer
    this.pos = 0 // posição fracionária de leitura
    this.screen = false // mandar a tela para a página
    this.lastFrame = 0
    this.lastStore = 0
    this.fbKey = -1
    this.ledKey = -1
    this.storeKey = -1
    this.mask = 0 // FMini-1: botões apertados (por nome)
    this.queue = [] // FMini-1: cada mudança de botão fica >= HOLD_MS no aparelho
    this.nextOk = 0
    this.port.onmessage = (e) => this.onMessage(e.data)
  }

  async onMessage(m) {
    if (m.type === 'load') {
      try {
        const { instance } = await WebAssembly.instantiate(m.wasm, {})
        const ex = instance.exports
        if (m.kind === 'obervave') {
          // memória salva (programas, ajustes, padrões) antes de ligar
          const size = ex.sim_blob_size()
          if (m.store && m.store.byteLength === 9 * size) {
            const src = new Uint8Array(m.store)
            for (let i = 0; i < 9; i++) new Uint8Array(ex.memory.buffer, ex.sim_blob(i), size).set(src.subarray(i * size, (i + 1) * size))
          }
          if (ex.sim_init(FS) !== 0) throw new Error('sim_init falhou')
          ex.sim_master(1024)
          this.storeKey = ex.sim_store_hash()
        } else {
          ex._initialize()
          ex.web_nor_erase()
          if (m.store) {
            const nor = new Uint8Array(ex.memory.buffer, ex.web_nor(), ex.web_nor_size())
            for (const [k, v] of Object.entries(m.store)) {
              const off = +k
              if (v.byteLength === 4096 && FMI_AREAS.some(([a, b]) => off >= a && off + 4096 <= b)) nor.set(new Uint8Array(v), off)
            }
          }
          ex.web_master(1023)
          ex.web_boot()
          this.storeKey = ex.web_flash_writes_count()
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
    const ex = this.ex
    if (!ex) return
    const obv = this.kind === 'obervave'
    if (m.type === 'midi') {
      if (obv) ex.sim_midi(m.data[0], m.data[1], m.data[2])
      else ex.web_midi(m.data[0], m.data[1], m.data[2])
    } else if (m.type === 'screen') {
      this.screen = !!m.on
      this.fbKey = this.ledKey = -1
    } else if (m.type === 'button') {
      if (obv) {
        if (BTN_OBV[m.name] !== undefined) ex.sim_button(BTN_OBV[m.name], m.down ? 1 : 0)
      } else if (BTN_FMI[m.name] !== undefined) {
        const bit = 1 << BTN_FMI[m.name]
        this.mask = m.down ? this.mask | bit : this.mask & ~bit
        this.queue.push(this.mask)
      }
    } else if (m.type === 'enc') {
      if (obv) {
        if (ENC_OBV[m.name] !== undefined) ex.sim_enc(ENC_OBV[m.name], m.n | 0)
      } else if (ENC_FMI[m.name] !== undefined) ex.web_enc(ENC_FMI[m.name], m.n | 0)
    }
  }

  /** Tela (RGB565 240x240) e botões acesos, quando mudam. */
  publish() {
    const ex = this.ex
    const obv = this.kind === 'obervave'
    const msg = { type: 'frame' }
    const tr = []
    const fk = obv ? ex.sim_fb_hash() : ex.web_screen_draws()
    if (fk !== this.fbKey) {
      this.fbKey = fk
      msg.fb = new Uint16Array(ex.memory.buffer, obv ? ex.sim_fb() : ex.web_screen(), 240 * 240).slice()
      tr.push(msg.fb.buffer)
    }
    const leds = obv ? ex.sim_leds_buttons() : ex.web_lit_buttons()
    if (leds !== this.ledKey) {
      this.ledKey = leds
      const names = Object.entries(obv ? BTN_OBV : BTN_FMI)
      msg.lit = names.filter(([, b]) => (leds >> b) & 1).map(([n]) => n)
    }
    if (msg.fb || msg.lit) this.port.postMessage(msg, tr)
  }

  /** Memória do aparelho: quando um SAVE muda, vai para a página guardar. */
  saveStore() {
    const ex = this.ex
    if (this.kind === 'obervave') {
      const h = ex.sim_store_hash()
      if (h === this.storeKey) return
      this.storeKey = h
      const size = ex.sim_blob_size()
      const all = new Uint8Array(9 * size)
      for (let i = 0; i < 9; i++) all.set(new Uint8Array(ex.memory.buffer, ex.sim_blob(i), size), i * size)
      this.port.postMessage({ type: 'store', data: all.buffer }, [all.buffer])
    } else {
      const w = ex.web_flash_writes_count()
      if (w === this.storeKey) return
      this.storeKey = w
      const nor = new Uint8Array(ex.memory.buffer, ex.web_nor(), ex.web_nor_size())
      const out = {}
      for (const [a, b] of FMI_AREAS)
        for (let off = a; off < b; off += 4096) {
          const sec = nor.subarray(off, off + 4096)
          if (sec.some((v) => v !== 0xff)) out[off] = sec.slice().buffer
        }
      this.port.postMessage({ type: 'store', data: out })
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
    // FMini-1: o aparelho lê os botões uma vez por quadro; cada mudança fica um tempo mínimo
    if (this.queue.length) {
      const now = this.ex.web_now_ms()
      while (this.queue.length && now - this.nextOk >= 0) {
        this.ex.web_buttons(this.queue.shift() >>> 0)
        this.nextOk = now + HOLD_MS
      }
    }
    if (this.screen && currentTime - this.lastFrame >= 1 / 30) {
      this.lastFrame = currentTime
      this.publish()
    }
    if (currentTime - this.lastStore >= 1) {
      this.lastStore = currentTime
      this.saveStore()
    }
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
