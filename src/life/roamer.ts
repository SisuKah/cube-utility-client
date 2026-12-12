import { spawnCue, type CueContext } from '../character/cues'
import type { Mood } from '../character/director'
import { EMOTES, stance, type Cue, type Emote } from '../character/emotes'
import { transformPoint } from '../character/math'
import { anchorPoint } from '../character/model'
import { MOVES, STRIDE } from '../character/moves'
import { createPose, type Pose } from '../character/pose'
import { CharacterRenderer, type CharacterLook } from '../character/renderer'
import type { StageState } from '../character/stage'
import { crackSvg, doodleSvg } from './decor'
import { life, type Return, type Trip } from './life'
import { ROAM_MOVES, dangle, fly, hang, lean, peek, stroll } from './moves'
import { changeWorld, DOODLES, type Doodle } from './world'

/** CSS pixels per skin pixel out in the launcher: he's small out here. */
export const ROAM_SCALE = 3
const WALK_SPEED = 52
const FLY_SPEED = 560
/** How far above his feet his hands are when he hangs by them (skin pixels). */
const HANG_REACH = 34

type Point = { x: number; y: number }

/** One part of a trip. */
interface Step {
  kind: 'appear' | 'walk' | 'fly' | 'do' | 'vanish' | 'leave' | 'up'
  /** Where his feet go (window CSS pixels), worked out as the step starts (and for `do`, every frame). */
  at?: () => Point | null
  /** 0 faces the viewer, π/2 right, -π/2 left. */
  facing?: number
  seconds?: number
  move?: Emote
  pose?: (p: Pose, t: number) => void
  /** Hanging from his hands: swings around them. */
  swing?: boolean
  start?: () => void
  end?: () => void
  /** Things that happen partway through, seconds into the step. */
  events?: { at: number; run: () => void }[]
}

const target = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-cuc-target="${name}"]`)
const rect = (name: string): DOMRect | null => target(name)?.getBoundingClientRect() ?? null
const between = (min: number, max: number) => min + Math.random() * (max - min)

/** A letter of the headline to steal: one of its own letters, not the first. */
function letterIn(el: HTMLElement): Range | null {
  const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && /\p{L}/u.test(n.textContent ?? ''))
  if (!node || !node.textContent) return null
  const letters = [...node.textContent].map((c, i) => [c, i] as const).filter(([c]) => /\p{L}/u.test(c))
  if (letters.length < 3) return null
  const [, index] = letters[1 + Math.floor(Math.random() * (letters.length - 2))]
  const range = document.createRange()
  range.setStart(node, index)
  range.setEnd(node, index + 1)
  return range
}

/**
 * The character out in the launcher: a full-window canvas over everything (never in the way of
 * a click) that draws him small, walking along the bottom, flying between things on his
 * jetpack, sitting on PLAY, hanging from the tabs, kicking the headline. Trips start and end at
 * the stage on Home; on other screens he only peeks in from the window's edge now and then.
 * The canvas is hidden, and no frames run, whenever he isn't out.
 */
export class Roamer {
  private renderer: CharacterRenderer
  private readonly pose = createPose()
  private readonly look: CharacterLook = { hidden: false, alpha: 1, tint: 0, tool: 0, noShadow: true }
  private readonly stage: StageState = {
    time: 0,
    strength: 0,
    ripple: { x: 0, z: 0, age: -1 },
    block: null,
    orbiters: false,
    props: [],
    hole: { x: 0, z: 0, r: 0 }
  }
  private readonly viewProjection = new Float32Array(16)
  private readonly placement = new Float32Array(16)
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private steps: Step[] = []
  private step: Step | null = null
  private stepStart = 0
  private stepFrom: Point = { x: 0, y: 0 }
  private stepTo: Point | null = null
  private events = 0
  private cue = 0
  private clock = 0
  private pos: Point = { x: 0, y: 0 }
  private facing = 0
  private swingAngle = 0
  private walkPhase = 0
  private sparkAt = 0
  private climb = 0
  private shown = false
  private trip: Trip | null = null
  private peeking = false
  private nextPeek = performance.now() / 1000 + between(40, 80)
  private mood: Mood = 'idle'
  private frame = 0
  private last = 0
  private skin: ImageData | null = null
  private width = 1
  private height = 1
  private stolen: { range: Range; ghost: HTMLElement; held: boolean } | null = null
  private liveCrack: HTMLElement | null = null
  private onEnd: (() => void) | null = null
  /** Blasting off out of the launcher: nothing else interrupts that. */
  private blastingOff = false
  private disposed = false
  private readonly unsubscribe: () => void
  private readonly idleTimer: number

  static create(canvas: HTMLCanvasElement, effects: HTMLElement): Roamer | null {
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      depth: true,
      stencil: false,
      powerPreference: 'low-power'
    })
    if (!gl) return null
    try {
      return new Roamer(canvas, gl, effects)
    } catch (error) {
      console.warn('The character can’t roam the launcher:', error)
      return null
    }
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGLRenderingContext,
    private readonly effects: HTMLElement
  ) {
    this.renderer = new CharacterRenderer(gl)
    this.resize()
    this.canvas.style.visibility = 'hidden'
    window.addEventListener('resize', this.resize)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.unsubscribe = life.on((event) => {
      if (event.kind === 'depart') this.startTrip(event.trip)
    })
    life.takers++
    // Peeks on other screens are checked now and then, without a running loop.
    this.idleTimer = window.setInterval(() => this.maybePeek(), 4000)
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    clearInterval(this.idleTimer)
    window.removeEventListener('resize', this.resize)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.unsubscribe()
    life.takers--
    this.restoreLetter()
    this.liveCrack?.remove()
    this.renderer.dispose()
    if (this.trip) life.back('zip')
  }

  /** What the launcher is doing: if it needs him while he's out, he blasts off or zips home. */
  setMood(mood: Mood): void {
    const was = this.mood
    this.mood = mood
    if (mood === was || mood === 'idle') return
    if (this.peeking) {
      this.steps = [{ kind: 'vanish' }]
      this.next()
      return
    }
    if (!this.trip || this.trip === 'escape' || this.blastingOff) return
    this.restoreLetter()
    if (mood === 'launching') {
      this.blastingOff = true
      this.steps = [{ kind: 'up', facing: 0 }, { kind: 'vanish' }]
      this.onEnd = () => this.finish('launch')
    } else {
      this.steps = [{ kind: 'vanish' }]
      this.onEnd = () => this.finish('zip')
    }
    this.next()
  }

  /** Runs a trip from the stage. */
  startTrip(trip: Trip): void {
    if (this.disposed || this.reducedMotion.matches) {
      life.back('walk')
      return
    }
    const steps = this.plan(trip)
    if (!steps) {
      life.back('walk')
      return
    }
    this.peeking = false
    this.trip = trip
    this.steps = steps
    this.onEnd = () => this.finish(trip === 'escape' ? 'escaped' : 'walk')
    this.next()
    this.run()
  }

  /** On a screen without the stage: he peeks in from the window's edge. */
  peekNow(): void {
    if (this.trip || this.peeking || this.reducedMotion.matches || this.disposed) return
    const side: 1 | -1 = Math.random() < 0.5 ? -1 : 1
    const y = this.height * between(0.45, 0.72)
    const at = () => ({ x: side < 0 ? 0 : this.width, y })
    this.peeking = true
    this.steps = [
      { kind: 'appear', at },
      {
        kind: 'do',
        seconds: 3.2,
        facing: side < 0 ? 0.7 : -0.7,
        at,
        pose: (p, t) => peek(p, t, side),
        events: [{ at: 0.7, run: () => this.say(Math.random() < 0.5 ? 'psst' : 'hi') }]
      },
      { kind: 'vanish' }
    ]
    this.onEnd = () => {
      this.peeking = false
    }
    this.next()
    this.run()
  }

  private maybePeek(): void {
    const now = performance.now() / 1000
    if (life.stageMounted || this.trip || this.peeking || document.hidden || this.mood !== 'idle' || now < this.nextPeek) return
    this.nextPeek = now + between(45, 95)
    this.peekNow()
  }

  private finish(how: Return): void {
    this.trip = null
    this.blastingOff = false
    this.restoreLetter()
    life.back(how)
  }

  // ---------------------------------------------------------------- trips

  private home(): Point | null {
    return life.home ? { x: life.home.x, y: life.home.y } : null
  }

  /** The steps of a trip, from the platform and back. Null when what it needs isn't on screen. */
  private plan(trip: Trip): Step[] | null {
    const home = () => this.home()
    const start = home()
    if (!start) return null
    const out: Step[] = [{ kind: 'appear', at: home, facing: 0 }]
    const back: Step[] = [{ kind: 'fly', at: home }, { kind: 'vanish' }]
    const bottom = () => this.height - 4
    switch (trip) {
      case 'walkBottom': {
        const side = Math.random() < 0.5 ? -1 : 1
        const near = () => ({ x: (home()?.x ?? start.x) + side * 30, y: bottom() })
        const far = () => ({ x: side < 0 ? 70 : this.width - 70, y: bottom() })
        return [
          ...out,
          { kind: 'fly', at: near },
          { kind: 'walk', at: far },
          { kind: 'do', seconds: 2.6, facing: 0, at: far, pose: (p, t) => void (p.head.ry += 0.7 * Math.sin(t * 1.6)) },
          { kind: 'walk', at: near },
          ...back
        ]
      }
      case 'sitOnPlay': {
        const at = () => {
          const r = rect('play')
          return r && { x: r.right - 26, y: r.top + 1 }
        }
        if (!at()) return null
        return [...out, { kind: 'fly', at }, { kind: 'do', seconds: between(6, 9), facing: 0, at, pose: dangle }, ...back]
      }
      case 'kickHeadline': {
        const at = () => {
          const r = rect('headline')
          return r && { x: r.left - 16, y: r.bottom - r.height * 0.2 }
        }
        if (!at()) return null
        return [
          ...out,
          { kind: 'fly', at },
          { kind: 'do', move: ROAM_MOVES.kick, facing: Math.PI / 2, at, events: [{ at: 0.33, run: () => this.kickHeadline() }] },
          { kind: 'do', move: ROAM_MOVES.snicker, facing: 0, at },
          ...back
        ]
      }
      case 'crackPlay': {
        // Stomps on one end of PLAY: that's where the crack goes.
        const flip = Math.random() < 0.5
        const at = () => {
          const r = rect('play')
          return r && { x: flip ? r.right - 16 : r.left + 16, y: r.top + 1 }
        }
        if (!at()) return null
        return [
          ...out,
          { kind: 'fly', at },
          { kind: 'do', move: ROAM_MOVES.stomp, facing: 0, at, events: [{ at: 0.56, run: () => this.crackPlay(flip) }] },
          { kind: 'do', move: EMOTES.find((e) => e.id === 'facepalm') ?? ROAM_MOVES.snicker, facing: 0, at },
          ...back
        ]
      }
      case 'tugPlay': {
        const at = () => {
          const r = rect('play')
          return r && { x: r.left - 22, y: r.bottom }
        }
        if (!at()) return null
        const nudges = [0.55, 1.0, 1.45, 1.85].map((t) => ({ at: t, run: () => this.nudge('play', -4, 0) }))
        return [
          ...out,
          { kind: 'fly', at },
          { kind: 'do', move: ROAM_MOVES.tug, facing: Math.PI / 2, at, events: nudges },
          { kind: 'do', move: ROAM_MOVES.snicker, facing: 0, at },
          ...back
        ]
      }
      case 'swingTabs': {
        const at = () => {
          const r = rect('tabs')
          return r && { x: r.left + r.width / 2, y: r.bottom + HANG_REACH * ROAM_SCALE }
        }
        if (!at()) return null
        return [
          ...out,
          { kind: 'fly', at },
          {
            kind: 'do',
            seconds: 5.5,
            facing: 0,
            at,
            swing: true,
            pose: hang,
            start: () => this.wiggle('tabs'),
            events: [{ at: 1.2, run: () => this.say('wheee') }]
          },
          ...back
        ]
      }
      case 'dangleTopBar': {
        const at = () => {
          const top = rect('topbar')
          if (!top) return null
          const brand = rect('brand')
          const tabs = rect('tabs')
          const x = brand && tabs && tabs.left - brand.right > 90 ? (brand.right + tabs.left) / 2 : top.left + top.width * 0.3
          return { x, y: top.bottom }
        }
        if (!at()) return null
        return [...out, { kind: 'fly', at }, { kind: 'do', seconds: between(6, 9), facing: 0, at, pose: dangle }, ...back]
      }
      case 'leanStatus': {
        const at = () => {
          const r = rect('status')
          return r && { x: r.right + 18, y: r.bottom + 2 }
        }
        if (!at()) return null
        return [
          ...out,
          { kind: 'fly', at },
          {
            kind: 'do',
            seconds: 6,
            facing: 0.15,
            at,
            pose: lean,
            events: [1, 3, 5].map((t) => ({ at: t, run: () => this.say(t === 3 ? '♫' : '♪') }))
          },
          ...back
        ]
      }
      case 'doodle': {
        const kind = DOODLES[Math.floor(Math.random() * DOODLES.length)]
        const at = () => ({ x: 64, y: this.height - 46 })
        return [
          ...out,
          { kind: 'fly', at },
          { kind: 'do', move: ROAM_MOVES.scribble, facing: 0.3, at, start: () => this.drawDoodle(kind), end: () => this.keepDoodle(kind) },
          ...back
        ]
      }
      case 'stealLetter': {
        const headline = target('headline')
        const range = headline && 'highlights' in CSS ? letterIn(headline) : null
        if (!headline || !range) return null
        const baseline = () => {
          const r = rect('headline')
          return r ? r.bottom - r.height * 0.2 : 0
        }
        const by = () => ({ x: range.getBoundingClientRect().right + 14, y: baseline() })
        const away = () => ({ x: range.getBoundingClientRect().right + 130, y: baseline() })
        const reach = (p: Pose, t: number) => {
          const up = Math.sin(Math.min(1, t / 0.8) * Math.PI)
          p.rightArm.rx = -2.2 * up
          p.rightArm.rz = 0.4 * up
        }
        return [
          ...out,
          { kind: 'fly', at: by },
          { kind: 'do', seconds: 0.8, facing: -0.4, at: by, pose: reach, events: [{ at: 0.45, run: () => this.grabLetter(range) }] },
          { kind: 'walk', at: away },
          { kind: 'do', move: ROAM_MOVES.snicker, facing: 0, at: away },
          { kind: 'walk', at: by },
          { kind: 'do', seconds: 0.8, facing: -0.4, at: by, pose: reach, events: [{ at: 0.45, run: () => this.putLetterBack() }] },
          ...back
        ]
      }
      case 'escape': {
        const at = () => ({ x: this.width - 20, y: this.height * 0.62 })
        return [
          ...out,
          { kind: 'fly', at },
          {
            kind: 'do',
            move: ROAM_MOVES.punch,
            facing: Math.PI / 2,
            at,
            events: [0.35, 0.75, 1.15].map((t, i) => ({ at: t, run: () => this.crackEdge(i + 1) }))
          },
          { kind: 'leave' },
          { kind: 'vanish' }
        ]
      }
    }
  }

  // ---------------------------------------------------------------- what he does to the launcher

  private kickHeadline(): void {
    const el = target('headline')
    if (!el) return
    el.animate(
      [
        { translate: '0 0', rotate: '0deg' },
        { translate: '6px -10px', rotate: '1.6deg', offset: 0.25 },
        { translate: '-3px 2px', rotate: '-1deg', offset: 0.55 },
        { translate: '1px 0', rotate: '0.4deg', offset: 0.8 },
        { translate: '0 0', rotate: '0deg' }
      ],
      { duration: 900, easing: 'ease-out', composite: 'add' }
    )
    // Now and then it stays a little crooked, for good.
    if (Math.random() < 0.18) changeWorld((w) => void (w.marks.crooked ??= (Math.random() < 0.5 ? -1 : 1) * between(0.8, 1.8)))
  }

  private crackPlay(flip: boolean): void {
    changeWorld((w) => void (w.marks.crack ??= { at: flip ? 1 : 0, flip }))
    this.nudge('play', 0, 3)
    this.say('oops')
  }

  /** Jolts an element a few pixels and back (all for show). */
  private nudge(name: string, dx: number, dy: number): void {
    target(name)?.animate([{ translate: '0 0' }, { translate: `${dx}px ${dy}px` }, { translate: '0 0' }], {
      duration: 260,
      easing: 'ease-out',
      composite: 'add'
    })
  }

  private wiggle(name: string): void {
    target(name)?.animate([{ rotate: '0deg' }, { rotate: '1.2deg' }, { rotate: '-0.9deg' }, { rotate: '0.5deg' }, { rotate: '0deg' }], {
      duration: 1400,
      easing: 'ease-out',
      composite: 'add'
    })
  }

  /** Where a doodle he draws goes: beside him, as pixels from the window's left and bottom. */
  private doodleSpot(): { x: number; y: number } {
    return { x: Math.round(this.pos.x + 26), y: Math.round(this.height - this.pos.y + 24) }
  }

  private drawDoodle(kind: Doodle): void {
    const spot = this.doodleSpot()
    const holder = document.createElement('div')
    holder.className = 'pointer-events-none absolute'
    holder.style.left = `${spot.x}px`
    holder.style.bottom = `${spot.y}px`
    holder.innerHTML = doodleSvg(kind)
    this.effects.appendChild(holder)
    for (const path of holder.querySelectorAll<SVGPathElement>('path')) {
      const length = path.getTotalLength()
      path.style.strokeDasharray = `${length}`
      path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration: 2400, easing: 'ease-in-out', fill: 'forwards' })
    }
    window.setTimeout(() => holder.remove(), 3600)
  }

  private keepDoodle(kind: Doodle): void {
    const spot = this.doodleSpot()
    changeWorld((w) => void (w.marks.doodle = { kind, x: spot.x, y: spot.y }))
  }

  private grabLetter(range: Range): void {
    const headline = target('headline')
    if (!headline || !CSS.highlights) return
    const r = range.getBoundingClientRect()
    const ghost = document.createElement('span')
    const style = getComputedStyle(headline)
    ghost.textContent = range.toString()
    ghost.className = 'pointer-events-none absolute left-0 top-0 select-none whitespace-pre'
    ghost.style.font = style.font
    ghost.style.letterSpacing = style.letterSpacing
    ghost.style.color = style.color
    ghost.style.lineHeight = `${r.height}px`
    ghost.style.transform = `translate(${r.left}px, ${r.top}px)`
    this.effects.appendChild(ghost)
    CSS.highlights.set('cuc-stolen', new Highlight(range))
    this.stolen = { range, ghost, held: true }
  }

  private putLetterBack(): void {
    const stolen = this.stolen
    if (!stolen) return
    stolen.held = false
    const r = stolen.range.getBoundingClientRect()
    const anim = stolen.ghost.animate([{ transform: stolen.ghost.style.transform }, { transform: `translate(${r.left}px, ${r.top}px)` }], {
      duration: 220,
      easing: 'ease-in',
      fill: 'forwards'
    })
    anim.onfinish = () => this.restoreLetter()
  }

  /** Puts a stolen letter back right away. */
  private restoreLetter(): void {
    if (!this.stolen) return
    CSS.highlights?.delete('cuc-stolen')
    this.stolen.ghost.remove()
    this.stolen = null
  }

  /** The window's edge cracking under his punches; the third breaks it. */
  private crackEdge(stage: number): void {
    if (!this.liveCrack) {
      this.liveCrack = document.createElement('div')
      this.liveCrack.className = 'pointer-events-none absolute right-0'
      this.effects.appendChild(this.liveCrack)
    }
    this.liveCrack.style.top = `${this.pos.y - 150}px`
    this.liveCrack.innerHTML = crackSvg(stage)
    const shake = (document.querySelector('main') as HTMLElement | null) ?? this.effects
    shake.animate([{ translate: '0 0' }, { translate: '-4px 1px' }, { translate: '3px -1px' }, { translate: '0 0' }], { duration: 180 })
    if (stage === 3) {
      for (let i = 0; i < 3; i++) {
        spawnCue(this.effects, shake, { at: 0, kind: 'burst', from: 'feet' }, this.width - 6, this.pos.y - 70 + i * 22, {
          colors: ['#d9fbff', '#9fe3db', '#ffffff'],
          scale: 0.8
        })
      }
    }
  }

  private say(text: string): void {
    this.fire({ at: 0, kind: 'text', text, from: 'head' })
  }

  // ---------------------------------------------------------------- the loop

  private run(): void {
    cancelAnimationFrame(this.frame)
    if (this.disposed || document.hidden) return
    this.last = performance.now()
    this.canvas.style.visibility = 'visible'
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly onVisibility = () => {
    if (document.hidden) cancelAnimationFrame(this.frame)
    else if (this.step) this.run()
  }

  private readonly resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.width = window.innerWidth
    this.height = window.innerHeight
    this.canvas.width = Math.round(this.width * dpr)
    this.canvas.height = Math.round(this.height * dpr)
  }

  private next(): void {
    this.step?.end?.()
    const step = this.steps.shift() ?? null
    this.step = step
    this.stepStart = this.clock
    this.events = 0
    this.cue = 0
    this.stepFrom = { ...this.pos }
    if (!step) {
      this.shown = false
      this.swingAngle = 0
      const end = this.onEnd
      this.onEnd = null
      end?.()
      return
    }
    this.stepTo = step.at ? step.at() : null
    if (step.at && !this.stepTo) {
      // What it was going to (PLAY, the headline) went away: straight home.
      this.restoreLetter()
      this.steps = [{ kind: 'vanish' }]
      this.next()
      return
    }
    step.start?.()
    if (step.kind === 'appear') {
      if (this.stepTo) this.pos = { ...this.stepTo }
      this.facing = step.facing ?? 0
      this.shown = true
      this.fire({ at: 0, kind: 'puff', from: 'feet' })
    } else if (step.kind === 'vanish' && this.shown) {
      this.fire({ at: 0, kind: 'puff', from: 'feet' })
    } else if (step.kind === 'do' && step.facing !== undefined) {
      this.facing = step.facing
    }
  }

  private readonly tick = (ms: number) => {
    this.frame = requestAnimationFrame(this.tick)
    const dt = Math.min(0.1, Math.max(0, (ms - this.last) / 1000))
    this.last = ms
    this.clock += dt
    // The stage went away mid-trip (another screen): he's simply home again.
    if (this.trip && this.trip !== 'escape' && !life.stageMounted && this.steps.length > 0) {
      this.steps = [{ kind: 'vanish' }]
      this.onEnd = () => this.finish('zip')
      this.next()
    }
    if (life.skin && life.skin.pixels !== this.skin) {
      this.skin = life.skin.pixels
      this.renderer.setSkin(this.skin)
    }
    this.advance(dt)
    if (!this.step) {
      cancelAnimationFrame(this.frame)
      this.clear()
      return
    }
    this.draw()
  }

  private advance(dt: number): void {
    const step = this.step
    if (!step) return
    const t = this.clock - this.stepStart
    const p = this.pose
    stance(this.clock, p, this.facing)
    switch (step.kind) {
      case 'appear':
        if (t > 0.25) this.next()
        break
      case 'vanish':
        if (t > 0.12) this.next()
        break
      case 'walk': {
        const to = this.stepTo ?? this.pos
        const dx = to.x - this.pos.x
        if (Math.abs(dx) < 1.5) {
          this.pos.x = to.x
          this.next()
          break
        }
        this.facing = dx > 0 ? Math.PI / 2 : -Math.PI / 2
        const move = Math.sign(dx) * Math.min(Math.abs(dx), WALK_SPEED * dt)
        this.pos.x += move
        this.pos.y = to.y
        this.walkPhase += Math.abs(move) / (STRIDE * ROAM_SCALE)
        stance(this.clock, p, this.facing)
        stroll(p, this.walkPhase, 1)
        break
      }
      case 'fly': {
        const to = this.stepTo ?? this.pos
        const from = this.stepFrom
        const dist = Math.hypot(to.x - from.x, to.y - from.y)
        const length = Math.min(1.8, Math.max(0.45, dist / FLY_SPEED + 0.3))
        const k = Math.min(1, t / length)
        const e = k * k * (3 - 2 * k)
        const lift = Math.min(90, dist * 0.3) * Math.sin(Math.PI * k)
        this.pos = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - lift }
        const dx = to.x - from.x
        this.facing = Math.abs(dx) > 30 ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2) : 0
        stance(this.clock, p, this.facing)
        fly(p, Math.abs(dx) > 30 ? Math.sin(Math.PI * k) : 0)
        if (this.clock >= this.sparkAt && k < 0.95) {
          this.sparkAt = this.clock + 0.045
          this.fire({ at: 0, kind: 'spark', from: 'feet' })
        }
        if (k >= 1) this.next()
        break
      }
      case 'up': {
        // Blasting off: a crouch, then up and out of the top of the window on the jetpack.
        this.facing = 0
        MOVES.launch.pose(Math.min(t, 0.42), p)
        if (t > 0.34) {
          this.climb += 2600 * dt
          this.pos.y -= this.climb * dt
          if (this.clock >= this.sparkAt) {
            this.sparkAt = this.clock + 0.03
            this.fire({ at: 0, kind: 'spark', from: 'feet' })
          }
        } else this.climb = 0
        if (this.pos.y < -140) this.next()
        break
      }
      case 'leave': {
        // Out through the broken edge.
        this.facing = Math.PI / 2
        stance(this.clock, p, this.facing)
        fly(p, 1)
        this.pos.x += 700 * dt
        this.pos.y -= 120 * dt
        if (this.pos.x > this.width + 80) {
          this.liveCrack?.remove()
          this.liveCrack = null
          this.next()
        }
        break
      }
      case 'do': {
        if (step.at) {
          const at = step.at()
          if (at) this.pos = at
        }
        const length = step.seconds ?? step.move?.duration ?? 1
        if (step.move) step.move.pose(Math.min(t, step.move.duration), p)
        if (step.pose) step.pose(p, t)
        this.swingAngle = step.swing ? 0.36 * Math.sin(t * 2.3) * (1 - Math.min(1, t / length) * 0.5) : 0
        const events = step.events ?? []
        while (this.events < events.length && events[this.events].at <= t) events[this.events++].run()
        const cues = step.move?.cues ?? []
        while (this.cue < cues.length && cues[this.cue].at <= t) this.fire(cues[this.cue++])
        if (t >= length) this.next()
        break
      }
    }
  }

  /** The matrix from his skin-pixel model to window pixels, y up from the window's bottom. */
  private place(): void {
    const m = this.placement
    m.fill(0)
    const s = ROAM_SCALE
    const c = Math.cos(this.swingAngle)
    const sn = Math.sin(this.swingAngle)
    // Swinging turns him around his hands, HANG_REACH above his feet.
    const reach = this.swingAngle !== 0 ? HANG_REACH * s : 0
    m[0] = c * s
    m[1] = sn * s
    m[4] = -sn * s
    m[5] = c * s
    m[10] = s
    m[12] = this.pos.x + sn * reach
    m[13] = this.height - this.pos.y + reach - c * reach
    m[15] = 1
  }

  private draw(): void {
    this.place()
    // Orthographic over the window (y up), times where he stands.
    const sx = 2 / this.width
    const sy = 2 / this.height
    const m = this.placement
    const vp = this.viewProjection
    for (let c = 0; c < 4; c++) {
      const x = m[c * 4]
      const y = m[c * 4 + 1]
      const z = m[c * 4 + 2]
      const w = m[c * 4 + 3]
      vp[c * 4] = sx * x - w
      vp[c * 4 + 1] = sy * y - w
      vp[c * 4 + 2] = -z / 400
      vp[c * 4 + 3] = w
    }
    const step = this.step
    this.look.hidden = !this.shown || step?.kind === 'vanish'
    this.look.alpha = step?.kind === 'appear' ? Math.min(1, (this.clock - this.stepStart) / 0.25) : 1
    this.renderer.render(this.pose, life.skin?.slim ?? false, vp, this.canvas.width, this.canvas.height, this.stage, this.look)
    // A stolen letter rides along in his hand.
    if (this.stolen?.held) {
      const [x, y] = this.toWindow('rightHand')
      this.stolen.ghost.style.transform = `translate(${x - 10}px, ${y - 46}px)`
    }
  }

  private clear(): void {
    const gl = this.gl
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    this.canvas.style.visibility = 'hidden'
  }

  /** A point on one of his parts, in window pixels. */
  private toWindow(anchor: 'head' | 'rightHand' | 'leftHand'): [number, number] {
    const a = anchorPoint(anchor, life.skin?.slim ?? false)
    const [mx, my, mz] = transformPoint(this.renderer.matrices[a.part], a.at[0], a.at[1], a.at[2])
    const [wx, wy] = transformPoint(this.placement, mx, my, mz)
    return [wx, this.height - wy]
  }

  private fire(cue: Cue): void {
    if (cue.from === 'block') return
    const [x, y] = cue.from === 'feet' ? [this.pos.x, this.pos.y] : this.toWindow(cue.from)
    const context: CueContext = { scale: 0.45, floor: { w: 22, h: 7 } }
    const shake = (document.querySelector('main') as HTMLElement | null) ?? this.effects
    // Words stay inside the window, even when he only peeks in from its edge.
    const tx = cue.kind === 'text' ? Math.min(this.width - 44, Math.max(44, x)) : x
    spawnCue(this.effects, shake, cue, tx, cue.kind === 'text' ? y - 8 : y, context)
  }
}
