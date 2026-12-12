import { BITS, ORES, type Ore } from './blocks'
import { BASE_YAW, EMOTES, lerp, ramp, smooth, stance, type Cue, type Emote } from './emotes'
import { angleDelta, damp, dampAngle, wrapAngle } from './math'
import { MINE_IMPACT, MINE_SWING, MOVES, STRIDE, aimAngles, mineCycle, sitPose, walkCycle } from './moves'
import {
  dozeOff,
  edgeSit,
  gaze,
  isOpening,
  OPENING_EMOTES,
  OPENINGS,
  pickOpening,
  stargaze,
  STILL_OPENINGS,
  type Opening
} from './openings'
import { createPose, PART_NAMES, type Pose } from './pose'
import type { HandItem, StageBlock, StageProp } from './stage'
import { life, type Return, type Trip } from '../life/life'
import { LIFE_MOVES } from '../life/moves'
import { slimeProp, WORK_SPOTS, worldProps } from '../life/props'
import { daypart, OPENING_WEIGHTS, pickTrip, TRIP_CHANCE } from '../life/routine'
import { changeWorld, HUT_PIECES, mayEscape, TELESCOPE_PIECES, world, type EscapeWay, type SessionStart, type Souvenir } from '../life/world'

/** What the launcher is doing, as far as the character cares. */
export type Mood = 'idle' | 'busy' | 'launching' | 'playing' | 'error'

export type Vec3 = readonly [number, number, number]

/** What the character can see and hear this frame. */
export interface DirectorInput {
  /** A point to look at: the pointer, out in front of the stage. Null when it's away or resting. */
  look: Vec3 | null
  /** The pointer is over the character. */
  hovering: boolean
  /** PLAY, as a point out in front of the stage, while it's hovered. */
  play: Vec3 | null
  /** Where the viewer is (the camera), to look straight at. */
  viewer: Vec3
  mood: Mood
  /** Seconds since the player last moved the mouse or pressed a key in the launcher. */
  idleFor: number
}

/** How far from the middle the character walks (skin pixels; the platform's edge is at 13). */
const WALK_RADIUS = 8.5
/** Skin pixels a second: a stroll. */
const WALK_SPEED = 7.5
/** Where the character mines, and which way it faces: the block ends up front left, in view. */
const MINE_SPOT = { x: 3, z: -1.5, yaw: -0.9 }
const BLOCK_SIZE = 9
const BLOCK_DISTANCE = 9.5
/** Hits before a block breaks. */
const HITS_PER_BLOCK = 6
/** Emotes that come toward the screen; the character walks to the front first. */
const FRONT_EMOTES = new Set(['knock', 'tpose', 'kiss'])
/** Seconds without input before the character sits down at the edge, and starts to doze. */
const SIT_AFTER = 75
const DOZE_AFTER = 20
/** Where the character sits down, legs stretched out in front: toward the back, so its feet stay on the platform. */
const SIT_Z = -3
/** Where he hops off the platform into the launcher, and lands again. */
export const DEPART_SPOT = { x: -6.5, z: 8.5 }
/** Where he digs his way out. */
export const DIG_SPOT = { x: 2, z: 3.5 }
const DIG_HOLE = 4.2

type Next = (now: number) => void

type Act =
  /** `hold`: an opening scene's standing around, which keeps its facing for a while. */
  | { kind: 'idle'; until: number; hold?: boolean }
  | { kind: 'walk'; x: number; z: number; then: Next | null }
  | { kind: 'move'; move: Emote; start: number; cue: number; then: Next | null }
  | { kind: 'mine'; start: number; swings: number; stopping: number | null }
  | { kind: 'sit'; start: number; standing: number | null; dozed: boolean }
  | { kind: 'away' }
  /** Out roaming the launcher: the overlay draws him meanwhile. */
  | { kind: 'out' }
  /** Off exploring, for a launch or two: not here at all. */
  | { kind: 'gone' }

const between = (min: number, max: number) => min + Math.random() * (max - min)

function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function copyPose(to: Pose, from: Pose): void {
  to.squash = from.squash
  for (const name of PART_NAMES) {
    const a = to[name]
    const b = from[name]
    a.rx = b.rx
    a.ry = b.ry
    a.rz = b.rz
    a.x = b.x
    a.y = b.y
    a.z = b.z
  }
}

/** p = from → p by k; angles turn the short way round. */
function blendPose(p: Pose, from: Pose, k: number): void {
  p.squash = lerp(from.squash, p.squash, k)
  for (const name of PART_NAMES) {
    const a = p[name]
    const b = from[name]
    a.rx = b.rx + angleDelta(b.rx, a.rx) * k
    a.ry = b.ry + angleDelta(b.ry, a.ry) * k
    a.rz = b.rz + angleDelta(b.rz, a.rz) * k
    a.x = lerp(b.x, a.x, k)
    a.y = lerp(b.y, a.y, k)
    a.z = lerp(b.z, a.z, k)
  }
}

const clamp = (x: number, min: number, max: number) => (x < min ? min : x > max ? max : x)

/**
 * The character's behaviour on the stage: it strolls around the platform, does emotes, floats
 * in zero gravity, follows the pointer with its eyes, reacts when it's clicked, points at PLAY
 * while PLAY is hovered, mines while mods download, blasts off when the game starts, facepalms
 * at errors, and sits down at the edge to doze when nobody's around.
 *
 * It keeps its own clock, which only moves while frames are drawn, so a hidden window pauses it.
 */
export class Director {
  readonly pose = createPose()
  /** The pose an interrupted act is blended away from. */
  private readonly from = createPose()
  private blendStart = -1
  private blendLength = 0.3
  private time = 0

  /** Where the character stands on the platform, and which way it faces. */
  x = 0
  z = 0
  yaw = BASE_YAW
  private restYaw = BASE_YAW
  private speed = 0
  private walkPhase = 0
  private walkAmount = 0
  private act: Act
  private mood: Mood = 'idle'
  private greeted = false
  private bag: Emote[] = []
  private lastEmote: Emote | null = null

  // Where the head looks, and how much of it follows the pointer.
  private headYaw = 0
  private headPitch = 0
  private attention = 0
  private glance: Vec3 | null = null
  private nextGlance = 0
  private point = 0
  private pointCueAt = -100
  private hoverSince: number | null = null
  private hoverReactedAt = -100
  private clicks: number[] = []
  private busyCueAt = -100
  private dozeCueAt = 0

  // The block being mined.
  block: StageBlock | null = null
  private ore = 0
  private hits = 0
  private blockGone: number | null = null

  /** Drawn or not (it flew off), faded, or a teal hologram (beaming in). */
  hidden = false
  alpha = 1
  tint = 0
  /** 0–1: the pickaxe in its hand, while mining. */
  tool = 0
  /** Where and when something last landed on the platform, for the ripple. */
  readonly impact = { x: 0, z: 0, at: -100 }
  private readonly queue: Cue[] = []
  /** The scene the stage opened with, and the still pose for reduced motion. */
  opening = ''
  /** What he holds (the pickaxe while mining), and what stands on the platform. */
  item: HandItem = 'pickaxe'
  private holding: HandItem | null = null
  private props: StageProp[] = []
  private readonly stageProps: StageProp[] = []
  /** A hole dug through the platform (radius 0: none). */
  readonly hole = { x: DIG_SPOT.x, z: DIG_SPOT.z, r: 0 }
  /** A souvenir he's still carrying, not on the platform yet. */
  private carrying: Souvenir | null = null
  private pet: { x: number; z: number; y: number; squash: number; yaw: number; from: [number, number]; to: [number, number]; hop: number; next: number } | null = null
  /** This launch: when he may go on a trip next, and when he'll run away (if he will). */
  private tripAt = 20
  private escapeAt: number | null = null
  private readonly unsubscribe: () => void
  private still: { x: number; z: number; yaw: number; pose: (p: Pose) => void } | null = null

  constructor() {
    this.act = { kind: 'idle', until: between(1.4, 2.6) }
    this.unsubscribe = life.on((event) => {
      if (event.kind === 'back') this.arrive(event.how)
    })
    this.refreshProps()
  }

  dispose(): void {
    this.unsubscribe()
  }

  /** What's on the platform, rebuilt when the world changes. */
  refreshProps(): void {
    this.props = worldProps(world(), Date.now(), this.carrying)
    const away = world().away
    if (away?.how === 'dig' && this.act.kind === 'gone') this.hole.r = DIG_HOLE
  }

  /** Everything standing on the platform this frame, the pet included. */
  platformProps(): readonly StageProp[] {
    this.stageProps.length = 0
    for (const prop of this.props) this.stageProps.push(prop)
    const pet = this.pet
    if (pet) this.stageProps.push(slimeProp(pet.x, pet.z, pet.y, pet.squash, pet.yaw))
    return this.stageProps
  }

  /** Off exploring (the stage shows his note instead). */
  get gone(): boolean {
    return this.act.kind === 'gone'
  }

  /** Out in the launcher right now. */
  get roaming(): boolean {
    return this.act.kind === 'out'
  }

  /**
   * Starts the stage: the character is found in the middle of something (see openings.ts),
   * somewhere on the platform, never the same scene as last time. What the launcher is doing
   * comes first: downloads open on mining, an error on a facepalm. `forced` picks a scene (dev
   * tools). Returns the scene, for the viewer to remember once the stage has really appeared.
   */
  open(mood: Mood, forced?: string, start?: SessionStart): string {
    const now = this.time
    const w = world()
    this.carrying = start?.returned ?? null
    this.hole.r = 0
    this.tripAt = now + between(18, 40)
    this.escapeAt = !forced && mayEscape(w) && Math.random() < 0.07 ? now + between(25, 80) : null
    this.setUpPet(Boolean(start && start.session >= 5 && w.pet === null && Math.random() < 0.3))
    this.refreshProps()
    this.mood = mood
    this.greeted = false
    this.block = null
    this.blockGone = null
    this.tool = 0
    this.hidden = false
    this.alpha = 1
    this.tint = 0
    this.speed = 0
    this.walkAmount = 0
    this.blendStart = -1
    this.attention = 0
    let scene: string
    if (!forced && w.away) {
      // Still off exploring: an empty platform, the hole or crack he left, his note.
      scene = 'gone'
      this.setAct({ kind: 'gone' }, now, false)
      this.hidden = true
      if (w.away.how === 'dig') this.hole.r = DIG_HOLE
    } else if (!forced && this.carrying) {
      scene = 'back'
      this.comeBack(start?.way ?? 'window', now)
    } else if (forced && isOpening(forced)) {
      scene = forced
      this.openScene(forced, now)
    } else if (mood === 'busy') {
      scene = 'mine'
      this.openMining(now)
    } else if (mood === 'error') {
      scene = 'facepalm'
      this.spot(5)
      this.yaw = BASE_YAW + between(-0.4, 0.4)
      this.playFrom(EMOTES.find((e) => e.id === 'facepalm') ?? MOVES.hey, now, 0.35, (t) => this.idle(t))
    } else if (mood === 'playing') {
      scene = 'sit'
      this.x = between(-5, 5)
      this.z = SIT_Z
      this.yaw = 0.15
      this.setAct({ kind: 'sit', start: now - 1, standing: null, dozed: false }, now, false)
    } else if (mood === 'launching') {
      scene = 'away'
      this.setAct({ kind: 'away' }, now, false)
      this.hidden = true
    } else {
      const pick = pickOpening(OPENINGS, OPENING_WEIGHTS[daypart()])
      scene = pick
      this.openScene(pick, now)
    }
    this.opening = scene
    this.restYaw = this.yaw
    // Posed right away, so not even the first frame shows it standing in the middle.
    this.compose(now, 0, { look: null, hovering: false, play: null, viewer: [0, 27, 84], mood, idleFor: 0 })
    return scene
  }

  /** A random spot within `radius` of the middle. */
  private spot(radius: number): void {
    const angle = Math.random() * Math.PI * 2
    const r = Math.sqrt(Math.random()) * radius
    this.x = Math.sin(angle) * r
    this.z = Math.cos(angle) * r
  }

  /** Plays a move from `offset` seconds in, as if it had been going on already. */
  private playFrom(move: Emote, now: number, offset: number, then: Next | null): void {
    const cues = move.cues ?? []
    let cue = 0
    while (cue < cues.length && cues[cue].at < offset) cue++
    this.setAct({ kind: 'move', move, start: now - offset, cue, then }, now, false)
  }

  private openScene(scene: Opening, now: number): void {
    const done: Next = (t) => this.idle(t)
    switch (scene) {
      case 'edge': {
        // On the left or right edge, facing out and a little toward the viewer, legs over the side.
        const side = Math.random() < 0.5 ? -1 : 1
        this.yaw = side * between(1.15, 1.35)
        this.x = Math.sin(this.yaw) * 10.5
        this.z = Math.cos(this.yaw) * 10.5
        this.playFrom(edgeSit(between(6, 10)), now, between(0, 2), done)
        return
      }
      case 'stargaze': {
        // Lying across the middle: the body is longer than the platform is wide, so centred.
        const side = Math.random() < 0.5 ? 1 : -1
        this.x = side * between(0.5, 1.5)
        this.z = between(-4, -1)
        this.yaw = between(-0.25, 0.25)
        this.playFrom(stargaze(between(6, 9), side), now, between(0, 2), done)
        return
      }
      case 'wander':
        // Somewhere on the platform, facing any which way, looking at something out there.
        this.spot(WALK_RADIUS)
        this.yaw = between(-Math.PI, Math.PI)
        this.glance = [this.x + Math.sin(this.yaw) * 40, 24 + between(-4, 18), this.z + Math.cos(this.yaw) * 40]
        this.nextGlance = now + between(2, 3.5)
        this.setAct({ kind: 'idle', until: now + between(3.5, 6), hold: true }, now, false)
        return
      case 'float':
        this.spot(5)
        this.yaw = BASE_YAW + between(-0.8, 0.8)
        this.playFrom(MOVES.float, now, between(2.0, 3.2), done)
        return
      case 'stretch':
        this.spot(6)
        this.yaw = BASE_YAW + between(-0.5, 0.5)
        this.playFrom(MOVES.stretch, now, between(0.6, 1.0), done)
        return
      case 'emote': {
        const id = OPENING_EMOTES[Math.floor(Math.random() * OPENING_EMOTES.length)]
        const emote = EMOTES.find((e) => e.id === id) ?? MOVES.stretch
        this.spot(5)
        this.yaw = BASE_YAW + between(-0.4, 0.4)
        this.lastEmote = emote
        this.playFrom(emote, now, emote.duration * between(0.25, 0.45), done)
        return
      }
      case 'doze':
        this.x = between(-4, 4)
        this.z = SIT_Z
        this.yaw = 0.15
        this.playFrom(dozeOff(between(4.5, 7)), now, between(0, 1.5), done)
        return
      case 'gaze':
        // Near the back right, back half to the viewer, looking out at the planet.
        this.x = between(2, 6)
        this.z = between(-6, -3)
        this.yaw = between(2.3, 2.8)
        this.playFrom(gaze(between(5, 8)), now, between(0, 1), done)
        return
    }
  }

  /** Opening while mods download: already at it, block half cracked, pickaxe in hand. */
  private openMining(now: number): void {
    this.x = MINE_SPOT.x
    this.z = MINE_SPOT.z
    this.yaw = MINE_SPOT.yaw
    const start = now - between(0.5, 2)
    const phase = (now - start - 0.35) / MINE_SWING
    this.setAct({ kind: 'mine', start, swings: Math.max(0, Math.floor(phase - MINE_IMPACT) + 1), stopping: null }, now, false)
    this.ore = Math.floor(Math.random() * ORES.length)
    this.placeBlock(now)
    // Already there, not popping in.
    this.queue.length = 0
    this.blockBorn = now - 1
    this.impact.at = -100
    this.hits = Math.floor(between(0, 4))
    if (this.block) {
      this.block.grow = 1
      this.block.crack = Math.min(4, Math.ceil((this.hits / HITS_PER_BLOCK) * 4))
    }
    this.tool = 1
  }

  /** The director's clock, in seconds. */
  get now(): number {
    return this.time
  }

  /** What it's doing, for the dev tools. */
  describe(): string {
    const a = this.act
    if (a.kind === 'move') return `move:${a.move.id}`
    if (a.kind === 'sit') return a.standing !== null ? 'sit:standing' : a.dozed ? 'sit:dozed' : 'sit'
    return a.kind
  }

  /** Advances by `dt` seconds and poses the character. Returns the cues that fire now. */
  update(dt: number, input: DirectorInput): Cue[] {
    this.time += Math.min(dt, 0.1)
    const now = this.time
    if (input.mood !== this.mood) this.onMood(input.mood, now)
    this.onHover(input.hovering, input.play !== null, now)
    this.step(now, Math.min(dt, 0.1), input)
    this.compose(now, Math.min(dt, 0.1), input)
    const out = this.queue.slice()
    this.queue.length = 0
    return out
  }

  /** The still scene for reduced motion has been picked. */
  get holdsStill(): boolean {
    return this.still !== null
  }

  /**
   * Holding still, for reduced motion: one of the opening scenes, frozen (sitting on the edge,
   * stargazing, standing somewhere, taking in the view, dozing), not the same as last time.
   */
  stand(): void {
    if (this.act.kind === 'gone') {
      this.hidden = true
      return
    }
    this.still ??= this.stillScene()
    const s = this.still
    stance(0, this.pose, s.yaw)
    s.pose(this.pose)
    this.pose.root.x += s.x
    this.pose.root.z += s.z
    this.hidden = false
    this.alpha = 1
    this.tint = 0
    this.tool = 0
    this.block = null
  }

  private stillScene(): { x: number; z: number; yaw: number; pose: (p: Pose) => void } {
    const id = pickOpening(STILL_OPENINGS)
    this.opening = id
    switch (id) {
      case 'edge': {
        const yaw = (Math.random() < 0.5 ? -1 : 1) * 1.25
        const scene = edgeSit(1000)
        return { x: Math.sin(yaw) * 10.5, z: Math.cos(yaw) * 10.5, yaw, pose: (p) => scene.pose(0.7, p) }
      }
      case 'stargaze': {
        const side = Math.random() < 0.5 ? 1 : -1
        const scene = stargaze(1000, side)
        return { x: side, z: -2.5, yaw: 0, pose: (p) => scene.pose(1, p) }
      }
      case 'gaze': {
        const scene = gaze(1000)
        return { x: 4, z: -4.5, yaw: 2.55, pose: (p) => scene.pose(2, p) }
      }
      case 'doze': {
        const scene = dozeOff(1000)
        return { x: between(-3, 3), z: SIT_Z, yaw: 0.15, pose: (p) => scene.pose(1, p) }
      }
      default: {
        const angle = Math.random() * Math.PI * 2
        return { x: Math.sin(angle) * 5, z: Math.cos(angle) * 5, yaw: between(-2.2, 2.2), pose: () => {} }
      }
    }
  }

  /** After the window was hidden a while: a blast-off that was under way is over. */
  skipAhead(): void {
    if (this.act.kind === 'move' && this.act.move.id === 'launch') this.goAway(this.time)
  }

  // ---------------------------------------------------------------- what to do

  /** The pointer clicked the character. */
  click(): void {
    const now = this.time
    const act = this.act
    if (act.kind === 'away' || act.kind === 'out' || act.kind === 'gone' || this.mood === 'launching' || (act.kind === 'move' && act.move.id === 'beamIn')) return
    if (act.kind === 'sit') {
      if (act.standing === null) this.wake(now)
      return
    }
    if (act.kind === 'mine') {
      if (now - this.busyCueAt > 2.5) {
        this.busyCueAt = now
        this.queue.push({ at: 0, kind: 'text', text: 'busy!', from: 'head' })
      }
      return
    }
    this.clicks = this.clicks.filter((at) => now - at < 1.6)
    this.clicks.push(now)
    const n = this.clicks.length
    const move = n >= 4 ? (EMOTES.find((e) => e.id === 'flip') ?? MOVES.spin) : n === 3 ? MOVES.hey : n === 2 ? MOVES.spin : MOVES.hop
    if (n >= 4) this.clicks = []
    this.play(move, now, (t) => this.idle(t))
  }

  /** Plays an emote or move by id, right away (dev tools). */
  playId(id: string): boolean {
    const move = EMOTES.find((e) => e.id === id) ?? (MOVES as Record<string, Emote>)[id]
    if (!move) return false
    if (id === 'beamIn') this.beamIn(this.time, (t) => this.idle(t))
    else if (id === 'launch') this.play(move, this.time, (t) => this.goAway(t))
    else this.play(move, this.time, (t) => this.idle(t))
    return true
  }

  /** Starts a behaviour by name (dev tools). */
  doAct(name: string): boolean {
    const now = this.time
    switch (name) {
      case 'walk':
        this.wander(now)
        return true
      case 'sit':
        this.goSit(now)
        return true
      case 'mine':
        this.startMining(now)
        return true
      case 'stop':
        this.finishMining(now)
        return true
      case 'back':
        if (this.act.kind === 'away') this.beamIn(now, (t) => this.idle(t))
        return true
      case 'build':
        changeWorld((w) => void (w.builtIn = w.sessions - 1))
        this.build(now)
        return true
      case 'water':
        this.waterPlant(now)
        return true
      case 'plant':
        this.plantSeed(now)
        return true
      case 'pat':
        this.patPet(now)
        return true
      case 'jacks':
        this.play(LIFE_MOVES.jacks, now, (t) => this.idle(t))
        return true
      case 'telescope':
        this.useTelescope(now)
        return true
      case 'escape:window':
      case 'escape:dig':
        this.escape(name === 'escape:dig' ? 'dig' : 'window', now)
        return true
      default:
        if (name.startsWith('trip:')) return this.goOnTrip(name.slice(5) as Trip, now)
        return this.playId(name)
    }
  }

  private onMood(mood: Mood, now: number): void {
    const was = this.mood
    this.mood = mood
    // Out in the launcher, the overlay brings him back for it; off exploring, it happens without him.
    if (this.act.kind === 'out' || this.act.kind === 'gone') return
    if (mood === 'launching') {
      if (this.act.kind !== 'away' && !this.playing('launch')) {
        this.stopMining(now)
        this.play(MOVES.launch, now, (t) => this.goAway(t))
      }
      return
    }
    // A blast-off under way finishes first; the character comes back afterwards.
    if (this.playing('launch')) return
    if (this.act.kind === 'away') {
      this.beamIn(now, (t) => this.react(this.mood, 'launching', t))
      return
    }
    this.react(mood, was, now)
  }

  private react(mood: Mood, was: Mood, now: number): void {
    switch (mood) {
      case 'busy':
        this.startMining(now)
        return
      case 'error':
        this.stopMining(now)
        this.play(EMOTES.find((e) => e.id === 'facepalm') ?? MOVES.hey, now, (t) => this.idle(t))
        return
      case 'playing':
        this.stopMining(now)
        this.goSit(now)
        return
      case 'idle':
        if (was === 'busy') this.finishMining(now)
        else if (this.act.kind === 'sit') this.standUp(now)
        else if (was === 'launching' || was === 'playing') this.play(EMOTES.find((e) => e.id === 'wave') ?? MOVES.hop, now, (t) => this.idle(t))
        else if (this.act.kind !== 'move') this.idle(now)
        return
      case 'launching':
        return
    }
  }

  private onHover(hovering: boolean, playHovered: boolean, now: number): void {
    if (!hovering) {
      this.hoverSince = null
      return
    }
    this.hoverSince ??= now
    const free = this.act.kind === 'idle' || this.act.kind === 'walk'
    if (free && !playHovered && this.mood === 'idle' && now - this.hoverSince > 0.5 && now - this.hoverReactedAt > 14) {
      this.hoverReactedAt = now
      this.play(EMOTES.find((e) => e.id === 'wave') ?? MOVES.hop, now, (t) => this.idle(t))
    }
  }

  private playing(id: string): boolean {
    return this.act.kind === 'move' && this.act.move.id === id
  }

  private setAct(act: Act, now: number, blend: boolean): void {
    if (blend) {
      copyPose(this.from, this.pose)
      this.blendStart = now
      this.blendLength = 0.3
    }
    this.act = act
  }

  private idle(now: number, seconds = between(2.5, 6)): void {
    this.setAct({ kind: 'idle', until: now + seconds }, now, false)
    this.restYaw = BASE_YAW + between(-0.35, 0.35)
  }

  private play(move: Emote, now: number, then: Next | null): void {
    // Moves that start from standing still, so walking or another move blends into them.
    const blend = this.act.kind !== 'idle'
    this.setAct({ kind: 'move', move, start: now, cue: 0, then }, now, blend)
  }

  private walkTo(x: number, z: number, now: number, then: Next | null, limit = WALK_RADIUS): void {
    const r = Math.hypot(x, z)
    if (r > limit) {
      x *= limit / r
      z *= limit / r
    }
    const interrupt = this.act.kind === 'move' || this.act.kind === 'sit' || this.act.kind === 'mine'
    this.setAct({ kind: 'walk', x, z, then }, now, interrupt)
  }

  /** Somewhere else on the platform, a few steps away. */
  private wander(now: number): void {
    for (let tries = 0; tries < 8; tries++) {
      const angle = Math.random() * Math.PI * 2
      const r = Math.sqrt(Math.random()) * WALK_RADIUS
      const x = Math.sin(angle) * r
      const z = Math.cos(angle) * r
      if (Math.hypot(x - this.x, z - this.z) > 4) {
        this.walkTo(x, z, now, (t) => this.idle(t))
        return
      }
    }
    this.idle(now)
  }

  /** Every emote once, in a random order, before any repeats. */
  private nextEmote(): Emote {
    if (this.bag.length === 0) {
      this.bag = shuffled(EMOTES)
      const last = this.bag.length - 1
      if (this.bag[last] === this.lastEmote) [this.bag[0], this.bag[last]] = [this.bag[last], this.bag[0]]
    }
    const emote = this.bag.pop() as Emote
    this.lastEmote = emote
    return emote
  }

  private emote(now: number): void {
    const emote = this.nextEmote()
    if (FRONT_EMOTES.has(emote.id) && this.z < 4) {
      this.walkTo(between(-3, 3), 6, now, (t) => this.play(emote, t, (u) => this.idle(u)))
      return
    }
    this.play(emote, now, (t) => this.idle(t))
  }

  /** Picks what to do after standing around. */
  private next(now: number, input: DirectorInput): void {
    if (this.mood === 'busy') {
      this.startMining(now)
      return
    }
    if (this.mood === 'error') {
      this.idle(now, between(4, 7))
      return
    }
    if (this.mood === 'playing' || input.idleFor > SIT_AFTER) {
      this.goSit(now)
      return
    }
    if (!this.greeted) {
      this.greeted = true
      this.play(EMOTES.find((e) => e.id === 'wave') ?? MOVES.hop, now, (t) => this.idle(t))
      return
    }
    if (this.lifeActivity(now)) return
    const r = Math.random()
    if (r < 0.46) this.wander(now)
    else if (r < 0.82) this.emote(now)
    else if (r < 0.93) this.play(MOVES.float, now, (t) => this.idle(t))
    else this.idle(now, between(3, 5))
  }

  // ---------------------------------------------------------------- his own life

  /** Something of his own to do: build, water, plant, the pet, a trip, running away. */
  private lifeActivity(now: number): boolean {
    const w = world()
    const part = daypart()
    if (this.escapeAt !== null && now >= this.escapeAt && mayEscape(w)) {
      this.escapeAt = null
      this.escape(life.stageMounted && Math.random() < 0.6 ? 'window' : 'dig', now)
      return true
    }
    if (w.sessions >= 2 && w.builtIn !== w.sessions && (w.hut < HUT_PIECES || w.telescope < TELESCOPE_PIECES)) {
      this.build(now)
      return true
    }
    if (w.sapling === null && w.sessions >= 3) {
      this.plantSeed(now)
      return true
    }
    const today = new Date().toDateString()
    if (part === 'morning' && w.sapling !== null && (w.watered === null || new Date(w.watered).toDateString() !== today)) {
      this.waterPlant(now)
      return true
    }
    if (now >= this.tripAt && Math.random() < TRIP_CHANCE[part]) {
      this.tripAt = now + between(40, 90)
      if (this.goOnTrip(pickTrip(part, w), now)) return true
    }
    const r = Math.random()
    if (part === 'night' && w.telescope >= TELESCOPE_PIECES && r < 0.3) {
      this.useTelescope(now)
      return true
    }
    if (part === 'morning' && r < 0.2) {
      this.play(LIFE_MOVES.jacks, now, (t) => this.idle(t))
      return true
    }
    if (this.pet && r > 0.82) {
      this.patPet(now)
      return true
    }
    return false
  }

  /** Walks to `spot`, turns to `yaw`, holds `item`, then plays `move`; `at` runs partway. */
  private chore(spot: { x: number; z: number; yaw: number }, item: HandItem | null, move: Emote, now: number, at?: { t: number; run: () => void }): void {
    this.walkTo(
      spot.x,
      spot.z,
      now,
      (t) => {
        this.yaw = spot.yaw
        this.holding = item
        if (item) this.item = item
        // A placed block lands with a ring.
        const timed: Emote =
          at && move === LIFE_MOVES.place ? { ...move, cues: [...(move.cues ?? []), { at: at.t, kind: 'ring', from: 'rightHand' }], pose: move.pose } : move
        this.play(timed, t, (u) => {
          this.holding = null
          this.idle(u)
        })
        if (at) this.later.push({ at: t + at.t, run: at.run })
      },
      WALK_RADIUS + 2
    )
  }

  /** Things to do at a set time (a block placed partway through a move). */
  private readonly later: { at: number; run: () => void }[] = []

  private build(now: number): void {
    const w = world()
    const hut = w.hut < HUT_PIECES
    this.chore(hut ? WORK_SPOTS.hut : WORK_SPOTS.telescope, 'block', LIFE_MOVES.place, now, {
      t: 0.62,
      run: () =>
        changeWorld((next) => {
          if (next.builtIn === next.sessions) return
          if (next.hut < HUT_PIECES) next.hut++
          else if (next.telescope < TELESCOPE_PIECES) next.telescope++
          next.builtIn = next.sessions
        })
    })
  }

  private plantSeed(now: number): void {
    this.chore(WORK_SPOTS.pot, null, LIFE_MOVES.plant, now, { t: 1.2, run: () => changeWorld((w) => void (w.sapling ??= Date.now())) })
  }

  private waterPlant(now: number): void {
    this.chore(WORK_SPOTS.pot, 'can', LIFE_MOVES.water, now, { t: 2.4, run: () => changeWorld((w) => void (w.watered = Date.now())) })
  }

  private useTelescope(now: number): void {
    this.chore(WORK_SPOTS.telescope, null, LIFE_MOVES.peer, now)
  }

  private patPet(now: number): void {
    const pet = this.pet
    if (!pet) return
    const yaw = Math.atan2(pet.x - this.x, pet.z - this.z)
    const x = pet.x - Math.sin(yaw) * 6
    const z = pet.z - Math.cos(yaw) * 6
    this.chore({ x, z, yaw }, null, LIFE_MOVES.pat, now, { t: 1.0, run: () => this.petHop(3) })
  }

  /** Off into the launcher: walks to the front edge, hops off, and the overlay takes him. */
  private goOnTrip(trip: Trip, now: number): boolean {
    if (!life.stageMounted || !life.home) return false
    this.walkTo(DEPART_SPOT.x, DEPART_SPOT.z, now, (t) => {
      this.yaw = -0.5
      this.play(LIFE_MOVES.hopOff, t, (u) => {
        this.setAct({ kind: 'out' }, u, false)
        this.hidden = true
        // Nobody out there to take him (no overlay): he's simply back.
        if (!life.depart(trip)) this.arrive('walk')
      })
    }, WALK_RADIUS + 2)
    return true
  }

  /** Back from the launcher (or blasted off from it, or broke out of it). */
  arrive(how: Return): void {
    const now = this.time
    if (this.act.kind !== 'out') return
    if (how === 'escaped') {
      this.leave('window')
      return
    }
    if (how === 'launch') {
      this.setAct({ kind: 'away' }, now, false)
      this.hidden = true
      if (this.mood !== 'launching') this.beamIn(now, (t) => this.react(this.mood, 'launching', t))
      return
    }
    this.hidden = false
    this.x = DEPART_SPOT.x
    this.z = DEPART_SPOT.z
    this.yaw = 0.3
    this.blendStart = -1
    this.setAct({ kind: 'move', move: LIFE_MOVES.dropIn, start: now, cue: 0, then: (t) => (this.mood === 'idle' ? this.idle(t) : this.react(this.mood, 'idle', t)) }, now, false)
  }

  /** Runs away: out through the window's edge (the overlay), or digging through the platform. */
  private escape(way: EscapeWay, now: number): void {
    if (way === 'window' && this.goOnTrip('escape', now)) return
    this.walkTo(DIG_SPOT.x, DIG_SPOT.z - 0.01, now, (t) => {
      this.yaw = 0.2
      this.holding = 'pickaxe'
      this.item = 'pickaxe'
      this.play(LIFE_MOVES.digDown, t, () => {
        this.holding = null
        this.leave('dig')
      })
    })
  }

  /** Gone exploring: remembered, so he's still gone next launch. */
  private leave(how: EscapeWay): void {
    this.setAct({ kind: 'gone' }, this.time, false)
    this.hidden = true
    changeWorld((w) => void (w.away = { at: Date.now(), session: w.sessions, how }))
    if (how === 'dig') this.hole.r = DIG_HOLE
  }

  /** Back from exploring, with a souvenir: out of the hole, or dropping in from the sky. */
  private comeBack(way: EscapeWay, now: number): void {
    const souvenir = this.carrying
    const place: Next = (t) => {
      if (!souvenir) return this.idle(t)
      this.chore({ x: -6.8, z: 4.6, yaw: -1.9 }, souvenir as HandItem, LIFE_MOVES.place, t, {
        t: 0.62,
        run: () => {
          this.carrying = null
          this.refreshProps()
        }
      })
    }
    this.holding = souvenir as HandItem | null
    if (souvenir) this.item = souvenir as HandItem
    this.hidden = false
    if (way === 'dig') {
      this.x = DIG_SPOT.x
      this.z = DIG_SPOT.z
      this.yaw = 0.2
      this.hole.r = DIG_HOLE
      this.setAct({ kind: 'move', move: LIFE_MOVES.climbOut, start: now, cue: 0, then: place }, now, false)
    } else {
      this.x = 0
      this.z = 2
      this.yaw = 0
      this.setAct({ kind: 'move', move: LIFE_MOVES.dropIn, start: now, cue: 0, then: place }, now, false)
    }
  }

  // ---------------------------------------------------------------- the pet

  private setUpPet(joinsNow: boolean): void {
    if (joinsNow) changeWorld((w) => void (w.pet ??= Date.now()))
    if (world().pet === null) {
      this.pet = null
      return
    }
    // A new pet hops in from the edge; one that's been here a while is already about.
    const x = joinsNow ? 14 : between(-5, 5)
    const z = joinsNow ? 4 : between(2, 6)
    this.pet = { x, z, y: 0, squash: 0, yaw: 0, from: [x, z], to: [x, z], hop: -1, next: this.time + (joinsNow ? 1.5 : between(1, 3)) }
    if (joinsNow) this.later.push({ at: this.time + 2.6, run: () => this.queue.push({ at: 0, kind: 'text', text: 'a friend!', from: 'head' }) })
  }

  /** The pet hops toward the character (or around, while he's away). */
  private stepPet(now: number, dt: number): void {
    const pet = this.pet
    if (!pet) return
    pet.squash = damp(pet.squash, 0, 12, dt)
    if (pet.hop >= 0) {
      const k = Math.min(1, (now - pet.hop) / 0.45)
      pet.x = pet.from[0] + (pet.to[0] - pet.from[0]) * k
      pet.z = pet.from[1] + (pet.to[1] - pet.from[1]) * k
      pet.y = 3.2 * 4 * k * (1 - k)
      if (k >= 1) {
        pet.hop = -1
        pet.y = 0
        pet.squash = 0.35
      }
      return
    }
    if (now < pet.next) return
    const here = !this.hidden && this.act.kind !== 'gone'
    let tx: number
    let tz: number
    if (here) {
      const side = pet.x < this.x ? -1 : 1
      tx = this.x + side * 6.5
      tz = this.z + between(-2, 2.5)
    } else {
      tx = between(-4, 4)
      tz = between(3, 7)
    }
    const r = Math.hypot(tx, tz)
    if (r > 10.5) {
      tx *= 10.5 / r
      tz *= 10.5 / r
    }
    // One hop at a time, a few skin pixels each.
    const dx = tx - pet.x
    const dz = tz - pet.z
    const d = Math.hypot(dx, dz)
    if (d < 1) {
      pet.next = now + between(1.5, 4)
      return
    }
    const step = Math.min(d, 3.4)
    pet.from = [pet.x, pet.z]
    pet.to = [pet.x + (dx / d) * step, pet.z + (dz / d) * step]
    pet.yaw = Math.atan2(dx, dz)
    pet.hop = now
    pet.next = now + (here ? between(0.6, 1.4) : between(2.5, 5))
  }

  /** The pet jumps for joy. */
  private petHop(times: number): void {
    const pet = this.pet
    if (!pet) return
    for (let i = 0; i < times; i++) {
      this.later.push({
        at: this.time + i * 0.5,
        run: () => {
          if (!this.pet) return
          this.pet.from = [this.pet.x, this.pet.z]
          this.pet.to = [this.pet.x, this.pet.z]
          this.pet.hop = this.time
        }
      })
    }
  }

  private goAway(now: number): void {
    this.setAct({ kind: 'away' }, now, false)
    this.hidden = true
    this.block = null
    // Started and finished (or failed) while it was flying: come straight back.
    if (this.mood !== 'launching') this.beamIn(now, (t) => this.react(this.mood, 'launching', t))
  }

  private beamIn(now: number, then: Next): void {
    this.hidden = false
    this.x = between(-2, 2)
    this.z = between(0, 2)
    this.yaw = 0
    this.speed = 0
    this.walkAmount = 0
    this.blendStart = -1
    this.setAct({ kind: 'move', move: MOVES.beamIn, start: now, cue: 0, then }, now, false)
  }

  private goSit(now: number): void {
    if (this.act.kind === 'sit' && this.act.standing === null) return
    const x = clamp(this.x, -5, 5)
    this.walkTo(x, SIT_Z, now, (t) => {
      if (this.mood === 'launching') return
      this.setAct({ kind: 'sit', start: t, standing: null, dozed: false }, t, false)
      this.dozeCueAt = t
    })
  }

  private standUp(now: number): void {
    if (this.act.kind === 'sit' && this.act.standing === null) this.act.standing = now
  }

  private wake(now: number): void {
    this.play(MOVES.wake, now, (t) => {
      this.z = Math.min(this.z, WALK_RADIUS)
      this.idle(t)
    })
    this.blendStart = -1
  }

  // ---------------------------------------------------------------- mining

  private startMining(now: number): void {
    if (this.act.kind === 'mine' && this.act.stopping === null) return
    const begin = (t: number) => {
      if (this.mood !== 'busy') {
        this.idle(t)
        return
      }
      this.yaw = MINE_SPOT.yaw
      this.setAct({ kind: 'mine', start: t, swings: 0, stopping: null }, t, true)
      this.hits = 0
      this.placeBlock(t)
    }
    if (Math.hypot(this.x - MINE_SPOT.x, this.z - MINE_SPOT.z) < 0.5) begin(now)
    else this.walkTo(MINE_SPOT.x, MINE_SPOT.z, now, begin)
  }

  private placeBlock(now: number): void {
    const x = this.x + Math.sin(MINE_SPOT.yaw) * BLOCK_DISTANCE
    const z = this.z + Math.cos(MINE_SPOT.yaw) * BLOCK_DISTANCE
    this.block = { x, z, size: BLOCK_SIZE, tile: ORES[this.ore % ORES.length], crack: 0, grow: 0, shake: 0 }
    this.blockGone = null
    this.blockBorn = now
    this.queue.push({ at: 0, kind: 'ring', from: 'block' })
    this.impact.x = x
    this.impact.z = z
    this.impact.at = now
  }

  private blockBorn = 0

  /** Done downloading: one last hit breaks the block, then a little celebration. */
  private finishMining(now: number): void {
    const mining = this.act.kind === 'mine'
    // Still on its way to the mining spot: never mind.
    if (this.act.kind === 'walk') this.idle(now)
    this.breakBlock(now)
    if (mining) this.play(MOVES.celebrate, now, (t) => this.idle(t))
  }

  /** Stops mining without celebrating (the game is starting, or something went wrong). */
  private stopMining(now: number): void {
    if (this.block) this.breakBlock(now)
  }

  private breakBlock(now: number): void {
    if (!this.block || this.blockGone !== null) return
    this.queue.push({ at: 0, kind: 'burst', from: 'block' })
    this.blockGone = now
    this.ore++
  }

  /** The colours of the block being mined, for its flying bits. */
  bitColors(): readonly string[] {
    const tile = this.block?.tile ?? 'stone'
    return BITS[(ORES as readonly string[]).includes(tile) ? (tile as Ore) : 'stone']
  }

  // ---------------------------------------------------------------- each frame

  private step(now: number, dt: number, input: DirectorInput): void {
    const act = this.act
    switch (act.kind) {
      case 'idle': {
        if (act.hold) {
          // Its opening scene: keeps facing the way it was until it moves on.
          if (now >= act.until && !input.play) this.next(now, input)
          break
        }
        if (input.play && this.mood !== 'error') {
          // Turn toward PLAY, still half facing the viewer.
          const toward = Math.atan2(input.play[0] - this.x, input.play[2] - this.z)
          this.restYaw = toward * 0.55
        } else if (input.look && this.mood !== 'error') {
          // Follow the pointer with the body too when the head can't turn that far.
          const toward = Math.atan2(input.look[0] - this.x, input.look[2] - this.z)
          const off = angleDelta(this.yaw, toward)
          if (Math.abs(off) > 0.9) this.restYaw = toward - Math.sign(off) * 0.6
        }
        this.yaw = dampAngle(this.yaw, this.restYaw, 2.6, dt)
        if (now >= act.until && !input.play) this.next(now, input)
        break
      }
      case 'walk': {
        if (input.play) {
          this.idle(now)
          break
        }
        const dx = act.x - this.x
        const dz = act.z - this.z
        const dist = Math.hypot(dx, dz)
        if (dist < 0.12) {
          this.speed = 0
          const then = act.then
          this.idle(now)
          then?.(now)
          break
        }
        const heading = Math.atan2(dx, dz)
        this.yaw = dampAngle(this.yaw, heading, 7, dt)
        const aligned = Math.cos(angleDelta(this.yaw, heading))
        const goal = aligned > 0.55 ? (dist < 2.4 ? 1.4 + (WALK_SPEED - 1.4) * (dist / 2.4) : WALK_SPEED) : 0
        this.speed = damp(this.speed, goal, 6, dt)
        const stepLength = Math.min(dist, this.speed * dt)
        this.x += (dx / dist) * stepLength
        this.z += (dz / dist) * stepLength
        this.walkPhase += stepLength / STRIDE
        break
      }
      case 'move': {
        const t = now - act.start
        const cues = act.move.cues ?? []
        while (act.cue < cues.length && cues[act.cue].at <= t) this.fire(cues[act.cue++], now)
        if (t >= act.move.duration) {
          const then = act.then
          this.idle(now)
          then?.(now)
        }
        break
      }
      case 'mine': {
        this.yaw = dampAngle(this.yaw, MINE_SPOT.yaw, 6, dt)
        const phase = (now - act.start - 0.35) / MINE_SWING
        if (phase > 0) {
          const swings = Math.floor(phase - MINE_IMPACT) + 1
          if (swings > act.swings) {
            act.swings = swings
            this.hit(now)
          }
        }
        break
      }
      case 'sit': {
        const seated = now - act.start
        this.yaw = dampAngle(this.yaw, 0.15, 5, dt)
        if (act.standing !== null && now - act.standing > 0.8) {
          this.idle(now)
          break
        }
        const dozing = this.dozing(seated, input)
        if (dozing) act.dozed = true
        else if (act.dozed && act.standing === null && input.idleFor < 0.5) {
          // Somebody's back.
          this.wake(now)
          break
        }
        if (act.standing === null && this.mood === 'idle' && !act.dozed && seated > 12 && input.idleFor < SIT_AFTER) {
          this.standUp(now)
        }
        if (dozing && now - this.dozeCueAt > 1.3) {
          this.dozeCueAt = now
          this.queue.push({ at: 0, kind: 'text', text: Math.random() < 0.5 ? 'z' : 'Z', from: 'head' })
        }
        break
      }
      case 'away':
      case 'out':
      case 'gone':
        break
    }
    // Things set to happen at a time.
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (this.later[i].at <= now) this.later.splice(i, 1)[0].run()
    }
    this.stepPet(now, dt)
    // The hole: dug open while digging out, closing up when he climbs back.
    if (act.kind === 'move' && act.move.id === 'digDown') this.hole.r = DIG_HOLE * ramp(now - act.start, 0.4, 3.3)
    else if (act.kind === 'move' && act.move.id === 'climbOut') this.hole.r = DIG_HOLE * (1 - ramp(now - act.start, 0.9, 1.8))
    // Emotes turn toward the viewer from the facing they find, so keep it the short way round.
    this.yaw = wrapAngle(this.yaw)
    this.restYaw = wrapAngle(this.restYaw)
    this.stepBlock(now, dt)
  }

  private dozing(seated: number, input: DirectorInput): boolean {
    return seated > 6 && input.idleFor > DOZE_AFTER
  }

  private hit(now: number): void {
    const block = this.block
    if (!block || this.blockGone !== null) {
      if (this.blockGone !== null && now - this.blockGone > 0.45) this.placeBlock(now)
      return
    }
    this.hits++
    block.shake = 1
    block.crack = Math.min(4, Math.ceil((this.hits / HITS_PER_BLOCK) * 4))
    this.queue.push({ at: 0, kind: 'bits', from: 'block' })
    if (this.hits >= HITS_PER_BLOCK) {
      this.hits = 0
      this.breakBlock(now)
    }
  }

  private stepBlock(now: number, dt: number): void {
    const block = this.block
    if (!block) return
    // Whatever stopped the mining, the block doesn't stay behind.
    if (this.act.kind !== 'mine') this.breakBlock(now)
    block.shake = damp(block.shake, 0, 9, dt)
    if (this.blockGone !== null) {
      block.grow = damp(block.grow, 0, 18, dt)
      if (block.grow < 0.02) {
        if (this.act.kind === 'mine' && this.act.stopping === null && this.mood === 'busy' && now - this.blockGone > 0.45) this.placeBlock(now)
        else if (this.act.kind !== 'mine' || this.mood !== 'busy') this.block = null
      }
      return
    }
    // Pops in with a little overshoot.
    const t = clamp((now - this.blockBorn) / 0.4, 0, 1)
    const x = t - 1
    block.grow = 1 + 2.4 * x * x * x + 1.4 * x * x
  }

  private fire(cue: Cue, now: number): void {
    this.queue.push(cue)
    if (cue.from === 'feet' && (cue.kind === 'dust' || cue.kind === 'ring')) {
      this.impact.x = this.x
      this.impact.z = this.z
      this.impact.at = now
    }
  }

  private compose(now: number, dt: number, input: DirectorInput): void {
    const p = this.pose
    const act = this.act
    stance(now, p, this.yaw)
    this.walkAmount = damp(this.walkAmount, act.kind === 'walk' ? this.speed / WALK_SPEED : 0, 10, dt)
    walkCycle(p, this.walkPhase, this.walkAmount)

    let attention = 0
    this.alpha = 1
    this.tint = 0
    if (act.kind === 'mine') this.item = 'pickaxe'
    this.tool = damp(this.tool, act.kind === 'mine' || this.holding ? 1 : 0, act.kind === 'mine' ? 6 : 10, dt)
    switch (act.kind) {
      case 'idle':
        attention = 1
        if (this.mood === 'error') this.sad(p, now)
        break
      case 'walk':
        attention = 0.45
        break
      case 'move': {
        const t = Math.min(now - act.start, act.move.duration)
        act.move.pose(t, p)
        if (act.move.id === 'beamIn') {
          this.alpha = ramp(t, 0, 0.35)
          this.tint = 1 - ramp(t, 0.55, 1.2)
        }
        // Sitting on the edge, it still looks around at the pointer.
        attention = act.move.id === 'walk' ? 0.45 : act.move.id === 'edge' ? 0.7 * (1 - ramp(t, act.move.duration - 1, act.move.duration - 0.6)) : 0
        break
      }
      case 'mine': {
        const amount = ramp(now - act.start, 0, 0.35)
        mineCycle(p, Math.max(0, (now - act.start - 0.35) / MINE_SWING), amount)
        attention = 0.1
        break
      }
      case 'sit': {
        const seated = now - act.start
        const k = act.standing === null ? smooth(seated / 0.8) : 1 - smooth((now - act.standing) / 0.7)
        sitPose(p, k)
        p.squash += 0.08 * Math.max(0, 1 - Math.abs(seated - 0.8) / 0.12) * (act.standing === null ? 1 : 0)
        const dozing = this.dozing(seated, input)
        // Feet tapping now and then while awake.
        const tap = act.standing === null && !dozing ? Math.max(0, Math.sin(now * 0.7)) : 0
        p.rightLeg.ry += 0.12 * Math.sin(now * 5.5) * tap * k
        p.leftLeg.ry -= 0.12 * Math.sin(now * 5.5 + 1) * tap * k
        if (dozing) {
          const droop = smooth((seated - 6) / 2)
          p.head.rx += (0.55 + 0.06 * Math.sin(now * 1.6)) * droop
          p.torso.rx += 0.08 * droop
        }
        attention = dozing ? 0 : 0.8
        break
      }
      case 'away':
      case 'out':
      case 'gone':
        this.hidden = true
        break
    }
    if (this.holding) {
      this.item = this.holding
      this.tool = damp(this.tool, 1, 8, dt)
    }

    p.root.x += this.x
    p.root.z += this.z

    // Blending away from an interrupted act.
    if (this.blendStart >= 0) {
      const k = smooth((now - this.blendStart) / this.blendLength)
      if (k >= 1) this.blendStart = -1
      else blendPose(p, this.from, k)
    }

    this.lookAround(p, now, dt, input, attention)
    this.pointAtPlay(p, now, dt, input)
  }

  /** Head down, arms still, now and then a slow shake of the head. */
  private sad(p: Pose, now: number): void {
    p.head.rx += 0.38
    p.torso.rx += 0.07
    p.rightArm.rz *= 0.3
    p.leftArm.rz *= 0.3
    p.rightArm.rx *= 0.3
    p.leftArm.rx *= 0.3
    const cycle = now % 6
    p.head.ry += 0.32 * Math.sin(cycle * 7) * (cycle < 1.4 ? Math.sin((cycle / 1.4) * Math.PI) : 0)
  }

  /** The head follows the pointer (or PLAY, or the viewer when hovered), else glances around. */
  private lookAround(p: Pose, now: number, dt: number, input: DirectorInput, attention: number): void {
    if (now >= this.nextGlance) {
      this.nextGlance = now + between(2.5, 5.5)
      this.glance =
        Math.random() < 0.35
          ? null
          : [this.x + between(-40, 40), 22 + between(-6, 14), this.z + between(25, 45)]
    }
    const target = input.hovering ? input.viewer : (input.play ?? input.look ?? this.glance)
    let goalYaw = 0
    let goalPitch = 0
    let weight = 0
    if (target) {
      const hy = 28 + p.root.y
      const dx = target[0] - this.x
      const dy = target[1] - hy
      const dz = target[2] - this.z
      const body = p.root.ry + p.torso.ry
      goalYaw = clamp(angleDelta(body, Math.atan2(dx, dz)), -1.2, 1.2)
      goalPitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.6, 0.55)
      weight = target === this.glance ? attention * 0.7 : attention
    }
    this.headYaw = damp(this.headYaw, goalYaw, 8, dt)
    this.headPitch = damp(this.headPitch, goalPitch, 8, dt)
    this.attention = damp(this.attention, weight, 5, dt)
    p.head.ry = lerp(p.head.ry, this.headYaw, this.attention)
    p.head.rx = lerp(p.head.rx, this.headPitch, this.attention)
  }

  /** While PLAY is hovered and nothing else is going on, the right arm points at it. */
  private pointAtPlay(p: Pose, now: number, dt: number, input: DirectorInput): void {
    const can = input.play !== null && this.act.kind === 'idle' && this.mood !== 'error'
    this.point = damp(this.point, can ? 1 : 0, 7, dt)
    if (this.point < 0.002 || !input.play) return
    if (can && this.point > 0.7 && now - this.pointCueAt > 9) {
      this.pointCueAt = now
      this.queue.push({ at: 0, kind: 'text', text: 'play!', from: 'head' })
    }
    const yaw = p.root.ry + p.torso.ry
    const cos = Math.cos(yaw)
    const sin = Math.sin(yaw)
    // The right shoulder in the scene, then the way to PLAY in the torso's own directions.
    const sx = p.root.x - 5 * cos
    const sy = p.root.y + 22
    const sz = p.root.z + 5 * sin
    const dx = input.play[0] - sx
    const dy = input.play[1] - sy
    const dz = input.play[2] - sz
    const { rx, ry } = aimAngles(dx * cos - dz * sin, dy, dx * sin + dz * cos)
    const w = this.point
    p.rightArm.rx = lerp(p.rightArm.rx, rx, w)
    p.rightArm.ry = lerp(p.rightArm.ry, ry, w)
    p.rightArm.rz = lerp(p.rightArm.rz, 0, w)
  }
}
