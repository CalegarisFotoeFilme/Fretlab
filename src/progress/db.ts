import Dexie, { type EntityTable } from 'dexie'

export interface LessonProgress {
  lessonId: string
  stars: number // 0..3 (melhor resultado)
  bestAccuracy: number
  attempts: number
  lastPlayedAt: number
}

export interface PracticeDay {
  day: string // YYYY-MM-DD (horário local)
  xp: number
  minutes: number
}

export interface Song {
  id?: number
  title: string
  artist: string
  songsterrUrl?: string
  file?: Blob
  fileName?: string
  /** De onde veio a tab: Guitar Pro, MusicXML ou MIDI convertido pelo FretLab. */
  origin?: 'gp' | 'musicxml' | 'midi'
  skippedTracks?: string[]
  /** mixagem do player desta música: volume geral (0–1) e por faixa (multiplicador 0–2, índice da faixa) */
  mix?: { master: number; tracks: Record<number, number> }
  /** faixas com instrumento e afinação (lido do arquivo; filtros da biblioteca) */
  tracks?: import('../library/songMeta').TrackMeta[]
  /** vídeos e sincronia do Songsterr, salvos na primeira vez (funciona sem buscar de novo) */
  sync?: import('../library/songsterrSync').SongsterrSync
  notes?: string
  addedAt: number
  lastOpenedAt?: number
}

/** Andamento de cada exercício técnico do Treino do Dia. */
export interface DrillProgress {
  id: string
  /** andamento alvo atual */
  bpm: number
  /** maior andamento tocado limpo */
  best: number
  /** dias em que o exercício foi feito */
  sessions: number
  lastDay: string
}

/** Arquivos grandes do usuário (ex.: o SoundFont do player). Fora do backup JSON. */
/** Repertório: músicas da biblioteca para estudar em ordem (ex.: "Treino igreja"). */
export interface Playlist {
  id?: number
  name: string
  songIds: number[]
  createdAt: number
}

/** Cartucho DX7 (32 vozes) carregado no Synth Lab; guardado como bytes (não Blob, por causa do WebKit). */
export interface Dx7Bank {
  id?: number
  name: string
  data: Uint8Array
  addedAt: number
}

/** Setup salvo do Synth Lab (tom, escala, modo, timbres, acordes, analógico e pedais). */
export interface SynthSetup {
  id?: number
  name: string
  data: import('../synth/store').SynthSnapshot
  createdAt: number
}

/** Preset do Synth Lab: um timbre com o som ajustado (envelope, filtro…), com nome. */
export interface SynthPreset {
  id?: number
  name: string
  patchId: string
  sound: import('../synth/engine').SoundParams
  createdAt: number
}

/** Memória de um firmware do FM-1 (o que o SAVE do próprio aparelho grava). */
export interface Fm1Flash {
  kind: 'obervave' | 'fmini'
  /** OberVave: os 9 blocos juntos; FMini-1: setor (offset) → 4096 bytes */
  data: ArrayBuffer | Record<string, ArrayBuffer>
  savedAt: number
}

export interface Asset {
  id: 'soundfont'
  name: string
  data: Blob
  addedAt: number
}

export const db = new Dexie('fretlab') as Dexie & {
  lessons: EntityTable<LessonProgress, 'lessonId'>
  days: EntityTable<PracticeDay, 'day'>
  songs: EntityTable<Song, 'id'>
  drills: EntityTable<DrillProgress, 'id'>
  assets: EntityTable<Asset, 'id'>
  facts: EntityTable<import('./facts').FactProgress, 'key'>
  playlists: EntityTable<Playlist, 'id'>
  dx7Banks: EntityTable<Dx7Bank, 'id'>
  synthSetups: EntityTable<SynthSetup, 'id'>
  synthPresets: EntityTable<SynthPreset, 'id'>
  fm1Flash: EntityTable<Fm1Flash, 'kind'>
}

db.version(1).stores({
  lessons: 'lessonId, lastPlayedAt',
  days: 'day',
  songs: '++id, title, addedAt, lastOpenedAt',
})
// v2: andamentos do Treino do Dia
db.version(2).stores({ drills: 'id' })
// v3: SoundFont do usuário
db.version(3).stores({ assets: 'id' })
// v4: revisão por fato errado (nota/casa, intervalo, grau)
db.version(4).stores({ facts: 'key, due' })
// v5: repertórios (listas de músicas para estudar em ordem)
db.version(5).stores({ playlists: '++id, name' })
// v6: cartuchos DX7 (.syx) do motor Dexed do Synth Lab
db.version(6).stores({ dx7Banks: '++id, name' })
// v7: setups salvos do Synth Lab
db.version(7).stores({ synthSetups: '++id, name' })
// v8: presets de timbre do Synth Lab e a memória dos firmwares do FM-1
db.version(8).stores({ synthPresets: '++id, name', fm1Flash: 'kind' })
