import { frustum, lookAt, mat4, multiply } from './math'

const FOV = (30 * Math.PI) / 180
const NEAR = 10
const FAR = 400
/** A little above chest height, looking slightly down, so the platform reads as a floor. */
export const EYE: readonly [number, number, number] = [0, 27, 84]
const TARGET: readonly [number, number, number] = [0, 16.6, 0]

/**
 * The stage's camera. The stage (the part of the page the character stands in) gets the same
 * framing at any size; the canvas may reach `extraTop` CSS pixels above it and `extraBottom`
 * below it, so the character can float and fly up, or dangle its legs over the platform's edge,
 * without being cut off at the stage's edges.
 */
export class Camera {
  readonly viewProjection = mat4()
  private readonly view = mat4()
  private readonly projection = mat4()
  private cssWidth = 1
  private cssHeight = 1
  private left = -1
  private right = 1
  private bottom = -1
  private top = 1
  // The camera's axes in the scene, for turning a pixel into a ray.
  private readonly back: [number, number, number]
  private readonly side: [number, number, number]
  private readonly up: [number, number, number]

  constructor() {
    lookAt(this.view, EYE, TARGET)
    const bx = EYE[0] - TARGET[0]
    const by = EYE[1] - TARGET[1]
    const bz = EYE[2] - TARGET[2]
    const bl = Math.hypot(bx, by, bz)
    this.back = [bx / bl, by / bl, bz / bl]
    // side = up × back, up = back × side
    const sx = this.back[2]
    const sz = -this.back[0]
    const sl = Math.hypot(sx, sz)
    this.side = [sx / sl, 0, sz / sl]
    const [b0, b1, b2] = this.back
    const [s0, s1, s2] = this.side
    this.up = [b1 * s2 - b2 * s1, b2 * s0 - b0 * s2, b0 * s1 - b1 * s0]
  }

  /** The canvas is `width` × `height` CSS pixels: `extraTop` of them above the stage, `extraBottom` below it. */
  resize(width: number, height: number, extraTop: number, extraBottom = 0): void {
    this.cssWidth = width
    this.cssHeight = height
    const stageHeight = Math.max(1, height - extraTop - extraBottom)
    const halfHeight = NEAR * Math.tan(FOV / 2)
    const halfWidth = (halfHeight * width) / stageHeight
    this.left = -halfWidth
    this.right = halfWidth
    this.bottom = -halfHeight - (2 * halfHeight * extraBottom) / stageHeight
    this.top = halfHeight + (2 * halfHeight * extraTop) / stageHeight
    frustum(this.projection, this.left, this.right, this.bottom, this.top, NEAR, FAR)
    multiply(this.viewProjection, this.projection, this.view)
  }

  get width(): number {
    return this.cssWidth
  }

  get height(): number {
    return this.cssHeight
  }

  /** Where a point in the scene lands on the canvas, in CSS pixels. */
  project(x: number, y: number, z: number): [number, number] {
    const m = this.viewProjection
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12]
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13]
    const w = m[3] * x + m[7] * y + m[11] * z + m[15]
    return [(cx / w / 2 + 0.5) * this.cssWidth, (0.5 - cy / w / 2) * this.cssHeight]
  }

  /**
   * The point in the scene under a canvas pixel (CSS pixels, may lie outside the canvas) on the
   * upright plane z = `planeZ`: where the character should look to look at that pixel.
   */
  pointAt(px: number, py: number, planeZ: number): [number, number, number] {
    const u = px / this.cssWidth
    const v = 1 - py / this.cssHeight
    const cx = this.left + (this.right - this.left) * u
    const cy = this.bottom + (this.top - this.bottom) * v
    const cz = -NEAR
    const dx = this.side[0] * cx + this.up[0] * cy + this.back[0] * cz
    const dy = this.side[1] * cx + this.up[1] * cy + this.back[1] * cz
    const dz = this.side[2] * cx + this.up[2] * cy + this.back[2] * cz
    const t = Math.abs(dz) < 1e-6 ? 0 : (planeZ - EYE[2]) / dz
    return [EYE[0] + dx * t, EYE[1] + dy * t, EYE[2] + dz * t]
  }
}
