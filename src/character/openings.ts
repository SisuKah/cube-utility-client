import { clamp01, env, lerp, ramp, TAU, wave, type Cue, type Emote } from './emotes'
import { MOVES, sitPose } from './moves'

// How the character is found when Home opens: never standing in the middle the same way every
// time, but somewhere on the platform, in the middle of something. It stays like that a while,
// then gets on with its day. The scene it opened with last is remembered, so it never opens
// the same way twice in a row.

/** The scenes the stage can open with while the launcher has nothing else going on. */
export const OPENINGS = ['edge', 'stargaze', 'wander', 'float', 'stretch', 'emote', 'doze', 'gaze'] as const
export type Opening = (typeof OPENINGS)[number]
/** The ones that still look like something when nothing moves (reduced motion). */
export const STILL_OPENINGS: readonly Opening[] = ['edge', 'stargaze', 'wander', 'gaze', 'doze']
/** Emotes that look right when walked in on halfway. */
export const OPENING_EMOTES = ['default', 'floss', 'guitar', 'chicken', 'owl', 'laugh'] as const

const KEY = 'cuc:character:opening'

export function isOpening(id: string): id is Opening {
  return (OPENINGS as readonly string[]).includes(id)
}

/** The scene the stage opened with last time (kept by the browser engine, across launches). */
function lastOpening(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function rememberOpening(id: string): void {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Storage can be off; the worst case is the same scene twice.
  }
}

/** A scene from `pool` (more likely by `weights`), never the one the stage opened with last time. */
export function pickOpening(pool: readonly Opening[], weights?: Partial<Record<Opening, number>>): Opening {
  const last = lastOpening()
  const choices = pool.filter((id) => id !== last)
  if (choices.length === 0) return pool[0] ?? 'wander'
  const weight = (id: Opening) => Math.max(0, weights?.[id] ?? 1)
  const total = choices.reduce((sum, id) => sum + weight(id), 0)
  let r = Math.random() * total
  for (const id of choices) {
    r -= weight(id)
    if (r <= 0) return id
  }
  return choices[choices.length - 1]
}

/**
 * Sitting on the platform's side edge, legs dangling over it and kicking now and then. After
 * `hold` seconds it pulls them in and stands up.
 */
export function edgeSit(hold: number): Emote {
  return {
    id: 'edge',
    name: 'Sitting on the edge',
    duration: hold + 1.0,
    pose(t, p) {
      const k = 1 - ramp(t, hold, hold + 0.8)
      const kick = Math.sin(t * 2.3) * (0.6 + 0.4 * Math.sin(t * 0.37))
      p.root.y -= 10 * k
      p.rightLeg.rx = lerp(p.rightLeg.rx, -0.88 + 0.2 * kick, k)
      p.leftLeg.rx = lerp(p.leftLeg.rx, -0.8 - 0.2 * kick, k)
      p.rightLeg.ry = lerp(p.rightLeg.ry, 0.05, k)
      p.leftLeg.ry = lerp(p.leftLeg.ry, -0.05, k)
      p.torso.rx += 0.08 * k
      // Hands on the edge beside the hips.
      p.rightArm.rx = lerp(p.rightArm.rx, 0.32, k)
      p.leftArm.rx = lerp(p.leftArm.rx, 0.32, k)
      p.rightArm.rz = lerp(p.rightArm.rz, -0.28, k)
      p.leftArm.rz = lerp(p.leftArm.rz, 0.28, k)
      // Pushing up off the edge.
      p.root.y += 1.2 * env(t, hold, hold + 0.25, hold + 0.5, hold + 0.9)
    },
    cues: [{ at: hold + 0.82, kind: 'dust', from: 'feet' }]
  }
}

/**
 * Lying on its back looking at the stars: one hand behind the head, legs crossed, now and then
 * pointing one out. `side` 1 lies with the head to the viewer's left, -1 to the right. After
 * `hold` seconds it springs up onto its feet.
 */
export function stargaze(hold: number, side: 1 | -1): Emote {
  // The arm nearer the viewer points; the other is the pillow.
  const near = side > 0 ? 'rightArm' : 'leftArm'
  const far = side > 0 ? 'leftArm' : 'rightArm'
  const up = side > 0 ? -1 : 1
  const cues: Cue[] = [
    { at: hold * 0.42, kind: 'text', text: '✦', from: side > 0 ? 'rightHand' : 'leftHand' },
    { at: hold + 0.87, kind: 'dust', from: 'feet' }
  ]
  return {
    id: 'stargaze',
    name: 'Stargazing',
    duration: hold + 1.25,
    cues,
    pose(t, p) {
      const lying = 1 - ramp(t, hold + 0.2, hold + 0.85)
      // On its back: the body turned flat, the back on the platform.
      p.root.rz += side * (Math.PI / 2) * lying
      p.root.rx -= (Math.PI / 2) * lying
      p.root.y -= 13 * lying
      p[far].rz = lerp(p[far].rz, -up * 2.75, lying)
      p[far].rx = lerp(p[far].rx, 0.1, lying)
      // Pointing at a star partway through, tracing it a little.
      const point = env(t, hold * 0.3, hold * 0.38, hold * 0.6, hold * 0.7) * lying
      p[near].rx = lerp(p[near].rx, -1.45, point)
      p[near].ry = lerp(p[near].ry, 0.25 * Math.sin(t * 1.7), point)
      p[near].rz = lerp(p[near].rz, up * 0.1, point)
      p.rightLeg.rx -= 0.22 * lying
      p.rightLeg.rz += 0.1 * lying
      p.leftLeg.ry += 0.15 * wave(t, 0.8) * lying
      p.head.rx -= 0.2 * lying
      p.head.ry += 0.18 * Math.sin(t * 0.45) * lying
      // Springing up: a hop while turning upright.
      const air = clamp01((t - (hold + 0.2)) / 0.65)
      p.root.y += 16 * air * (1 - air)
      p.rightArm.rz -= 1.2 * air * (1 - air) * 4 * (1 - lying)
      p.leftArm.rz += 1.2 * air * (1 - air) * 4 * (1 - lying)
      p.squash += 0.14 * env(t, hold, hold + 0.12, hold + 0.15, hold + 0.22) + 0.14 * env(t, hold + 0.85, hold + 0.9, hold + 0.95, hold + 1.2)
    }
  }
}

/**
 * Standing near the edge, back half to the viewer, a hand shading the eyes, taking in the
 * planet and the stars. Lowers the hand after `hold` seconds.
 */
export function gaze(hold: number): Emote {
  return {
    id: 'gaze',
    name: 'Taking in the view',
    duration: hold,
    pose(t, p) {
      const shade = env(t, 0, 0.01, hold - 0.7, hold - 0.1)
      p.rightArm.rx = lerp(p.rightArm.rx, -2.45, shade)
      p.rightArm.ry = lerp(p.rightArm.ry, 0.65, shade)
      p.rightArm.rz = lerp(p.rightArm.rz, 0.1, shade)
      p.head.rx -= 0.32 * shade
      p.head.ry += 0.24 * Math.sin(t * 0.7) * shade
      p.leftArm.rz *= 1 - 0.5 * shade
      p.leftArm.rx *= 1 - 0.5 * shade
    },
    cues: [{ at: hold * 0.55, kind: 'text', text: 'wow', from: 'head' }]
  }
}

/** Sitting on the platform, nodding off. After `hold` seconds it wakes with a start and gets up. */
export function dozeOff(hold: number): Emote {
  const cues: Cue[] = []
  for (let at = 0.5; at < hold - 0.3; at += 1.3) cues.push({ at, kind: 'text', text: cues.length % 2 ? 'Z' : 'z', from: 'head' })
  for (const cue of MOVES.wake.cues) cues.push({ ...cue, at: hold + cue.at })
  return {
    id: 'doze',
    name: 'Dozing',
    duration: hold + MOVES.wake.duration,
    cues,
    pose(t, p) {
      if (t >= hold) {
        MOVES.wake.pose(t - hold, p)
        return
      }
      sitPose(p, 1)
      p.head.rx += 0.55 + 0.06 * Math.sin(t * 1.6)
      p.torso.rx += 0.08
      p.root.rz += 0.02 * Math.sin((t / 4.5) * TAU)
    }
  }
}
