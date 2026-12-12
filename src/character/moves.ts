import { bump, clamp01, env, face, lerp, ramp, smooth, TAU, wave, type Cue, type Emote } from './emotes'
import type { Pose } from './pose'

// The character's moves besides the emotes: walking, mining, sitting and pointing (procedural:
// the behaviour drives them every frame), and short moves with a fixed length (a hop, a spin,
// floating in zero gravity, blasting off, beaming back in). Timed moves have the emote shape,
// so the dev tools can hold and storyboard them like emotes.

/** Skin pixels walked per full stride (two steps). */
export const STRIDE = 8.6

/**
 * Minecraft's walk: legs swing opposite each other and each arm swings with the opposite leg,
 * with a little bob and twist. `phase` counts strides; `amount` is 0 standing, 1 walking.
 */
export function walkCycle(p: Pose, phase: number, amount: number): void {
  if (amount <= 0.001) return
  const s = Math.sin(phase * TAU)
  const c = Math.cos(phase * TAU)
  p.rightLeg.rx -= 0.86 * s * amount
  p.leftLeg.rx += 0.86 * s * amount
  p.rightArm.rx += 0.64 * s * amount
  p.leftArm.rx -= 0.64 * s * amount
  p.rightArm.rz -= 0.05 * amount
  p.leftArm.rz += 0.05 * amount
  p.root.y += (0.6 * Math.abs(c) - 0.3) * amount
  p.torso.ry += 0.07 * s * amount
  p.head.ry -= 0.05 * s * amount
  p.head.rx += 0.05 * amount
}

/** Where in a swing the pickaxe hand meets the block. */
export const MINE_IMPACT = 0.56
/** Seconds per swing. */
export const MINE_SWING = 0.5

/**
 * Mining with the right hand, over and over: wind up, strike down, recover. `phase` counts
 * swings; `amount` blends the swing in and out.
 */
export function mineCycle(p: Pose, phase: number, amount: number): void {
  if (amount <= 0.001) return
  const f = phase - Math.floor(phase)
  let arm: number
  let twist: number
  if (f < 0.42) {
    const k = smooth(f / 0.42)
    arm = lerp(-1.0, -2.55, k)
    twist = lerp(0, -0.26, k)
  } else if (f < 0.58) {
    const k = (f - 0.42) / 0.16
    const e = k * k
    arm = lerp(-2.55, -0.32, e)
    twist = lerp(-0.26, 0.22, e)
  } else {
    const k = smooth((f - 0.58) / 0.42)
    arm = lerp(-0.32, -1.0, k)
    twist = lerp(0.22, 0, k)
  }
  p.rightArm.rx = lerp(p.rightArm.rx, arm, amount)
  p.rightArm.ry = lerp(p.rightArm.ry, 0.14, amount)
  p.rightArm.rz = lerp(p.rightArm.rz, -0.06, amount)
  p.torso.ry += twist * amount
  p.torso.rx += 0.14 * amount
  p.head.rx += 0.3 * amount
  p.leftArm.rx = lerp(p.leftArm.rx, -0.3, amount)
  p.rightLeg.rx -= 0.14 * amount
  p.leftLeg.rx += 0.1 * amount
}

/** Sitting on the platform, legs stretched out in front, leaning back on the hands. k: 0 standing, 1 seated. */
export function sitPose(p: Pose, k: number): void {
  if (k <= 0.001) return
  p.root.y -= 10 * k
  p.rightLeg.rx = lerp(p.rightLeg.rx, -1.45, k)
  p.leftLeg.rx = lerp(p.leftLeg.rx, -1.38, k)
  p.rightLeg.ry = lerp(p.rightLeg.ry, 0.12, k)
  p.leftLeg.ry = lerp(p.leftLeg.ry, -0.1, k)
  p.torso.rx = lerp(p.torso.rx, -0.12, k)
  p.rightArm.rx = lerp(p.rightArm.rx, 0.55, k)
  p.leftArm.rx = lerp(p.leftArm.rx, 0.55, k)
  p.rightArm.rz = lerp(p.rightArm.rz, -0.2, k)
  p.leftArm.rz = lerp(p.leftArm.rz, 0.2, k)
}

/**
 * The arm angles that point an arm along (dx, dy, dz), in the torso's own directions. An arm
 * hangs down (-y); x tilts it forward and up first, then y turns it sideways.
 */
export function aimAngles(dx: number, dy: number, dz: number): { rx: number; ry: number } {
  const len = Math.hypot(dx, dy, dz) || 1
  const y = Math.max(-1, Math.min(1, dy / len))
  return { rx: -Math.acos(-y), ry: Math.atan2(dx / len, dz / len) }
}

/** Sparks from the boots every few hundredths of a second, between two times. */
function sparks(from: number, to: number, every: number): Cue[] {
  const out: Cue[] = []
  for (let at = from; at < to; at += every) out.push({ at, kind: 'spark', from: 'feet' })
  return out
}

export const MOVES = {
  hop: {
    id: 'hop',
    name: 'Hop',
    duration: 0.95,
    pose(t, p) {
      face(p, 0.6 * env(t, 0, 0.15, 0.7, 0.95))
      p.squash += 0.12 * env(t, 0, 0.1, 0.12, 0.2) + 0.14 * env(t, 0.6, 0.66, 0.7, 0.9)
      const air = clamp01((t - 0.18) / 0.44)
      p.root.y += 28 * air * (1 - air)
      const up = bump(t, 0.16, 0.66)
      p.rightArm.rz -= 0.9 * up
      p.leftArm.rz += 0.9 * up
      p.rightLeg.rx -= 0.35 * up
      p.leftLeg.rx += 0.25 * up
      p.head.rx -= 0.12 * up
    },
    cues: [
      { at: 0.12, kind: 'text', text: '!', from: 'head' },
      { at: 0.62, kind: 'dust', from: 'feet' }
    ]
  },
  spin: {
    id: 'spin',
    name: 'Spin',
    duration: 1.2,
    pose(t, p) {
      face(p, 0.7 * env(t, 0, 0.15, 0.95, 1.2))
      const air = clamp01((t - 0.15) / 0.6)
      p.root.y += 28 * air * (1 - air)
      p.root.ry += TAU * smooth((t - 0.15) / 0.6)
      const out = bump(t, 0.12, 0.82)
      p.rightArm.rz -= 1.3 * out
      p.leftArm.rz += 1.3 * out
      p.rightLeg.rz -= 0.15 * out
      p.leftLeg.rz += 0.15 * out
      p.squash += 0.12 * env(t, 0, 0.08, 0.1, 0.16) + 0.14 * env(t, 0.74, 0.8, 0.84, 1.0)
    },
    cues: [
      { at: 0.2, kind: 'text', text: 'wheee', from: 'head' },
      { at: 0.76, kind: 'dust', from: 'feet' }
    ]
  },
  hey: {
    id: 'hey',
    name: 'Hey!',
    duration: 1.7,
    pose(t, p) {
      face(p, env(t, 0, 0.2, 1.4, 1.7))
      const on = env(t, 0.1, 0.25, 1.25, 1.6)
      const shake = wave(t, 7) * on
      p.rightArm.rx = lerp(p.rightArm.rx, -1.7, on) + 0.35 * shake
      p.leftArm.rx = lerp(p.leftArm.rx, -1.7, on) - 0.35 * shake
      p.rightArm.rz = lerp(p.rightArm.rz, -0.35, on)
      p.leftArm.rz = lerp(p.leftArm.rz, 0.35, on)
      p.head.rz += 0.12 * wave(t, 4) * on
      p.head.rx -= 0.1 * on
      p.torso.rx -= 0.06 * on
      const left = bump(t, 0.3, 0.45)
      const right = bump(t, 0.75, 0.9)
      p.root.y += 1.2 * (left + right)
      p.rightLeg.rx -= 0.4 * left
      p.leftLeg.rx -= 0.4 * right
    },
    cues: [{ at: 0.3, kind: 'text', text: 'hey!', from: 'head' }]
  },
  celebrate: {
    id: 'celebrate',
    name: 'Celebrate',
    duration: 1.4,
    pose(t, p) {
      face(p, env(t, 0, 0.2, 1.1, 1.4))
      const up = env(t, 0.1, 0.3, 0.95, 1.3)
      p.rightArm.rz -= 2.6 * up
      p.leftArm.rz += 2.6 * up
      p.rightArm.rx -= 0.2 * up
      p.leftArm.rx -= 0.2 * up
      const air = clamp01((t - 0.3) / 0.45)
      p.root.y += 26 * air * (1 - air)
      p.squash += 0.12 * env(t, 0.15, 0.25, 0.27, 0.32) + 0.13 * env(t, 0.72, 0.78, 0.82, 1.0)
      p.head.rx -= 0.15 * up
    },
    cues: [
      { at: 0.3, kind: 'text', text: 'done!', from: 'head' },
      { at: 0.76, kind: 'dust', from: 'feet' }
    ]
  },
  float: {
    id: 'float',
    name: 'Zero gravity',
    duration: 7.6,
    pose(t, p) {
      face(p, 0.35 * env(t, 0, 0.5, 6.8, 7.6))
      const crouch = env(t, 0.05, 0.4, 0.45, 0.65)
      p.squash += 0.12 * crouch
      p.torso.rx += 0.2 * crouch
      const rise = smooth((t - 0.5) / 1.6)
      const fall = smooth((t - 5.6) / 1.4)
      // Not too high: the page above the stage is short in small windows.
      const up = rise * (1 - fall)
      p.root.y += 6.2 * up + Math.sin((t - 0.5) * 1.7) * 0.7 * up
      // A slow somersault while up there, and a gentle roll.
      p.root.rx += TAU * smooth((t - 2.0) / 3.0)
      p.root.rz += 0.18 * Math.sin(t * 0.9) * up
      // Loose limbs, as if swimming in the air.
      p.rightArm.rz -= (0.9 + 0.25 * wave(t, 0.6)) * up
      p.leftArm.rz += (0.9 + 0.25 * wave(t + 0.4, 0.6)) * up
      p.rightArm.rx += 0.35 * wave(t, 0.45) * up
      p.leftArm.rx -= 0.35 * wave(t, 0.45) * up
      p.rightLeg.rx -= (0.25 + 0.15 * wave(t, 0.5)) * up
      p.leftLeg.rx += (0.1 + 0.15 * wave(t, 0.5)) * up
      p.rightLeg.rz -= 0.12 * up
      p.leftLeg.rz += 0.12 * up
      // Arms out for balance on the way down, then a soft landing.
      const reach = env(t, 5.6, 6.2, 6.7, 7.1)
      p.rightArm.rz -= 0.8 * reach
      p.leftArm.rz += 0.8 * reach
      p.squash += 0.16 * env(t, 6.95, 7.02, 7.1, 7.5)
    },
    cues: [
      { at: 0.55, kind: 'puff', from: 'feet' },
      { at: 1.2, kind: 'text', text: 'zero-g!', from: 'head' },
      { at: 7.0, kind: 'dust', from: 'feet' },
      { at: 7.0, kind: 'ring', from: 'feet' }
    ]
  },
  launch: {
    id: 'launch',
    name: 'Blast off',
    duration: 1.9,
    pose(t, p) {
      face(p, ramp(t, 0, 0.25))
      const crouch = env(t, 0, 0.22, 0.28, 0.36)
      p.squash += 0.2 * crouch
      p.torso.rx += 0.3 * crouch
      p.head.rx -= 0.1 * crouch
      p.rightArm.rx += 0.7 * crouch
      p.leftArm.rx += 0.7 * crouch
      const go = clamp01((t - 0.32) / 1.5)
      p.root.y += 150 * go * go + 6 * go
      // One fist up, the other arm tight at the side, legs together.
      const fly = ramp(t, 0.3, 0.42)
      p.rightArm.rz = lerp(p.rightArm.rz, -2.95, fly)
      p.rightArm.rx = lerp(p.rightArm.rx, -0.15, fly)
      p.leftArm.rz = lerp(p.leftArm.rz, 0.1, fly)
      p.leftArm.rx = lerp(p.leftArm.rx, 0.25, fly)
      p.rightLeg.rx += 0.1 * fly
      p.leftLeg.rx += 0.22 * fly
      p.squash -= 0.1 * env(t, 0.3, 0.38, 0.5, 0.8)
      p.root.rz += 0.05 * Math.sin(t * 30) * fly * (1 - go)
    },
    cues: [
      { at: 0.05, kind: 'text', text: 'let’s go!', from: 'head' },
      { at: 0.32, kind: 'ring', from: 'feet' },
      { at: 0.32, kind: 'puff', from: 'feet' },
      { at: 0.38, kind: 'puff', from: 'feet' },
      { at: 0.46, kind: 'puff', from: 'feet' },
      { at: 0.58, kind: 'puff', from: 'feet' },
      { at: 0.72, kind: 'puff', from: 'feet' },
      ...sparks(0.32, 1.4, 0.035)
    ]
  },
  beamIn: {
    id: 'beamIn',
    name: 'Beam in',
    duration: 1.4,
    pose(t, p) {
      face(p, 0.5 * (1 - ramp(t, 1.0, 1.4)))
      const drop = clamp01(t / 0.85)
      p.root.y += 46 * (1 - drop * drop)
      p.squash += 0.22 * env(t, 0.85, 0.9, 0.95, 1.25)
      const arms = 1 - ramp(t, 0.8, 1.2)
      p.rightArm.rz -= 1.2 * arms
      p.leftArm.rz += 1.2 * arms
      p.rightLeg.rx -= 0.2 * arms
      p.leftLeg.rx += 0.15 * arms
    },
    cues: [
      { at: 0, kind: 'beam', from: 'feet' },
      { at: 0.86, kind: 'dust', from: 'feet' },
      { at: 0.86, kind: 'ring', from: 'feet' }
    ]
  },
  stretch: {
    id: 'stretch',
    name: 'Stretch',
    duration: 3.4,
    pose(t, p) {
      face(p, 0.5 * env(t, 0, 0.3, 3.0, 3.4))
      // Arms right up, on tiptoe, looking up.
      const up = env(t, 0.1, 0.6, 2.4, 2.9)
      p.rightArm.rz -= 2.75 * up
      p.leftArm.rz += 2.75 * up
      p.rightArm.rx -= 0.15 * up
      p.leftArm.rx -= 0.15 * up
      p.root.y += 0.8 * up
      p.head.rx -= 0.3 * up
      // A lean to one side and the other.
      const lean = Math.sin(((t - 0.7) / 1.6) * TAU) * env(t, 0.6, 0.9, 2.1, 2.4)
      p.torso.rz += 0.22 * lean
      p.head.rz += 0.1 * lean
      // Shaking the arms out at the end.
      const shake = env(t, 2.7, 2.8, 3.1, 3.3) * Math.sin(t * 40)
      p.rightArm.rz += 0.08 * shake
      p.leftArm.rz -= 0.08 * shake
    },
    cues: [{ at: 1.4, kind: 'text', text: '*yawn*', from: 'head' }]
  },
  wake: {
    id: 'wake',
    name: 'Wake up',
    duration: 1.1,
    pose(t, p) {
      // From sitting: jolts awake, looks around, stands.
      const seated = 1 - ramp(t, 0.45, 1.05)
      sitPose(p, seated)
      const jolt = env(t, 0, 0.06, 0.18, 0.45)
      p.root.y += 2.2 * jolt
      p.rightArm.rz -= 1.0 * jolt
      p.leftArm.rz += 1.0 * jolt
      p.head.rx -= 0.25 * jolt
      face(p, env(t, 0, 0.1, 0.8, 1.1))
    },
    cues: [{ at: 0.04, kind: 'text', text: '!', from: 'head' }]
  },
  // Walking, mining and sitting as fixed-length loops, for the dev tools' storyboards.
  walk: {
    id: 'walk',
    name: 'Walk (in place)',
    duration: 2.4,
    pose(t, p) {
      walkCycle(p, (t * 7.5) / STRIDE, env(t, 0, 0.3, 2.0, 2.4))
    }
  },
  mine: {
    id: 'mine',
    name: 'Mine (3 swings)',
    duration: MINE_SWING * 3 + 0.4,
    pose(t, p) {
      mineCycle(p, (t - 0.2) / MINE_SWING, env(t, 0, 0.2, MINE_SWING * 3, MINE_SWING * 3 + 0.4))
    }
  },
  sit: {
    id: 'sit',
    name: 'Sit down and up',
    duration: 3.2,
    pose(t, p) {
      sitPose(p, env(t, 0.1, 0.9, 2.3, 3.0))
      const tap = env(t, 0.9, 1.1, 2.1, 2.3)
      p.rightLeg.ry += 0.12 * Math.sin(t * 5.5) * tap
      p.leftLeg.ry -= 0.12 * Math.sin(t * 5.5 + 1) * tap
    }
  }
} satisfies Record<string, Emote>

export type MoveId = keyof typeof MOVES
