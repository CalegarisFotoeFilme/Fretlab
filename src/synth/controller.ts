import { audioCtx } from '../audio/engine'
import { mod12 } from '../theory/notes'
import { liveQuery } from 'dexie'
import { db } from '../progress/db'
import { parseBank } from './dexed'
import { FM1_PATCHES, OSC_PATCHES, SynthEngine, sfPatches, type Patch } from './engine'
import { DEFAULT_BUTTONS, PAD_BUTTONS, learnButton, type ButtonFn, type PadDevice, type PadOptions, type SynthAction } from './input'
import { parseFxTarget } from './fx'
import { MidiLink, type MidiPort } from './midi'
import { Recorder } from './recorder'
import { MODES, selectPatch, useSynth } from './store'
import { modifiedQuality, scaleChords, scaleNote, voiceChord, type Direction, type SynthChord } from './theory'

/*
  O "cérebro" do Synth Lab: recebe os eventos das entradas (controle, teclado, mouse), decide o
  que tocar conforme o modo e manda para o motor. A tela só observa o estado (`view`).
*/

export interface SynthView {
  /** teclas apertadas agora */
  pressed: number[]
  /** tecla cujo acorde/nota está soando */
  active: number | null
  dir: Direction | null
  hold: boolean
  sounding: number[]
  /** acorde soando (modo acordes) */
  chord: { root: number; quality: SynthChord } | null
  bend: number
  mod: number
  /** controles conectados (lidos pelo app ou pelo navegador) */
  pads: PadDevice[]
  /** esperando um botão para escolher o controle */
  detecting: boolean
  /** modo Learn: ligado, função escolhida (esperando o botão) e o último aprendido */
  learn: { on: boolean; target: ButtonFn | null; last: { fn: ButtonFn; button: string } | null }
  patches: Patch[]
  /** erro de um motor de som */
  error: string | null
  /** MIDI disponível (Web MIDI) e portas */
  midi: { ok: boolean; inputs: MidiPort[]; outputs: MidiPort[] }
  /** gravando: hora do início (performance.now) */
  recording: number | null
}

/** Deslocamento da nota nos modos lead/bass pela direção do analógico: ↑/↓ oitava, ←/→ meio tom. */
export function leadOffset(dir: Direction | null) {
  if (!dir) return 0
  const oct = dir.startsWith('up') ? 12 : dir.startsWith('down') ? -12 : 0
  const semi = dir.endsWith('right') ? 1 : dir.endsWith('left') ? -1 : 0
  return oct + semi
}

export class SynthController {
  readonly engine = new SynthEngine()
  private listeners = new Set<() => void>()
  private unsub: (() => void) | null = null
  private dxSub: { unsubscribe: () => void } | null = null
  private sfList: Patch[] = []
  private dxList: Patch[] = []
  private disposeTimer = 0
  private recorder: Recorder | null = null
  /** notas tocadas direto pelo teclado MIDI (modos lead/bass) */
  private midiNotes: number[] = []
  readonly midi = new MidiLink({
    ports: (inputs, outputs) => {
      this.update({ midi: { ok: true, inputs, outputs } })
      this.applyMidi()
    },
    bend: (v) => this.wheels(v, this.view.mod),
    mod: (v) => this.wheels(this.view.bend, v),
    note: (on, note) => this.midiNote(on, note),
  })
  view: SynthView = { pressed: [], active: null, dir: null, hold: false, sounding: [], chord: null, bend: 0, mod: 0, pads: [], detecting: false, learn: { on: false, target: null, last: null }, patches: OSC_PATCHES, error: null, midi: { ok: false, inputs: [], outputs: [] }, recording: null }

  constructor() {
    this.engine.onError = (error) => this.update({ error })
    this.applyConfig()
    void this.engine.loadSoundFont().then((sf) => {
      this.sfList = sfPatches(sf)
      this.refreshPatches()
    })
    // cartuchos DX7 (Dexed): a lista acompanha o banco de dados
    this.dxSub = liveQuery(() => db.dx7Banks.orderBy('name').toArray()).subscribe((banks) => {
      this.dxList = banks.flatMap((b) => {
        try {
          return parseBank(b.data).map(({ name, voice }, i) => ({ kind: 'dx7' as const, voice, id: `dx7:${b.id}:${i}`, name, bank: b.name }))
        } catch {
          return []
        }
      })
      this.refreshPatches()
    })
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getView = () => this.view
  private update(p: Partial<SynthView>) {
    if (p.sounding) this.midi.sync(p.sounding)
    this.view = { ...this.view, ...p }
    this.listeners.forEach((l) => l())
  }

  private refreshPatches() {
    // a voz inicial do DX7 está sempre disponível (para usar o Dexed antes de carregar cartuchos)
    const init: Patch = { kind: 'dx7', voice: new Uint8Array(0), id: 'dx7:init', name: 'Voz inicial', bank: 'Dexed' }
    this.update({ patches: [...OSC_PATCHES, ...this.sfList, ...FM1_PATCHES, init, ...this.dxList] })
    this.applyConfig()
  }

  /** Timbre e som do modo atual; mono nos modos lead/bass. */
  private applyConfig() {
    const s = useSynth.getState()
    const ms = s.sounds[s.mode]
    const patch = this.view.patches.find((p) => p.id === ms.patchId) ?? OSC_PATCHES[0]
    const mono = s.mode !== 'chords'
    if (patch.id !== this.engine.patch.id || mono !== this.engine.monophonic) {
      this.engine.setPatch(patch)
      this.engine.monophonic = mono
      this.update({ active: null, sounding: [], chord: null })
    }
    this.engine.setSound(ms.sound)
    this.engine.humanize = s.humanize ?? 0.5
    this.engine.fx.apply(s.fx ?? [])
    this.applyMod(this.view.mod)
    // trocar para acordes desliga o bend que estiver aplicado
    if (s.mode === 'chords' && this.view.bend) this.wheels(0, this.view.mod)
    this.applyMidi()
  }

  /** Modulation no alvo escolhido (vibrato, filtro ou botão de um pedal); os outros voltam ao normal. */
  private applyMod(m: number) {
    const t = useSynth.getState().modTarget ?? 'vibrato'
    this.engine.setModulation(t === 'vibrato' ? m : 0)
    this.engine.setCutoffMod(t === 'cutoff' ? m : 0)
    this.engine.fx.setMod(parseFxTarget(t), m)
  }

  private applyMidi() {
    const s = useSynth.getState()
    this.midi.setInput(s.midiIn ?? 'all')
    this.midi.setOutput(s.midiOut ?? 'none')
  }

  /**
   * Nota de um teclado MIDI. Acordes: a nota escolhe o grau da escala (a tecla com essa
   * fundamental); notas fora da escala são ignoradas. Lead/bass: toca a própria nota.
   */
  private midiNote(on: boolean, note: number) {
    void audioCtx()
    const s = useSynth.getState()
    if (s.mode === 'chords') {
      const index = scaleChords(s.key, s.scale).findIndex((c, i) => i < 7 && c.root === mod12(note))
      if (index < 0) return
      return on ? this.press(index) : this.release(index)
    }
    if (on) {
      this.midiNotes = [...this.midiNotes.filter((n) => n !== note), note]
      this.engine.noteOn(note)
      for (const m of this.view.sounding) if (m !== note) this.engine.noteOff(m)
      this.update({ active: null, sounding: [note], chord: null })
    } else {
      this.midiNotes = this.midiNotes.filter((n) => n !== note)
      if (!this.view.sounding.includes(note) || this.view.hold || s.drone) return
      // legato: volta para a nota ainda apertada
      const back = this.midiNotes.at(-1)
      if (back !== undefined) {
        this.engine.noteOn(back)
        this.engine.noteOff(note)
        this.update({ sounding: [back] })
      } else this.silence()
    }
  }

  /** Liga/desliga a gravação da saída (depois dos efeitos) em WAV. */
  async toggleRecording(): Promise<Uint8Array | null> {
    if (this.recorder?.recording) {
      const wav = this.recorder.stop()
      this.update({ recording: null })
      return wav
    }
    this.recorder ??= new Recorder(this.engine.ctx, this.engine.master)
    await this.recorder.start()
    this.update({ recording: this.recorder.startedAt })
    return null
  }

  // ---------- o que tocar ----------

  private center() {
    const s = useSynth.getState()
    return (s.mode === 'bass' ? 36 : 60) + 12 * s.octave
  }

  private play(index: number) {
    const s = useSynth.getState()
    if (s.mode === 'chords') {
      const base = scaleChords(s.key, s.scale)[index]
      const quality = modifiedQuality(s.keyChords[index] ?? base.quality, this.view.dir, s.joystick)
      // condução de vozes: perto do acorde anterior (ou do centro da oitava)
      const prev = this.view.sounding.filter((_, i) => !s.bassNote || i > 0)
      const center = prev.length ? (prev[0] + prev[prev.length - 1]) / 2 : this.center() + 4
      // a 8ª tecla é a tônica uma oitava acima
      const c = this.center()
      const target = Math.min(c + 10, Math.max(c - 2, center)) + (index === 7 ? 12 : 0)
      const notes = voiceChord(base.root, quality, target, s.bassNote)
      this.engine.setChord(notes)
      this.update({ active: index, sounding: notes, chord: { root: base.root, quality } })
    } else {
      const midi = scaleNote(s.key, s.scale, index, this.center()) + leadOffset(this.view.dir)
      this.engine.noteOn(midi)
      // no mono, a nota anterior desliza para esta (glide) e é substituída
      for (const m of this.view.sounding) if (m !== midi) this.engine.noteOff(m)
      this.update({ active: index, sounding: [midi], chord: null })
    }
  }

  /** Para o som; `fade` (s) faz sumir devagar em vez de soltar pela soltura do timbre. */
  private silence(fade?: number) {
    this.engine.allOff(fade)
    this.update({ active: null, sounding: [], chord: null })
  }

  // ---------- eventos das entradas ----------

  press = (index: number) => {
    void audioCtx() // garante o áudio ligado (o navegador exige uma interação)
    this.update({ pressed: [...this.view.pressed.filter((p) => p !== index), index] })
    const s = useSynth.getState()
    // drone: tocar de novo a tecla que está soando faz o som sumir num fade suave
    if (s.drone && this.view.active === index) return this.silence(s.droneFade)
    this.play(index)
  }

  release = (index: number) => {
    const pressed = this.view.pressed.filter((p) => p !== index)
    this.update({ pressed })
    // drone: soltar a tecla não para o som
    if (this.view.active !== index || this.view.hold || useSynth.getState().drone) return
    // outra tecla ainda apertada: volta para ela
    const back = pressed.at(-1)
    if (back !== undefined) this.play(back)
    else this.silence()
  }

  stick = (dir: Direction | null) => {
    this.update({ dir })
    // com uma tecla soando, o novo tipo de acorde (ou a nova oitava) vale na hora
    if (this.view.active !== null) this.play(this.view.active)
  }

  wheels = (bend: number, mod: number) => {
    // nos acordes não há pitch bend
    if (useSynth.getState().mode === 'chords') bend = 0
    this.engine.setBend(bend)
    this.applyMod(mod)
    if (bend !== this.view.bend) this.midi.sendBend(bend)
    if (mod !== this.view.mod) this.midi.sendMod(mod)
    this.update({ bend, mod })
  }

  action = (a: SynthAction) => {
    const s = useSynth.getState()
    if (a === 'drone') {
      // desligar o drone com som preso: some num fade
      const drone = !s.drone
      s.set({ drone })
      if (!drone && this.view.active !== null && !this.view.pressed.length) this.silence(s.droneFade)
    } else if (a === 'sustain') {
      const hold = !this.view.hold
      this.update({ hold })
      if (!hold && !this.view.pressed.length) this.silence()
    } else if (a === 'keyDown' || a === 'keyUp') s.set({ key: mod12(s.key + (a === 'keyUp' ? 1 : -1)) })
    else if (a === 'octaveDown' || a === 'octaveUp') s.set({ octave: Math.max(-2, Math.min(2, s.octave + (a === 'octaveUp' ? 1 : -1))) })
    else if (a === 'mode') s.set({ mode: MODES[(MODES.findIndex((m) => m.value === s.mode) + 1) % MODES.length].value })
    else if (a === 'timbre') {
      const list = this.view.patches
      const ms = s.sounds[s.mode]
      const next = list[(list.findIndex((p) => p.id === ms.patchId) + 1) % list.length]
      selectPatch(next.id)
    }
  }

  /** Opções das entradas de controle: lista, escolhido e detecção por botão. */
  padOptions: PadOptions = {
    onPads: (pads) => this.update({ pads }),
    selected: () => useSynth.getState().gamepad,
    buttons: () => useSynth.getState().buttons ?? DEFAULT_BUTTONS,
    detecting: () => this.view.detecting,
    learning: () => this.view.learn.on,
    onLearned: (code) => this.learned(code),
    onDetected: (key) => {
      useSynth.getState().set({ gamepad: key })
      this.update({ detecting: false })
    },
  }
  /** Liga/desliga o modo Learn (solta o que estiver soando). */
  learnMode = (on: boolean) => {
    if (on) this.silence()
    this.update({ learn: { on, target: null, last: null } })
  }
  /** Escolhe a função que vai aprender o próximo botão do controle. */
  learnTarget = (target: ButtonFn) => this.update({ learn: { ...this.view.learn, on: true, target } })
  private learned(code: number) {
    const { target } = this.view.learn
    if (target === null) return
    const s = useSynth.getState()
    s.set({ buttons: learnButton(s.buttons ?? DEFAULT_BUTTONS, target, code) })
    this.update({ learn: { on: true, target: null, last: { fn: target, button: PAD_BUTTONS[code] } } })
  }
  /** Liga a detecção: o próximo botão apertado em qualquer controle escolhe esse controle. */
  detect = (on = true) => this.update({ detecting: on })

  /** Liga o controlador (ao entrar na página). Pode ser chamado de novo depois de `stop`. */
  start() {
    clearTimeout(this.disposeTimer)
    this.unsub ??= useSynth.subscribe(() => this.applyConfig())
    this.applyConfig()
    void this.midi.start().then((ok) => !ok && this.update({ midi: { ok: false, inputs: [], outputs: [] } }))
  }

  /** Solta tudo; se a página não voltar logo, desliga o motor de vez. */
  stop() {
    this.unsub?.()
    this.unsub = null
    this.engine.allOff()
    this.midi.stop()
    if (this.recorder?.recording) this.recorder.stop()
    this.update({ pressed: [], active: null, sounding: [], chord: null, hold: false, recording: null, learn: { on: false, target: null, last: null } })
    this.disposeTimer = window.setTimeout(() => {
      this.dxSub?.unsubscribe()
      this.engine.dispose()
    }, 3000)
  }
}
