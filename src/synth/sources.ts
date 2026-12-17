/*
  Motores de som do Synth Lab: o contrato que um motor novo precisa cumprir.

  Hoje há três, escolhidos pelo `kind` do timbre (Patch em engine.ts):
  - 'osc': sintetizador próprio (osciladores, supersaw, FM), vozes montadas no SynthEngine;
  - 'sf':  instrumentos do SoundFont do usuário (General MIDI);
  - 'dx7': motor do Dexed (msfa em WebAssembly, dexed.ts), controlado por MIDI.

  Para acrescentar um motor (outro WebAssembly, um plugin WAM, ou um VST):
  1. implemente `NoteSource` (as notas chegam como MIDI; `output` entra no filtro/volume do Synth Lab);
  2. crie um `kind` novo em `Patch` e os timbres dele;
  3. no SynthEngine, encaminhe noteOn/noteOff/setChord/allOff/bend/modulation para ele, como o Dexed.

  VSTs: o caminho mais simples é um motor "saída MIDI" que manda as mesmas notas para outro
  programa (um DAW ou host de VST). No Windows, Web MIDI já funciona (com um cabo MIDI virtual como
  o loopMIDI); no Mac, seria preciso uma ponte nativa no app (CoreMIDI, pelo Rust/Tauri). Hospedar
  o VST dentro do FretLab também é possível pela parte nativa (Rust), mas dá bem mais trabalho.
*/

export interface NoteSource {
  noteOn(midi: number, velocity?: number): void
  noteOff(midi: number): void
  /** pitch bend em cents */
  setBend(cents: number): void
  /** vibrato: profundidade em cents e velocidade em Hz */
  setVibrato(cents: number, rate: number): void
  /** saída de áudio (motores que só mandam MIDI para fora podem não ter) */
  readonly output?: AudioNode
  dispose(): void
}
