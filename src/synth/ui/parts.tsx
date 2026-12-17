import { useLiveQuery } from 'dexie-react-hooks'
import { RotateCcw, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui'
import { db } from '../../progress/db'
import { prefersFlats } from '../../theory/notes'
import { parseBank } from '../dexed'
import { useSynth } from '../store'
import { DEFAULT_JOYSTICK, DIRECTION_ARROW, DIRECTIONS, SYNTH_CHORDS, chordLabel, scaleChords, type ChordFamily, type SynthChord } from '../theory'

/* Peças da tela do Synth Lab: controles deslizantes, medidores, personalização e cartuchos do Dexed. */

export const ms_ = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`)

/** Controle deslizante; `log` para tempos e frequências; duplo clique volta ao padrão. */
export function Slider({ label, value, min, max, step, log, fmt, onChange, reset }: { label: string; value: number; min: number; max: number; step?: number; log?: boolean; fmt: (v: number) => string; onChange: (v: number) => void; reset?: number }) {
  const toPos = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min))
  const fromPos = (p: number) => (log ? min * (max / min) ** p : min + p * (max - min))
  return (
    <label className="grid gap-1 text-sm" onDoubleClick={() => reset !== undefined && onChange(reset)}>
      <span className="flex justify-between">
        <span className="text-pearl-dim">{label}</span>
        <span className="font-mono text-pearl">{fmt(value)}</span>
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={log ? 0.001 : (step ?? 0.01) / (max - min)}
        value={toPos(value)}
        onChange={(e) => onChange(fromPos(Number(e.target.value)))}
        className="w-full accent-[var(--color-enclosure)]"
      />
    </label>
  )
}

export function Meter({ label, value, center }: { label: string; value: number; center?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 text-xs">{label}</span>
      <div className="relative h-2 flex-1 rounded-full bg-wood-950">
        {center && <div className="absolute left-1/2 top-0 h-full w-px bg-wood-600" />}
        <div className="absolute top-0 h-full w-2 -translate-x-1/2 rounded-full bg-enclosure" style={{ left: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
      </div>
    </div>
  )
}

/** Personalizar o acorde de cada tecla e o que cada direção do analógico faz. */
export function Customize() {
  const s = useSynth()
  const chords = scaleChords(s.key, s.scale)
  const flats = prefersFlats(s.key)
  const qualities = Object.keys(SYNTH_CHORDS) as SynthChord[]
  const families: { id: ChordFamily; label: string }[] = [
    { id: 'maj', label: 'Acordes maiores' },
    { id: 'min', label: 'Acordes menores' },
    { id: 'dim', label: 'Diminutos' },
  ]
  return (
    <details className="panel p-4">
      <summary className="cursor-pointer font-semibold">Personalizar acordes e analógico</summary>
      <div className="mt-3 grid gap-4">
        <div className="grid grid-cols-4 gap-2">
          {chords.map((c, i) => (
            <label key={i} className="grid gap-1 text-xs text-pearl-dim">
              Tecla {i + 1} ({c.roman})
              <select
                value={s.keyChords[i] ?? ''}
                onChange={(e) => s.set({ keyChords: s.keyChords.map((q, j) => (j === i ? ((e.target.value || null) as SynthChord | null) : q)) })}
                className="min-h-9 rounded-lg bg-wood-950 border border-wood-700 px-2 text-sm text-pearl"
              >
                <option value="">{chordLabel(c.root, c.quality, flats)} (do tom)</option>
                {qualities.map((q) => <option key={q} value={q}>{chordLabel(c.root, q, flats)}</option>)}
              </select>
            </label>
          ))}
        </div>
        {families.map((f) => (
          <div key={f.id}>
            <p className="eyebrow mb-1">Analógico nos {f.label.toLowerCase()}</p>
            <div className="grid grid-cols-4 gap-2">
              {DIRECTIONS.map((d) => (
                <label key={d} className="grid gap-1 text-xs text-pearl-dim">
                  {DIRECTION_ARROW[d]}
                  <select
                    value={s.joystick[f.id][d]}
                    onChange={(e) => s.set({ joystick: { ...s.joystick, [f.id]: { ...s.joystick[f.id], [d]: e.target.value as SynthChord } } })}
                    className="min-h-9 rounded-lg bg-wood-950 border border-wood-700 px-2 text-sm text-pearl"
                  >
                    {qualities.map((q) => <option key={q} value={q}>{SYNTH_CHORDS[q].name}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>
        ))}
        <Button variant="ghost" className="self-start" onClick={() => s.set({ keyChords: Array(8).fill(null), joystick: DEFAULT_JOYSTICK })}>
          <RotateCcw className="size-4" aria-hidden /> Restaurar padrão
        </Button>
      </div>
    </details>
  )
}

/** Cartuchos DX7 (.syx) para o motor Dexed: carregar e remover. */
export function DexedBanks() {
  const banks = useLiveQuery(() => db.dx7Banks.orderBy('name').toArray())
  const [msg, setMsg] = useState<string | null>(null)
  const load = async (files: FileList) => {
    const ok: string[] = []
    for (const f of [...files]) {
      try {
        const data = new Uint8Array(await f.arrayBuffer())
        parseBank(data)
        await db.dx7Banks.add({ name: f.name.replace(/\.syx$/i, ''), data, addedAt: Date.now() })
        ok.push(f.name)
      } catch (e) {
        setMsg(`${f.name}: ${(e as Error).message}`)
        return
      }
    }
    setMsg(`${ok.length} ${ok.length === 1 ? 'cartucho carregado' : 'cartuchos carregados'}: as vozes aparecem em Timbre.`)
  }
  return (
    <details className="rounded-xl border border-wood-700/60 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Dexed (DX7): cartuchos {banks?.length ? `(${banks.length})` : ''}</summary>
      <p className="mt-2 text-pearl-dim">
        O motor FM do Dexed (msfa) toca vozes de cartuchos DX7: arquivos <code>.syx</code> de 32 vozes, os mesmos que o Dexed usa. Carregue os seus; cada voz aparece em Timbre.
      </p>
      <label className="mt-2 inline-flex items-center gap-2 min-h-10 px-3 rounded-xl bg-wood-800 border border-wood-600/60 font-semibold cursor-pointer hover:bg-wood-700">
        <Upload className="size-4" aria-hidden /> Carregar cartucho .syx
        <input type="file" accept=".syx" multiple className="sr-only" onChange={(e) => e.target.files && void load(e.target.files)} />
      </label>
      {msg && <p className="mt-2 text-pearl-dim">{msg}</p>}
      <ul className="mt-2 grid gap-1">
        {banks?.map((b) => (
          <li key={b.id} className="flex items-center justify-between gap-2">
            <span className="truncate">{b.name}</span>
            <button className="text-pearl-faint hover:text-led-red" onClick={() => void db.dx7Banks.delete(b.id!)} aria-label={`Remover ${b.name}`}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
