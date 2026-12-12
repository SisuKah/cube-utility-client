import { bump, clamp01, env, face, lerp, ramp, smooth, TAU, wave, type Cue, type Emote } from '../character/emotes'
import { mineCycle, sitPose, walkCycle } from '../character/moves'
import type { Pose } from '../character/pose'

// The moves of his life on the stage (building, watering, the pet, the telescope, digging out)
// and out in the launcher (sitting on things, hanging from things, kicking things).

function drops(from: number, to: number, every: number): Cue[] {
  const out: Cue[] = []
  for (let at = from; at < to; at += every) out.push({ at, kind: 'drop', from: 'rightHand' })
  return out
}

export const LIFE_MOVES = {
  /** Off the platform's front edge, into the launcher. */
  hopOff: {
    id: 'hopOff',
    name: 'Hop off',
    duration: 0.62,
    pose(t, p) {
      face(p, ramp(t, 0, 0.2) * 0.5)
      p.squash += 0.15 * env(t, 0, 0.12, 0.16, 0.24)
      const air = clamp01((t - 0.22) / 0.4)
      p.root.y += 18 * air * (1 - air) + 6 * air
      p.root.z += 5 * air
      p.rightArm.rz -= 1.6 * air
      p.leftArm.rz += 1.6 * air
      p.rightLeg.rx -= 0.4 * air
    },
    cues: [{ at: 0.58, kind: 'puff', from: 'feet' }]
  },
  /** Back from the launcher: drops in onto the platform. */
  dropIn: {
    id: 'dropIn',
    name: 'Drop in',
    duration: 1.0,
    pose(t, p) {
      face(p, 0.5 * (1 - ramp(t, 0.7, 1.0)))
      const fall = clamp01(t / 0.45)
      p.root.y += 30 * (1 - fall * fall)
      p.squash += 0.2 * env(t, 0.45, 0.5, 0.55, 0.85)
      const arms = 1 - ramp(t, 0.4, 0.8)
      p.rightArm.rz -= 1.3 * arms
      p.leftArm.rz += 1.3 * arms
    },
    cues: [
      { at: 0.46, kind: 'dust', from: 'feet' },
      { at: 0.46, kind: 'ring', from: 'feet' }
    ]
  },
  /** Places the block it carries, in front of it: the next piece of the build. */
  place: {
    id: 'place',
    name: 'Place a block',
    duration: 1.3,
    pose(t, p) {
      const reach = env(t, 0.05, 0.4, 0.75, 1.15)
      p.torso.rx += 0.35 * reach
      p.head.rx += 0.25 * reach
      p.rightArm.rx = lerp(p.rightArm.rx, -1.2, reach)
      p.leftArm.rx = lerp(p.leftArm.rx, -0.9, reach)
      p.root.y -= 1.2 * reach
    },
    cues: [{ at: 0.62, kind: 'ring', from: 'rightHand' }]
  },
  /** Waters the plant with a little can. */
  water: {
    id: 'water',
    name: 'Water the plant',
    duration: 3.0,
    pose(t, p) {
      const tip = env(t, 0.1, 0.5, 2.5, 2.9)
      p.rightArm.rx = lerp(p.rightArm.rx, -1.15 + 0.12 * Math.sin(t * 5) * tip, tip)
      p.rightArm.rz = lerp(p.rightArm.rz, 0.05, tip)
      p.torso.rx += 0.15 * tip
      p.head.rx += 0.3 * tip
    },
    cues: drops(0.6, 2.4, 0.25)
  },
  /** Plants a seed: kneels, digs a little, pats the soil. */
  plant: {
    id: 'plant',
    name: 'Plant a seed',
    duration: 2.4,
    pose(t, p) {
      const down = env(t, 0.1, 0.5, 1.9, 2.3)
      p.root.y -= 4 * down
      p.rightLeg.rx -= 1.2 * down
      p.leftLeg.rx += 0.5 * down
      p.torso.rx += 0.45 * down
      p.head.rx += 0.3 * down
      const pat = Math.max(0, Math.sin(t * 12)) * env(t, 0.6, 0.7, 1.7, 1.8)
      p.rightArm.rx = lerp(p.rightArm.rx, -0.9 - 0.25 * pat, down)
      p.leftArm.rx = lerp(p.leftArm.rx, -0.8, down)
    },
    cues: [{ at: 1.9, kind: 'text', text: 'grow!', from: 'head' }]
  },
  /** Pats the pet slime. */
  pat: {
    id: 'pat',
    name: 'Pat the pet',
    duration: 2.4,
    pose(t, p) {
      const bend = env(t, 0.1, 0.45, 1.9, 2.3)
      p.torso.rx += 0.55 * bend
      p.head.rx += 0.25 * bend
      const pat = Math.sin(t * 9) * env(t, 0.5, 0.6, 1.7, 1.8)
      p.rightArm.rx = lerp(p.rightArm.rx, -1.0 + 0.2 * pat, bend)
    },
    cues: [{ at: 1.0, kind: 'heart', from: 'head' }]
  },
  /** Morning jumping jacks. */
  jacks: {
    id: 'jacks',
    name: 'Jumping jacks',
    duration: 3.4,
    pose(t, p) {
      face(p, env(t, 0, 0.3, 3.0, 3.4))
      const on = env(t, 0.2, 0.35, 2.9, 3.1)
      const k = (1 - Math.cos((t - 0.3) * TAU * 1.4)) / 2
      p.rightArm.rz -= 2.7 * k * on
      p.leftArm.rz += 2.7 * k * on
      p.rightLeg.rz -= 0.35 * k * on
      p.leftLeg.rz += 0.35 * k * on
      p.root.y += 1.6 * Math.abs(Math.sin((t - 0.3) * TAU * 0.7)) * on
    },
    cues: [{ at: 0.6, kind: 'text', text: '1, 2…', from: 'head' }]
  },
  /** Looks through the telescope. */
  peer: {
    id: 'peer',
    name: 'Look through the telescope',
    duration: 4.6,
    pose(t, p) {
      const look = env(t, 0.1, 0.5, 4.0, 4.5)
      p.torso.rx += 0.18 * look
      p.head.rx -= 0.35 * look
      p.rightArm.rx = lerp(p.rightArm.rx, -1.5, look)
      p.leftArm.rx = lerp(p.leftArm.rx, -1.4, look)
      p.rightArm.ry = lerp(p.rightArm.ry, 0.35, look)
      p.leftArm.ry = lerp(p.leftArm.ry, -0.35, look)
    },
    cues: [
      { at: 1.6, kind: 'text', text: '✦', from: 'head' },
      { at: 3.0, kind: 'text', text: 'ooh', from: 'head' }
    ]
  },
  /** Digs down through the platform, and drops through the hole. */
  digDown: {
    id: 'digDown',
    name: 'Dig out',
    duration: 5.2,
    pose(t, p) {
      face(p, 0.4 * ramp(t, 0, 0.3))
      const dig = env(t, 0.1, 0.3, 3.2, 3.4)
      mineCycle(p, t / 0.45, dig)
      p.torso.rx += 0.35 * dig
      p.head.rx += 0.3 * dig
      // Into the hole: a little hop, then down.
      const jump = clamp01((t - 3.5) / 0.5)
      p.root.y += 12 * jump * (1 - jump)
      const sink = ramp(t, 3.85, 4.9)
      p.root.y -= 40 * sink * sink
      p.rightArm.rz -= 2.6 * ramp(t, 3.5, 3.9)
      p.leftArm.rz += 2.6 * ramp(t, 3.5, 3.9)
    },
    cues: [
      { at: 0.6, kind: 'bits', from: 'feet' },
      { at: 1.5, kind: 'bits', from: 'feet' },
      { at: 2.4, kind: 'bits', from: 'feet' },
      { at: 3.1, kind: 'burst', from: 'feet' },
      { at: 3.55, kind: 'text', text: 'bye!', from: 'head' }
    ]
  },
  /** Back from exploring by the hole: jumps up out of it. */
  climbOut: {
    id: 'climbOut',
    name: 'Climb out',
    duration: 1.8,
    pose(t, p) {
      face(p, 0.7 * (1 - ramp(t, 1.3, 1.8)))
      const air = clamp01(t / 0.9)
      p.root.y += -30 * (1 - air) * (1 - air) + 16 * air * (1 - air) * 2
      p.squash += 0.18 * env(t, 0.9, 0.95, 1.0, 1.3)
      p.rightArm.rz -= 2.4 * (1 - ramp(t, 0.9, 1.4))
      p.leftArm.rz += 2.4 * (1 - ramp(t, 0.9, 1.4))
    },
    cues: [
      { at: 0.3, kind: 'burst', from: 'feet' },
      { at: 0.92, kind: 'dust', from: 'feet' },
      { at: 1.1, kind: 'text', text: 'I’m back!', from: 'head' }
    ]
  }
} satisfies Record<string, Emote>

export type LifeMoveId = keyof typeof LIFE_MOVES

// ---------------------------------------------------------------- out in the launcher

/** Sitting on an edge (PLAY's top, the top bar's bottom), legs hanging over its face, kicking. */
export function dangle(p: Pose, t: number): void {
  p.root.y -= 11
  const kick = Math.sin(t * 2.6)
  p.rightLeg.rx = -0.18 + 0.28 * kick
  p.leftLeg.rx = -0.18 - 0.28 * kick
  p.rightArm.rx = 0.25
  p.leftArm.rx = 0.25
  p.rightArm.rz = -0.35
  p.leftArm.rz = 0.35
  p.head.rz += 0.06 * Math.sin(t * 0.8)
}

/** Hanging by the hands (arms straight up), legs swinging a little. */
export function hang(p: Pose, t: number): void {
  p.rightArm.rz = -2.95
  p.leftArm.rz = 2.95
  p.rightArm.rx = 0
  p.leftArm.rx = 0
  p.rightLeg.rx = 0.25 * Math.sin(t * 3.1)
  p.leftLeg.rx = -0.25 * Math.sin(t * 3.1)
  p.head.rx -= 0.15
}

/** Leaning on something at its right, legs crossed, whistling. */
export function lean(p: Pose, t: number): void {
  p.root.rz += 0.12
  p.rightArm.rz = -0.95
  p.rightArm.rx = -0.1
  p.leftArm.rx = -0.5
  p.leftArm.rz = 0.25
  p.leftLeg.rz -= 0.18
  p.leftLeg.rx -= 0.05
  p.head.rz -= 0.08
  p.head.ry += 0.2 * Math.sin(t * 0.6)
}

/** Flying on the jetpack: legs together, arms back, leaning into the flight. */
export function fly(p: Pose, lean: number): void {
  p.rightArm.rx = 0.5
  p.leftArm.rx = 0.5
  p.rightArm.rz = -0.25
  p.leftArm.rz = 0.25
  p.rightLeg.rx = 0.15
  p.leftLeg.rx = 0.25
  p.torso.rx += 0.1
  p.root.rz -= lean * 0.25
}

/** Walking along a floor out in the launcher. */
export function stroll(p: Pose, phase: number, amount: number): void {
  walkCycle(p, phase, amount)
}

/** Peeking in from a window edge: leaning in, one hand on the edge. */
export function peek(p: Pose, t: number, side: 1 | -1): void {
  p.root.rz -= side * 0.42
  p.head.rz += side * 0.25
  p.rightArm.rz = side > 0 ? -1.4 : -0.1
  p.leftArm.rz = side > 0 ? 0.1 : 1.4
  p.head.ry += 0.3 * Math.sin(t * 1.1)
}

export const ROAM_MOVES = {
  /** A good kick at whatever is in front. */
  kick: {
    id: 'kick',
    name: 'Kick',
    duration: 1.0,
    pose(t, p) {
      const wind = env(t, 0, 0.18, 0.2, 0.26)
      const kick = env(t, 0.24, 0.32, 0.45, 0.8)
      p.rightLeg.rx = lerp(p.rightLeg.rx, 0.6, wind) - 1.45 * kick
      p.torso.rx -= 0.2 * kick
      p.rightArm.rx += 0.6 * kick
      p.leftArm.rx -= 0.6 * kick
      p.root.y += 1.5 * kick
    },
    cues: [{ at: 0.33, kind: 'knock', from: 'feet' }]
  },
  /** Punches, three times. */
  punch: {
    id: 'punch',
    name: 'Punch',
    duration: 1.6,
    pose(t, p) {
      const up = env(t, 0, 0.15, 1.3, 1.55)
      let jab = 0
      for (const at of [0.35, 0.75, 1.15]) jab += bump(t, at - 0.1, at + 0.08)
      p.rightArm.rx = lerp(p.rightArm.rx, -1.3, up) - 0.3 * jab
      p.rightArm.z += 1.5 * jab
      p.leftArm.rx = lerp(p.leftArm.rx, -1.0, up)
      p.torso.ry += 0.15 * jab
    },
    cues: [
      { at: 0.35, kind: 'knock', from: 'rightHand' },
      { at: 0.75, kind: 'knock', from: 'rightHand' },
      { at: 1.15, kind: 'knock', from: 'rightHand' }
    ]
  },
  /** Jumps and stomps down hard. */
  stomp: {
    id: 'stomp',
    name: 'Stomp',
    duration: 1.1,
    pose(t, p) {
      const air = clamp01((t - 0.15) / 0.4)
      p.root.y += 26 * air * (1 - air)
      p.rightLeg.rx -= 0.9 * bump(t, 0.15, 0.5)
      p.squash += 0.25 * env(t, 0.55, 0.58, 0.62, 0.95)
      p.rightArm.rz -= 1.2 * bump(t, 0.1, 0.6)
      p.leftArm.rz += 1.2 * bump(t, 0.1, 0.6)
    },
    cues: [{ at: 0.56, kind: 'knock', from: 'feet' }]
  },
  /** Scribbles on the wall in front. */
  scribble: {
    id: 'scribble',
    name: 'Scribble',
    duration: 3.0,
    pose(t, p) {
      const up = env(t, 0.1, 0.4, 2.5, 2.9)
      p.rightArm.rx = lerp(p.rightArm.rx, -1.7 + 0.2 * Math.sin(t * 11), up)
      p.rightArm.rz = lerp(p.rightArm.rz, 0.2 * Math.cos(t * 11), up)
      p.head.rx -= 0.1 * up
    },
    cues: [{ at: 2.6, kind: 'text', text: 'art.', from: 'head' }]
  },
  /** Grabs and tugs at something, leaning back. */
  tug: {
    id: 'tug',
    name: 'Tug',
    duration: 2.4,
    pose(t, p) {
      const grab = env(t, 0.1, 0.3, 2.0, 2.3)
      const pull = Math.max(0, Math.sin(t * 7)) * env(t, 0.4, 0.5, 1.8, 2.0)
      p.rightArm.rx = lerp(p.rightArm.rx, -1.45, grab)
      p.leftArm.rx = lerp(p.leftArm.rx, -1.4, grab)
      p.root.rz += (0.18 + 0.12 * pull) * grab
      p.rightLeg.rx -= 0.3 * grab
      p.leftLeg.rx += 0.2 * grab
    },
    cues: [{ at: 0.6, kind: 'text', text: 'hnngh', from: 'head' }]
  },
  /** Laughs at its own mischief, hand over its mouth. */
  snicker: {
    id: 'snicker',
    name: 'Snicker',
    duration: 1.4,
    pose(t, p) {
      face(p, env(t, 0, 0.2, 1.1, 1.4))
      const on = env(t, 0.1, 0.3, 1.0, 1.3)
      p.rightArm.rx = lerp(p.rightArm.rx, -2.4, on)
      p.rightArm.ry = 0.5 * on
      p.root.y += 0.6 * Math.abs(wave(t, 4)) * on
    },
    cues: [{ at: 0.3, kind: 'text', text: 'hehe', from: 'head' }]
  }
} satisfies Record<string, Emote>

export { smooth, sitPose }
