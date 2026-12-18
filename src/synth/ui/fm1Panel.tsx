import { useEffect, useRef, useState } from 'react'
import type { SynthEngine } from '../engine'
import { FM1_BUTTONS, FM1_KNOBS, FM1_NAMES, type Fm1Source } from '../fm1'

/**
 * Tela do firmware do FM-1 (OberVave, FMini-1): o visor de 240x240 do aparelho, os 14 botões e os 7 knobs
 * do painel, ligados ao firmware que está tocando. Knob: arraste, roda do mouse ou setas. Os ajustes
 * gravados com o SAVE do próprio aparelho ficam guardados no FretLab.
 */
export function Fm1Panel({ engine }: { engine: SynthEngine }) {
  // o motor liga de forma assíncrona: confere de tempos em tempos
  const [src, setSrc] = useState<Fm1Source | null>(() => engine.fm1())
  useEffect(() => {
    const t = setInterval(() => setSrc(engine.fm1()), 400)
    return () => clearInterval(t)
  }, [engine])
  if (!src) return <p className="text-sm text-pearl-dim">Escolha um timbre do OberVave ou do FMini-1 (aba Som) para ver a tela do aparelho aqui.</p>
  return <Panel key={src.kind} src={src} />
}

function Panel({ src }: { src: Fm1Source }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [lit, setLit] = useState<string[]>([])
  useEffect(() => {
    const g = canvas.current?.getContext('2d')
    const img = g?.createImageData(240, 240)
    return src.onFrame((f) => {
      if (f.lit) setLit(f.lit)
      if (!f.fb || !g || !img) return
      const d = img.data
      // RGB565 → RGBA (o FMini-1 guarda na ordem de bytes do painel: troca os dois bytes)
      const swap = src.kind === 'fmini'
      for (let i = 0; i < 240 * 240; i++) {
        const raw = f.fb[i]
        const v = swap ? ((raw >> 8) | (raw << 8)) & 0xffff : raw
        d[i * 4] = ((v >> 11) & 31) * 8.226
        d[i * 4 + 1] = ((v >> 5) & 63) * 4.048
        d[i * 4 + 2] = (v & 31) * 8.226
        d[i * 4 + 3] = 255
      }
      g.putImageData(img, 0, 0)
    })
  }, [src])

  return (
    <div className="grid gap-4 lg:grid-cols-[auto_minmax(0,1fr)]">
      <div className="grid justify-items-center gap-2">
        <canvas ref={canvas} width={240} height={240} className="size-[300px] rounded-xl border-4 border-wood-950 bg-black [image-rendering:pixelated]" aria-label={`Tela do ${FM1_NAMES[src.kind]}`} />
        <p className="text-xs text-pearl-faint">{FM1_NAMES[src.kind]} · firmware do M-VAVE FM-1</p>
      </div>
      <div className="grid content-start gap-4">
        <div className="flex flex-wrap justify-between gap-3">
          {FM1_KNOBS.map((k) => (
            <EncKnob key={k} name={k} onTurn={(n) => src.turn(k, n)} />
          ))}
        </div>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {FM1_BUTTONS.map((b) => (
            <PanelButton key={b} name={b} lit={lit.includes(b)} onPress={(down) => src.button(b, down)} />
          ))}
        </div>
        <p className="text-xs text-pearl-faint">
          Knobs: arraste para cima ou para baixo, use a roda do mouse ou as setas. Os botões funcionam como no aparelho (segure para combinações). O que você gravar com
          o SAVE do aparelho fica guardado no FretLab. As notas continuam vindo das teclas do Synth Lab.
        </p>
      </div>
    </div>
  )
}

function PanelButton({ name, lit, onPress }: { name: string; lit: boolean; onPress: (down: boolean) => void }) {
  const down = useRef(false)
  const viaPointer = useRef(false)
  const set = (v: boolean) => {
    if (down.current === v) return
    down.current = v
    onPress(v)
  }
  // soltar em qualquer lugar (o WebKit nem sempre entrega o pointerup ao botão) e ao sair da tela
  useEffect(() => () => set(false), []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      onPointerDown={() => {
        viaPointer.current = true
        set(true)
        const up = () => {
          set(false)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          window.removeEventListener('blur', up)
        }
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        window.addEventListener('blur', up)
      }}
      // clique sem ponteiro (acessibilidade, alguns motores): aperta e solta
      onClick={() => {
        if (viaPointer.current) {
          viaPointer.current = false
          return
        }
        set(true)
        setTimeout(() => set(false), 90)
      }}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && (e.preventDefault(), set(true))}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && set(false)}
      className={`h-11 rounded-lg border text-xs font-bold select-none ${lit ? 'border-enclosure bg-enclosure text-wood-950 shadow-[0_0_10px_var(--color-enclosure)]' : 'border-wood-600 bg-wood-800 text-pearl hover:bg-wood-700'}`}
    >
      {name}
    </button>
  )
}

/** Encoder sem fim: cada 14 px de arrasto (ou um passo da roda/seta) = um passo. */
function EncKnob({ name, onTurn }: { name: string; onTurn: (n: number) => void }) {
  const [angle, setAngle] = useState(0)
  const drag = useRef<{ y: number; acc: number } | null>(null)
  const turn = (n: number) => {
    if (!n) return
    onTurn(n)
    setAngle((a) => a + n * 15)
  }
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-valuetext="encoder"
        className="relative size-14 cursor-ns-resize rounded-full bg-wood-950 shadow-[0_4px_8px_-2px_rgb(0_0_0/0.6),inset_0_2px_3px_rgb(255_255_255/0.12)] outline-none focus-visible:ring-2 focus-visible:ring-enclosure"
        onPointerDown={(e) => {
          e.preventDefault()
          drag.current = { y: e.clientY, acc: 0 }
          // acompanha o arrasto na janela toda (fora do knob também)
          const move = (ev: PointerEvent) => {
            const d = drag.current
            if (!d) return
            d.acc += d.y - ev.clientY
            d.y = ev.clientY
            const n = Math.trunc(d.acc / 14)
            if (n) {
              d.acc -= n * 14
              turn(n)
            }
          }
          const up = () => {
            drag.current = null
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
          window.addEventListener('pointercancel', up)
        }}
        onWheel={(e) => turn(e.deltaY < 0 ? 1 : -1)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') turn(1)
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') turn(-1)
        }}
      >
        <div className="absolute inset-0 rounded-full" style={{ transform: `rotate(${angle}deg)` }}>
          <div className="absolute left-1/2 top-1.5 h-4 w-1 -translate-x-1/2 rounded-full bg-enclosure" />
        </div>
      </div>
      <span className="text-[10px] font-semibold text-pearl-dim">{name}</span>
    </div>
  )
}
