// The launcher's backdrop: deep space behind every screen. Three layers of stars drift slowly
// (the nearer, the faster) and shift a little with the pointer for depth; some twinkle, the
// brightest flare now and then, and every so often a shooting star crosses. A ringed planet
// rises in the bottom right corner, with a small moon higher up. The nebula itself is CSS
// (app-backdrop in styles.css), so it costs nothing per frame.

interface Star {
  x: number
  y: number
  size: number
  base: number
  twinkle: number
  speed: number
  phase: number
}

interface Layer {
  stars: Star[]
  color: string
  drift: number
  parallax: number
  glow: boolean
}

interface Shooter {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  length: number
}

/** Stars per 10 000 CSS pixels, how fast each layer drifts (px/s) and how far it follows the pointer. */
const LAYERS = [
  { density: 1.9, drift: 2.2, parallax: 4, size: [0.55, 1.05], bright: [0.22, 0.6], glow: false },
  { density: 0.75, drift: 5, parallax: 9, size: [0.9, 1.5], bright: [0.4, 0.85], glow: false },
  { density: 0.2, drift: 9.5, parallax: 16, size: [1.3, 2.1], bright: [0.65, 1], glow: true }
] as const

/** Mostly white, some pale blue, teal and gold, like the launcher. */
const COLORS = [
  { color: '#f3f7f7', share: 0.68 },
  { color: '#cfe4ff', share: 0.12 },
  { color: '#9fe3db', share: 0.11 },
  { color: '#f3d7a4', share: 0.09 }
]

const rand = (min: number, max: number) => min + Math.random() * (max - min)

/** The planet's ring rises to the left, so it sweeps across the corner the planet shows in. */
const TILT = 0.38

function glowSprite(): HTMLCanvasElement {
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 32
  const ctx = sprite.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16)
    g.addColorStop(0, 'rgb(255 255 255 / 0.9)')
    g.addColorStop(0.18, 'rgb(255 255 255 / 0.45)')
    g.addColorStop(0.45, 'rgb(190 240 235 / 0.12)')
    g.addColorStop(1, 'rgb(190 240 235 / 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 32, 32)
  }
  return sprite
}

/** The planet and moon, drawn once per size into their own canvas. */
function paintPlanets(width: number, height: number, dpr: number): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const r = Math.max(120, Math.min(width, height) * 0.3)
  const cx = width + r * 0.08
  const cy = height + r * 0.3
  // Only the part that can show is painted: the corner, plus room for the ring and the moon.
  const left = Math.max(0, cx - r * 2.1)
  const top = Math.max(0, cy - r * 1.6)
  const w = width - left
  const h = height - top
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * dpr)
  canvas.height = Math.ceil(h * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(dpr, dpr)
  ctx.translate(-left, -top)

  const ring = (front: boolean) => {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(TILT)
    ctx.beginPath()
    // The back half of the ring is the top half of the ellipse; the front half the bottom.
    ctx.ellipse(0, 0, r * 1.55, r * 0.33, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2)
    ctx.strokeStyle = 'rgb(228 192 132 / 0.24)'
    ctx.lineWidth = r * 0.065
    ctx.stroke()
    ctx.strokeStyle = 'rgb(241 215 166 / 0.3)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.ellipse(0, 0, r * 1.43, r * 0.3, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // Atmosphere glow.
  const halo = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.35)
  halo.addColorStop(0, 'rgb(70 194 184 / 0.22)')
  halo.addColorStop(1, 'rgb(70 194 184 / 0)')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2)
  ctx.fill()

  ring(false)

  // The planet: dark teal, lit from the upper left, with faint bands.
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.clip()
  const body = ctx.createRadialGradient(cx - r * 0.55, cy - r * 0.6, r * 0.1, cx, cy, r * 1.05)
  body.addColorStop(0, '#2b6c66')
  body.addColorStop(0.45, '#143a38')
  body.addColorStop(1, '#071615')
  ctx.fillStyle = body
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  ctx.globalAlpha = 0.16
  for (let i = -6; i <= 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#5fd0c4' : '#0c2423'
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(TILT)
    ctx.fillRect(-r, (i * r) / 6.5, r * 2, r / 13)
    ctx.restore()
  }
  ctx.globalAlpha = 1
  // The night side.
  const night = ctx.createLinearGradient(cx - r * 0.6, cy - r * 0.6, cx + r * 0.7, cy + r * 0.7)
  night.addColorStop(0, 'rgb(0 0 0 / 0)')
  night.addColorStop(1, 'rgb(2 8 9 / 0.75)')
  ctx.fillStyle = night
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  ctx.restore()
  // A thin lit rim on the sunny side.
  ctx.beginPath()
  ctx.arc(cx, cy, r - 0.5, Math.PI * 0.95, Math.PI * 1.62)
  ctx.strokeStyle = 'rgb(241 215 166 / 0.55)'
  ctx.lineWidth = 1.5
  ctx.stroke()

  ring(true)

  return { canvas, x: left, y: top }
}

/** A small, dim moon high up on the right, far away. */
function paintMoon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const glow = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * 3.2)
  glow.addColorStop(0, 'rgb(241 215 166 / 0.08)')
  glow.addColorStop(1, 'rgb(241 215 166 / 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(x, y, r * 3.2, 0, Math.PI * 2)
  ctx.fill()
  const moon = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r)
  moon.addColorStop(0, 'rgb(233 220 192 / 0.85)')
  moon.addColorStop(0.6, 'rgb(143 130 112 / 0.75)')
  moon.addColorStop(1, 'rgb(43 39 34 / 0.7)')
  ctx.fillStyle = moon
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

export class Starfield {
  private readonly ctx: CanvasRenderingContext2D | null
  private readonly sprite = glowSprite()
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private readonly resizeObserver: ResizeObserver
  private layers: Layer[] = []
  private planets: ReturnType<typeof paintPlanets> = null
  private shooters: Shooter[] = []
  private nextShooter = rand(3, 7)
  private width = 0
  private height = 0
  private dpr = 1
  private frame = 0
  private last = 0
  private time = 0
  /** The pointer, from -1 to 1 across the window, eased. */
  private mouseX = 0
  private mouseY = 0
  private goalX = 0
  private goalY = 0
  private disposed = false

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    window.addEventListener('pointermove', this.onPointer, { passive: true })
    document.addEventListener('visibilitychange', this.onVisibility)
    this.reducedMotion.addEventListener('change', this.onVisibility)
    this.resize()
    this.start()
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    window.removeEventListener('pointermove', this.onPointer)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.reducedMotion.removeEventListener('change', this.onVisibility)
  }

  private get still(): boolean {
    return this.reducedMotion.matches
  }

  private readonly onPointer = (event: PointerEvent) => {
    if (this.width === 0) return
    this.goalX = (event.clientX / this.width) * 2 - 1
    this.goalY = (event.clientY / this.height) * 2 - 1
  }

  private readonly onVisibility = () => this.start()

  private start(): void {
    cancelAnimationFrame(this.frame)
    if (this.disposed) return
    if (this.still || document.hidden) {
      this.draw(0)
      return
    }
    this.last = performance.now()
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (ms: number) => {
    this.frame = requestAnimationFrame(this.tick)
    const dt = Math.min(0.1, Math.max(0, (ms - this.last) / 1000))
    this.last = ms
    this.draw(dt)
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.width = rect.width
    this.height = rect.height
    this.canvas.width = Math.round(rect.width * this.dpr)
    this.canvas.height = Math.round(rect.height * this.dpr)
    this.layers = LAYERS.flatMap((spec) => {
      const count = Math.round(((rect.width * rect.height) / 10_000) * spec.density)
      // One list per colour, so drawing changes colour four times a layer, not per star.
      return COLORS.map(({ color, share }) => ({
        color,
        drift: spec.drift,
        parallax: spec.parallax,
        glow: spec.glow,
        stars: Array.from({ length: Math.round(count * share) }, () => ({
          x: Math.random() * rect.width,
          y: Math.random() * rect.height,
          size: rand(spec.size[0], spec.size[1]),
          base: rand(spec.bright[0], spec.bright[1]),
          twinkle: Math.random() < 0.35 ? rand(0.35, 0.75) : rand(0, 0.15),
          speed: rand(0.6, 2.4),
          phase: Math.random() * Math.PI * 2
        }))
      }))
    })
    this.planets = paintPlanets(rect.width, rect.height, this.dpr)
    this.draw(0)
  }

  private draw(dt: number): void {
    const ctx = this.ctx
    if (!ctx || this.width === 0) return
    this.time += dt
    const t = this.time
    const ease = 1 - Math.exp(-dt * 2.5)
    this.mouseX += (this.goalX - this.mouseX) * ease
    this.mouseY += (this.goalY - this.mouseY) * ease
    const { width: w, height: h, dpr } = this
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    for (const layer of this.layers) {
      ctx.fillStyle = layer.color
      const ox = t * layer.drift + this.mouseX * layer.parallax
      const oy = t * layer.drift * 0.18 + this.mouseY * layer.parallax * 0.6
      for (const s of layer.stars) {
        let x = (s.x - ox) % w
        if (x < 0) x += w
        let y = (s.y + oy) % h
        if (y < 0) y += h
        const flicker = 1 - s.twinkle * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase))
        const a = s.base * flicker
        if (layer.glow) {
          const g = s.size * 7 * (0.75 + 0.25 * flicker)
          ctx.globalAlpha = a * 0.55
          ctx.drawImage(this.sprite, x - g / 2, y - g / 2, g, g)
          // The brightest flare into a little four-pointed star now and then.
          const flare = Math.max(0, Math.sin(t * 0.37 + s.phase * 3) - 0.94) / 0.06
          if (flare > 0) {
            ctx.globalAlpha = flare * a * 0.8
            const len = s.size * 9 * flare
            ctx.fillRect(x - len, y - 0.35, len * 2, 0.7)
            ctx.fillRect(x - 0.35, y - len, 0.7, len * 2)
          }
        }
        ctx.globalAlpha = a
        ctx.fillRect(x - s.size / 2, y - s.size / 2, s.size, s.size)
      }
    }
    ctx.globalAlpha = 1

    if (this.planets) {
      const p = this.planets
      ctx.drawImage(p.canvas, p.x - this.mouseX * 6, p.y - this.mouseY * 4, p.canvas.width / dpr, p.canvas.height / dpr)
    }
    paintMoon(ctx, w * 0.88 - this.mouseX * 3, h * 0.17 - this.mouseY * 2, Math.max(5, Math.min(w, h) * 0.012))

    if (dt > 0) this.shoot(ctx, dt)
  }

  /** Now and then a shooting star streaks across the upper part of the sky. */
  private shoot(ctx: CanvasRenderingContext2D, dt: number): void {
    this.nextShooter -= dt
    if (this.nextShooter <= 0) {
      this.nextShooter = rand(6, 15)
      const leftward = Math.random() < 0.65
      const angle = (leftward ? Math.PI - rand(0.35, 0.6) : rand(0.35, 0.6)) // downward, to the left or right
      const speed = rand(700, 1100)
      this.shooters.push({
        x: leftward ? rand(this.width * 0.35, this.width) : rand(0, this.width * 0.65),
        y: rand(0, this.height * 0.35),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: rand(0.6, 1.0),
        length: rand(110, 200)
      })
    }
    for (const s of this.shooters) {
      s.age += dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      const k = s.age / s.life
      const fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85
      const len = s.length * Math.min(1, s.age * 5)
      const tx = s.x - (s.vx / Math.hypot(s.vx, s.vy)) * len
      const ty = s.y - (s.vy / Math.hypot(s.vx, s.vy)) * len
      const g = ctx.createLinearGradient(tx, ty, s.x, s.y)
      g.addColorStop(0, 'rgb(255 255 255 / 0)')
      g.addColorStop(0.7, `rgb(241 215 166 / ${0.35 * fade})`)
      g.addColorStop(1, `rgb(255 250 235 / ${0.95 * fade})`)
      ctx.strokeStyle = g
      ctx.lineWidth = 1.4
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(s.x, s.y)
      ctx.stroke()
      ctx.globalAlpha = fade
      ctx.drawImage(this.sprite, s.x - 7, s.y - 7, 14, 14)
      ctx.globalAlpha = 1
    }
    this.shooters = this.shooters.filter((s) => s.age < s.life)
  }
}
