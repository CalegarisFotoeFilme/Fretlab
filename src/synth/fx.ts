/*
  Cadeia de efeitos do Synth Lab, como pedais em série: reverb, delay, chorus, vibrato, drive e
  tremolo. Cada pedal tem entrada/saída, mistura seca/molhada e parâmetros. A cadeia fica entre a
  saída do instrumento e o destino (e o medidor/gravador depois dela).
*/

export type FxType = 'reverb' | 'delay' | 'chorus' | 'vibrato' | 'drive' | 'tremolo'

export interface FxParamDef {
  key: string
  label: string
  min: number
  max: number
  def: number
  /** escala logarítmica (tempos, frequências) */
  log?: boolean
  /** não pode ser comandado pelo modulation (caro de recalcular) */
  noMod?: boolean
  unit: 's' | 'ms' | '%' | 'Hz' | 'x'
}

export const FX_DEFS: Record<FxType, { name: string; params: FxParamDef[] }> = {
  reverb: {
    name: 'Reverb',
    params: [
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 0.3, unit: '%' },
      { key: 'decay', label: 'Decaimento', min: 0.3, max: 12, def: 2.8, log: true, unit: 's', noMod: true },
      { key: 'predelay', label: 'Pré-delay', min: 0, max: 0.25, def: 0.02, unit: 'ms' },
      { key: 'tone', label: 'Brilho', min: 800, max: 16000, def: 6000, log: true, unit: 'Hz' },
    ],
  },
  delay: {
    name: 'Delay',
    params: [
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 0.25, unit: '%' },
      { key: 'time', label: 'Tempo', min: 0.03, max: 1.5, def: 0.36, log: true, unit: 'ms' },
      { key: 'feedback', label: 'Repetições', min: 0, max: 0.92, def: 0.4, unit: '%' },
      { key: 'tone', label: 'Brilho', min: 500, max: 12000, def: 4000, log: true, unit: 'Hz' },
    ],
  },
  chorus: {
    name: 'Chorus',
    params: [
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 0.5, unit: '%' },
      { key: 'rate', label: 'Velocidade', min: 0.05, max: 6, def: 0.8, log: true, unit: 'Hz' },
      { key: 'depth', label: 'Profundidade', min: 0.0005, max: 0.008, def: 0.003, unit: 'ms' },
    ],
  },
  vibrato: {
    name: 'Vibrato',
    params: [
      { key: 'rate', label: 'Velocidade', min: 0.5, max: 12, def: 5.5, log: true, unit: 'Hz' },
      { key: 'depth', label: 'Profundidade', min: 0.0002, max: 0.004, def: 0.0015, unit: 'ms' },
    ],
  },
  drive: {
    name: 'Drive',
    params: [
      { key: 'mix', label: 'Mix', min: 0, max: 1, def: 1, unit: '%' },
      { key: 'amount', label: 'Ganho', min: 1, max: 60, def: 8, log: true, unit: 'x' },
      { key: 'tone', label: 'Tom', min: 600, max: 14000, def: 4500, log: true, unit: 'Hz' },
      { key: 'level', label: 'Volume', min: 0.05, max: 1.5, def: 0.6, unit: '%' },
    ],
  },
  tremolo: {
    name: 'Tremolo',
    params: [
      { key: 'rate', label: 'Velocidade', min: 0.5, max: 16, def: 5, log: true, unit: 'Hz' },
      { key: 'depth', label: 'Profundidade', min: 0, max: 1, def: 0.6, unit: '%' },
    ],
  },
}

/** Um pedal na cadeia (o que fica salvo nos setups). */
export interface FxSlot {
  id: string
  type: FxType
  on: boolean
  params: Record<string, number>
}

/** O que o modulation (analógico direito ↑) comanda: vibrato, filtro ou um botão de um pedal. */
export type ModTarget = 'vibrato' | 'cutoff' | `fx:${string}:${string}`

/** Valor do parâmetro com o modulation: do valor do botão (m = 0) até o máximo (m = 1). */
export function modulated(def: FxParamDef, base: number, m: number) {
  if (m <= 0) return base
  return def.log && base > 0 ? base * (def.max / base) ** m : base + (def.max - base) * m
}

export const fxTarget = (slotId: string, key: string): ModTarget => `fx:${slotId}:${key}`
export function parseFxTarget(t: ModTarget) {
  if (!t.startsWith('fx:')) return null
  const [, id, key] = t.split(':')
  return { id, key }
}

export const newFx = (type: FxType): FxSlot => ({
  id: `${type}-${Math.random().toString(36).slice(2, 8)}`,
  type,
  on: true,
  params: Object.fromEntries(FX_DEFS[type].params.map((p) => [p.key, p.def])),
})

export function fmtFx(p: FxParamDef, v: number) {
  if (p.unit === '%') return `${Math.round(v * 100)}%`
  if (p.unit === 'ms') return v < 1 ? `${(v * 1000).toFixed(v < 0.01 ? 1 : 0)} ms` : `${v.toFixed(2)} s`
  if (p.unit === 's') return `${v.toFixed(1)} s`
  if (p.unit === 'Hz') return v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${v.toFixed(v < 10 ? 1 : 0)} Hz`
  return `${v.toFixed(1)}×`
}

// ---------- unidades de áudio ----------

interface FxUnit {
  input: GainNode
  output: GainNode
  set(params: Record<string, number>): void
  dispose(): void
}

/** Resposta ao impulso sintética (ruído com decaimento exponencial), filtrada pelo brilho. */
function impulse(ctx: BaseAudioContext, decay: number) {
  const len = Math.floor(ctx.sampleRate * Math.min(12, decay * 1.2))
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3) * Math.exp((-i / ctx.sampleRate) * (3 / decay))
  }
  return buf
}

function mixer(ctx: AudioContext) {
  const input = ctx.createGain()
  const output = ctx.createGain()
  const dry = ctx.createGain()
  const wet = ctx.createGain()
  input.connect(dry).connect(output)
  wet.connect(output)
  const setMix = (m: number) => {
    const t = ctx.currentTime
    // mistura de potência constante
    dry.gain.setTargetAtTime(Math.cos((m * Math.PI) / 2), t, 0.02)
    wet.gain.setTargetAtTime(Math.sin((m * Math.PI) / 2), t, 0.02)
  }
  return { input, output, wet, setMix }
}

function lfo(ctx: AudioContext) {
  const osc = ctx.createOscillator()
  const depth = ctx.createGain()
  osc.connect(depth)
  osc.start()
  return { osc, depth }
}

function makeUnit(ctx: AudioContext, type: FxType): FxUnit {
  const t = () => ctx.currentTime
  switch (type) {
    case 'reverb': {
      const m = mixer(ctx)
      const pre = ctx.createDelay(1)
      const conv = ctx.createConvolver()
      const tone = ctx.createBiquadFilter()
      tone.type = 'lowpass'
      m.input.connect(pre).connect(conv).connect(tone).connect(m.wet)
      let lastDecay = 0
      return {
        ...m,
        set: (p) => {
          m.setMix(p.mix)
          pre.delayTime.setTargetAtTime(p.predelay, t(), 0.02)
          tone.frequency.setTargetAtTime(p.tone, t(), 0.02)
          if (Math.abs(p.decay - lastDecay) > 0.05) {
            lastDecay = p.decay
            conv.buffer = impulse(ctx, p.decay)
          }
        },
        dispose: () => m.output.disconnect(),
      }
    }
    case 'delay': {
      const m = mixer(ctx)
      const d = ctx.createDelay(2)
      const fb = ctx.createGain()
      const tone = ctx.createBiquadFilter()
      tone.type = 'lowpass'
      m.input.connect(d).connect(tone).connect(m.wet)
      tone.connect(fb).connect(d)
      return {
        ...m,
        set: (p) => {
          m.setMix(p.mix)
          d.delayTime.setTargetAtTime(p.time, t(), 0.05)
          fb.gain.setTargetAtTime(p.feedback, t(), 0.02)
          tone.frequency.setTargetAtTime(p.tone, t(), 0.02)
        },
        dispose: () => m.output.disconnect(),
      }
    }
    case 'chorus':
    case 'vibrato': {
      // atraso curto modulado por um LFO: no chorus, misturado ao sinal seco; no vibrato, só o modulado
      const m = mixer(ctx)
      const d = ctx.createDelay(0.1)
      d.delayTime.value = type === 'chorus' ? 0.018 : 0.006
      const l = lfo(ctx)
      l.depth.connect(d.delayTime)
      m.input.connect(d).connect(m.wet)
      return {
        ...m,
        set: (p) => {
          m.setMix(type === 'vibrato' ? 1 : p.mix)
          l.osc.frequency.setTargetAtTime(p.rate, t(), 0.05)
          l.depth.gain.setTargetAtTime(p.depth, t(), 0.05)
        },
        dispose: () => {
          l.osc.stop()
          m.output.disconnect()
        },
      }
    }
    case 'drive': {
      const m = mixer(ctx)
      const shaper = ctx.createWaveShaper()
      shaper.oversample = '4x'
      const tone = ctx.createBiquadFilter()
      tone.type = 'lowpass'
      const level = ctx.createGain()
      m.input.connect(shaper).connect(tone).connect(level).connect(m.wet)
      let lastAmount = 0
      return {
        ...m,
        set: (p) => {
          m.setMix(p.mix)
          tone.frequency.setTargetAtTime(p.tone, t(), 0.02)
          level.gain.setTargetAtTime(p.level, t(), 0.02)
          if (p.amount !== lastAmount) {
            lastAmount = p.amount
            const n = 1024
            const curve = new Float32Array(n)
            for (let i = 0; i < n; i++) {
              const x = (i / (n - 1)) * 2 - 1
              curve[i] = Math.tanh(x * p.amount) / Math.tanh(p.amount)
            }
            shaper.curve = curve
          }
        },
        dispose: () => m.output.disconnect(),
      }
    }
    case 'tremolo': {
      const input = ctx.createGain()
      const output = ctx.createGain()
      const amp = ctx.createGain()
      const l = lfo(ctx)
      l.depth.connect(amp.gain)
      input.connect(amp).connect(output)
      return {
        input,
        output,
        set: (p) => {
          l.osc.frequency.setTargetAtTime(p.rate, t(), 0.05)
          // o ganho oscila entre 1-depth e 1
          amp.gain.setTargetAtTime(1 - p.depth / 2, t(), 0.02)
          l.depth.gain.setTargetAtTime(p.depth / 2, t(), 0.02)
        },
        dispose: () => {
          l.osc.stop()
          output.disconnect()
        },
      }
    }
  }
}

/** A cadeia: recebe o som em `input` e entrega em `output`, passando pelos pedais ligados, em ordem. */
export class FxChain {
  readonly input: GainNode
  readonly output: GainNode
  private units = new Map<string, { unit: FxUnit; type: FxType }>()
  private order = ''
  private slots: FxSlot[] = []
  private mod: { id: string; key: string; m: number } | null = null

  private params(s: FxSlot) {
    const p: Record<string, number> = { ...Object.fromEntries(FX_DEFS[s.type].params.map((d) => [d.key, d.def])), ...s.params }
    if (this.mod && this.mod.id === s.id) {
      const def = FX_DEFS[s.type].params.find((d) => d.key === this.mod!.key)
      if (def && !def.noMod) p[def.key] = modulated(def, p[def.key], this.mod.m)
    }
    return p
  }

  /** Modulation num botão de um pedal (null = nenhum). Volta o anterior ao valor do botão. */
  setMod(target: { id: string; key: string } | null, m: number) {
    const prev = this.mod
    this.mod = target ? { ...target, m } : null
    for (const id of new Set([prev?.id, target?.id])) {
      const s = this.slots.find((x) => x.id === id)
      if (s) this.units.get(s.id)?.unit.set(this.params(s))
    }
  }

  constructor(private ctx: AudioContext) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.input.connect(this.output)
  }

  /** Aplica a lista de pedais (criando, removendo, religando e ajustando o que mudou). */
  apply(slots: FxSlot[]) {
    // pedais que saíram
    for (const [id, u] of [...this.units]) {
      const slot = slots.find((s) => s.id === id)
      if (!slot || slot.type !== u.type) {
        u.unit.dispose()
        this.units.delete(id)
      }
    }
    this.slots = slots
    for (const s of slots) {
      if (!this.units.has(s.id)) this.units.set(s.id, { unit: makeUnit(this.ctx, s.type), type: s.type })
      this.units.get(s.id)!.unit.set(this.params(s))
    }
    // religa só se a ordem ou o liga/desliga mudou (evita estalos ao mexer nos botões)
    const active = slots.filter((s) => s.on)
    const order = active.map((s) => s.id).join('|')
    if (order === this.order) return
    this.order = order
    this.input.disconnect()
    for (const { unit } of this.units.values()) unit.output.disconnect()
    let node: AudioNode = this.input
    for (const s of active) {
      const u = this.units.get(s.id)!.unit
      node.connect(u.input)
      node = u.output
    }
    node.connect(this.output)
  }
}
