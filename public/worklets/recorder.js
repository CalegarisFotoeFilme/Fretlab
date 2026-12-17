// Gravador do Synth Lab: copia o áudio que passa (estéreo) e manda em blocos para a página.
class FretlabRecorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.on = true
    this.port.onmessage = (e) => {
      if (e.data === 'stop') this.on = false
    }
  }
  process(inputs) {
    const input = inputs[0]
    if (this.on && input && input.length) {
      const l = input[0]
      const r = input[1] || input[0]
      this.port.postMessage([l.slice(0), r.slice(0)])
    }
    return this.on
  }
}
registerProcessor('fretlab-recorder', FretlabRecorder)
