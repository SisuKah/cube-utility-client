import type { Doodle } from './world'

// The marks he leaves on the launcher, as small SVGs: chalky doodles, and the crack where he
// punched through the window's edge.

const CHALK = 'fill="none" stroke-linecap="round" stroke-linejoin="round"'

const DOODLE_PATHS: Record<Doodle, string> = {
  star:
    `<path d="M30 8 L35.5 23 L51 23 L38.5 32.5 L43 47.5 L30 38.5 L17 47.5 L21.5 32.5 L9 23 L24.5 23 Z" stroke="#e4c084" stroke-width="2.6" ${CHALK}/>` +
    `<path d="M50 9 L50 15 M47 12 L53 12" stroke="#9fe3db" stroke-width="2" ${CHALK}/>`,
  cube:
    `<path d="M30 10 L48 20 L48 40 L30 50 L12 40 L12 20 Z" stroke="#9fe3db" stroke-width="2.6" ${CHALK}/>` +
    `<path d="M12 20 L30 30 L48 20 M30 30 L30 50" stroke="#9fe3db" stroke-width="2.6" ${CHALK}/>` +
    `<path d="M52 8 L54 13 L59 15 L54 17 L52 22 L50 17 L45 15 L50 13 Z" stroke="#e4c084" stroke-width="1.6" ${CHALK}/>`,
  smiley:
    `<path d="M30 9 A21 21 0 1 1 29.9 9" stroke="#e4c084" stroke-width="2.6" ${CHALK}/>` +
    `<path d="M22 24 L22 28 M38 24 L38 28" stroke="#e4c084" stroke-width="3" ${CHALK}/>` +
    `<path d="M20 36 Q30 46 40 36" stroke="#e4c084" stroke-width="2.6" ${CHALK}/>`,
  rocket:
    `<path d="M30 6 Q41 16 39 36 L21 36 Q19 16 30 6 Z" stroke="#9fe3db" stroke-width="2.6" ${CHALK}/>` +
    `<path d="M21 30 L14 40 L21 38 M39 30 L46 40 L39 38" stroke="#9fe3db" stroke-width="2.4" ${CHALK}/>` +
    `<path d="M30 20 A3.5 3.5 0 1 1 29.9 20" stroke="#e4c084" stroke-width="2" ${CHALK}/>` +
    `<path d="M25 40 Q30 54 35 40" stroke="#e4c084" stroke-width="2.4" ${CHALK}/>`
}

/** A doodle, 60 × 60, drawn in chalk. */
export function doodleSvg(kind: Doodle): string {
  return `<svg width="60" height="60" viewBox="0 0 60 60" style="opacity:0.82;filter:drop-shadow(0 0 3px rgb(10 17 18 / 0.6))" aria-hidden="true">${DOODLE_PATHS[kind]}</svg>`
}

const CRACKS = [
  'M120 150 L96 138 L82 141 L66 126',
  'M120 150 L100 166 L90 164 L74 184',
  'M120 150 L104 150 L88 156',
  'M96 138 L92 118 L80 100 L76 84',
  'M100 166 L98 190 L86 208 L84 228',
  'M88 156 L70 158 L54 150 L40 156',
  'M66 126 L52 118 L44 104',
  'M74 184 L60 196 L46 194',
  'M80 100 L70 92 L66 74'
]

/**
 * Cracks spreading from a punch at the window's right edge: `stage` 1 to 3, where 3 is broken
 * through, with a dark hole. 120 × 300, its right side against the window's edge.
 */
export function crackSvg(stage: number): string {
  const count = stage >= 3 ? CRACKS.length : stage === 2 ? 6 : 3
  const lines = CRACKS.slice(0, count)
    .map((d) => `<path d="${d}" stroke="#dff8f4" stroke-opacity="0.85" stroke-width="1.6" fill="none" stroke-linejoin="round"/>`)
    .join('')
  const hole =
    stage >= 3
      ? '<path d="M120 112 L104 120 L98 136 L106 150 L96 164 L104 182 L120 190 Z" fill="#020607" stroke="#46c2b8" stroke-opacity="0.7" stroke-width="1.4"/>'
      : ''
  return `<svg width="120" height="300" viewBox="0 0 120 300" aria-hidden="true" style="filter:drop-shadow(0 0 4px rgb(70 194 184 / 0.45))">${hole}${lines}</svg>`
}
