import { useLiveQuery } from 'dexie-react-hooks'
import { Gamepad2, Lock, RotateCcw, Trash2, Upload } from 'lucide-react'
import { db } from '../progress/db'
import { parseBank } from '../synth/dexed'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Fretboard, type Marker } from '../components/Fretboard'
import { Button, PageHeader, Segmented } from '../components/ui'
import { Kbd } from '../components/useHotkeys'
import { useInstrument, useNoteName, useSettings } from '../progress/settings'
import { SynthController, leadOffset } from '../synth/controller'
import { DEFAULT_SOUND, type SoundParams } from '../synth/engine'
import { attachSynthInput, BUTTON_LABEL } from '../synth/input'
import { MODE_DEFAULTS, MODES, useSynth, type SynthMode } from '../synth/store'
import {
  CHORD_SCALES, DEFAULT_JOYSTICK, DIRECTION_ARROW, DIRECTIONS, SYNTH_CHORDS, chordLabel, degreeLabel, familyOf, modifiedQuality, scaleChords, scaleNote,
  type ChordFamily, type Direction, type SynthChord,
} from '../synth/theory'
import { pcAt } from '../theory/instrument'
import { SCALES, mod12, prefersFlats, type ScaleId } from '../theory/notes'

const KEY_LABEL = ['1', '2', '3', '4', '5', '6', '7', '8']
const GRID: (Direction | null)[] = ['upleft', 'up', 'upright', 'left', null, 'right', 'downleft', 'down', 'downright']

/**
 * Synth Lab: instrumento de acordes, synth lead e synth bass, tocado com controle de Xbox, teclado
 * ou mouse. Os acordes vêm do campo harmônico do tom escolhido; o analógico muda o tipo.
 */
export function SynthPage() {
  // um controlador por visita à página (motor de som + entradas)
  const [ctl] = useState(() => new SynthController())
  useEffect(() => {
    ctl.start()
    const off = attachSynthInput(ctl, ctl.setGamepad)
    return () => {
      off()
      ctl.stop()
    }
  }, [ctl])
  const view = useSyncExternalStore(ctl.subscribe, ctl.getView)
  const s = useSynth()
  const noteName = useNoteName()
  const inst = useInstrument()
  const leftHanded = useSettings((x) => x.leftHanded)
  const flats = prefersFlats(s.key, s.scale === 'minor' ? 'minor' : 'major')
  const chords = scaleChords(s.key, s.scale)
  const isChords = s.mode === 'chords'
  const ms = s.sounds[s.mode]
  const setSound = (p: Partial<SoundParams>) => s.set({ sounds: { ...s.sounds, [s.mode]: { ...ms, sound: { ...ms.sound, ...p } } } })
  const scales = isChords ? CHORD_SCALES : (Object.keys(SCALES) as ScaleId[])

  // rótulo de cada tecla: acorde (com o tipo do analógico, se ela estiver soando) ou nota da escala
  const keyLabel = (i: number) => {
    if (isChords) {
      const base = s.keyChords[i] ?? chords[i].quality
      const q = view.active === i ? modifiedQuality(base, view.dir, s.joystick) : base
      return { main: chordLabel(chords[i].root, q, flats), sub: chords[i].roman }
    }
    const midi = scaleNote(s.key, s.scale, i, (s.mode === 'bass' ? 36 : 60) + 12 * s.octave)
    return { main: noteName(mod12(midi), flats), sub: degreeLabel(s.scale, i) }
  }

  // analógico: tipos de acorde da família da tecla soando (ou maior), ou oitava/meio tom
  const family: ChordFamily = isChords && view.active !== null ? familyOf(s.keyChords[view.active] ?? chords[view.active].quality) : 'maj'
  const dirLabel = (d: Direction | null) => {
    if (!isChords) {
      const o = leadOffset(d)
      return d ? `${o > 6 ? '+8ª' : o < -6 ? '−8ª' : ''}${Math.abs(o % 12) === 1 ? (o % 12 > 0 ? ' ♯' : ' ♭') : ''}`.trim() : 'nota'
    }
    return d ? SYNTH_CHORDS[s.joystick[family][d]].symbol || 'maior' : 'base'
  }

  // braço: onde estão as notas soando (até a casa 12), fundamental em destaque
  const soundingPcs = new Set(view.sounding.map(mod12))
  const rootPc = view.chord ? view.chord.root : view.sounding[0] !== undefined ? mod12(view.sounding[0]) : null
  const markers: Marker[] = []
  for (let string = 0; string < inst.openMidi.length; string++)
    for (let fret = 0; fret <= 12; fret++) {
      const pc = pcAt(inst, { string, fret })
      if (soundingPcs.has(pc)) markers.push({ string, fret, tone: pc === rootPc ? 'root' : 'neutral', label: noteName(pc, flats) })
    }

  const sustainLabel = view.hold ? 'Sustentando' : 'Sustentar'

  return (
    <div className="mx-auto max-w-[1760px] min-[2200px]:max-w-[2360px] px-4 md:px-10 pt-6 md:pt-8 pb-16">
      <PageHeader eyebrow="Instrumento" title="Synth Lab">
        Acordes do campo harmônico com um botão, synth lead e synth bass presos à escala. Toque com controle de Xbox, teclado ou mouse.
      </PageHeader>

      <div className="grid gap-6 2xl:grid-cols-[380px_minmax(0,1fr)_440px] items-start">
        {/* tom, escala, modo, oitava */}
        <section className="panel p-5 grid gap-4">
          <Segmented<SynthMode> label="Modo" value={s.mode} onChange={(mode) => s.set({ mode, scale: mode === 'chords' && !CHORD_SCALES.includes(s.scale) ? 'major' : s.scale })} options={MODES} />
          <div>
            <p className="eyebrow mb-1.5">Tom <span className="normal-case tracking-normal text-pearl-faint">(Q / W, D-pad ← →)</span></p>
            <div className="grid grid-cols-6 gap-1" role="radiogroup" aria-label="Tom">
              {Array.from({ length: 12 }, (_, pc) => (
                <button key={pc} role="radio" aria-checked={s.key === pc} onClick={() => s.set({ key: pc })} className={`min-h-9 rounded-lg text-sm font-semibold ${s.key === pc ? 'bg-enclosure text-wood-950' : 'text-pearl-dim hover:bg-wood-800'}`}>
                  {noteName(pc, prefersFlats(pc))}
                </button>
              ))}
            </div>
          </div>
          <label className="grid gap-1 text-sm">
            <span className="eyebrow">Escala</span>
            <select value={s.scale} onChange={(e) => s.set({ scale: e.target.value as ScaleId })} className="min-h-11 rounded-xl bg-wood-950 border border-wood-700 px-3 text-pearl">
              {scales.map((sc) => (
                <option key={sc} value={sc}>{SCALES[sc].name}</option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-2">
            <span className="eyebrow mr-auto">Oitava <span className="normal-case tracking-normal text-pearl-faint">(Z / X, D-pad ↑ ↓)</span></span>
            <Button variant="ghost" onClick={() => ctl.action('octaveDown')} aria-label="Oitava abaixo">−</Button>
            <span className="font-mono w-8 text-center">{s.octave > 0 ? `+${s.octave}` : s.octave}</span>
            <Button variant="ghost" onClick={() => ctl.action('octaveUp')} aria-label="Oitava acima">+</Button>
          </div>
          {isChords && (
            <label className="flex items-center gap-2 text-sm text-pearl-dim">
              <input type="checkbox" checked={s.bassNote} onChange={(e) => s.set({ bassNote: e.target.checked })} /> Baixo na fundamental (uma oitava abaixo)
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-pearl-dim">
            <input type="checkbox" checked={s.drone} onChange={(e) => s.set({ drone: e.target.checked })} /> Modo drone: um toque segura, o segundo toque na mesma tecla some num fade
          </label>
          {s.drone && <Slider label="Fade do drone" value={s.droneFade} min={0.3} max={10} log fmt={ms_} onChange={(v) => s.set({ droneFade: v })} reset={2.5} />}
          <Button variant={view.hold ? 'primary' : 'secondary'} onClick={() => ctl.action('sustain')}>
            <Lock className="size-4" aria-hidden /> {sustainLabel} <Kbd>Shift</Kbd>
          </Button>
          <p className="flex items-center gap-2 text-sm text-pearl-dim">
            <Gamepad2 className={`size-5 ${view.gamepad ? 'text-led-green' : 'text-pearl-faint'}`} aria-hidden />
            {view.gamepad ? <>Controle conectado: <span className="truncate text-pearl">{view.gamepad}</span></> : 'Conecte um controle (USB ou Bluetooth) e aperte qualquer botão dele.'}
          </p>
        </section>

        {/* as 8 teclas e o analógico */}
        <section className="grid gap-5 min-w-0">
          <div className="grid grid-cols-4 gap-3" role="group" aria-label="Teclas do instrumento">
            {Array.from({ length: 8 }, (_, i) => {
              const { main, sub } = keyLabel(i)
              const on = view.active === i
              return (
                <button
                  key={i}
                  onMouseDown={() => ctl.press(i)}
                  onMouseUp={() => ctl.release(i)}
                  onMouseLeave={() => view.pressed.includes(i) && ctl.release(i)}
                  className={`relative grid min-h-36 place-items-center rounded-2xl border-2 px-2 py-4 transition-colors select-none ${on ? 'border-enclosure bg-enclosure/25 text-pearl' : 'border-wood-700 bg-wood-900/60 text-pearl hover:border-wood-600'}`}
                >
                  <span className="absolute left-3 top-2 font-mono text-xs text-pearl-faint">{sub}</span>
                  <span className="absolute right-2 top-2 flex gap-1">
                    <Kbd>{KEY_LABEL[i]}</Kbd>
                    <span className="rounded-md border border-wood-600 px-1.5 font-mono text-[11px] text-pearl-faint">{BUTTON_LABEL[i]}</span>
                  </span>
                  <span className="font-display text-4xl font-black">{main}</span>
                </button>
              )
            })}
          </div>

          <div className="grid gap-4 md:grid-cols-[auto_minmax(0,1fr)] items-center">
            <div className="grid grid-cols-3 gap-1.5 w-64" aria-label="Analógico esquerdo">
              {GRID.map((d, i) => (
                <div key={i} className={`grid h-16 place-items-center rounded-xl border text-center text-sm ${view.dir === d ? 'border-enclosure bg-enclosure/20 text-pearl' : 'border-wood-700 text-pearl-dim'}`}>
                  <span className="text-xs text-pearl-faint">{d ? DIRECTION_ARROW[d] : '●'}</span>
                  <span className="font-semibold">{dirLabel(d)}</span>
                </div>
              ))}
            </div>
            <div className="grid gap-2 text-sm text-pearl-dim">
              <p>
                <strong className="text-pearl">Analógico esquerdo</strong> (ou setas): {isChords ? 'muda o tipo do acorde enquanto ele soa.' : '↑/↓ oitava, ←/→ meio tom (nota de passagem).'}
              </p>
              <p>
                <strong className="text-pearl">Analógico direito:</strong> pitch bend (←/→) e modulation (↑, vibrato).
              </p>
              <Meter label="Pitch bend" value={(view.bend + 1) / 2} center />
              <Meter label="Modulation" value={view.mod} />
            </div>
          </div>

          <div className="rounded-xl border border-wood-700/60 bg-wood-950/40 p-3">
            <p className="eyebrow mb-1">
              {view.chord ? `Soando: ${chordLabel(view.chord.root, view.chord.quality, flats)}` : view.sounding.length ? `Soando: ${view.sounding.map((m) => noteName(mod12(m), flats)).join(' ')}` : 'Notas no braço'}
            </p>
            <div className="-mx-2 overflow-x-auto px-2">
              <Fretboard even inst={inst} from={0} to={12} markers={markers} leftHanded={leftHanded} orientation="horizontal" />
            </div>
          </div>

          {isChords && <Customize />}
        </section>

        {/* timbre e som */}
        <section className="panel p-5 grid gap-4">
          <label className="grid gap-1 text-sm">
            <span className="eyebrow">Timbre <span className="normal-case tracking-normal text-pearl-faint">(T, View)</span></span>
            <select value={ms.patchId} onChange={(e) => s.set({ sounds: { ...s.sounds, [s.mode]: { ...ms, patchId: e.target.value } } })} className="min-h-11 rounded-xl bg-wood-950 border border-wood-700 px-3 text-pearl">
              <optgroup label="Sintetizador">
                {view.patches.filter((p) => p.kind === 'osc').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </optgroup>
              <optgroup label="SoundFont">
                {view.patches.filter((p) => p.kind === 'sf').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </optgroup>
              {[...new Set(view.patches.flatMap((p) => (p.kind === 'dx7' ? [p.bank] : [])))].map((bank) => (
                <optgroup key={bank} label={`Dexed (DX7) · ${bank}`}>
                  {view.patches.filter((p) => p.kind === 'dx7' && p.bank === bank).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <DexedBanks />
          {view.error && <p className="text-sm text-led-red">{view.error}</p>}
          <Slider label="Volume" value={ms.sound.volume} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setSound({ volume: v })} reset={DEFAULT_SOUND.volume} />
          <Slider label="Ataque" value={ms.sound.attack} min={0.001} max={2} log fmt={ms_} onChange={(v) => setSound({ attack: v })} />
          <Slider label="Decaimento" value={ms.sound.decay} min={0.01} max={3} log fmt={ms_} onChange={(v) => setSound({ decay: v })} />
          <Slider label="Sustentação" value={ms.sound.sustain} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setSound({ sustain: v })} />
          <Slider label="Soltura" value={ms.sound.release} min={0.01} max={4} log fmt={ms_} onChange={(v) => setSound({ release: v })} />
          <Slider label="Cutoff (filtro)" value={ms.sound.cutoff} min={80} max={16000} log fmt={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`)} onChange={(v) => setSound({ cutoff: v })} />
          <Slider label="Ressonância" value={ms.sound.resonance} min={0.1} max={18} step={0.1} fmt={(v) => v.toFixed(1)} onChange={(v) => setSound({ resonance: v })} />
          <label className="flex items-center gap-2 text-sm text-pearl-dim">
            <input type="checkbox" checked={!!ms.sound.portamento} onChange={(e) => setSound({ portamento: e.target.checked, glide: e.target.checked && !ms.sound.glide ? 0.12 : ms.sound.glide })} />
            Portamento {isChords ? '(cada voz do acorde desliza até o próximo)' : '(a nota desliza até a próxima)'}
          </label>
          {ms.sound.portamento && <Slider label="Tempo do portamento" value={ms.sound.glide || 0.001} min={0.005} max={1.5} log fmt={ms_} onChange={(v) => setSound({ glide: v })} reset={0.12} />}
          <Slider label="Velocidade do vibrato" value={ms.sound.vibratoRate} min={1} max={12} step={0.1} fmt={(v) => `${v.toFixed(1)} Hz`} onChange={(v) => setSound({ vibratoRate: v })} />
          <Button variant="ghost" onClick={() => s.set({ sounds: { ...s.sounds, [s.mode]: MODE_DEFAULTS[s.mode] } })}>
            <RotateCcw className="size-4" aria-hidden /> Som padrão deste modo
          </Button>
          <p className="text-xs text-pearl-faint">Dica: ataque e soltura no mínimo deixam o som seco, para frases rápidas. Duplo clique num controle volta ao valor padrão.</p>
        </section>
      </div>

      <p className="mt-6 text-sm text-pearl-faint">
        Teclado: <Kbd>1</Kbd>–<Kbd>8</Kbd> (ou A S D F G H J K) tocam · setas = analógico · <Kbd>Shift</Kbd> sustenta · <Kbd>Q</Kbd>/<Kbd>W</Kbd> tom · <Kbd>Z</Kbd>/<Kbd>X</Kbd> oitava · <Kbd>Tab</Kbd> modo · <Kbd>T</Kbd> timbre. Controle: A B X Y LB RB LT RT tocam · analógico esquerdo = tipo/oitava · direito = bend e modulation · R3 sustenta · Start modo · View timbre.
      </p>
    </div>
  )
}

const ms_ = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`)

/** Controle deslizante; `log` para tempos e frequências; duplo clique volta ao padrão. */
function Slider({ label, value, min, max, step, log, fmt, onChange, reset }: { label: string; value: number; min: number; max: number; step?: number; log?: boolean; fmt: (v: number) => string; onChange: (v: number) => void; reset?: number }) {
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

function Meter({ label, value, center }: { label: string; value: number; center?: boolean }) {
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
function Customize() {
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
function DexedBanks() {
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
