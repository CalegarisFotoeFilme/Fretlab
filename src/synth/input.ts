import { DIRECTIONS, type Direction } from './theory'

/*
  Entradas do Synth Lab: controle de videogame (Gamepad API, mapeamento "standard" do Xbox),
  teclado e mouse viram os mesmos eventos. As partes puras (direção do analógico, botões) são
  testadas; o laço de leitura do controle roda em requestAnimationFrame.
*/

export type SynthAction = 'sustain' | 'keyDown' | 'keyUp' | 'octaveDown' | 'octaveUp' | 'mode' | 'timbre'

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
export const DEGREE_BUTTONS = [0, 1, 2, 3, 4, 5, 6, 7] as const
export const BUTTON_LABEL = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT'] as const
/** Outros botões do padrão: View 8, Start 9, R3 11, D-pad 12↑ 13↓ 14← 15→ */
export const ACTION_BUTTONS: Record<number, SynthAction> = { 8: 'timbre', 9: 'mode', 11: 'sustain', 12: 'octaveUp', 13: 'octaveDown', 14: 'keyDown', 15: 'keyUp' }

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

/**
 * Liga controle e teclado ao instrumento. Devolve a função que desliga e um "estado" para a tela
 * saber se há controle conectado.
 */
export function attachSynthInput(h: SynthInputHandlers, onGamepad: (name: string | null) => void) {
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

  // ---------- controle ----------
  let prev: boolean[] = []
  let prevDir: Direction | null = null
  let prevWheels = '0,0'
  let prevName: string | null = null
  let raf = 0
  const loop = () => {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((g) => g && g.connected) ?? null
    const name = pad ? pad.id : null
    if (name !== prevName) {
      prevName = name
      onGamepad(name)
    }
    if (pad) {
      // gatilhos (LT/RT) são analógicos: valem como apertados a partir da metade
      const cur = pad.buttons.map((b, i) => (i === 6 || i === 7 ? b.value > 0.5 : b.pressed))
      const { down, up } = buttonChanges(prev, cur)
      for (const i of down) {
        if (i <= 7) h.press(i)
        else if (ACTION_BUTTONS[i]) h.action(ACTION_BUTTONS[i])
      }
      for (const i of up) if (i <= 7) h.release(i)
      prev = cur
      const dir = stickDirection(pad.axes[0] ?? 0, pad.axes[1] ?? 0)
      if (dir !== prevDir) {
        prevDir = dir
        h.stick(dir)
      }
      const bend = deadzone(pad.axes[2] ?? 0)
      const mod = Math.max(0, deadzone(-(pad.axes[3] ?? 0)))
      const w = `${bend.toFixed(2)},${mod.toFixed(2)}`
      if (w !== prevWheels) {
        prevWheels = w
        h.wheels(bend, mod)
      }
    }
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)

  return () => {
    window.removeEventListener('keydown', onDown)
    window.removeEventListener('keyup', onUp)
    window.removeEventListener('blur', onBlur)
    cancelAnimationFrame(raf)
  }
}
