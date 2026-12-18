import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, Search, Star, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui'
import { db } from '../../progress/db'
import type { Patch } from '../engine'
import { FM1_NAMES } from '../fm1'
import { selectPatch, useSynth } from '../store'

/** Famílias do General MIDI (8 programas cada). */
const GM_FAMILIES = ['Pianos', 'Percussão melódica', 'Órgãos', 'Violões e guitarras', 'Baixos', 'Cordas', 'Conjuntos e coros', 'Metais', 'Palhetas', 'Flautas', 'Synth lead', 'Synth pad', 'Efeitos de synth', 'Étnicos', 'Percussão', 'Efeitos sonoros']

interface Category {
  id: string
  label: string
  patches: Patch[]
}

function categories(patches: Patch[]): Category[] {
  const out: Category[] = [{ id: 'osc', label: 'Sintetizador', patches: patches.filter((p) => p.kind === 'osc') }]
  for (const eng of ['obervave', 'fmini'] as const) out.push({ id: `fm1:${eng}`, label: FM1_NAMES[eng], patches: patches.filter((p) => p.kind === 'fm1' && p.engine === eng) })
  const banks = [...new Set(patches.flatMap((p) => (p.kind === 'dx7' ? [p.bank] : [])))]
  for (const b of banks) out.push({ id: `dx7:${b}`, label: `Dexed · ${b}`, patches: patches.filter((p) => p.kind === 'dx7' && p.bank === b) })
  GM_FAMILIES.forEach((label, f) => {
    const list = patches.filter((p) => p.kind === 'sf' && Math.floor(p.program / 8) === f)
    if (list.length) out.push({ id: `sf:${f}`, label, patches: list })
  })
  return out.filter((c) => c.patches.length)
}

const catOf = (cats: Category[], id: string) => cats.find((c) => c.patches.some((p) => p.id === id))?.id ?? cats[0]?.id
const label = (p: Patch) => (p.kind === 'fm1' ? `${String(p.program + 1).padStart(2, '0')} ${p.name}` : p.name)

/**
 * Escolha de timbre: categorias à esquerda (motores e famílias), timbres em botões, busca, anterior /
 * próximo e "Meus presets" (timbre + som ajustado, com nome).
 */
export function TimbreBrowser({ patches }: { patches: Patch[] }) {
  const s = useSynth()
  const ms = s.sounds[s.mode]
  const cats = categories(patches)
  const [cat, setCat] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const presets = useLiveQuery(() => db.synthPresets.orderBy('name').toArray())
  const shownCat = cat ?? (ms.preset ? 'presets' : catOf(cats, ms.patchId))
  const current = patches.find((p) => p.id === ms.patchId)

  const needle = q.trim().toLowerCase()
  const list: Patch[] = needle ? patches.filter((p) => p.name.toLowerCase().includes(needle)) : (cats.find((c) => c.id === shownCat)?.patches ?? [])
  const step = (d: number) => {
    const pool = cats.find((c) => c.id === catOf(cats, ms.patchId))?.patches ?? patches
    const i = pool.findIndex((p) => p.id === ms.patchId)
    const next = pool[(i + d + pool.length) % pool.length]
    if (next) selectPatch(next.id)
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className="grid size-10 place-items-center rounded-xl border border-wood-700 hover:bg-wood-800" onClick={() => step(-1)} aria-label="Timbre anterior">
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <div className="min-w-0 flex-1 rounded-xl border border-wood-700 bg-wood-950 px-3 py-2">
          <p className="truncate font-display text-lg font-bold text-led-amber">{ms.preset ?? (current ? label(current) : '—')}</p>
          <p className="truncate text-xs text-pearl-faint">{ms.preset && current ? `${label(current)} · ` : ''}{cats.find((c) => c.id === catOf(cats, ms.patchId))?.label}</p>
        </div>
        <button className="grid size-10 place-items-center rounded-xl border border-wood-700 hover:bg-wood-800" onClick={() => step(1)} aria-label="Próximo timbre">
          <ChevronRight className="size-5" aria-hidden />
        </button>
        <label className="flex min-h-10 items-center gap-2 rounded-xl border border-wood-700 bg-wood-950 px-3">
          <Search className="size-4 text-pearl-faint" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar timbre" className="w-40 bg-transparent text-pearl outline-none" aria-label="Buscar timbre" />
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-[190px_minmax(0,1fr)]">
        <nav className="flex max-h-72 flex-col gap-0.5 overflow-y-auto pr-1" aria-label="Categorias de timbre">
          <CatButton on={shownCat === 'presets' && !needle} onClick={() => { setCat('presets'); setQ('') }}>
            <Star className="size-3.5" aria-hidden /> Meus presets
          </CatButton>
          {cats.map((c) => (
            <CatButton key={c.id} on={shownCat === c.id && !needle} onClick={() => { setCat(c.id); setQ('') }}>
              {c.label} <span className="ml-auto text-[10px] text-pearl-faint">{c.patches.length}</span>
            </CatButton>
          ))}
        </nav>
        <div className="max-h-72 overflow-y-auto pr-1">
          {shownCat === 'presets' && !needle ? (
            <PresetList patches={patches} presets={presets ?? []} />
          ) : (
            <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-3">
              {list.map((p) => (
                <button
                  key={p.id}
                  onClick={() => selectPatch(p.id)}
                  className={`truncate rounded-lg border px-2.5 py-2 text-left text-sm ${p.id === ms.patchId && !ms.preset ? 'border-enclosure bg-enclosure text-wood-950 font-bold' : 'border-wood-700 bg-wood-950/50 text-pearl hover:border-pearl-faint'}`}
                  title={label(p)}
                >
                  {label(p)}
                </button>
              ))}
              {!list.length && <p className="col-span-full text-sm text-pearl-faint">Nenhum timbre encontrado.</p>}
            </div>
          )}
        </div>
      </div>
      <SavePreset />
    </div>
  )
}

function CatButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-sm ${on ? 'bg-wood-700 font-semibold text-pearl' : 'text-pearl-dim hover:bg-wood-800'}`}>
      {children}
    </button>
  )
}

function PresetList({ patches, presets }: { patches: Patch[]; presets: import('../../progress/db').SynthPreset[] }) {
  const ms = useSynth((x) => x.sounds[x.mode])
  if (!presets.length) return <p className="text-sm text-pearl-faint">Nenhum preset ainda. Ajuste um timbre (envelope, filtro…) e use "Salvar preset" abaixo.</p>
  return (
    <ul className="grid gap-1.5">
      {presets.map((p) => {
        const base = patches.find((x) => x.id === p.patchId)
        const on = ms.preset === p.name && ms.patchId === p.patchId
        return (
          <li key={p.id} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${on ? 'border-enclosure bg-enclosure/15' : 'border-wood-700 bg-wood-950/50'}`}>
            <button className="min-w-0 flex-1 text-left" onClick={() => selectPatch(p.patchId, undefined, p.sound, p.name)}>
              <span className="block truncate font-semibold text-pearl">{p.name}</span>
              <span className="block truncate text-xs text-pearl-faint">{base ? base.name : 'timbre indisponível aqui'}</span>
            </button>
            <button className="grid size-8 place-items-center rounded-lg text-pearl-faint hover:text-led-red" onClick={() => confirm(`Apagar o preset "${p.name}"?`) && void db.synthPresets.delete(p.id!)} aria-label={`Apagar ${p.name}`}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Salva o timbre atual com o som ajustado; mesmo nome substitui. */
function SavePreset() {
  const ms = useSynth((x) => x.sounds[x.mode])
  const [name, setName] = useState('')
  const save = async () => {
    const n = name.trim()
    if (!n) return
    const same = await db.synthPresets.where('name').equals(n).first()
    if (same) await db.synthPresets.update(same.id!, { patchId: ms.patchId, sound: ms.sound })
    else await db.synthPresets.add({ name: n, patchId: ms.patchId, sound: ms.sound, createdAt: Date.now() })
    selectPatch(ms.patchId, undefined, ms.sound, n)
    setName('')
  }
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do preset (ex.: Baixo seco)" className="min-h-10 flex-1 rounded-xl border border-wood-700 bg-wood-950 px-3 text-pearl" aria-label="Nome do preset" />
      <Button type="submit" variant="secondary" disabled={!name.trim()}>
        <Star className="size-4" aria-hidden /> Salvar preset
      </Button>
    </form>
  )
}
