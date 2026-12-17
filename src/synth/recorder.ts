/*
  Gravação do Synth Lab em WAV: um AudioWorklet copia a saída final (depois dos efeitos) e, ao
  parar, os blocos viram um WAV estéreo de 16 bits.
*/

const url = () => new URL(`${import.meta.env.BASE_URL}worklets/recorder.js`, document.baseURI).href
let loaded: Promise<void> | null = null

/** Codifica blocos estéreo (Float32) num arquivo WAV de 16 bits. */
export function encodeWav(left: Float32Array[], right: Float32Array[], sampleRate: number): Uint8Array {
  const frames = left.reduce((n, b) => n + b.length, 0)
  const buf = new ArrayBuffer(44 + frames * 4)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + frames * 4, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 2, true) // estéreo
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 4, true)
  v.setUint16(32, 4, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, frames * 4, true)
  let o = 44
  const s16 = (x: number) => Math.max(-1, Math.min(1, x)) * 0x7fff
  for (let b = 0; b < left.length; b++)
    for (let i = 0; i < left[b].length; i++) {
      v.setInt16(o, s16(left[b][i]), true)
      v.setInt16(o + 2, s16(right[b][i]), true)
      o += 4
    }
  return new Uint8Array(buf)
}

export class Recorder {
  private node: AudioWorkletNode | null = null
  private left: Float32Array[] = []
  private right: Float32Array[] = []
  startedAt = 0

  constructor(private ctx: AudioContext, private source: AudioNode) {}

  async start() {
    loaded ??= this.ctx.audioWorklet.addModule(url())
    await loaded
    this.left = []
    this.right = []
    const node = new AudioWorkletNode(this.ctx, 'fretlab-recorder', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' })
    node.port.onmessage = (e: MessageEvent<[Float32Array, Float32Array]>) => {
      this.left.push(e.data[0])
      this.right.push(e.data[1])
    }
    // o worklet só processa se estiver ligado até o destino: vai por um ganho zero
    const sink = this.ctx.createGain()
    sink.gain.value = 0
    this.source.connect(node).connect(sink).connect(this.ctx.destination)
    this.node = node
    this.startedAt = performance.now()
  }

  /** Para e devolve o WAV. */
  stop(): Uint8Array {
    const node = this.node
    if (node) {
      node.port.postMessage('stop')
      this.source.disconnect(node)
      node.disconnect()
    }
    this.node = null
    return encodeWav(this.left, this.right, this.ctx.sampleRate)
  }

  get recording() {
    return this.node !== null
  }
}
