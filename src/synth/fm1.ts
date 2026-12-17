// SPDX-License-Identifier: GPL-3.0-only
/*
  Motores do M-VAVE FM-1 no Synth Lab: os firmwares de código aberto OberVave (polifônico de 8 vozes no
  estilo dos clássicos americanos de 1979-84) e FMini-1 (emulação do Minimoog), compilados para
  WebAssembly pelos próprios projetos (GPL-3.0; fontes e créditos em public/vendor/fm1/NOTICE.md).
  O firmware roda inteiro num aparelho simulado dentro de um AudioWorklet (public/worklets/fm1.js);
  daqui vão só mensagens MIDI. Bend e vibrato passam pelo mesmo processador do Dexed (pitch.js).
*/
import type { NoteSource } from './sources'

export type Fm1Kind = 'obervave' | 'fmini'
export const FM1_NAMES: Record<Fm1Kind, string> = { obervave: 'OberVave', fmini: 'FMini-1' }

const asset = (p: string) => new URL(`${import.meta.env.BASE_URL}${p}`, document.baseURI).href
const loaded = new WeakMap<BaseAudioContext, Promise<void>>()

function loadWorklets(ctx: AudioContext) {
  let p = loaded.get(ctx)
  if (!p) {
    p = (async () => {
      await ctx.audioWorklet.addModule(asset('worklets/fm1.js'))
      await ctx.audioWorklet.addModule(asset('worklets/pitch.js'))
    })()
    p.catch(() => loaded.delete(ctx))
    loaded.set(ctx, p)
  }
  return p
}

export class Fm1Source implements NoteSource {
  private constructor(
    readonly kind: Fm1Kind,
    private node: AudioWorkletNode,
    private pitch: AudioWorkletNode,
    readonly output: GainNode,
  ) {}

  static async create(ctx: AudioContext, kind: Fm1Kind) {
    await loadWorklets(ctx)
    const wasm = await (await fetch(asset(`vendor/fm1/${kind}.wasm`))).arrayBuffer()
    const node = new AudioWorkletNode(ctx, 'fretlab-fm1', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] })
    const pitch = new AudioWorkletNode(ctx, 'fretlab-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' })
    const output = ctx.createGain()
    node.connect(pitch).connect(output)
    await new Promise<void>((resolve, reject) => {
      node.port.onmessage = (e: MessageEvent<{ type: string; message?: string }>) => {
        if (e.data.type === 'ready') resolve()
        else if (e.data.type === 'error') reject(new Error(e.data.message))
      }
      node.port.postMessage({ type: 'load', kind, wasm }, [wasm])
    })
    return new Fm1Source(kind, node, pitch, output)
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
  /** Programa de fábrica (Program Change). */
  setProgram(n: number) {
    this.midi(0xb0, 123, 0)
    this.midi(0xc0, n & 0x7f, 0)
  }
  setBend(cents: number) {
    this.pitch.port.postMessage({ bend: cents })
  }
  setVibrato(cents: number, rate: number) {
    this.pitch.port.postMessage({ vib: cents, rate })
  }
  dispose() {
    this.midi(0xb0, 123, 0)
    this.node.disconnect()
    this.pitch.disconnect()
    this.output.disconnect()
  }
}
