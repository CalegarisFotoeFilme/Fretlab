import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '../../components/ui'
import { FX_DEFS, fmtFx, fxTarget, newFx, type FxParamDef, type FxSlot, type FxType, type ModTarget } from '../fx'
import { useSynth } from '../store'

/**
 * Botão giratório: arrastar para cima/baixo (ou a roda do mouse) muda o valor; setas do teclado
 * também; duplo clique volta ao padrão. O valor aparece num selo embaixo.
 */
export function Knob({ def, value, onChange, modOn, onMod }: { def: FxParamDef; value: number; onChange: (v: number) => void; modOn?: boolean; onMod?: () => void }) {
  const toPos = (v: number) => (def.log ? Math.log(v / def.min) / Math.log(def.max / def.min) : (v - def.min) / (def.max - def.min))
  const fromPos = (p: number) => {
    const q = Math.max(0, Math.min(1, p))
    return def.log ? def.min * (def.max / def.min) ** q : def.min + q * (def.max - def.min)
  }
  const pos = toPos(value)
  const drag = useRef<{ y: number; p: number } | null>(null)
  const angle = -135 + pos * 270
  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="text-xs font-semibold text-wood-800">{def.label}</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label={def.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos * 100)}
        aria-valuetext={fmtFx(def, value)}
        className="relative size-16 cursor-ns-resize rounded-full bg-wood-950 shadow-[0_4px_8px_-2px_rgb(0_0_0/0.6),inset_0_2px_3px_rgb(255_255_255/0.12)] outline-none focus-visible:ring-2 focus-visible:ring-enclosure"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, p: pos }
        }}
        onPointerMove={(e) => drag.current && onChange(fromPos(drag.current.p + (drag.current.y - e.clientY) / 180))}
        onPointerUp={() => (drag.current = null)}
        onWheel={(e) => onChange(fromPos(pos - Math.sign(e.deltaY) * 0.02))}
        onDoubleClick={() => onChange(def.def)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(fromPos(pos + 0.02))
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(fromPos(pos - 0.02))
        }}
      >
        <div className="absolute inset-0 rounded-full" style={{ transform: `rotate(${angle}deg)` }}>
          <div className="absolute left-1/2 top-1.5 h-5 w-1 -translate-x-1/2 rounded-full bg-enclosure" />
        </div>
      </div>
      <span className="rounded-md bg-wood-950 px-2 py-0.5 font-mono text-[11px] text-led-amber">{fmtFx(def, value)}</span>
      {onMod && !def.noMod && (
        <button
          onClick={onMod}
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${modOn ? 'bg-enclosure text-wood-950' : 'text-wood-700 hover:bg-wood-950/10'}`}
          title={modOn ? 'O modulation comanda este botão (clique para voltar ao vibrato)' : 'Fazer o modulation (analógico direito ↑) comandar este botão'}
          aria-pressed={modOn}
        >
          MOD
        </button>
      )}
    </div>
  )
}

/** A cadeia de pedais: liga/desliga, botões, ordem, remover e acrescentar. */
export function Pedalboard() {
  const s = useSynth()
  const fx = s.fx ?? []
  const set = (next: FxSlot[]) => s.set({ fx: next })
  const update = (id: string, patch: Partial<FxSlot>) => set(fx.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= fx.length) return
    const next = [...fx]
    ;[next[i], next[j]] = [next[j], next[i]]
    set(next)
  }
  return (
    <div className="grid gap-4">
      <p className="text-sm text-pearl-dim">O som passa pelos pedais da esquerda para a direita. Arraste os botões para cima ou para baixo (ou use a roda do mouse); duplo clique volta ao padrão.</p>
      <ModTargetSelect />
      <div className="grid gap-4 md:grid-cols-2">
        {fx.map((f, i) => (
          <section key={f.id} className={`rounded-2xl border p-4 ${f.on ? 'border-pearl/40 bg-nickel' : 'border-wood-700 bg-nickel/60'}`}>
            <div className="mb-3 flex items-center gap-2 text-wood-950">
              <button
                onClick={() => update(f.id, { on: !f.on })}
                className="flex items-center gap-2 rounded-full bg-wood-950 px-3 py-1 text-xs font-bold text-pearl"
                aria-pressed={f.on}
                title={f.on ? 'Desligar o pedal' : 'Ligar o pedal'}
              >
                <span className={`size-2.5 rounded-full ${f.on ? 'bg-led-red shadow-[0_0_8px_var(--color-led-red)]' : 'bg-wood-700'}`} />
                {i + 1}. {FX_DEFS[f.type].name}
              </button>
              <span className="ml-auto flex gap-1">
                <button className="grid size-8 place-items-center rounded-lg hover:bg-wood-950/10 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Mover para antes">
                  <ArrowLeft className="size-4" aria-hidden />
                </button>
                <button className="grid size-8 place-items-center rounded-lg hover:bg-wood-950/10 disabled:opacity-30" disabled={i === fx.length - 1} onClick={() => move(i, 1)} aria-label="Mover para depois">
                  <ArrowRight className="size-4" aria-hidden />
                </button>
                <button className="grid size-8 place-items-center rounded-lg hover:bg-wood-950/10" onClick={() => set(fx.filter((x) => x.id !== f.id))} aria-label={`Remover ${FX_DEFS[f.type].name}`}>
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </span>
            </div>
            <div className="flex flex-wrap justify-around gap-3">
              {FX_DEFS[f.type].params.map((p) => (
                <Knob
                  key={p.key}
                  def={p}
                  value={f.params[p.key] ?? p.def}
                  onChange={(v) => update(f.id, { params: { ...f.params, [p.key]: v } })}
                  modOn={s.modTarget === fxTarget(f.id, p.key)}
                  onMod={() => s.set({ modTarget: s.modTarget === fxTarget(f.id, p.key) ? 'vibrato' : fxTarget(f.id, p.key) })}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(FX_DEFS) as FxType[]).map((t) => (
          <Button key={t} variant="secondary" onClick={() => set([...fx, newFx(t)])}>
            <Plus className="size-4" aria-hidden /> {FX_DEFS[t].name}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** O que o modulation (analógico direito ↑, roda do teclado MIDI) comanda. */
export function ModTargetSelect({ compact }: { compact?: boolean }) {
  const s = useSynth()
  const fx = s.fx ?? []
  const valid = s.modTarget === 'vibrato' || s.modTarget === 'cutoff' || fx.some((f) => FX_DEFS[f.type].params.some((p) => fxTarget(f.id, p.key) === s.modTarget))
  return (
    <label className={`grid gap-1 ${compact ? 'text-xs' : 'text-sm'} text-pearl-dim`}>
      Modulation controla
      <select value={valid ? s.modTarget : 'vibrato'} onChange={(e) => s.set({ modTarget: e.target.value as ModTarget })} className="min-h-9 rounded-lg border border-wood-700 bg-wood-950 px-2 text-pearl">
        <option value="vibrato">Vibrato (altura)</option>
        <option value="cutoff">Filtro (abre o cutoff)</option>
        {fx.map((f, i) => (
          <optgroup key={f.id} label={`${i + 1}. ${FX_DEFS[f.type].name}`}>
            {FX_DEFS[f.type].params.filter((p) => !p.noMod).map((p) => (
              <option key={p.key} value={fxTarget(f.id, p.key)}>{FX_DEFS[f.type].name} · {p.label}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {!compact && <span className="text-xs text-pearl-faint">Com o analógico parado, vale o valor do botão; empurrando para cima, vai até o máximo. Também dá para clicar em MOD embaixo de um botão.</span>}
    </label>
  )
}
