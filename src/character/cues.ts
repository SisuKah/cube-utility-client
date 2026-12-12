import type { Cue } from './emotes'

// The little extras the character throws out: floating text, a heart blown at you, a knock on
// the glass, jetpack sparks and smoke, shock rings and dust where it lands, a beam of light,
// and bits of the block it mines. Plain DOM elements over the canvas, animated with the Web
// Animations API and removed when they finish.

const TEXT_CLASS =
  'pointer-events-none absolute left-0 top-0 select-none whitespace-nowrap text-[22px] leading-none font-extrabold tracking-wide text-gold-bright [text-shadow:0_2px_0_rgb(10_17_18/0.85),0_0_16px_rgb(10_17_18/0.7)]'

/** A 7×6 pixel heart, to match the blocky character. */
const HEART_SVG =
  '<svg viewBox="0 0 7 6" width="28" height="24" shape-rendering="crispEdges" aria-hidden="true">' +
  '<path fill="#ef5a7a" d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z"/>' +
  '<path fill="#f7a3b5" d="M1 1h1v1H1z"/></svg>'

const SPARK_COLORS = ['#fff3d6', '#f1d7a6', '#e4c084', '#9fe9e1']

/** Extra facts some cues need: how big the floor looks there, and the colours of a block. */
export interface CueContext {
  /** The size, in CSS pixels, of a circle six skin pixels across lying on the floor here. */
  floor?: { w: number; h: number }
  colors?: readonly string[]
  /** CSS pixels per skin pixel at this spot, roughly. */
  scale?: number
}

function place(layer: HTMLElement, x: number, y: number, className: string): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('aria-hidden', 'true')
  el.className = className
  el.style.left = `${x}px`
  el.style.top = `${y}px`
  layer.appendChild(el)
  return el
}

function removeWhenDone(el: HTMLElement, animation: Animation): void {
  animation.onfinish = () => el.remove()
  animation.oncancel = () => el.remove()
}

const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)] as T

/** A small square thrown up and out, falling back under gravity: a bit of a block. */
function bit(layer: HTMLElement, x: number, y: number, color: string, size: number, speed: number, scale: number): void {
  const el = place(layer, x, y, 'pointer-events-none absolute left-0 top-0')
  el.style.width = el.style.height = `${size}px`
  el.style.background = color
  el.style.boxShadow = 'inset -1px -1px 0 rgb(0 0 0 / 0.25)'
  const angle = Math.random() * Math.PI * 2
  const vx = Math.cos(angle) * speed * (0.4 + Math.random() * 0.6)
  const vy = -(0.5 + Math.random() * 0.8) * speed
  const g = 900 * scale
  const life = 0.55 + Math.random() * 0.35
  const frames: Keyframe[] = []
  for (let i = 0; i <= 6; i++) {
    const t = (life * i) / 6
    frames.push({
      transform: `translate(-50%, -50%) translate(${vx * t}px, ${vy * t + 0.5 * g * t * t}px) rotate(${(vx > 0 ? 1 : -1) * 220 * t}deg)`,
      opacity: i < 4 ? 1 : 1 - (i - 3) / 3
    })
  }
  removeWhenDone(el, el.animate(frames, { duration: life * 1000, easing: 'linear' }))
}

/** Shows `cue` at (x, y) in the layer's coordinates. `shake` is moved a little for a knock. */
export function spawnCue(layer: HTMLElement, shake: HTMLElement, cue: Cue, x: number, y: number, context: CueContext = {}): void {
  const scale = context.scale ?? 1

  if (cue.kind === 'text') {
    const el = place(layer, x, y, TEXT_CLASS)
    el.textContent = cue.text ?? ''
    const drift = (Math.random() - 0.3) * 24
    removeWhenDone(
      el,
      el.animate(
        [
          { transform: 'translate(-50%, -50%) translateY(8px) scale(0.4)', opacity: 0 },
          { transform: 'translate(-50%, -50%) translateY(-6px) scale(1.15)', opacity: 1, offset: 0.18 },
          { transform: 'translate(-50%, -50%) translateY(-16px) scale(1)', opacity: 1, offset: 0.55 },
          { transform: `translate(-50%, -50%) translate(${drift}px, -42px) scale(0.92)`, opacity: 0 }
        ],
        { duration: 1400, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
      )
    )
    return
  }

  if (cue.kind === 'heart') {
    const el = place(layer, x, y, 'pointer-events-none absolute left-0 top-0 drop-shadow-[0_4px_10px_rgb(10_17_18/0.6)]')
    el.innerHTML = HEART_SVG
    // Flies out of the hand and toward you, growing as it comes.
    removeWhenDone(
      el,
      el.animate(
        [
          { transform: 'translate(-50%, -50%) scale(0.5)', opacity: 0 },
          { transform: 'translate(-50%, -50%) translateY(-10px) scale(1)', opacity: 1, offset: 0.15 },
          { transform: 'translate(-50%, -50%) translate(-14px, -34px) scale(1.8)', opacity: 1, offset: 0.6 },
          { transform: 'translate(-50%, -50%) translate(-24px, -46px) scale(4.2)', opacity: 0 }
        ],
        { duration: 1300, easing: 'cubic-bezier(0.4, 0, 0.7, 1)' }
      )
    )
    return
  }

  if (cue.kind === 'knock') {
    // A ring where the fist meets the glass, and the screen jolts a little.
    const ring = place(layer, x, y, 'pointer-events-none absolute left-0 top-0 size-12 rounded-full border-2 border-white/70')
    removeWhenDone(
      ring,
      ring.animate(
        [
          { transform: 'translate(-50%, -50%) scale(0.25)', opacity: 0.9 },
          { transform: 'translate(-50%, -50%) scale(1.5)', opacity: 0 }
        ],
        { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
      )
    )
    shake.animate([{ translate: '0 0' }, { translate: '-3px 1px' }, { translate: '2px -1px' }, { translate: '-1px 0' }, { translate: '0 0' }], {
      duration: 160,
      easing: 'linear'
    })
    return
  }

  if (cue.kind === 'spark') {
    // Jetpack sparks: hot dots that spray down from the boots, fall away and cool.
    for (let i = 0; i < 3; i++) {
      const el = place(layer, x + (Math.random() - 0.5) * 18 * scale, y + Math.random() * 6 * scale, 'pointer-events-none absolute left-0 top-0 rounded-full')
      const size = (3 + Math.random() * 4) * Math.max(0.7, scale)
      const color = pick(SPARK_COLORS)
      el.style.width = el.style.height = `${size}px`
      el.style.background = color
      el.style.boxShadow = `0 0 ${size * 2.5}px ${color}, 0 0 ${size * 6}px rgb(228 192 132 / 0.35)`
      const dx = (Math.random() - 0.5) * 70 * scale
      const dy = (50 + Math.random() * 90) * scale
      removeWhenDone(
        el,
        el.animate(
          [
            { transform: 'translate(-50%, -50%) scale(1.2)', opacity: 1 },
            { transform: `translate(-50%, -50%) translate(${dx * 0.4}px, ${dy * 0.35}px) scale(0.9)`, opacity: 0.9, offset: 0.3 },
            { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0 }
          ],
          { duration: 500 + Math.random() * 400, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' }
        )
      )
    }
    return
  }

  if (cue.kind === 'puff') {
    // A soft round puff of smoke that spreads and fades.
    const el = place(layer, x, y, 'pointer-events-none absolute left-0 top-0 rounded-full')
    const size = 26 * Math.max(0.6, scale)
    el.style.width = el.style.height = `${size}px`
    el.style.background = 'radial-gradient(circle, rgb(220 235 233 / 0.55) 0%, rgb(160 190 188 / 0.25) 45%, transparent 70%)'
    const dx = (Math.random() - 0.5) * 30 * scale
    removeWhenDone(
      el,
      el.animate(
        [
          { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0.9 },
          { transform: `translate(-50%, -50%) translate(${dx}px, ${10 * scale}px) scale(2.6)`, opacity: 0 }
        ],
        { duration: 900, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }
      )
    )
    return
  }

  if (cue.kind === 'ring' || cue.kind === 'dust') {
    const floor = context.floor ?? { w: 60, h: 18 }
    if (cue.kind === 'ring') {
      // A shock ring along the floor.
      const el = place(layer, x, y, 'pointer-events-none absolute left-0 top-0 rounded-[50%] border-2 border-teal-bright/80')
      el.style.width = `${floor.w}px`
      el.style.height = `${floor.h}px`
      el.style.boxShadow = '0 0 12px rgb(70 194 184 / 0.6)'
      removeWhenDone(
        el,
        el.animate(
          [
            { transform: 'translate(-50%, -50%) scale(0.3)', opacity: 0.95 },
            { transform: 'translate(-50%, -50%) scale(3.2)', opacity: 0 }
          ],
          { duration: 700, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
        )
      )
      return
    }
    // Dust: small puffs pushed out along the floor, left and right.
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? 1 : -1
      const el = place(layer, x, y, 'pointer-events-none absolute left-0 top-0 rounded-full')
      const size = (10 + Math.random() * 8) * Math.max(0.6, scale)
      el.style.width = el.style.height = `${size}px`
      el.style.background = 'radial-gradient(circle, rgb(210 228 226 / 0.5) 0%, transparent 70%)'
      const dx = side * (floor.w * (0.6 + Math.random() * 0.7))
      const dy = (Math.random() - 0.6) * floor.h
      removeWhenDone(
        el,
        el.animate(
          [
            { transform: 'translate(-50%, -50%) scale(0.5)', opacity: 0.9 },
            { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(1.8)`, opacity: 0 }
          ],
          { duration: 650 + Math.random() * 250, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }
        )
      )
    }
    return
  }

  if (cue.kind === 'beam') {
    // A column of teal light down onto the platform while the character beams in.
    const el = place(layer, x, y, 'pointer-events-none absolute left-0 top-0')
    const width = 64 * Math.max(0.7, scale)
    el.style.width = `${width}px`
    el.style.height = '2000px'
    el.style.background =
      'linear-gradient(90deg, transparent, rgb(70 194 184 / 0.18) 25%, rgb(170 240 232 / 0.45) 50%, rgb(70 194 184 / 0.18) 75%, transparent)'
    el.style.transformOrigin = '50% 100%'
    el.style.filter = 'blur(1px)'
    removeWhenDone(
      el,
      el.animate(
        [
          { transform: 'translate(-50%, -100%) scaleX(0.2)', opacity: 0 },
          { transform: 'translate(-50%, -100%) scaleX(1)', opacity: 1, offset: 0.2 },
          { transform: 'translate(-50%, -100%) scaleX(0.8)', opacity: 0.8, offset: 0.65 },
          { transform: 'translate(-50%, -100%) scaleX(0.05)', opacity: 0 }
        ],
        { duration: 1300, easing: 'ease-out' }
      )
    )
    return
  }

  if (cue.kind === 'drop') {
    // Water from the can: a few blue drops falling.
    for (let i = 0; i < 3; i++) {
      const el = place(layer, x + (Math.random() - 0.5) * 10 * scale, y, 'pointer-events-none absolute left-0 top-0 rounded-full')
      const size = (3 + Math.random() * 2) * Math.max(0.6, scale)
      el.style.width = `${size}px`
      el.style.height = `${size * 1.4}px`
      el.style.background = '#7cc8f2'
      el.style.boxShadow = '0 0 6px rgb(124 200 242 / 0.6)'
      const dy = (36 + Math.random() * 20) * scale
      removeWhenDone(
        el,
        el.animate(
          [
            { transform: 'translate(-50%, -50%)', opacity: 1 },
            { transform: `translate(-50%, -50%) translate(${(Math.random() - 0.5) * 8 * scale}px, ${dy}px)`, opacity: 0 }
          ],
          { duration: 450 + Math.random() * 200, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }
        )
      )
    }
    return
  }

  // Bits of a block: a few for a hit, a shower when it breaks.
  const colors = context.colors ?? ['#8a8a8a']
  const count = cue.kind === 'burst' ? 16 : 6
  const speed = (cue.kind === 'burst' ? 260 : 170) * scale
  for (let i = 0; i < count; i++) {
    bit(layer, x + (Math.random() - 0.5) * 16 * scale, y + (Math.random() - 0.5) * 10 * scale, pick(colors), (3 + Math.random() * 3) * Math.max(0.8, scale), speed, scale)
  }
}
