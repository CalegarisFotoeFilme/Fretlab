import { DIRECTIONS, type Direction } from './theory'

/*
  Entradas do Synth Lab: controle de videogame (Gamepad API, mapeamento "standard" do Xbox),
  teclado e mouse viram os mesmos eventos. As partes puras (direção do analógico, botões) são
  testadas; o laço de leitura do controle roda em requestAnimationFrame.
*/

export type SynthAction = 'sustain' | 'drone' | 'keyDown' | 'keyUp' | 'octaveDown' | 'octaveUp' | 'mode' | 'timbre'

export interface SynthInputHandlers {
  press: (index: number) => void
  release: (index: number) => void
  /** direção do analógico esquerdo (null = centro) */
  stick: (dir: Direction | null) => void
  /** analógico direito: pitch bend (x, -1..1) e modulation (0..1) */
  wheels: (bend: number, mod: number) => void
  action: (a: SynthAction) => void
}

/** Direção em 8 setores a partir dos eixos (y para baixo é positivo, como na Gamepad API). */
export function stickDirection(x: number, y: number, dead = 0.45): Direction | null {
  if (Math.hypot(x, y) < dead) return null
  // ângulo no sentido horário a partir de cima
  const angle = (Math.atan2(x, -y) * 180) / Math.PI
  const sector = Math.round((((angle % 360) + 360) % 360) / 45) % 8
  return DIRECTIONS[sector]
}

/** Zona morta suave para as "rodas" (volta a 0 perto do centro). */
export const deadzone = (v: number, dead = 0.12) => (Math.abs(v) < dead ? 0 : (v - Math.sign(v) * dead) / (1 - dead))

/** Botões do mapeamento "standard" que tocam as 8 teclas, na ordem: A B X Y LB RB LT RT. */
/** Nome de cada botão do mapeamento "standard" (Xbox; no DualShock: Xis, Bola, Quadrado, Triângulo, L1…). */
export const PAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Start', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →'] as const

/** O que um botão faz: tocar uma das 8 teclas (0..7), uma ação, ou nada. */
export type ButtonFn = number | SynthAction | 'none'
export type ButtonMap = Record<number, ButtonFn>

/** Mapa padrão: as 8 teclas nos botões de frente e de ombro, L3 liga o drone, R3 sustenta. */
export const DEFAULT_BUTTONS: ButtonMap = {
  0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7,
  8: 'timbre', 9: 'mode', 10: 'drone', 11: 'sustain', 12: 'octaveUp', 13: 'octaveDown', 14: 'keyDown', 15: 'keyUp',
}

export const ACTION_LABEL: Record<SynthAction | 'none', string> = {
  sustain: 'Sustentar',
  drone: 'Liga/desliga o drone',
  keyDown: 'Tom −',
  keyUp: 'Tom +',
  octaveDown: 'Oitava −',
  octaveUp: 'Oitava +',
  mode: 'Trocar de modo',
  timbre: 'Próximo timbre',
  none: 'Nada',
}

/** Botões atribuídos a uma função (ex.: "L3"), em ordem. */
export const buttonsFor = (map: ButtonMap, fn: ButtonFn) =>
  Object.keys(map).map(Number).sort((a, b) => a - b).filter((c) => map[c] === fn).map((c) => PAD_BUTTONS[c])

/**
 * Aprender: o botão `code` passa a fazer `fn`. A função fica só com esse botão (o antigo dela
 * fica livre) e o botão deixa de fazer o que fazia antes.
 */
export function learnButton(map: ButtonMap, fn: ButtonFn, code: number): ButtonMap {
  const next: ButtonMap = {}
  for (const [c, f] of Object.entries(map)) if (f !== fn) next[Number(c)] = f
  next[code] = fn
  return next
}

/** Botão que toca a tecla `index` no mapa (para mostrar na tecla). */
export const buttonFor = (map: ButtonMap, index: number) => {
  const code = Object.keys(map).map(Number).find((c) => map[c] === index)
  return code === undefined ? '' : PAD_BUTTONS[code]
}

/** Diferença entre duas leituras de botões: quais foram apertados e quais soltos. */
export function buttonChanges(prev: boolean[], cur: boolean[]) {
  const down: number[] = []
  const up: number[] = []
  cur.forEach((p, i) => {
    if (p && !prev[i]) down.push(i)
    if (!p && prev[i]) up.push(i)
  })
  return { down, up }
}

/** Teclas do teclado para as 8 teclas do instrumento. */
const KEY_INDEX: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, '7': 6, '8': 7, a: 0, s: 1, d: 2, f: 3, g: 4, h: 5, j: 6, k: 7 }
const KEY_ACTION: Record<string, SynthAction> = { q: 'keyDown', w: 'keyUp', z: 'octaveDown', x: 'octaveUp', Tab: 'mode', t: 'timbre' }
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

/** Direção pelas setas apertadas juntas (↑ + → = ↗). */
export function arrowsDirection(held: Set<string>): Direction | null {
  const x = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0)
  const y = (held.has('ArrowDown') ? 1 : 0) - (held.has('ArrowUp') ? 1 : 0)
  return x || y ? stickDirection(x, y, 0.1) : null
}

/** Um controle conectado: `key` identifica a origem ("app:<id>" lido pelo app, "web:<índice>" pelo navegador). */
export interface PadDevice {
  key: string
  name: string
}

export interface PadOptions {
  /** lista de controles mudou */
  onPads: (pads: PadDevice[]) => void
  /** controle escolhido ("auto" = qualquer um) */
  selected: () => string
  /** o que cada botão faz */
  buttons: () => ButtonMap
  /** modo "detectar": o próximo botão apertado em qualquer controle escolhe esse controle */
  detecting: () => boolean
  /** modo "Learn": os botões não tocam; o próximo apertado é atribuído à função escolhida */
  learning: () => boolean
  onLearned: (code: number) => void
  onDetected: (key: string) => void
}

/** Estado de um controle (no formato "standard": botões 0..16, eixos 0..3). */
interface PadState {
  name: string
  buttons: number[]
  axes: number[]
  prev: boolean[]
  prevDir: Direction | null
  prevWheels: string
}

/**
 * Liga controle e teclado ao instrumento. Controles vêm de duas fontes: o próprio app (Mac e
 * Windows, onde o motor web não repassa controles) e a Gamepad API do navegador.
 */
export function attachSynthInput(h: SynthInputHandlers, opts: PadOptions) {
  // ---------- teclado ----------
  const arrows = new Set<string>()
  const keysDown = new Set<string>()
  const ignore = (e: KeyboardEvent) => e.metaKey || e.ctrlKey || e.altKey || !!(e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')
  const onDown = (e: KeyboardEvent) => {
    if (ignore(e)) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (k in KEY_INDEX || ARROWS.includes(k) || k in KEY_ACTION || k === 'Shift') e.preventDefault()
    if (e.repeat || keysDown.has(k)) return
    keysDown.add(k)
    if (k in KEY_INDEX) h.press(KEY_INDEX[k])
    else if (ARROWS.includes(k)) {
      arrows.add(k)
      h.stick(arrowsDirection(arrows))
    } else if (k === 'Shift') h.action('sustain')
    else if (k in KEY_ACTION) h.action(KEY_ACTION[k])
  }
  const onUp = (e: KeyboardEvent) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    keysDown.delete(k)
    if (k in KEY_INDEX) h.release(KEY_INDEX[k])
    else if (ARROWS.includes(k)) {
      arrows.delete(k)
      h.stick(arrowsDirection(arrows))
    }
  }
  // ao perder o foco, solta tudo (nada fica preso tocando)
  const onBlur = () => {
    for (const k of keysDown) if (k in KEY_INDEX) h.release(KEY_INDEX[k])
    keysDown.clear()
    arrows.clear()
    h.stick(null)
  }
  window.addEventListener('keydown', onDown)
  window.addEventListener('keyup', onUp)
  window.addEventListener('blur', onBlur)

  // ---------- controles ----------
  const pads = new Map<string, PadState>()
  let listKey = ''
  const publish = () => {
    const list = [...pads].map(([key, p]) => ({ key, name: p.name }))
    const k = list.map((p) => p.key + p.name).join('|')
    if (k !== listKey) {
      listKey = k
      opts.onPads(list)
    }
  }
  const pad = (key: string, name: string) => {
    let p = pads.get(key)
    if (!p) {
      p = { name, buttons: [], axes: [0, 0, 0, 0], prev: [], prevDir: null, prevWheels: '0,0' }
      pads.set(key, p)
      publish()
    }
    return p
  }
  /** Aplica o estado atual de um controle: botões apertados/soltos, analógicos. */
  const evaluate = (key: string, p: PadState) => {
    // gatilhos (LT/RT) são analógicos: valem como apertados a partir da metade
    const cur = Array.from({ length: Math.max(17, p.buttons.length) }, (_, i) => (p.buttons[i] ?? 0) > 0.5)
    const { down, up } = buttonChanges(p.prev, cur)
    p.prev = cur
    if (opts.detecting() && down.length) return opts.onDetected(key)
    if (opts.learning()) {
      const code = down.find((c) => c < PAD_BUTTONS.length)
      if (code !== undefined) opts.onLearned(code)
      return
    }
    const sel = opts.selected()
    if (sel !== 'auto' && sel !== key) return
    const map = opts.buttons()
    for (const i of down) {
      const fn = map[i] ?? 'none'
      if (typeof fn === 'number') h.press(fn)
      else if (fn !== 'none') h.action(fn)
    }
    for (const i of up) {
      const fn = map[i]
      if (typeof fn === 'number') h.release(fn)
    }
    const dir = stickDirection(p.axes[0] ?? 0, p.axes[1] ?? 0)
    if (dir !== p.prevDir) {
      p.prevDir = dir
      h.stick(dir)
    }
    const bend = deadzone(p.axes[2] ?? 0)
    const mod = Math.max(0, deadzone(-(p.axes[3] ?? 0)))
    const w = `${bend.toFixed(2)},${mod.toFixed(2)}`
    if (w !== p.prevWheels) {
      p.prevWheels = w
      h.wheels(bend, mod)
    }
  }

  // controles lidos pelo app (Tauri)
  let stopNative: (() => void) | null = null
  let alive = true
  if ('__TAURI_INTERNALS__' in window) {
    void (async () => {
      const { listen } = await import('@tauri-apps/api/event')
      const { invoke } = await import('@tauri-apps/api/core')
      const sync = (list: { id: number; name: string }[]) => {
        for (const k of [...pads.keys()]) if (k.startsWith('app:') && !list.some((l) => `app:${l.id}` === k)) pads.delete(k)
        for (const l of list) pad(`app:${l.id}`, l.name)
        publish()
      }
      const un1 = await listen<{ id: number; name: string }[]>('gamepads', (e) => sync(e.payload))
      const un2 = await listen<{ id: number; kind: 'button' | 'axis'; code: number; value: number }>('gamepad', (e) => {
        const { id, kind, code, value } = e.payload
        const key = `app:${id}`
        const p = pads.get(key) ?? pad(key, `Controle ${id + 1}`)
        if (kind === 'button') p.buttons[code] = value
        else p.axes[code] = value
        evaluate(key, p)
      })
      stopNative = () => {
        un1()
        un2()
      }
      if (!alive) stopNative()
      sync(await invoke<{ id: number; name: string }[]>('gamepads').catch(() => []))
    })()
  }

  // controles pela Gamepad API do navegador
  let raf = 0
  const loop = () => {
    for (const g of navigator.getGamepads?.() ?? []) {
      if (!g || !g.connected) continue
      const key = `web:${g.index}`
      const p = pad(key, g.id)
      p.buttons = g.buttons.map((b) => b.value || (b.pressed ? 1 : 0))
      p.axes = [...g.axes]
      evaluate(key, p)
    }
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)

  return () => {
    window.removeEventListener('keydown', onDown)
    window.removeEventListener('keyup', onUp)
    window.removeEventListener('blur', onBlur)
    cancelAnimationFrame(raf)
    alive = false
    stopNative?.()
  }
}
