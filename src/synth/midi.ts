/*
  MIDI do Synth Lab (Web MIDI: funciona no Windows/Chrome; o WebKit do Mac não tem).
  Entrada: teclado MIDI toca o instrumento (notas, pitch bend, roda de modulação).
  Saída: as notas que soam vão para uma porta MIDI (ex.: loopMIDI → VST num DAW).
*/

export interface MidiPort {
  id: string
  name: string
}

export interface MidiHandlers {
  note: (on: boolean, note: number, velocity: number) => void
  bend: (v: number) => void
  mod: (v: number) => void
  ports: (inputs: MidiPort[], outputs: MidiPort[]) => void
}

export const midiSupported = () => typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator

/** Decodifica uma mensagem MIDI de canal. */
export function parseMidi(d: ArrayLike<number>): { kind: 'on' | 'off'; note: number; vel: number } | { kind: 'bend'; value: number } | { kind: 'mod'; value: number } | null {
  const st = d[0] & 0xf0
  if (st === 0x90 && d[2] > 0) return { kind: 'on', note: d[1], vel: d[2] }
  if (st === 0x80 || (st === 0x90 && d[2] === 0)) return { kind: 'off', note: d[1], vel: 0 }
  if (st === 0xe0) return { kind: 'bend', value: Math.max(-1, (((d[2] << 7) | d[1]) - 8192) / 8191) }
  if (st === 0xb0 && d[1] === 1) return { kind: 'mod', value: d[2] / 127 }
  return null
}

export class MidiLink {
  private access: MIDIAccess | null = null
  private out: MIDIOutput | null = null
  private inputId = 'none'
  private sounding = new Set<number>()

  constructor(private h: MidiHandlers) {}

  async start() {
    if (!midiSupported()) return false
    try {
      this.access = await navigator.requestMIDIAccess()
    } catch {
      return false
    }
    this.access.onstatechange = () => this.refresh()
    this.refresh()
    return true
  }

  private refresh() {
    const a = this.access
    if (!a) return
    const list = (m: Map<string, MIDIPort>) => [...m.values()].map((p) => ({ id: p.id, name: p.name ?? p.id }))
    this.h.ports(list(a.inputs as unknown as Map<string, MIDIPort>), list(a.outputs as unknown as Map<string, MIDIPort>))
    this.bindInputs()
  }

  private onMessage = (e: MIDIMessageEvent) => {
    const m = e.data && parseMidi(e.data)
    if (!m) return
    if (m.kind === 'on' || m.kind === 'off') this.h.note(m.kind === 'on', m.note, m.vel)
    else if (m.kind === 'bend') this.h.bend(m.value)
    else if (m.kind === 'mod') this.h.mod(m.value)
  }

  private bindInputs() {
    for (const i of this.access?.inputs.values() ?? []) i.onmidimessage = this.inputId === 'all' || i.id === this.inputId ? this.onMessage : null
  }

  /** Entrada: "all", "none" ou o id de uma porta. */
  setInput(id: string) {
    this.inputId = id
    this.bindInputs()
  }

  /** Saída: "none" ou o id de uma porta. */
  setOutput(id: string) {
    const next = id === 'none' ? null : (this.access?.outputs.get(id) ?? null)
    if (next === this.out) return
    this.allOff()
    this.out = next
  }

  /** Envia as notas que soam agora (liga as novas, desliga as que saíram). */
  sync(notes: number[]) {
    if (!this.out) return
    const next = new Set(notes)
    for (const n of this.sounding) if (!next.has(n)) this.out.send([0x80, n, 0])
    for (const n of next) if (!this.sounding.has(n)) this.out.send([0x90, n, 100])
    this.sounding = next
  }

  sendBend(v: number) {
    const x = Math.round(Math.max(-1, Math.min(1, v)) * 8191) + 8192
    this.out?.send([0xe0, x & 0x7f, x >> 7])
  }

  sendMod(v: number) {
    this.out?.send([0xb0, 1, Math.round(Math.max(0, Math.min(1, v)) * 127)])
  }

  allOff() {
    this.sync([])
    this.out?.send([0xb0, 123, 0])
  }

  stop() {
    this.allOff()
    for (const i of this.access?.inputs.values() ?? []) i.onmidimessage = null
    if (this.access) this.access.onstatechange = null
  }
}
