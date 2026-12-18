import { audioCtx } from '../audio/engine'
import { playbackRate, zonesFor, type SoundFont } from '../audio/sf2'
import { loadVoices, sampleBuffer } from '../audio/sfVoice'
import { midiToFreq } from '../theory/notes'
import { DexedSource } from './dexed'
import { FM1_NAMES, Fm1Source, type Fm1Kind } from './fm1'
import { FMINI_PRESETS, OBERVAVE_PRESETS } from './fm1Presets'
import { FxChain } from './fx'
import { GM_NAMES } from './gm'

/*
  Motor de som do Synth Lab. Dois tipos de timbre:
  - sintetizador próprio (osciladores, supersaw, FM), com filtro e envelope;
  - instrumentos do SoundFont do usuário (os 128 do General MIDI), com o mesmo filtro e envelope.
  Polifônico (acordes) ou monofônico com glide e legato (lead e bass). Pitch bend e modulation
  (vibrato) valem em tempo real para todas as vozes.
*/

export type Wave = 'sawtooth' | 'square' | 'triangle' | 'sine' | 'supersaw' | 'fm'
export type Patch =
  | { kind: 'osc'; wave: Wave; id: string; name: string }
  | { kind: 'sf'; program: number; id: string; name: string }
  /** voz DX7 (motor Dexed), de um cartucho .syx */
  | { kind: 'dx7'; voice: Uint8Array; id: string; name: string; bank: string }
  /** programa de fábrica de um firmware do M-VAVE FM-1 (OberVave, FMini-1) */
  | { kind: 'fm1'; engine: Fm1Kind; program: number; id: string; name: string }

type ExtKind = 'dx7' | Fm1Kind
type ExtSource = DexedSource | Fm1Source

/** Timbres dos firmwares do FM-1 (programas de fábrica). */
export const FM1_PATCHES: Patch[] = [
  ...OBERVAVE_PRESETS.map((name, program) => ({ kind: 'fm1' as const, engine: 'obervave' as const, program, id: `fm1:obervave:${program}`, name })),
  ...FMINI_PRESETS.slice(0, 100).map((name, program) => ({ kind: 'fm1' as const, engine: 'fmini' as const, program, id: `fm1:fmini:${program}`, name })),
]

export const OSC_PATCHES: Patch[] = [
  { kind: 'osc', wave: 'sawtooth', id: 'osc:sawtooth', name: 'Dente de serra' },
  { kind: 'osc', wave: 'supersaw', id: 'osc:supersaw', name: 'Supersaw' },
  { kind: 'osc', wave: 'square', id: 'osc:square', name: 'Quadrada' },
  { kind: 'osc', wave: 'triangle', id: 'osc:triangle', name: 'Triângulo' },
  { kind: 'osc', wave: 'sine', id: 'osc:sine', name: 'Senoide (sub)' },
  { kind: 'osc', wave: 'fm', id: 'osc:fm', name: 'Piano FM' },
]

/** Timbres do SoundFont carregado (só os programas que ele tem). */
export function sfPatches(sf: SoundFont | null): Patch[] {
  if (!sf) return []
  return GM_NAMES.flatMap((name, program) => (sf.presets.get(`0:${program}`)?.length ? [{ kind: 'sf' as const, program, id: `sf:${program}`, name }] : []))
}

export interface SoundParams {
  /** segundos */
  attack: number
  decay: number
  /** 0..1 */
  sustain: number
  release: number
  /** Hz do filtro passa-baixa */
  cutoff: number
  /** ressonância (Q) */
  resonance: number
  /** segundos de glide */
  glide: number
  /** portamento: as notas deslizam até a próxima (também nos acordes, voz a voz) */
  portamento: boolean
  /** 0..1 */
  volume: number
  /** Hz do vibrato (a profundidade vem da modulation) */
  vibratoRate: number
}

export const DEFAULT_SOUND: SoundParams = { attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.35, cutoff: 6000, resonance: 1, glide: 0.08, portamento: false, volume: 0.7, vibratoRate: 5.5 }

/** Cents de pitch bend por unidade da roda (±2 semitons) e vibrato máximo (cents). */
const BEND_CENTS = 200
const MAX_VIBRATO_CENTS = 60

interface Voice {
  midi: number
  amp: GainNode
  filter: BiquadFilterNode
  sources: AudioScheduledSourceNode[]
  /** parâmetros de afinação (detune) ligados ao pitch bend e ao vibrato */
  detunes: AudioParam[]
  /** muda a nota sem reatacar (glide), devolve false se não der */
  glideTo: (midi: number, time: number) => boolean
}

export class SynthEngine {
  readonly ctx = audioCtx()
  /** saída do instrumento (volume); a cadeia de efeitos e a gravação ligam aqui */
  readonly out = this.ctx.createGain()
  /** medidor do visor (nível e espectro da saída) */
  readonly analyser = this.ctx.createAnalyser()
  /** pedais de efeito, entre o instrumento e a saída */
  readonly fx = new FxChain(this.ctx)
  /** saída final (depois dos efeitos): alto-falantes, medidor e gravador */
  readonly master = this.ctx.createGain()
  private lfo = this.ctx.createOscillator()
  private lfoDepth = this.ctx.createGain()
  private sf: SoundFont | null = null
  private poly = new Map<number, Voice>()
  private mono: Voice | null = null
  private stack: number[] = []
  private bend = 0
  patch: Patch = OSC_PATCHES[0]
  // motor externo (Dexed/DX7, OberVave, FMini-1): criado na primeira voz dele, passa pelo mesmo filtro e volume
  private ext: ExtSource | null = null
  private extKind: ExtKind | null = null
  private extLoading: Promise<ExtSource> | null = null
  private extFilter: BiquadFilterNode | null = null
  private extNotes = new Set<number>()
  private extStack: number[] = []
  /** fade do drone em andamento no motor externo (notas que vão ser soltas no fim) */
  private extFade: { timer: number; notes: number[] } | null = null
  /** avisa a tela de um erro ao ligar um motor (ex.: Dexed) */
  onError: (msg: string | null) => void = () => {}
  sound: SoundParams = { ...DEFAULT_SOUND }
  monophonic = false

  constructor() {
    this.out.gain.value = this.sound.volume
    this.out.connect(this.fx.input)
    this.fx.output.connect(this.master)
    this.master.connect(this.ctx.destination)
    this.analyser.fftSize = 256
    this.analyser.smoothingTimeConstant = 0.75
    this.master.connect(this.analyser)
    this.lfo.frequency.value = this.sound.vibratoRate
    this.lfoDepth.gain.value = 0
    this.lfo.connect(this.lfoDepth)
    this.lfo.start()
  }

  async loadSoundFont() {
    this.sf = await loadVoices()
    return this.sf
  }

  setSound(p: Partial<SoundParams>) {
    this.sound = { ...this.sound, ...p }
    const t = this.ctx.currentTime
    this.out.gain.setTargetAtTime(this.sound.volume, t, 0.02)
    this.lfo.frequency.setTargetAtTime(this.sound.vibratoRate, t, 0.05)
    this.ext?.setVibrato(this.vibDepth, this.sound.vibratoRate)
    this.extFilter?.Q.setTargetAtTime(this.sound.resonance, t, 0.02)
    for (const v of this.voices()) v.filter.Q.setTargetAtTime(this.sound.resonance, t, 0.02)
    this.applyCutoff()
  }

  /** Troca o timbre (motores diferentes: sintetizador, SoundFont, Dexed ou os firmwares do FM-1). */
  setPatch(p: Patch) {
    this.allOff()
    this.patch = p
    if (p.kind === 'dx7') {
      // voz inicial do DX7 (sem cartucho): um motor novo, que já começa nela
      if (!p.voice.length) this.dropExt()
      void this.ensureExt('dx7').then((d) => p.voice.length && (d as DexedSource).setVoice(p.voice))
    } else if (p.kind === 'fm1') void this.ensureExt(p.engine).then((d) => (d as Fm1Source).setProgram(p.program))
  }

  /** O firmware do FM-1 tocando agora (para a tela do motor), se houver. */
  fm1(): Fm1Source | null {
    return this.ext instanceof Fm1Source ? this.ext : null
  }

  private isExt() {
    return this.patch.kind === 'dx7' || this.patch.kind === 'fm1'
  }

  private dropExt() {
    this.ext?.dispose()
    this.ext = null
    this.extKind = null
    this.extFilter = null
    this.extLoading = null
    this.extNotes.clear()
    this.extStack = []
  }

  /** Liga o motor externo pedido (troca de motor desliga o anterior). */
  private ensureExt(kind: ExtKind): Promise<ExtSource> {
    if (this.extKind === kind && this.extLoading) return this.extLoading
    this.dropExt()
    this.extKind = kind
    const loading: Promise<ExtSource> = (kind === 'dx7' ? DexedSource.create(this.ctx) : Fm1Source.create(this.ctx, kind)).then(
      (d) => {
        // outro motor foi pedido enquanto este carregava
        if (this.extLoading !== loading) {
          d.dispose()
          throw new Error('substituído')
        }
        const f = this.ctx.createBiquadFilter()
        f.type = 'lowpass'
        f.frequency.value = this.effCutoff()
        f.Q.value = this.sound.resonance
        d.output.connect(f).connect(this.out)
        d.setBend(this.bend)
        d.setVibrato(this.vibDepth, this.sound.vibratoRate)
        this.ext = d
        this.extFilter = f
        this.onError(null)
        return d
      },
      (e) => {
        if (this.extLoading === loading) {
          this.extLoading = null
          this.extKind = null
          this.onError(`Não foi possível ligar o motor ${kind === 'dx7' ? 'Dexed' : FM1_NAMES[kind]}: ${String(e)}`)
        }
        throw e
      },
    )
    loading.catch(() => {})
    this.extLoading = loading
    return loading
  }

  setBend(x: number) {
    this.bend = x * BEND_CENTS
    this.ext?.setBend(this.bend)
    for (const v of this.voices()) for (const d of v.detunes) d.setTargetAtTime(this.bend, this.ctx.currentTime, 0.01)
  }

  /** Modulation (0..1) = profundidade do vibrato. */
  setModulation(m: number) {
    this.vibDepth = m * MAX_VIBRATO_CENTS
    this.ext?.setVibrato(this.vibDepth, this.sound.vibratoRate)
    this.lfoDepth.gain.setTargetAtTime(this.vibDepth, this.ctx.currentTime, 0.03)
  }
  private vibDepth = 0

  /** Modulation no filtro: 0 = cutoff do ajuste, 1 = filtro todo aberto. */
  setCutoffMod(m: number) {
    this.cutoffMod = Math.max(0, Math.min(1, m))
    this.applyCutoff()
  }
  private cutoffMod = 0
  private effCutoff() {
    const c = this.sound.cutoff
    return c * (16000 / c) ** this.cutoffMod
  }
  private applyCutoff() {
    const t = this.ctx.currentTime
    const f = this.effCutoff()
    this.extFilter?.frequency.setTargetAtTime(f, t, 0.02)
    for (const v of this.voices()) v.filter.frequency.setTargetAtTime(f, t, 0.02)
  }

  private voices() {
    return [...this.poly.values(), ...(this.mono ? [this.mono] : [])]
  }

  // ---------- vozes ----------

  /**
   * Força de cada toque (0..1): em volta de 0,8 com uma variação aleatória (`humanize` 0..1), para o
   * som não sair sempre igual, como se cada nota fosse tocada com uma força um pouco diferente.
   */
  humanize = 0.5
  private velocity() {
    const v = 0.8 + (Math.random() * 2 - 1) * 0.2 * this.humanize
    return Math.max(0.3, Math.min(1, v))
  }
  /** a mesma força em MIDI (1..127) */
  private midiVelocity() {
    return Math.max(1, Math.min(127, Math.round(this.velocity() * 127)))
  }

  private makeVoice(midi: number): Voice {
    const c = this.ctx
    const t = c.currentTime
    const s = this.sound
    const vel = this.velocity()
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    // toque mais fraco = um pouco mais escuro
    filter.frequency.value = this.effCutoff() * (0.75 + 0.25 * vel)
    filter.Q.value = s.resonance
    const amp = c.createGain()
    // envelope: ataque até o pico, queda até o sustain (o pico segue a força do toque)
    const peak = 0.32 * (vel / 0.8) ** 1.5
    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(peak, t + Math.max(0.002, s.attack))
    amp.gain.setTargetAtTime(peak * s.sustain, t + Math.max(0.002, s.attack), Math.max(0.005, s.decay / 3))
    filter.connect(amp).connect(this.out)

    const sources: AudioScheduledSourceNode[] = []
    const detunes: AudioParam[] = []
    const addDetune = (p: AudioParam, base = 0) => {
      p.value = base + this.bend
      this.lfoDepth.connect(p)
      detunes.push(p)
    }
    let glideTo: Voice['glideTo']

    const sfZones = this.patch.kind === 'sf' && this.sf ? zonesFor(this.sf, this.patch.program, midi) : []
    if (this.patch.kind === 'sf' && this.sf && sfZones.length) {
      const sf = this.sf
      const rates: { src: AudioBufferSourceNode; zone: (typeof sfZones)[number] }[] = []
      for (const z of sfZones) {
        const smp = sf.samples[z.sample]
        const src = c.createBufferSource()
        src.buffer = sampleBuffer(sf, z.sample)
        src.playbackRate.value = playbackRate(z, midi)
        if (z.loop) {
          src.loop = true
          src.loopStart = (smp.loopStart - smp.start + z.loopStartOffset) / smp.sampleRate
          src.loopEnd = (smp.loopEnd - smp.start + z.loopEndOffset) / smp.sampleRate
        }
        const g = c.createGain()
        g.gain.value = 10 ** (-z.attenuation / 20) / Math.sqrt(sfZones.length) * 2.2
        src.connect(g).connect(filter)
        addDetune(src.detune)
        src.start(t, Math.max(0, z.startOffset) / smp.sampleRate)
        sources.push(src)
        rates.push({ src, zone: z })
      }
      glideTo = (m, time) => {
        for (const r of rates) r.src.playbackRate.setTargetAtTime(playbackRate(r.zone, m), time, Math.max(0.003, s.glide / 3))
        return true
      }
    } else {
      const wave: Wave = this.patch.kind === 'osc' ? this.patch.wave : 'sawtooth'
      const freq = midiToFreq(midi)
      const oscs: OscillatorNode[] = []
      const mk = (type: OscillatorType, detune: number, gain: number) => {
        const o = c.createOscillator()
        o.type = type
        o.frequency.value = freq
        const g = c.createGain()
        g.gain.value = gain
        o.connect(g).connect(filter)
        addDetune(o.detune, detune)
        o.start(t)
        oscs.push(o)
        sources.push(o)
        return o
      }
      let mod: OscillatorNode | null = null
      if (wave === 'supersaw') for (const d of [-14, -5, 0, 6, 15]) mk('sawtooth', d, 0.26)
      else if (wave === 'fm') {
        // FM de piano elétrico: modulador 1:1 com índice que cai (ataque brilhante, corpo suave)
        const car = mk('sine', 0, 0.9)
        mod = c.createOscillator()
        mod.frequency.value = freq
        const idx = c.createGain()
        idx.gain.setValueAtTime(freq * 2.2, t)
        idx.gain.setTargetAtTime(freq * 0.35, t, 0.25)
        mod.connect(idx).connect(car.frequency)
        addDetune(mod.detune)
        mod.start(t)
        sources.push(mod)
      } else mk(wave === 'sine' ? 'sine' : wave, 0, wave === 'square' ? 0.5 : 0.8)
      glideTo = (m, time) => {
        const f = midiToFreq(m)
        for (const o of [...oscs, ...(mod ? [mod] : [])]) o.frequency.setTargetAtTime(f, time, Math.max(0.003, s.glide / 3))
        return true
      }
    }
    return { midi, amp, filter, sources, detunes, glideTo }
  }

  /** `release` (s) troca a soltura do timbre, ex.: o fade longo do modo drone */
  private releaseVoice(v: Voice, release = this.sound.release) {
    const t = this.ctx.currentTime
    const r = Math.max(0.01, release)
    const g = v.amp.gain
    // segura o valor atual (no meio do ataque ou da queda) e solta a partir dele
    // (cancelAndHoldAtTime não existe em todo motor de navegador)
    const hold = (g as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam }).cancelAndHoldAtTime
    if (typeof hold === 'function') hold.call(g, t)
    else {
      g.cancelScheduledValues(t)
      g.setValueAtTime(g.value, t)
    }
    g.setTargetAtTime(0.0001, t, r / 4)
    for (const s of v.sources) s.stop(t + r + 0.2)
    // desliga o vibrato da voz quando ela termina
    setTimeout(() => v.detunes.forEach((d) => this.lfoDepth.disconnect(d)), (r + 0.3) * 1000)
  }

  // ---------- notas ----------

  noteOn(midi: number) {
    if (this.isExt()) return this.extOn(midi)
    if (this.monophonic) {
      this.stack = [...this.stack.filter((m) => m !== midi), midi]
      // legato com glide: a voz que já soa desliza para a nota nova, sem reatacar
      if (this.mono && this.sound.portamento && this.sound.glide > 0 && this.mono.glideTo(midi, this.ctx.currentTime)) {
        this.mono.midi = midi
        return
      }
      if (this.mono) this.releaseVoice(this.mono)
      this.mono = this.makeVoice(midi)
      return
    }
    const old = this.poly.get(midi)
    if (old) this.releaseVoice(old)
    this.poly.set(midi, this.makeVoice(midi))
  }

  noteOff(midi: number) {
    if (this.isExt()) return this.extOff(midi)
    if (this.monophonic) {
      this.stack = this.stack.filter((m) => m !== midi)
      if (!this.mono || this.mono.midi !== midi) return
      // ainda há tecla apertada: volta para ela (comportamento de sintetizador monofônico)
      const back = this.stack.at(-1)
      if (back !== undefined && this.mono.glideTo(back, this.ctx.currentTime)) {
        this.mono.midi = back
        return
      }
      this.releaseVoice(this.mono)
      this.mono = null
      return
    }
    const v = this.poly.get(midi)
    if (!v) return
    this.releaseVoice(v)
    this.poly.delete(midi)
  }

  /**
   * Troca o conjunto de notas soando (acordes): solta as que saíram, ataca as novas. Com
   * portamento, as vozes que já soam deslizam para as notas novas (da mais grave à mais aguda).
   */
  setChord(notes: number[]) {
    if (this.isExt()) {
      const keep = new Set(notes)
      for (const m of [...this.extNotes]) if (!keep.has(m)) this.extOff(m)
      for (const m of notes) if (!this.extNotes.has(m)) this.extOn(m)
      return
    }
    const keep = new Set(notes)
    const leaving = [...this.poly.keys()].filter((m) => !keep.has(m)).sort((a, b) => a - b)
    const arriving = notes.filter((m) => !this.poly.has(m)).sort((a, b) => a - b)
    if (this.sound.portamento && this.sound.glide > 0) {
      const t = this.ctx.currentTime
      while (leaving.length && arriving.length) {
        const from = leaving.shift()!
        const to = arriving.shift()!
        const v = this.poly.get(from)!
        v.glideTo(to, t)
        v.midi = to
        this.poly.delete(from)
        this.poly.set(to, v)
      }
    }
    for (const m of leaving) this.noteOff(m)
    for (const m of arriving) this.noteOn(m)
  }

  /** Solta tudo; `release` (s) para um fade mais longo que a soltura do timbre (modo drone). */
  allOff(release?: number) {
    this.extAllOff(release)
    for (const [m, v] of [...this.poly]) {
      this.releaseVoice(v, release)
      this.poly.delete(m)
    }
    this.stack = []
    if (this.mono) this.releaseVoice(this.mono, release)
    this.mono = null
  }

  /** Notas soando agora (para a tela). */
  sounding(): number[] {
    if (this.isExt()) return [...this.extNotes].sort((a, b) => a - b)
    return this.monophonic ? (this.mono ? [this.mono.midi] : []) : [...this.poly.keys()].sort((a, b) => a - b)
  }

  // ---------- Dexed: notas por MIDI ----------

  private extOn(midi: number) {
    if (!this.ext) return
    // tocou durante um fade: termina o fade na hora e volta o volume
    if (this.extFade) {
      clearTimeout(this.extFade.timer)
      this.extFade.notes.forEach((m) => this.ext!.noteOff(m))
      this.extFade = null
      const g = this.ext.output.gain
      g.cancelScheduledValues(this.ctx.currentTime)
      g.setValueAtTime(1, this.ctx.currentTime)
    }
    if (this.monophonic) {
      // mono: a nota nova substitui a anterior (o DX7 cuida do próprio portamento, se a voz tiver)
      this.extStack = [...this.extStack.filter((m) => m !== midi), midi]
      for (const m of this.extNotes) if (m !== midi) this.ext.noteOff(m)
      this.extNotes.clear()
    }
    this.ext.noteOn(midi, this.midiVelocity())
    this.extNotes.add(midi)
  }

  private extOff(midi: number) {
    if (!this.ext) return
    this.extStack = this.extStack.filter((m) => m !== midi)
    if (!this.extNotes.has(midi)) return
    this.ext.noteOff(midi)
    this.extNotes.delete(midi)
    // mono: volta para a tecla que ainda está apertada
    const back = this.monophonic ? this.extStack.at(-1) : undefined
    if (back !== undefined) {
      this.ext.noteOn(back, this.midiVelocity())
      this.extNotes.add(back)
    }
  }

  /** Solta as notas do Dexed; com `release` maior que zero, abaixa o volume devagar antes (fade do drone). */
  private extAllOff(release?: number) {
    const dx = this.ext
    if (!dx || !this.extNotes.size) return
    const notes = [...this.extNotes]
    this.extNotes.clear()
    this.extStack = []
    if (!release) return notes.forEach((m) => dx.noteOff(m))
    const g = dx.output.gain
    const t = this.ctx.currentTime
    g.setValueAtTime(g.value, t)
    g.linearRampToValueAtTime(0.0001, t + release)
    this.extFade = {
      notes,
      timer: window.setTimeout(() => {
        notes.forEach((m) => dx.noteOff(m))
        g.setValueAtTime(1, this.ctx.currentTime + 0.05)
        this.extFade = null
      }, release * 1000),
    }
  }

  dispose() {
    this.ext?.dispose()
    this.allOff()
    setTimeout(() => {
      this.lfo.stop()
      this.out.disconnect()
      this.master.disconnect()
    }, 1500)
  }
}
