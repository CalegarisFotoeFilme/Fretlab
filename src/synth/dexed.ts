import type { NoteSource } from './sources'

/*
  Motor Dexed (DX7): o msfa, o motor FM do Dexed, compilado em WebAssembly pelo projeto webdx7
  (public/vendor/webdx7, licenças MIT e Apache 2.0). Roda num AudioWorklet e é controlado por MIDI.
  As vozes vêm de cartuchos DX7 (.syx de 32 vozes, os mesmos do Dexed).
*/

const BASE = `${import.meta.env.BASE_URL}vendor/webdx7/`
const url = (f: string) => new URL(BASE + f, document.baseURI).href

let loading: Promise<void> | null = null
/** Carrega o WebAssembly do DX7 no AudioWorklet (uma vez por AudioContext). */
function loadWorklet(ctx: AudioContext) {
  loading ??= (async () => {
    for (const f of ['scope-shim.js', 'dx7.wasm.js', 'dx7.js', 'wam-processor.js', 'dx7-awp.js']) await ctx.audioWorklet.addModule(url(f))
    // pitch bend e vibrato por fora: o webdx7 ignora essas mensagens MIDI
    await ctx.audioWorklet.addModule(new URL(`${import.meta.env.BASE_URL}worklets/pitch.js`, document.baseURI).href)
  })().catch((e) => {
    loading = null
    throw e
  })
  return loading
}

/** Tamanho de um cartucho DX7 (sysex de 32 vozes) e de uma voz empacotada. */
export const BANK_BYTES = 4104
const VOICE_BYTES = 128

/** Lê um cartucho .syx: as 32 vozes empacotadas (128 bytes) e seus nomes. */
export function parseBank(data: Uint8Array): { name: string; voice: Uint8Array }[] {
  if (data.length !== BANK_BYTES || data[0] !== 0xf0) throw new Error('Este arquivo não é um cartucho DX7 de 32 vozes (.syx de 4104 bytes).')
  const body = data.subarray(6, 6 + 32 * VOICE_BYTES)
  return Array.from({ length: 32 }, (_, i) => {
    const voice = body.slice(i * VOICE_BYTES, (i + 1) * VOICE_BYTES)
    let name = ''
    for (let n = 0; n < 10; n++) {
      const c = voice[118 + n]
      name += String.fromCharCode(c < 32 || c > 126 ? 32 : c)
    }
    return { name: name.trim() || `Voz ${i + 1}`, voice }
  })
}

/** Uma instância do DX7: recebe notas, pitch bend e modulation; troca de voz por patch. */
export class DexedSource implements NoteSource {
  private constructor(
    private node: AudioWorkletNode,
    private pitch: AudioWorkletNode,
    readonly output: GainNode,
  ) {}

  static async create(ctx: AudioContext) {
    await loadWorklet(ctx)
    const node = new AudioWorkletNode(ctx, 'DX7', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] })
    const pitch = new AudioWorkletNode(ctx, 'fretlab-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
    const output = ctx.createGain()
    node.connect(pitch).connect(output)
    return new DexedSource(node, pitch, output)
  }

  private midi(status: number, d1: number, d2: number) {
    this.node.port.postMessage({ type: 'midi', data: [status, d1, d2] })
  }

  noteOn(m: number, velocity = 100) {
    this.midi(0x90, m, velocity)
  }
  noteOff(m: number) {
    this.midi(0x80, m, 0)
  }
  /** Pitch bend em cents (feito pelo deslocador de altura, depois do DX7). */
  setBend(cents: number) {
    this.pitch.port.postMessage({ bend: cents })
  }
  /** Vibrato: profundidade (cents) e velocidade (Hz). */
  setVibrato(cents: number, rate: number) {
    this.pitch.port.postMessage({ vib: cents, rate })
  }
  setVoice(voice: Uint8Array) {
    this.node.port.postMessage({ type: 'patch', data: voice })
  }

  dispose() {
    this.node.disconnect()
    this.pitch.disconnect()
    this.output.disconnect()
  }
}
