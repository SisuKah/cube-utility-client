import { Camera, EYE } from './camera'
import { spawnCue, type CueContext } from './cues'
import { DEPART_SPOT, Director, type Mood, type Vec3 } from './director'
import { BASE_YAW, EMOTES, ramp, stance, type Cue, type Emote } from './emotes'
import { transformPoint } from './math'
import { anchorPoint } from './model'
import { MOVES } from './moves'
import { OPENINGS, rememberOpening } from './openings'
import { createPose } from './pose'
import { CharacterRenderer, type CharacterLook } from './renderer'
import type { StageState } from './stage'
import { life } from '../life/life'
import { consumeReturn, onWorld, startSession, world } from '../life/world'

/** How far above the stage the canvas reaches (CSS pixels), so the character can float and fly up. */
export const EXTRA_TOP = 190
/** And below it, so legs dangling over the platform's side edge aren't cut off. */
export const EXTRA_BOTTOM = 64
/** Seconds after the pointer last moved that the character still follows it. */
const POINTER_INTEREST = 6

const ALL_MOVES: readonly Emote[] = [...EMOTES, ...Object.values(MOVES)]

/**
 * The fade at the top of the canvas: at most this tall, and over by this far below the stage's
 * top, well above the standing character's head (about 70 px below the stage's top).
 */
const FADE_HEIGHT = 130
const FADE_CLEARANCE = 10

/** The nearest ancestor that clips or scrolls its content (the page's scroll area). */
function clippingParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (overflowY !== 'visible') return node
  }
  return null
}

/** Buttons, links and fields: clicks on them are never clicks on the character. */
const INTERACTIVE = 'button, a, input, select, textarea, label, [role="menu"], [role="menuitem"], [role="tab"]'

/**
 * The 3D character on Home: lives on a floating platform, wanders around it, follows the
 * pointer, reacts to clicks and to what the launcher is doing (see Director). Owns the WebGL
 * canvas, the animation loop, the input listeners and the effects layer.
 */
export class CharacterViewer {
  private renderer: CharacterRenderer
  /** Kept to upload again if the GPU context is lost and restored. */
  private skin: ImageData | null = null
  private contextLost = false
  private readonly camera = new Camera()
  private readonly director = new Director()
  private readonly heldPose = createPose()
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private readonly resizeObserver: ResizeObserver
  private readonly opened = performance.now() / 1000
  private slim = false
  private frame = 0
  private lastFrame = 0
  private mood: Mood = 'idle'
  private moodOverride: Mood | null = null
  private playButton: HTMLElement | null = null
  private playHovered = false
  /** Where the pointer is (client pixels), and when it last moved or something was pressed. */
  private pointer: { x: number; y: number } | null = null
  private pointerMovedAt = -100
  private lastInputAt = performance.now() / 1000
  private hovering = false
  private readonly stage: StageState = {
    time: 0,
    strength: 0,
    ripple: { x: 0, z: 0, age: -1 },
    block: null,
    orbiters: true,
    props: [],
    hole: { x: 0, z: 0, r: 0 }
  }
  /** His note while he's off exploring, and its P.S. */
  private note: HTMLElement | null = null
  private readonly unsubscribeWorld: () => void
  private readonly look: CharacterLook = { hidden: false, alpha: 1, tint: 0, tool: 0 }
  /** Dev tools: hold one moment of a move on screen, or turn the character around. */
  private held: { move: Emote; t: number } | null = null
  private devTurn = 0
  private devOrder = 0
  private disposed = false
  /** The element holding the canvas and the effects, whose top edge fades out, and what clips it. */
  private readonly fadeHost: HTMLElement | null
  private readonly clipper: HTMLElement | null
  private fade = ''
  /** The opening scene has been set up (it waits while motion is reduced). */
  private sceneSet = false
  private rememberTimer = 0

  /** `mood`: what the launcher is doing as the stage opens, so the character opens on it. */
  static create(canvas: HTMLCanvasElement, effects: HTMLElement, mood: Mood = 'idle'): CharacterViewer | null {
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
      return new CharacterViewer(canvas, gl, effects, mood)
    } catch (error) {
      console.warn('3D character unavailable:', error)
      return null
    }
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGLRenderingContext,
    private readonly effects: HTMLElement,
    mood: Mood
  ) {
    this.renderer = new CharacterRenderer(gl)
    this.mood = mood
    life.stageMounted = true
    this.unsubscribeWorld = onWorld(() => this.director.refreshProps())
    // Found in the middle of something, before the first frame is drawn (with reduced motion it
    // holds a still pose instead, but a launch still counts, and he may still be off exploring).
    this.openStage()
    this.fadeHost = canvas.parentElement
    this.clipper = this.fadeHost ? clippingParent(this.fadeHost) : null
    canvas.addEventListener('webglcontextlost', this.onContextLost)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    // Device pixels, so moving to a screen with another scale also re-sizes the canvas.
    this.resizeObserver.observe(canvas, { box: 'device-pixel-content-box' })
    this.resize()
    document.addEventListener('visibilitychange', this.onVisibility)
    this.reducedMotion.addEventListener('change', this.onMotionPreference)
    window.addEventListener('pointermove', this.onPointerMove, { passive: true })
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true })
    window.addEventListener('keydown', this.onKey, { passive: true })
    document.documentElement.addEventListener('mouseleave', this.onPointerLeave)
    if (import.meta.env.DEV) {
      window.addEventListener('cuc:emote', this.onDevEmote)
      window.addEventListener('cuc:act', this.onDevAct)
      window.cucCharacter = this.devTools()
    }
    this.lastFrame = performance.now() / 1000
    this.start()
  }

  /** The skin in Minecraft's 64×64 layout (see skinPixels). */
  setSkin(pixels: ImageData, slim: boolean): void {
    this.skin = pixels
    this.slim = slim
    life.skin = { pixels, slim }
    if (this.contextLost) return
    this.renderer.setSkin(pixels)
    this.draw()
  }

  /** What the launcher is doing: the character mines while it downloads, blasts off on PLAY… */
  setMood(mood: Mood): void {
    this.mood = mood
  }

  /** PLAY, and whether the pointer (or keyboard focus) is on it: the character points at it. */
  setPlay(button: HTMLElement | null, hovered: boolean): void {
    this.playButton = button
    this.playHovered = hovered
  }

  /** Starts an emote or move right away. */
  play(id: string): void {
    this.held = null
    this.director.playId(id)
  }

  dispose(): void {
    this.disposed = true
    life.stageMounted = false
    life.home = null
    this.unsubscribeWorld()
    this.director.dispose()
    this.note?.remove()
    clearTimeout(this.rememberTimer)
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.reducedMotion.removeEventListener('change', this.onMotionPreference)
    window.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerdown', this.onPointerDown)
    window.removeEventListener('keydown', this.onKey)
    document.documentElement.removeEventListener('mouseleave', this.onPointerLeave)
    if (import.meta.env.DEV) {
      window.removeEventListener('cuc:emote', this.onDevEmote)
      window.removeEventListener('cuc:act', this.onDevAct)
      delete window.cucCharacter
    }
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.setCursor(false)
    this.effects.replaceChildren()
    this.renderer.dispose()
    // Hand the GPU context back once the canvas is gone for good. (In development
    // React mounts twice and reuses the same canvas, so check after this tick.)
    const { canvas, gl } = this
    setTimeout(() => {
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext()
    })
  }

  private readonly onContextLost = (event: Event) => {
    // Without preventDefault the browser never restores the context.
    event.preventDefault()
    this.contextLost = true
    cancelAnimationFrame(this.frame)
  }

  private readonly onContextRestored = () => {
    this.contextLost = false
    this.renderer = new CharacterRenderer(this.gl)
    if (this.skin) this.renderer.setSkin(this.skin)
    this.start()
  }

  private get still(): boolean {
    return this.reducedMotion.matches
  }

  private start(): void {
    cancelAnimationFrame(this.frame)
    if (this.disposed || this.contextLost) return
    if (this.still || document.hidden) {
      this.draw()
      return
    }
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly onVisibility = () => this.start()

  private readonly onMotionPreference = () => {
    if (!this.still && !this.sceneSet) this.openStage()
    this.start()
  }

  private openStage(forced?: string): string {
    this.sceneSet = true
    // The first time Home opens in this launcher run counts as a launch of his story.
    const start = forced ? undefined : startSession()
    const scene = this.director.open(this.moodOverride ?? this.mood, forced, start)
    if (!forced) this.rememberLater(scene)
    return scene
  }

  /**
   * Remembers the opening scene, so the next one differs, once the stage has been up a moment.
   * (React's development mode sets the stage up twice and throws the first away at once; that
   * one mustn't count.)
   */
  private rememberLater(scene: string): void {
    clearTimeout(this.rememberTimer)
    this.rememberTimer = window.setTimeout(() => {
      rememberOpening(scene)
      consumeReturn()
    }, 400)
  }

  private readonly onPointerMove = (event: PointerEvent) => {
    this.pointer = { x: event.clientX, y: event.clientY }
    this.pointerMovedAt = this.lastInputAt = performance.now() / 1000
  }

  private readonly onPointerLeave = () => {
    this.pointer = null
  }

  private readonly onKey = () => {
    this.lastInputAt = performance.now() / 1000
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    this.lastInputAt = performance.now() / 1000
    if (this.still || event.button !== 0) return
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return
    const rect = this.canvas.getBoundingClientRect()
    if (this.hitTest(event.clientX - rect.left, event.clientY - rect.top)) this.director.click()
  }

  private readonly tick = (ms: number) => {
    this.frame = requestAnimationFrame(this.tick)
    const now = ms / 1000
    const dt = Math.max(0, now - this.lastFrame)
    this.lastFrame = now
    // Back from a hidden window: whatever was flying off is gone by now.
    if (dt > 1) this.director.skipAhead()
    const cues = this.held ? [] : this.director.update(dt, this.input(now))
    this.draw()
    for (const cue of cues) this.fire(cue)
  }

  /**
   * The top of the canvas fades out, so flying off or floating high melts away instead of being
   * cut by a hard line: at the canvas's own top, or lower where the scrolling page clips it.
   * The fade always ends above the standing character's head.
   */
  private updateFade(rect: DOMRect): void {
    const host = this.fadeHost
    if (!host) return
    const clip = this.clipper ? this.clipper.getBoundingClientRect().top : 0
    const start = Math.max(0, Math.round(clip - rect.top))
    const end = Math.max(start + 40, Math.min(start + FADE_HEIGHT, EXTRA_TOP + FADE_CLEARANCE))
    const mask = `linear-gradient(to bottom, transparent ${start}px, #000 ${end}px)`
    if (mask === this.fade) return
    this.fade = mask
    host.style.setProperty('mask-image', mask)
    host.style.setProperty('-webkit-mask-image', mask)
  }

  /** What the character can see this frame: the pointer, PLAY, the launcher's state. */
  private input(now: number) {
    const rect = this.canvas.getBoundingClientRect()
    this.updateFade(rect)
    // Where he hops off into the launcher, and lands again, in window pixels.
    const [hx, hy] = this.camera.project(DEPART_SPOT.x, 0, DEPART_SPOT.z)
    life.home = { x: rect.left + hx, y: rect.top + hy }
    const near = this.director.z
    let look: Vec3 | null = null
    let hovering = false
    if (this.pointer) {
      const x = this.pointer.x - rect.left
      const y = this.pointer.y - rect.top
      if (now - this.pointerMovedAt < POINTER_INTEREST) look = this.camera.pointAt(x, y, near + 38)
      hovering = this.hitTest(x, y)
    }
    if (hovering !== this.hovering) {
      this.hovering = hovering
      this.setCursor(hovering)
    }
    let play: Vec3 | null = null
    if (this.playHovered && this.playButton?.isConnected) {
      const b = this.playButton.getBoundingClientRect()
      play = this.camera.pointAt(b.left + b.width / 2 - rect.left, b.top + b.height / 2 - rect.top, near + 22)
    }
    return { look, hovering, play, viewer: EYE, mood: this.moodOverride ?? this.mood, idleFor: now - this.lastInputAt }
  }

  /** A pointer cursor while over the character, which can be clicked. */
  private setCursor(on: boolean): void {
    const host = this.canvas.closest('section')
    if (host instanceof HTMLElement) host.style.cursor = on ? 'pointer' : ''
  }

  /** Whether a point on the canvas (CSS pixels) is on the character, by the outline of its parts. */
  private hitTest(x: number, y: number): boolean {
    if (this.director.hidden || this.still) return false
    const pad = 4
    for (const part of this.renderer.geometry(this.slim).parts) {
      const box = part.boxes[0]
      const m = this.renderer.matrices[part.name]
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (let i = 0; i < 8; i++) {
        const cx = box.from[0] + (i & 1 ? box.size[0] : 0)
        const cy = box.from[1] + (i & 2 ? box.size[1] : 0)
        const cz = box.from[2] + (i & 4 ? box.size[2] : 0)
        const [wx, wy, wz] = transformPoint(m, cx, cy, cz)
        const [sx, sy] = this.camera.project(wx, wy, wz)
        minX = Math.min(minX, sx)
        minY = Math.min(minY, sy)
        maxX = Math.max(maxX, sx)
        maxY = Math.max(maxY, sy)
      }
      if (x >= minX - pad && x <= maxX + pad && y >= minY - pad && y <= maxY + pad) return true
    }
    return false
  }

  private draw(): void {
    if (this.disposed || this.contextLost || this.canvas.width === 0) return
    const director = this.director
    let pose = director.pose
    const look = this.look
    if (this.held) {
      stance(0, this.heldPose, BASE_YAW)
      this.held.move.pose(this.held.t, this.heldPose)
      this.heldPose.root.ry += this.devTurn
      pose = this.heldPose
      look.hidden = false
      look.alpha = 1
      look.tint = 0
      look.tool = this.held.move.id === 'mine' ? 1 : 0
    } else {
      if (this.still) {
        const fresh = !director.holdsStill
        director.stand()
        if (fresh) this.rememberLater(director.opening)
      }
      look.hidden = director.hidden
      look.alpha = director.alpha
      look.tint = director.tint
      look.tool = director.tool
    }
    const stage = this.stage
    // Real time, also for storyboards (which pass 0 to freeze the idle sway).
    const age = performance.now() / 1000 - this.opened
    stage.time = this.still ? 0 : age
    stage.strength = this.still ? 1 : ramp(age, 0, 0.9)
    const rippleAge = director.now - director.impact.at
    stage.ripple.x = director.impact.x
    stage.ripple.z = director.impact.z
    stage.ripple.age = !this.still && rippleAge >= 0 && rippleAge < 2.5 ? rippleAge : -1
    stage.block = this.held || this.still ? null : director.block
    stage.props = director.platformProps()
    stage.hole.x = director.hole.x
    stage.hole.z = director.hole.z
    stage.hole.r = director.hole.r
    look.item = director.item
    this.updateNote()
    this.renderer.render(pose, this.slim, this.camera.viewProjection, this.canvas.width, this.canvas.height, stage, look)
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.round(rect.width * dpr)
    this.canvas.height = Math.round(rect.height * dpr)
    this.camera.resize(rect.width, rect.height, Math.min(EXTRA_TOP, rect.height * 0.4), Math.min(EXTRA_BOTTOM, rect.height * 0.2))
    this.updateFade(rect)
    this.draw()
  }

  /**
   * His note on the platform while he's off exploring. Clicking it shows a P.S.; it doesn't
   * bring him back.
   */
  private updateNote(): void {
    if (!this.director.gone) {
      this.note?.remove()
      this.note = null
      return
    }
    if (!this.note) {
      const w = world()
      const lines = [
        'P.S. I took the good pickaxe.',
        'P.S. Stars are bigger up close.',
        w.sapling !== null ? 'P.S. Water the plant.' : '',
        w.hut > 0 ? 'P.S. Don’t touch my hut.' : '',
        w.pet !== null ? 'P.S. Keep the slime company.' : ''
      ].filter(Boolean)
      const note = document.createElement('div')
      note.className = 'pointer-events-auto absolute left-0 top-0 flex w-[170px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2'
      const paper = document.createElement('button')
      paper.type = 'button'
      paper.className =
        'cursor-pointer rotate-[-4deg] rounded-[3px] bg-[#f1e6c8] px-3 py-2 text-center text-[13px] leading-snug text-[#3b2f1e] shadow-[0_6px_18px_rgb(0_0_0/0.45)] transition-transform hover:rotate-[-2deg] focus-visible:outline-2 focus-visible:outline-gold-bright'
      paper.style.fontFamily = '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive'
      paper.textContent = 'Gone exploring. Back soon.'
      const ps = document.createElement('p')
      ps.className = 'min-h-[18px] text-center text-[12px] text-text-2'
      ps.setAttribute('aria-live', 'polite')
      let shown = -1
      paper.addEventListener('click', () => {
        shown = (shown + 1) % lines.length
        ps.textContent = lines[shown] ?? ''
      })
      note.append(paper, ps)
      this.effects.appendChild(note)
      this.note = note
    }
    // Beside the hole he dug, or in the middle when he left through the window.
    const dug = this.director.hole.r > 0
    const [x, y] = this.camera.project(dug ? -6 : 0, 0.5, dug ? 9.5 : 9)
    this.note.style.transform = `translate(${x}px, ${y}px)`
  }

  /** How big things are at a point in the scene: CSS pixels per skin pixel, as a factor of the usual size. */
  private sizeAt(x: number, y: number, z: number): number {
    const [, y0] = this.camera.project(x, y, z)
    const [, y1] = this.camera.project(x, y + 10, z)
    return Math.abs(y0 - y1) / 10 / 11
  }

  private fire(cue: Cue): void {
    const director = this.director
    const context: CueContext = {}
    let point: [number, number, number]
    if (cue.from === 'block') {
      const block = director.block
      if (!block) return
      point = [block.x, block.size * Math.max(0.3, block.grow) * 0.85, block.z]
      context.colors = director.bitColors()
    } else {
      const anchor = anchorPoint(cue.from, this.slim)
      point = transformPoint(this.renderer.matrices[anchor.part], anchor.at[0], anchor.at[1], anchor.at[2])
    }
    if (cue.kind === 'ring' || cue.kind === 'dust' || cue.kind === 'beam') {
      // These lie on the floor (or stand on it).
      if (cue.from === 'feet') point = [director.x, 0, director.z]
      point[1] = 0.05
      const [cx] = this.camera.project(point[0], 0, point[2])
      const [lx] = this.camera.project(point[0] - 3, 0, point[2])
      const [, fy] = this.camera.project(point[0], 0, point[2] + 3)
      const [, by] = this.camera.project(point[0], 0, point[2] - 3)
      context.floor = { w: Math.abs(cx - lx) * 2, h: Math.abs(fy - by) }
    }
    context.scale = this.sizeAt(point[0], point[1], point[2])
    const [sx, sy] = this.camera.project(point[0], point[1], point[2])
    // A knock shakes the whole screen a little, as if the glass was hit.
    const shake = this.canvas.closest('main') ?? this.effects
    spawnCue(this.effects, shake, cue, sx, sy, context)
  }

  private readonly onDevEmote = (event: Event) => {
    const id = (event as CustomEvent<string | undefined>).detail
    const emote = (id && ALL_MOVES.find((e) => e.id === id)) || EMOTES[this.devOrder++ % EMOTES.length]
    console.info(`Emote: ${emote.name}`)
    this.play(emote.id)
  }

  private readonly onDevAct = (event: Event) => {
    const name = (event as CustomEvent<string>).detail
    if (name.startsWith('mood:')) {
      const mood = name.slice(5)
      this.moodOverride = mood === 'auto' ? null : (mood as Mood)
      return
    }
    this.held = null
    if (name === 'opening' || name.startsWith('opening:')) {
      console.info(`Opening: ${this.openStage(name.slice(8) || undefined)}`)
      return
    }
    this.director.doAct(name)
  }

  /** `window.cucCharacter` in the browser preview, for checking moves by hand. */
  private devTools(): CharacterDevTools {
    // Lets release builds drop all of this.
    if (!import.meta.env.DEV) throw new Error('Dev tools only exist in the browser preview')
    return {
      emotes: EMOTES.map((e) => e.id),
      moves: Object.keys(MOVES),
      openings: [...OPENINGS],
      opening: (id) => {
        this.held = null
        this.effects.replaceChildren()
        this.note = null
        return this.openStage(id)
      },
      playing: () => this.director.describe(),
      play: (id) => this.play(id),
      act: (name) => {
        this.held = null
        return this.director.doAct(name)
      },
      mood: (mood) => {
        this.moodOverride = mood
      },
      advance: (seconds) => {
        this.held = null
        const steps = Math.round(seconds * 60)
        const now = performance.now() / 1000
        for (let i = 0; i < steps; i++) {
          const cues = this.director.update(1 / 60, this.input(now))
          if (i === steps - 1) {
            this.draw()
            for (const cue of cues) this.fire(cue)
          }
        }
        this.draw()
        return this.director.describe()
      },
      state: () => ({
        act: this.director.describe(),
        x: this.director.x,
        z: this.director.z,
        yaw: this.director.yaw,
        mood: this.moodOverride ?? this.mood,
        hidden: this.director.hidden,
        idleFor: performance.now() / 1000 - this.lastInputAt
      }),
      skin: (pixels, slim) => this.setSkin(pixels, slim),
      hold: (id, t) => {
        const move = ALL_MOVES.find((e) => e.id === id)
        this.held = move ? { move, t } : null
        this.draw()
      },
      release: () => {
        this.held = null
        this.devTurn = 0
      },
      turn: (radians) => {
        this.devTurn = radians
        this.draw()
      },
      storyboard: (id, count = 8) => {
        const move = ALL_MOVES.find((e) => e.id === id)
        if (!move) return null
        const columns = 4
        const rect = this.canvas.getBoundingClientRect()
        const w = Math.round(rect.width / 2)
        const h = Math.round(rect.height / 2)
        const sheet = document.createElement('canvas')
        sheet.width = columns * w
        sheet.height = Math.ceil(count / columns) * h
        const ctx = sheet.getContext('2d')
        if (!ctx) return null
        ctx.fillStyle = '#0b1416'
        ctx.fillRect(0, 0, sheet.width, sheet.height)
        ctx.font = '600 12px system-ui'
        for (let i = 0; i < count; i++) {
          const t = (move.duration * i) / (count - 1)
          this.held = { move, t }
          this.draw()
          const x = (i % columns) * w
          const y = Math.floor(i / columns) * h
          ctx.drawImage(this.canvas, x, y, w, h)
          ctx.fillStyle = '#e4c084'
          ctx.fillText(`${move.name} ${t.toFixed(2)}s`, x + 8, y + 18)
        }
        this.held = null
        this.draw()
        return sheet.toDataURL()
      }
    }
  }
}

export interface CharacterDevTools {
  emotes: string[]
  /** Moves besides the emotes: hop, spin, float, launch, beamIn, mine, sit… */
  moves: string[]
  /** The scenes the stage can open with. */
  openings: string[]
  /** Starts the stage over in an opening scene (one of `openings`), or a random one; returns which. Doesn't count as the last opening. */
  opening: (id?: string) => string
  /** What the character is doing right now. */
  playing: () => string | null
  play: (id: string) => void
  /** Starts a behaviour: walk, sit, mine, stop, back, or any emote or move id. */
  act: (name: string) => boolean
  /** Pretends the launcher is idle, busy (downloading), launching, playing or in error; null follows the real one. */
  mood: (mood: Mood | null) => void
  state: () => { act: string; x: number; z: number; yaw: number; mood: Mood; hidden: boolean; idleFor: number }
  /** Runs the behaviour `seconds` ahead at 60 steps a second and draws the result (for checks while the window is hidden). */
  advance: (seconds: number) => string
  /** Tries another skin (already in Minecraft's 64×64 layout). */
  skin: (pixels: ImageData, slim: boolean) => void
  /** Freezes the character `t` seconds into an emote or move. */
  hold: (id: string, t: number) => void
  release: () => void
  /** Turns the whole character, to look at its sides and back. */
  turn: (radians: number) => void
  /** A contact sheet of evenly spaced moments, as a data: URL. */
  storyboard: (id: string, count?: number) => string | null
}

declare global {
  interface Window {
    cucCharacter?: CharacterDevTools
  }
  interface WindowEventMap {
    /** Dev panel: play an emote (by id, or the next one in the list). */
    'cuc:emote': CustomEvent<string | undefined>
    /**
     * Dev panel: start a behaviour, `mood:<mood>` to pretend the launcher is doing something, or
     * `opening` (`opening:<scene>`) to start the stage over in a random (or given) opening scene.
     */
    'cuc:act': CustomEvent<string>
  }
}
