import { audioCtx, playNote, setNoteVoice, trackNote } from './engine'
import { GM, parseSf2, playbackRate, zonesFor, type SoundFont } from './sf2'

/*
  Timbres de baixo e guitarra a partir do SoundFont de melhor qualidade disponível: o que o usuário
  carregou em Ajustes (ex.: GeneralUser GS) ou, sem ele, o padrão que vem com o app.
*/

let loading: Promise<SoundFont | null> | null = null
/** SoundFont já carregado (para tocar um programa específico sem esperar) */
let loaded: SoundFont | null = null
const buffers = new Map<number, AudioBuffer>()

/** Carrega (uma vez) o SoundFont. `null` se não houver nenhum disponível (versão do claude.ai). */
export function loadVoices(): Promise<SoundFont | null> {
  loading ??= (async () => {
    const { customSoundFont, alphaTabPaths } = await import('../library/alphatab')
    const custom = await customSoundFont()
    if (custom) return parseSf2(await custom.data.arrayBuffer())
    const url = alphaTabPaths().soundFont
    if (!url) return null
    return parseSf2(await (await fetch(url)).arrayBuffer())
  })().then((sf) => (loaded = sf)).catch((e) => {
    console.error('SoundFont para o treino de ouvido:', e)
    return null
  })
  return loading
}

/** O SoundFont mudou em Ajustes: recarregar na próxima nota. */
export function resetVoices() {
  loading = null
  loaded = null
  buffers.clear()
}

export function sampleBuffer(sf: SoundFont, index: number) {
  const cached = buffers.get(index)
  if (cached) return cached
  const s = sf.samples[index]
  const len = Math.max(1, s.end - s.start)
  const c = audioCtx()
  const buf = c.createBuffer(1, len, s.sampleRate)
  const out = buf.getChannelData(0)
  for (let i = 0; i < len; i++) out[i] = sf.data[s.start + i] / 32768
  buffers.set(index, buf)
  return buf
}

/**
 * Toca uma nota com o timbre do programa GM. Devolve `false` se o SoundFont não estiver pronto
 * (quem chama pode cair no sintetizador).
 */
export function playVoice(sf: SoundFont, program: number, midi: number, when: number, gain = 0.6, duration = 1.6, cut = false) {
  const zones = zonesFor(sf, program, midi)
  if (!zones.length) return false
  const c = audioCtx()
  for (const z of zones) {
    const s = sf.samples[z.sample]
    const src = c.createBufferSource()
    src.buffer = sampleBuffer(sf, z.sample)
    src.playbackRate.value = playbackRate(z, midi)
    const offset = Math.max(0, z.startOffset) / s.sampleRate
    if (z.loop) {
      src.loop = true
      src.loopStart = (s.loopStart - s.start + z.loopStartOffset) / s.sampleRate
      src.loopEnd = (s.loopEnd - s.start + z.loopEndOffset) / s.sampleRate
    }
    const g = c.createGain()
    const level = (gain * 10 ** (-z.attenuation / 20)) / Math.sqrt(zones.length)
    g.gain.setValueAtTime(level, when)
    // solta a nota no fim, com um decaimento curto (sem estalo)
    // abafada (a próxima nota corta): solta rápido; senão, decaimento suave
    const release = cut ? 0.04 : 0.3
    g.gain.setValueAtTime(level, when + duration)
    g.gain.exponentialRampToValueAtTime(0.0001, when + duration + release)
    src.connect(g).connect(c.destination)
    src.start(when, offset)
    src.stop(when + duration + release + 0.05)
    trackNote(src, g)
  }
  return true
}

/**
 * Todas as notas do app (lições de ouvido, braço, acordes) passam a soar com o timbre do
 * instrumento configurado, assim que o SoundFont carregar.
 */
export async function applyInstrumentVoice(kind: 'bass' | 'guitar') {
  const sf = await loadVoices()
  const program = kind === 'bass' ? GM.fingerBass : GM.cleanGuitar
  setNoteVoice(sf ? (midi, when, gain, dur) => playVoice(sf, program, midi, when, gain, dur ?? 1.6, dur !== undefined) : null)
}

/**
 * Toca uma nota com um programa GM específico (ex.: slap bass), se o SoundFont já estiver
 * carregado; senão cai no timbre normal do app. `cut` = a próxima nota corta esta.
 */
export function playProgramNote(program: number, midi: number, gain = 0.6, cut?: number, at?: number) {
  const when = at ?? audioCtx().currentTime
  if (loaded && playVoice(loaded, program, midi, when, gain, cut ?? 1.6, cut !== undefined)) return
  playNote(midi, when, gain, false, cut)
}
