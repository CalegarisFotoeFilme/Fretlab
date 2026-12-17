import { Bookmark, Circle, Gamepad2, Lock, Repeat, Settings2, SlidersHorizontal, Sparkles, Square, Trash2, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { isDesktop, saveBytesDesktop } from '../library/desktop'
import { db } from '../progress/db'
import { FM1_NAMES } from '../synth/fm1'
import { midiSupported } from '../synth/midi'
import { ModTargetSelect, Pedalboard } from '../synth/ui/pedals'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Fretboard, type Marker } from '../components/Fretboard'
import { Button, Segmented } from '../components/ui'
import { Kbd, useHotkeys } from '../components/useHotkeys'
import { useInstrument, useNoteName, useSettings } from '../progress/settings'
import { SynthController, leadOffset } from '../synth/controller'
import { DEFAULT_SOUND, type SynthEngine } from '../synth/engine'
import { ACTION_LABEL, attachSynthInput, buttonsFor, DEFAULT_BUTTONS, type ButtonFn } from '../synth/input'
import { MODE_DEFAULTS, MODES, applySnapshot, resetSynth, snapshotSynth, useSynth, type SynthMode } from '../synth/store'
import { CHORD_SCALES, SYNTH_CHORDS, chordLabel, degreeLabel, familyOf, modifiedQuality, scaleChords, scaleNote, type ChordFamily, type Direction } from '../synth/theory'
import { Customize, DexedBanks, Meter, Slider, ms_ } from '../synth/ui/parts'
import { pcAt } from '../theory/instrument'
import { SCALES, mod12, prefersFlats, type ScaleId } from '../theory/notes'

const KEY_LABEL = ['1', '2', '3', '4', '5', '6', '7', '8']
/** posição do botão do joystick para cada direção (x, y em -1..1) */
const DIR_XY: Record<Direction, [number, number]> = { up: [0, -1], upright: [0.7, -0.7], right: [1, 0], downright: [0.7, 0.7], down: [0, 1], downleft: [-0.7, 0.7], left: [-1, 0], upleft: [-0.7, -0.7] }

type Sheet = 'som' | 'efeitos' | 'setups' | 'acordes' | 'dexed' | 'controle' | null

/**
 * Synth Lab: um "aparelho" com visor, joystick e 8 teclas (acordes do campo harmônico, synth lead e
 * synth bass), tocado com controle de Xbox, teclado ou mouse. Os ajustes abrem em painéis por cima.
 */
export function SynthPage() {
  // um controlador por visita à página (motor de som + entradas)
  const [ctl] = useState(() => new SynthController())
  useEffect(() => {
    ctl.start()
    // depuração no navegador de desenvolvimento
    if (import.meta.env.DEV) (window as unknown as { __synth: SynthController }).__synth = ctl
    const off = attachSynthInput(ctl, ctl.padOptions)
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
  const [sheet, setSheet] = useState<Sheet>(null)
  useHotkeys({ Escape: () => setSheet(null) })

  const flats = prefersFlats(s.key, s.scale === 'minor' ? 'minor' : 'major')
  const chords = scaleChords(s.key, s.scale)
  const isChords = s.mode === 'chords'
  const ms = s.sounds[s.mode]
  const patch = view.patches.find((p) => p.id === ms.patchId)
  const setVolume = (v: number) => s.set({ sounds: { ...s.sounds, [s.mode]: { ...ms, sound: { ...ms.sound, volume: v } } } })

  const keyLabel = (i: number) => {
    if (isChords) {
      const base = s.keyChords[i] ?? chords[i].quality
      const q = view.active === i ? modifiedQuality(base, view.dir, s.joystick) : base
      return { main: chordLabel(chords[i].root, q, flats), sub: chords[i].roman }
    }
    const midi = scaleNote(s.key, s.scale, i, (s.mode === 'bass' ? 36 : 60) + 12 * s.octave)
    return { main: noteName(mod12(midi), flats), sub: degreeLabel(s.scale, i) }
  }

  const family: ChordFamily = isChords && view.active !== null ? familyOf(s.keyChords[view.active] ?? chords[view.active].quality) : 'maj'
  const dirLabel = (d: Direction) => {
    if (!isChords) {
      const o = leadOffset(d)
      return `${o > 6 ? '+8ª' : o < -6 ? '−8ª' : ''}${Math.abs(o % 12) === 1 ? (o % 12 > 0 ? '♯' : '♭') : ''}`
    }
    return SYNTH_CHORDS[s.joystick[family][d]].symbol || 'maior'
  }

  // o que aparece grande no visor
  const display = view.chord ? chordLabel(view.chord.root, view.chord.quality, flats) : view.sounding.length ? view.sounding.map((m) => noteName(mod12(m), flats)).join(' ') : `${noteName(s.key, flats)} ${SCALES[s.scale].name.toLowerCase()}`

  // braço: onde estão as notas soando, fundamental em destaque
  const soundingPcs = new Set(view.sounding.map(mod12))
  const rootPc = view.chord ? view.chord.root : view.sounding[0] !== undefined ? mod12(view.sounding[0]) : null
  const markers: Marker[] = []
  for (let string = 0; string < inst.openMidi.length; string++)
    for (let fret = 0; fret <= 12; fret++) {
      const pc = pcAt(inst, { string, fret })
      if (soundingPcs.has(pc)) markers.push({ string, fret, tone: pc === rootPc ? 'root' : 'neutral', label: noteName(pc, flats) })
    }

  // modo Learn: tocar numa função escolhe o que o próximo botão do controle vai fazer
  const learn = view.learn
  const map = s.buttons ?? DEFAULT_BUTTONS
  const fnName = (fn: ButtonFn) => (typeof fn === 'number' ? `Tecla ${fn + 1} (${keyLabel(fn).main})` : ACTION_LABEL[fn])
  const act = (fn: ButtonFn, run: () => void) => () => (learn.on ? ctl.learnTarget(fn) : run())
  const bound = (fn: ButtonFn) => buttonsFor(map, fn).join(' · ') || '—'

  const key = (i: number) => {
    const { main, sub } = keyLabel(i)
    const on = learn.on ? learn.target === i : view.active === i
    return (
      <button
        key={i}
        onMouseDown={() => (learn.on ? ctl.learnTarget(i) : ctl.press(i))}
        onMouseUp={() => !learn.on && ctl.release(i)}
        onMouseLeave={() => !learn.on && view.pressed.includes(i) && ctl.release(i)}
        className={`relative flex h-28 flex-col items-center justify-center rounded-2xl border px-2 select-none transition-[transform,background-color,box-shadow] duration-75 ${learn.on && !on ? 'outline-2 outline-dashed outline-offset-2 outline-enclosure/60 ' : ''}${
          on
            ? 'translate-y-[3px] border-enclosure bg-enclosure text-wood-950 shadow-[0_1px_0_var(--color-enclosure-deep)]'
            : 'border-pearl/60 bg-pearl text-wood-950 shadow-[0_4px_0_var(--color-pearl-faint),0_10px_18px_-10px_rgb(0_0_0/0.8)] hover:brightness-105'
        }`}
      >
        <span className="font-display text-3xl font-black leading-none">{main}</span>
        <span className={`mt-1.5 font-mono text-xs ${on ? 'text-wood-900' : 'text-wood-700'}`}>{sub}</span>
        <span className={`absolute right-2 top-2 font-mono text-[10px] ${on ? 'text-wood-900' : 'text-wood-600'}`}>{KEY_LABEL[i]} · {bound(i)}</span>
      </button>
    )
  }

  return (
    <div className="mx-auto max-w-[1500px] px-4 md:px-10 pt-6 md:pt-8 pb-16">
      {/* o aparelho */}
      <section className="relative mx-auto max-w-[1180px] rounded-[2.2rem] border border-pearl/40 bg-nickel p-5 md:p-7 text-wood-950 shadow-[0_30px_60px_-30px_rgb(0_0_0/0.9),inset_0_1px_0_rgb(255_255_255/0.5)]">
        {/* visor */}
        <div className="flex items-stretch gap-4 rounded-2xl border border-wood-700 bg-wood-950 px-4 py-3 text-pearl shadow-[inset_0_2px_10px_rgb(0_0_0/0.8)]">
          <div className="flex w-36 flex-col justify-between">
            <span className="font-mono text-[11px] tracking-[0.25em] text-enclosure">SYNTH LAB</span>
            <span className="font-mono text-[11px] text-pearl-faint">{MODES.find((m) => m.value === s.mode)?.label}</span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center">
            {learn.on ? (
              <span className="font-display text-xl font-black leading-tight text-led-amber" aria-live="polite">
                {learn.target !== null
                  ? `Aperte no controle o botão para: ${fnName(learn.target)}`
                  : learn.last
                    ? `✓ ${fnName(learn.last.fn)} → ${learn.last.button}. Toque em outra função ou saia do Learn.`
                    : 'LEARN: toque na função que quer mudar (tecla, Modo, Sust., Drone, oitava…)'}
              </span>
            ) : (
              <span className="truncate font-display text-4xl font-black leading-none text-led-amber" aria-live="polite">{display}</span>
            )}
            <LevelMeter engine={ctl.engine} />
          </div>
          <div className="flex w-48 flex-col items-end justify-between text-right">
            <span className="max-w-full truncate font-mono text-xs text-pearl">{patch?.name ?? '—'}</span>
            <span className="font-mono text-[11px] text-pearl-faint">
              {noteName(s.key, flats)} · 8ª {s.octave > 0 ? `+${s.octave}` : s.octave}
              {view.recording !== null && <span className="text-led-red"> · ● REC</span>}
              {view.hold && ' · SUST'}
              {s.drone && ' · DRONE'}
            </span>
          </div>
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
          {/* joystick e botões em pílula */}
          <div className="flex flex-col items-center gap-4">
            <Joystick dir={view.dir} label={dirLabel} />
            <div className="grid w-full grid-cols-3 gap-2">
              <Pill on={learn.target === 'mode'} learn={learn.on} badge={bound('mode')} onClick={act('mode', () => ctl.action('mode'))} title="Trocar de modo (Tab)">
                <Repeat className="size-3.5" aria-hidden /> Modo
              </Pill>
              <Pill on={learn.on ? learn.target === 'sustain' : view.hold} learn={learn.on} badge={bound('sustain')} onClick={act('sustain', () => ctl.action('sustain'))} title="Sustentar (Shift)">
                <Lock className="size-3.5" aria-hidden /> Sust.
              </Pill>
              <Pill on={learn.on ? learn.target === 'drone' : s.drone} learn={learn.on} badge={bound('drone')} onClick={act('drone', () => ctl.action('drone'))} title="Drone: um toque segura, o segundo some num fade">
                <Sparkles className="size-3.5" aria-hidden /> Drone
              </Pill>
            </div>
          </div>

          {/* as 8 teclas, em duas fileiras desencontradas */}
          <div className="grid gap-3" role="group" aria-label="Teclas do instrumento">
            <div className="grid grid-cols-4 gap-3 pr-[12%]">{[0, 1, 2, 3].map(key)}</div>
            <div className="grid grid-cols-4 gap-3 pl-[12%]">{[4, 5, 6, 7].map(key)}</div>
          </div>
        </div>

        {/* Learn: funções que não têm botão no aparelho */}
        {learn.on && (
          <div className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-enclosure/60 p-3">
            <span className="text-xs font-bold text-wood-800">Outras funções:</span>
            {(['keyDown', 'keyUp', 'octaveDown', 'octaveUp', 'timbre', 'mode', 'sustain', 'drone'] as const).map((fn) => (
              <button
                key={fn}
                onClick={() => ctl.learnTarget(fn)}
                className={`rounded-full px-3 py-1.5 text-xs font-bold ${learn.target === fn ? 'bg-enclosure text-wood-950' : 'bg-pearl text-wood-800 hover:brightness-105'}`}
              >
                {ACTION_LABEL[fn]} <span className="font-mono font-normal text-wood-600">· {bound(fn)}</span>
              </button>
            ))}
            <button className="ml-auto text-xs font-semibold text-wood-800 underline" onClick={() => s.set({ buttons: DEFAULT_BUTTONS })}>Restaurar botões padrão</button>
          </div>
        )}

        {/* rodapé: modo, tom, escala, oitava, volume e ajustes */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Segmented<SynthMode> label="Modo" value={s.mode} onChange={(mode) => s.set({ mode, scale: mode === 'chords' && !CHORD_SCALES.includes(s.scale) ? 'major' : s.scale })} options={MODES} />
          <select value={s.key} onChange={(e) => s.set({ key: Number(e.target.value) })} aria-label="Tom" className="min-h-10 rounded-xl border border-wood-600/40 bg-pearl px-3 font-semibold text-wood-950">
            {Array.from({ length: 12 }, (_, pc) => <option key={pc} value={pc}>{noteName(pc, prefersFlats(pc))}</option>)}
          </select>
          <select value={s.scale} onChange={(e) => s.set({ scale: e.target.value as ScaleId })} aria-label="Escala" className="min-h-10 rounded-xl border border-wood-600/40 bg-pearl px-3 font-semibold text-wood-950">
            {(isChords ? CHORD_SCALES : (Object.keys(SCALES) as ScaleId[])).map((sc) => <option key={sc} value={sc}>{SCALES[sc].name}</option>)}
          </select>
          <span className="flex items-center gap-1 rounded-xl border border-wood-600/40 bg-pearl px-1">
            <button className={`h-10 w-8 rounded-lg font-bold ${learn.target === 'octaveDown' ? 'bg-enclosure' : ''}`} onClick={act('octaveDown', () => ctl.action('octaveDown'))} aria-label="Oitava abaixo" title={`Oitava − (${bound('octaveDown')})`}>−</button>
            <span className="w-14 text-center font-mono text-sm">8ª {s.octave > 0 ? `+${s.octave}` : s.octave}</span>
            <button className={`h-10 w-8 rounded-lg font-bold ${learn.target === 'octaveUp' ? 'bg-enclosure' : ''}`} onClick={act('octaveUp', () => ctl.action('octaveUp'))} aria-label="Oitava acima" title={`Oitava + (${bound('octaveUp')})`}>+</button>
          </span>
          <label className="ml-auto flex items-center gap-2 text-sm font-semibold">
            Volume
            <input type="range" min={0} max={1} step={0.01} value={ms.sound.volume} onDoubleClick={() => setVolume(0)} onChange={(e) => setVolume(Number(e.target.value))} className="w-40 accent-[var(--color-enclosure)]" aria-label="Volume" />
          </label>
          <button
            onClick={() => ctl.learnMode(!learn.on)}
            className={`flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-bold ${learn.on ? 'border-enclosure bg-enclosure text-wood-950' : 'border-wood-600/40 bg-pearl hover:brightness-105'}`}
            title="Learn: toque numa função e aperte o botão do controle que vai fazê-la"
            aria-pressed={learn.on}
          >
            <Gamepad2 className="size-4" aria-hidden /> {learn.on ? 'Sair do Learn' : 'Learn'}
          </button>
          <RecordButton ctl={ctl} recording={view.recording} />
          <button onClick={() => setSheet('efeitos')} className="flex h-11 items-center gap-1.5 rounded-full border border-wood-600/40 bg-pearl px-4 text-sm font-semibold hover:brightness-105" title="Pedais de efeito">
            <SlidersHorizontal className="size-4" aria-hidden /> Efeitos
          </button>
          <button onClick={() => setSheet('setups')} className="flex h-11 items-center gap-1.5 rounded-full border border-wood-600/40 bg-pearl px-4 text-sm font-semibold hover:brightness-105" title="Setups salvos">
            <Bookmark className="size-4" aria-hidden /> Setups
          </button>
          <button onClick={() => setSheet('som')} className="grid size-11 place-items-center rounded-full border border-wood-600/40 bg-pearl hover:brightness-105" aria-label="Ajustes do som" title="Ajustes">
            <Settings2 className="size-5" aria-hidden />
          </button>
        </div>
      </section>

      {/* braço, controle e rodas */}
      <div className="mx-auto mt-6 grid max-w-[1180px] gap-4 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="rounded-xl border border-wood-700/60 bg-wood-950/40 p-3">
          <div className="-mx-2 overflow-x-auto px-2">
            <Fretboard even inst={inst} from={0} to={12} markers={markers} leftHanded={leftHanded} orientation="horizontal" />
          </div>
        </div>
        <div className="panel grid gap-2 p-4 text-sm text-pearl-dim">
          <label className="grid gap-1">
            <span className="flex items-center gap-2">
              <Gamepad2 className={`size-5 shrink-0 ${view.pads.length ? 'text-led-green' : 'text-pearl-faint'}`} aria-hidden />
              Controle
            </span>
            <select value={s.gamepad} onChange={(e) => s.set({ gamepad: e.target.value })} className="min-h-10 rounded-xl bg-wood-950 border border-wood-700 px-2 text-pearl">
              <option value="auto">Automático (qualquer controle)</option>
              {view.pads.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
              {s.gamepad !== 'auto' && !view.pads.some((p) => p.key === s.gamepad) && <option value={s.gamepad}>(desconectado)</option>}
            </select>
          </label>
          <Button variant={view.detecting ? 'primary' : 'secondary'} onClick={() => ctl.detect(!view.detecting)}>
            {view.detecting ? 'Aperte um botão no controle…' : 'Detectar pelo botão'}
          </Button>
          {!view.pads.length && <p className="text-xs text-pearl-faint">Nenhum controle encontrado. Conecte por USB ou Bluetooth e aperte um botão dele.</p>}
          {!isChords && <Meter label="Pitch bend" value={(view.bend + 1) / 2} center />}
          <Meter label="Modulation" value={view.mod} />
          <ModTargetSelect compact />
          <button className="mt-1 text-left text-enclosure underline" onClick={() => setSheet('controle')}>Teclas e botões do controle</button>
        </div>
      </div>

      {sheet && <SettingsSheet sheet={sheet} setSheet={setSheet} ctl={ctl} />}
    </div>
  )
}

/** Joystick: o botão vai para a direção do analógico; em volta, o que cada direção faz. */
function Joystick({ dir, label }: { dir: Direction | null; label: (d: Direction) => string }) {
  const [x, y] = dir ? DIR_XY[dir] : [0, 0]
  return (
    <div className="relative size-52" aria-label="Analógico esquerdo">
      {(Object.keys(DIR_XY) as Direction[]).map((d) => {
        const [dx, dy] = DIR_XY[d]
        return (
          <span
            key={d}
            className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-md px-1 font-mono text-[11px] font-semibold ${dir === d ? 'bg-enclosure text-wood-950' : 'text-wood-700'}`}
            style={{ left: `${50 + dx * 44}%`, top: `${50 + dy * 44}%` }}
          >
            {label(d)}
          </span>
        )
      })}
      <div className="absolute inset-[22%] rounded-full bg-wood-700/25 shadow-[inset_0_4px_12px_rgb(0_0_0/0.35)]">
        <div
          className="absolute left-1/2 top-1/2 size-16 rounded-full border border-wood-900/40 bg-wood-950 shadow-[0_6px_10px_-4px_rgb(0_0_0/0.7)] transition-transform duration-75"
          style={{ transform: `translate(calc(-50% + ${x * 22}px), calc(-50% + ${y * 22}px))` }}
        >
          <div className={`absolute inset-3 rounded-full ${dir ? 'bg-enclosure' : 'bg-wood-700'}`} />
        </div>
      </div>
    </div>
  )
}

function Pill({ on, learn, badge, onClick, title, children }: { on: boolean; learn?: boolean; badge?: string; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <span className="flex flex-col items-center gap-0.5">
      <button
        onClick={onClick}
        title={title}
        className={`flex h-9 w-full items-center justify-center gap-1 rounded-full text-xs font-bold shadow-[0_2px_0_rgb(0_0_0/0.25)] ${on ? 'bg-enclosure text-wood-950' : 'bg-pearl text-wood-800 hover:brightness-105'} ${learn && !on ? 'outline-2 outline-dashed outline-offset-1 outline-enclosure/60' : ''}`}
      >
        {children}
      </button>
      {badge && <span className="font-mono text-[10px] text-wood-600">{badge}</span>}
    </span>
  )
}

/** Medidor do visor: barras em segmentos com o espectro da saída. */
function LevelMeter({ engine }: { engine: SynthEngine }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g) return
    const css = getComputedStyle(document.documentElement)
    const on = css.getPropertyValue('--color-enclosure').trim()
    const off = css.getPropertyValue('--color-wood-800').trim()
    const data = new Uint8Array(engine.analyser.frequencyBinCount)
    let raf = 0
    const draw = () => {
      engine.analyser.getByteFrequencyData(data)
      const bars = 48
      const w = canvas.width / bars
      g.clearRect(0, 0, canvas.width, canvas.height)
      for (let i = 0; i < bars; i++) {
        const v = data[Math.floor((i / bars) * data.length * 0.6)] / 255
        g.fillStyle = off
        g.fillRect(i * w + 1, 0, w - 2, canvas.height)
        g.fillStyle = on
        const h = Math.round(v * canvas.height)
        g.fillRect(i * w + 1, canvas.height - h, w - 2, h)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [engine])
  return <canvas ref={ref} width={480} height={14} className="mt-2 h-3.5 w-full" aria-hidden />
}

/** Painéis de ajuste por cima do aparelho, com abas. */
function SettingsSheet({ sheet, setSheet, ctl }: { sheet: Exclude<Sheet, null>; setSheet: (s: Sheet) => void; ctl: SynthController }) {
  const s = useSynth()
  const view = useSyncExternalStore(ctl.subscribe, ctl.getView)
  const ms = s.sounds[s.mode]
  const isChords = s.mode === 'chords'
  const setSound = (p: Partial<typeof ms.sound>) => s.set({ sounds: { ...s.sounds, [s.mode]: { ...ms, sound: { ...ms.sound, ...p } } } })
  const tabs: { id: Exclude<Sheet, null>; label: string }[] = [
    { id: 'som', label: 'Som' },
    { id: 'efeitos', label: 'Efeitos' },
    { id: 'setups', label: 'Setups' },
    { id: 'acordes', label: 'Acordes e analógico' },
    { id: 'dexed', label: 'Dexed (DX7)' },
    { id: 'controle', label: 'Controle e teclado' },
  ]
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-wood-950/70 p-4 backdrop-blur-sm" onClick={() => setSheet(null)}>
      <section className="panel max-h-[88vh] w-full max-w-3xl overflow-y-auto p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Ajustes do Synth Lab">
        <div className="mb-4 flex items-center gap-3">
          <Segmented<Exclude<Sheet, null>> label="Ajustes" value={sheet} onChange={setSheet} options={tabs.map((t) => ({ value: t.id, label: t.label }))} />
          <Button variant="ghost" className="ml-auto" onClick={() => setSheet(null)}>
            <X className="size-4" aria-hidden /> Fechar <Kbd>esc</Kbd>
          </Button>
        </div>

        {sheet === 'som' && (
          <div className="grid gap-4 md:grid-cols-2">
            <label className="grid gap-1 text-sm md:col-span-2">
              <span className="eyebrow">Timbre ({MODES.find((m) => m.value === s.mode)?.label}) <span className="normal-case tracking-normal text-pearl-faint">· T ou View troca</span></span>
              <select value={ms.patchId} onChange={(e) => s.set({ sounds: { ...s.sounds, [s.mode]: { ...ms, patchId: e.target.value } } })} className="min-h-11 rounded-xl bg-wood-950 border border-wood-700 px-3 text-pearl">
                <optgroup label="Sintetizador">{view.patches.filter((p) => p.kind === 'osc').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
                <optgroup label="SoundFont">{view.patches.filter((p) => p.kind === 'sf').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
                {(['obervave', 'fmini'] as const).map((eng) => (
                  <optgroup key={eng} label={`${FM1_NAMES[eng]} (firmware do FM-1)`}>
                    {view.patches.filter((p) => p.kind === 'fm1' && p.engine === eng).map((p) => <option key={p.id} value={p.id}>{p.kind === 'fm1' ? `${String(p.program + 1).padStart(2, '0')} ${p.name}` : p.name}</option>)}
                  </optgroup>
                ))}
                {[...new Set(view.patches.flatMap((p) => (p.kind === 'dx7' ? [p.bank] : [])))].map((bank) => (
                  <optgroup key={bank} label={`Dexed (DX7) · ${bank}`}>
                    {view.patches.filter((p) => p.kind === 'dx7' && p.bank === bank).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            {view.error && <p className="text-sm text-led-red md:col-span-2">{view.error}</p>}
            <div className="grid gap-3">
              <p className="eyebrow">Envelope</p>
              <Slider label="Ataque" value={ms.sound.attack} min={0.001} max={2} log fmt={ms_} onChange={(v) => setSound({ attack: v })} />
              <Slider label="Decaimento" value={ms.sound.decay} min={0.01} max={3} log fmt={ms_} onChange={(v) => setSound({ decay: v })} />
              <Slider label="Sustentação" value={ms.sound.sustain} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setSound({ sustain: v })} />
              <Slider label="Soltura" value={ms.sound.release} min={0.01} max={4} log fmt={ms_} onChange={(v) => setSound({ release: v })} />
            </div>
            <div className="grid gap-3 content-start">
              <p className="eyebrow">Filtro e movimento</p>
              <Slider label="Cutoff" value={ms.sound.cutoff} min={80} max={16000} log fmt={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`)} onChange={(v) => setSound({ cutoff: v })} reset={DEFAULT_SOUND.cutoff} />
              <Slider label="Ressonância" value={ms.sound.resonance} min={0.1} max={18} step={0.1} fmt={(v) => v.toFixed(1)} onChange={(v) => setSound({ resonance: v })} reset={1} />
              <Slider label="Velocidade do vibrato" value={ms.sound.vibratoRate} min={1} max={12} step={0.1} fmt={(v) => `${v.toFixed(1)} Hz`} onChange={(v) => setSound({ vibratoRate: v })} />
              <label className="flex items-center gap-2 text-sm text-pearl-dim">
                <input type="checkbox" checked={!!ms.sound.portamento} onChange={(e) => setSound({ portamento: e.target.checked, glide: e.target.checked && !ms.sound.glide ? 0.12 : ms.sound.glide })} />
                Portamento {isChords ? '(cada voz desliza até o próximo acorde)' : '(a nota desliza até a próxima)'}
              </label>
              {ms.sound.portamento && <Slider label="Tempo do portamento" value={ms.sound.glide || 0.001} min={0.005} max={1.5} log fmt={ms_} onChange={(v) => setSound({ glide: v })} reset={0.12} />}
            </div>
            <div className="grid gap-3 md:col-span-2 md:grid-cols-2">
              <label className="flex items-center gap-2 text-sm text-pearl-dim">
                <input type="checkbox" checked={s.drone} onChange={(e) => s.set({ drone: e.target.checked })} /> Drone: um toque segura, o segundo na mesma tecla some num fade
              </label>
              {s.drone && <Slider label="Fade do drone" value={s.droneFade} min={0.3} max={10} log fmt={ms_} onChange={(v) => s.set({ droneFade: v })} reset={2.5} />}
              {isChords && (
                <label className="flex items-center gap-2 text-sm text-pearl-dim">
                  <input type="checkbox" checked={s.bassNote} onChange={(e) => s.set({ bassNote: e.target.checked })} /> Baixo na fundamental (uma oitava abaixo)
                </label>
              )}
            </div>
            <Button variant="ghost" className="justify-self-start" onClick={() => s.set({ sounds: { ...s.sounds, [s.mode]: MODE_DEFAULTS[s.mode] } })}>
              Som padrão deste modo
            </Button>
            <p className="text-xs text-pearl-faint md:col-span-2">Ataque e soltura no mínimo deixam o som seco, para frases rápidas. Duplo clique num controle volta ao padrão.</p>
          </div>
        )}
        {sheet === 'efeitos' && <Pedalboard />}
        {sheet === 'setups' && <Setups />}
        {sheet === 'acordes' && <Customize />}
        {sheet === 'dexed' && <DexedBanks />}
        {sheet === 'controle' && (
          <div className="grid gap-3 text-sm text-pearl-dim md:grid-cols-2">
            <div>
              <p className="eyebrow mb-2">Botões do controle</p>
              <ButtonMapEditor ctl={ctl} />
              <p className="mt-3 text-xs text-pearl-faint">Analógico esquerdo: tipo do acorde (ou oitava / meio tom). Analógico direito: pitch bend (←/→) e modulation (↑).</p>
            </div>
            <div>
              <MidiPanel ctl={ctl} />
              <p className="eyebrow mb-2 mt-5">Teclado</p>
              <ul className="grid gap-1">
                <li><Kbd>1</Kbd>–<Kbd>8</Kbd> ou A S D F G H J K: as 8 teclas</li>
                <li>Setas: analógico (duas juntas = diagonal)</li>
                <li><Kbd>Shift</Kbd> sustenta · <Kbd>Tab</Kbd> modo · <Kbd>T</Kbd> timbre</li>
                <li><Kbd>Q</Kbd>/<Kbd>W</Kbd> tom · <Kbd>Z</Kbd>/<Kbd>X</Kbd> oitava</li>
              </ul>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

/** Funções e os botões delas; "Learn" em cada uma: aperte o botão do controle que vai fazê-la. */
function ButtonMapEditor({ ctl }: { ctl: SynthController }) {
  const s = useSynth()
  const view = useSyncExternalStore(ctl.subscribe, ctl.getView)
  const map = s.buttons ?? DEFAULT_BUTTONS
  const chords = scaleChords(s.key, s.scale)
  const fns: { fn: ButtonFn; label: string }[] = [
    ...Array.from({ length: 8 }, (_, i) => ({ fn: i as ButtonFn, label: s.mode === 'chords' ? `Tecla ${i + 1} (${chords[i].roman})` : `Tecla ${i + 1} (grau ${degreeLabel(s.scale, i)})` })),
    ...(['sustain', 'drone', 'mode', 'timbre', 'keyDown', 'keyUp', 'octaveDown', 'octaveUp'] as const).map((a) => ({ fn: a as ButtonFn, label: ACTION_LABEL[a] })),
  ]
  const waiting = view.learn.on ? view.learn.target : null
  return (
    <div className="grid gap-1.5">
      <p className="mb-1 text-xs text-pearl-faint">Clique em Learn numa função e aperte o botão do controle que vai fazê-la. O botão sai da função antiga.</p>
      {fns.map(({ fn, label }) => {
        const on = waiting === fn
        return (
          <div key={String(fn)} className="grid grid-cols-[minmax(0,1fr)_88px_auto] items-center gap-2">
            <span className="truncate text-pearl">{label}</span>
            <span className="font-mono text-xs text-led-amber">{buttonsFor(map, fn).join(' · ') || '—'}</span>
            <Button variant={on ? 'primary' : 'secondary'} className="min-h-8 px-3 py-1 text-xs" onClick={() => (on ? ctl.learnMode(false) : ctl.learnTarget(fn))}>
              {on ? 'Aperte um botão…' : 'Learn'}
            </Button>
          </div>
        )
      })}
      {view.learn.last && <p className="text-xs text-led-green">✓ {fns.find((f) => f.fn === view.learn.last!.fn)?.label} → {view.learn.last.button}</p>}
      <Button variant="ghost" className="mt-2 justify-self-start" onClick={() => s.set({ buttons: DEFAULT_BUTTONS })}>
        Restaurar padrão
      </Button>
    </div>
  )
}

const two = (n: number) => String(n).padStart(2, '0')

/** Gravar a saída (com efeitos) em WAV; ao parar, salva em Downloads (app) ou baixa (navegador). */
function RecordButton({ ctl, recording }: { ctl: SynthController; recording: number | null }) {
  const [now, setNow] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    if (recording === null) return
    const t = setInterval(() => setNow(performance.now()), 250)
    return () => clearInterval(t)
  }, [recording])
  const secs = recording === null ? 0 : Math.max(0, Math.floor((now - recording) / 1000))
  const toggle = async () => {
    try {
      const wav = await ctl.toggleRecording()
      if (!wav) return setMsg(null)
      const d = new Date()
      const name = `synth-lab-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.wav`
      if (isDesktop()) {
        await saveBytesDesktop(name, wav)
        setMsg(`Salvo em Downloads: ${name}`)
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([wav.slice().buffer], { type: 'audio/wav' }))
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 5000)
        setMsg(`Baixado: ${name}`)
      }
    } catch (e) {
      setMsg(`Não foi possível gravar: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return (
    <span className="flex items-center gap-2">
      <button
        onClick={() => void toggle()}
        className={`flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold ${recording !== null ? 'border-led-red bg-led-red text-wood-950' : 'border-wood-600/40 bg-pearl hover:brightness-105'}`}
        title={recording !== null ? 'Parar e salvar o WAV' : 'Gravar a saída em WAV'}
      >
        {recording !== null ? <Square className="size-4" aria-hidden /> : <Circle className="size-4 fill-led-red text-led-red" aria-hidden />}
        {recording !== null ? `${Math.floor(secs / 60)}:${two(secs % 60)}` : 'Gravar'}
      </button>
      {msg && <span className="max-w-56 truncate text-xs text-wood-800" title={msg}>{msg}</span>}
    </span>
  )
}

/** Setups: salvar o estado atual com um nome, aplicar, substituir e apagar. */
function Setups() {
  const setups = useLiveQuery(() => db.synthSetups.orderBy('name').toArray())
  const [name, setName] = useState('')
  const save = async () => {
    const n = name.trim()
    if (!n) return
    const same = await db.synthSetups.where('name').equals(n).first()
    if (same) await db.synthSetups.update(same.id!, { data: snapshotSynth() })
    else await db.synthSetups.add({ name: n, data: snapshotSynth(), createdAt: Date.now() })
    setName('')
  }
  return (
    <div className="grid gap-4 text-sm">
      <p className="text-pearl-dim">Um setup guarda tom, escala, modo, oitava, os timbres e o som de cada modo, os acordes das teclas, o analógico e os pedais. A escolha do controle e o mapa de botões ficam de fora. Setups entram no backup dos estudos.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do setup (ex.: Lo-fi em Ré)" className="min-h-11 flex-1 rounded-xl border border-wood-700 bg-wood-950 px-3 text-pearl" aria-label="Nome do setup" />
        <Button type="submit" disabled={!name.trim()}>Salvar o atual</Button>
      </form>
      <ul className="grid gap-2">
        {setups?.map((st) => (
          <li key={st.id} className="flex items-center gap-2 rounded-xl border border-wood-700 bg-wood-950/50 px-3 py-2">
            <span className="flex-1 truncate font-semibold text-pearl">{st.name}</span>
            <Button variant="secondary" onClick={() => applySnapshot(st.data)}>Usar</Button>
            <Button variant="ghost" onClick={() => void db.synthSetups.update(st.id!, { data: snapshotSynth() })} title="Substituir pelo estado atual">Atualizar</Button>
            <button className="grid size-9 place-items-center rounded-lg text-pearl-faint hover:text-led-red" onClick={() => confirm(`Apagar o setup "${st.name}"?`) && void db.synthSetups.delete(st.id!)} aria-label={`Apagar ${st.name}`}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        ))}
        {setups?.length === 0 && <li className="text-pearl-faint">Nenhum setup salvo ainda.</li>}
      </ul>
      <Button variant="ghost" className="justify-self-start" onClick={() => confirm('Voltar tom, timbres, acordes e pedais ao padrão de fábrica?') && resetSynth()}>
        Restaurar padrão de fábrica
      </Button>
    </div>
  )
}

/** MIDI (Windows): teclado MIDI na entrada; saída para um VST (via loopMIDI) ou outro aparelho. */
function MidiPanel({ ctl }: { ctl: SynthController }) {
  const s = useSynth()
  const view = useSyncExternalStore(ctl.subscribe, ctl.getView)
  const sel = 'min-h-9 w-full rounded-lg border border-wood-700 bg-wood-950 px-2 text-pearl'
  return (
    <div className="grid gap-2">
      <p className="eyebrow">MIDI</p>
      {!midiSupported() || !view.midi.ok ? (
        <p className="text-xs text-pearl-faint">MIDI funciona no app do Windows (e no Chrome). No app do Mac o motor web não tem MIDI.</p>
      ) : (
        <>
          <label className="grid gap-1">
            Entrada (teclado MIDI)
            <select className={sel} value={s.midiIn} onChange={(e) => s.set({ midiIn: e.target.value })}>
              <option value="all">Todas as entradas</option>
              <option value="none">Nenhuma</option>
              {view.midi.inputs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1">
            Saída (VST, DAW, outro synth)
            <select className={sel} value={s.midiOut} onChange={(e) => s.set({ midiOut: e.target.value })}>
              <option value="none">Nenhuma</option>
              {view.midi.outputs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <p className="text-xs text-pearl-faint">Acordes: cada nota da escala no teclado MIDI toca o acorde daquele grau. Lead e bass: toca a nota. Para controlar um VST, crie uma porta no loopMIDI e escolha-a na saída e no seu DAW.</p>
        </>
      )}
    </div>
  )
}
