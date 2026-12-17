import { audioCtx } from '../audio/engine'
import { playbackRate, zonesFor, type SoundFont } from '../audio/sf2'
import { loadVoices, sampleBuffer } from '../audio/sfVoice'
import { midiToFreq } from '../theory/notes'
import { GM_NAMES } from './gm'

/*
  Motor de som do Synth Lab. Dois tipos de timbre:
  - sintetizador próprio (osciladores, supersaw, FM), com filtro e envelope;
  - instrumentos do SoundFont do usuário (os 128 do General MIDI), com o mesmo filtro e envelope.
  Polifônico (acordes) ou monofônico com glide e legato (lead e bass). Pitch bend e modulation
  (vibrato) valem em tempo real para todas as vozes.
*/

export type Wave = 'sawtooth' | 'square' | 'triangle' | 'sine' | 'supersaw' | 'fm'
export type Patch = { kind: 'osc'; wave: Wave; id: string; name: string } | { kind: 'sf'; program: number; id: string; name: string }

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
  private lfo = this.ctx.createOscillator()
  private lfoDepth = this.ctx.createGain()
  private sf: SoundFont | null = null
  private poly = new Map<number, Voice>()
  private mono: Voice | null = null
  private stack: number[] = []
  private bend = 0
  patch: Patch = OSC_PATCHES[0]
  sound: SoundParams = { ...DEFAULT_SOUND }
  monophonic = false

  constructor() {
    this.out.gain.value = this.sound.volume
    this.out.connect(this.ctx.destination)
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
    for (const v of this.voices()) {
      v.filter.frequency.setTargetAtTime(this.sound.cutoff, t, 0.02)
      v.filter.Q.setTargetAtTime(this.sound.resonance, t, 0.02)
    }
  }

  /** Pitch bend (-1..1 = ±2 semitons) em todas as vozes. */
  setBend(x: number) {
    this.bend = x * BEND_CENTS
    for (const v of this.voices()) for (const d of v.detunes) d.setTargetAtTime(this.bend, this.ctx.currentTime, 0.01)
  }

  /** Modulation (0..1) = profundidade do vibrato. */
  setModulation(m: number) {
    this.lfoDepth.gain.setTargetAtTime(m * MAX_VIBRATO_CENTS, this.ctx.currentTime, 0.03)
  }

  private voices() {
    return [...this.poly.values(), ...(this.mono ? [this.mono] : [])]
  }

  // ---------- vozes ----------

  private makeVoice(midi: number): Voice {
    const c = this.ctx
    const t = c.currentTime
    const s = this.sound
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = s.cutoff
    filter.Q.value = s.resonance
    const amp = c.createGain()
    // envelope: ataque até o pico, queda até o sustain
    const peak = 0.32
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
    return this.monophonic ? (this.mono ? [this.mono.midi] : []) : [...this.poly.keys()].sort((a, b) => a - b)
  }

  dispose() {
    this.allOff()
    setTimeout(() => {
      this.lfo.stop()
      this.out.disconnect()
    }, 1500)
  }
}
