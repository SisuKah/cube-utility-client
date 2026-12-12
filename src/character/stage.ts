import { BLOCK_TILES, blockAtlas, tileIndex, type BlockTile } from './blocks'
import { mat4, normalMatrix, rotateX, rotateY, rotateZ, scale, translate, type Mat4 } from './math'

/** The platform the character stands on: a disc of glass this many skin pixels across, edge to centre. */
export const PLATFORM_RADIUS = 13
/** How far past the rim the platform's glow reaches. */
const EXTENT = PLATFORM_RADIUS * 1.45

const PLATFORM_VERTEX = `
attribute vec2 aCorner;
uniform mat4 uViewProjection;
uniform float uExtent;
varying vec2 vPos;
void main() {
  vPos = aCorner * uExtent;
  gl_Position = uViewProjection * vec4(vPos.x, 0.0, vPos.y, 1.0);
}`

// A holographic disc of dark glass: a faint grid, thin rings (one of them dashed and slowly
// turning), a gold ring near the edge and a glowing teal rim. A ripple runs out from landings.
const PLATFORM_FRAGMENT = `
precision mediump float;
uniform float uTime;
uniform float uRadius;
uniform vec3 uRipple;
uniform vec3 uHole;
uniform float uStrength;
varying vec2 vPos;
const vec3 TEAL = vec3(0.275, 0.761, 0.722);
const vec3 GOLD = vec3(0.894, 0.753, 0.518);
float band(float x, float at, float width) {
  float d = (x - at) / width;
  return exp(-d * d);
}
void main() {
  float r = length(vPos) / uRadius;
  if (r > 1.45) discard;
  float a = atan(vPos.y, vPos.x);
  float inside = 1.0 - smoothstep(0.975, 1.0, r);
  vec3 color = vec3(0.0);
  float alpha = 0.0;

  float glass = inside * (0.42 + 0.2 * r * r);
  color += vec3(0.03, 0.1, 0.105) * glass;
  alpha += glass;

  vec2 g = vPos / 2.6;
  float lines = max(1.0 - smoothstep(0.0, 0.06, abs(fract(g.x + 0.5) - 0.5)), 1.0 - smoothstep(0.0, 0.06, abs(fract(g.y + 0.5) - 0.5)));
  float grid = lines * inside * (1.0 - r) * 0.14;
  color += TEAL * grid;
  alpha += grid * 0.5;

  float dashes = step(0.5, fract(a / 6.28318 * 40.0 - uTime * 0.035));
  float rings = band(r, 0.38, 0.006) * 0.32 + band(r, 0.66, 0.006) * 0.28 + band(r, 0.84, 0.01) * dashes * 0.5;
  color += TEAL * rings;
  alpha += rings * 0.6;

  float gold = band(r, 0.93, 0.0045) * 0.75;
  color += GOLD * gold;
  alpha += gold * 0.7;

  float pulse = 0.85 + 0.15 * sin(uTime * 1.3);
  float rim = band(r, 1.0, 0.011) * pulse;
  float glow = (1.0 - inside) * exp(-max(r - 1.0, 0.0) * 9.0) * 0.55 * pulse;
  color += mix(TEAL, vec3(0.75, 1.0, 0.97), 0.35) * rim + TEAL * glow;
  alpha += rim * 0.9 + glow * 0.45;

  if (uRipple.z >= 0.0) {
    float d = length(vPos - uRipple.xy);
    float wave = band(d, uRipple.z * 22.0, 0.9) * exp(-uRipple.z * 2.4) * inside;
    color += mix(TEAL, GOLD, 0.4) * wave;
    alpha += wave * 0.6;
  }
  // A hole dug through the glass: dark inside, a broken glowing edge around it.
  if (uHole.z > 0.0) {
    float d = length(vPos - uHole.xy);
    float jag = 0.25 * sin(atan(vPos.y - uHole.y, vPos.x - uHole.x) * 9.0);
    float hole = 1.0 - smoothstep(uHole.z - 0.25 + jag, uHole.z + jag, d);
    color = mix(color, vec3(0.005, 0.012, 0.016), hole);
    alpha = mix(alpha, 1.0, hole);
    float rim = band(d, uHole.z + jag, 0.28) * inside;
    color += mix(TEAL, GOLD, 0.5) * rim * 0.8;
    alpha += rim * 0.5;
  }
  gl_FragColor = vec4(color, min(alpha, 1.0)) * uStrength;
}`

const BLOCK_VERTEX = `
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aUv;
uniform mat4 uViewProjection;
uniform mat4 uModel;
uniform mat3 uNormal;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vUv = aUv;
  vNormal = uNormal * aNormal;
  gl_Position = uViewProjection * uModel * vec4(aPosition, 1.0);
}`

const BLOCK_FRAGMENT = `
precision mediump float;
uniform sampler2D uAtlas;
uniform float uTile;
uniform float uCrack;
uniform float uTiles;
uniform float uGlow;
uniform vec3 uKey;
uniform vec3 uFill;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vec2 uv = clamp(vUv, 0.002, 0.998);
  vec4 base = texture2D(uAtlas, vec2((uTile + uv.x) / uTiles, uv.y));
  if (uCrack >= 0.0) {
    vec4 c = texture2D(uAtlas, vec2((uCrack + uv.x) / uTiles, uv.y));
    base.rgb = mix(base.rgb, c.rgb, c.a * 0.85);
  }
  vec3 n = normalize(vNormal);
  float key = max(dot(n, uKey), 0.0);
  float fill = max(dot(n, uFill), 0.0);
  vec3 light = vec3(0.5) + vec3(1.0, 0.96, 0.88) * (0.55 * key) + vec3(0.55, 0.9, 0.86) * (0.3 * fill);
  gl_FragColor = vec4(base.rgb * (light + uGlow), 1.0);
}`

/** A unit cube around the origin: position (3), normal (3), texture coordinate (2) per vertex. */
function cube(): { vertices: Float32Array; indices: Uint16Array } {
  const faces: { n: [number, number, number]; u: [number, number, number]; v: [number, number, number] }[] = [
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0] },
    { n: [0, 0, -1], u: [-1, 0, 0], v: [0, -1, 0] },
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, -1, 0] },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, -1, 0] },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] }
  ]
  const vertices: number[] = []
  const indices: number[] = []
  for (const { n, u, v } of faces) {
    const base = vertices.length / 8
    for (const [su, sv] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1]
    ]) {
      const x = n[0] * 0.5 + u[0] * (su - 0.5) + v[0] * (sv - 0.5)
      const y = n[1] * 0.5 + u[1] * (su - 0.5) + v[1] * (sv - 0.5)
      const z = n[2] * 0.5 + u[2] * (su - 0.5) + v[2] * (sv - 0.5)
      vertices.push(x, y, z, n[0], n[1], n[2], su, sv)
    }
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2)
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) }
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Could not create a shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    throw new Error(`Shader didn't compile: ${gl.getShaderInfoLog(shader)}`)
  }
  return shader
}

export function link(gl: WebGLRenderingContext, vertex: string, fragment: string, attributes: string[]): WebGLProgram {
  const program = gl.createProgram()
  if (!program) throw new Error('Could not create a shader program')
  const vs = compile(gl, gl.VERTEX_SHADER, vertex)
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragment)
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name))
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Shader program didn't link: ${gl.getProgramInfoLog(program)}`)
  }
  return program
}

/** What the character can hold in the right hand. */
export type HandItem = 'pickaxe' | 'block' | 'can' | 'meteorite' | 'crystal' | 'flag' | 'moonRock' | 'alienPlant'

interface ItemPart {
  at: [number, number, number]
  size: [number, number, number]
  tile: BlockTile
  glow?: number
  rx?: number
}

/** Each item as boxes, from the fist (the handle sticks out forward, +z). */
const ITEMS: Record<HandItem, ItemPart[]> = {
  pickaxe: [
    { at: [0, 0, 3.6], size: [1, 1, 10.5], tile: 'wood' },
    { at: [0, 0.6, 8.6], size: [1.2, 9, 1.6], tile: 'goldBlock' },
    { at: [0, 4.6, 8.0], size: [1.1, 1.4, 1.5], tile: 'goldBlock' },
    { at: [0, -3.4, 8.0], size: [1.1, 1.4, 1.5], tile: 'goldBlock' }
  ],
  block: [{ at: [0, -0.5, 2.6], size: [3.4, 3.4, 3.4], tile: 'planks' }],
  can: [
    { at: [0, -1, 2.2], size: [2.6, 2.4, 2.6], tile: 'iron' },
    { at: [0, -0.2, 4.6], size: [0.6, 0.6, 3], tile: 'iron', rx: -0.5 }
  ],
  meteorite: [{ at: [0, -0.6, 2.2], size: [2.6, 2.4, 2.6], tile: 'meteorite', glow: 0.25 }],
  crystal: [
    { at: [0, 0.8, 2], size: [1, 3.6, 1], tile: 'crystal', glow: 0.3 },
    { at: [0.7, 0.2, 2.3], size: [0.8, 2.4, 0.8], tile: 'crystal', glow: 0.3, rx: 0.3 }
  ],
  flag: [
    { at: [0, 2.4, 1.6], size: [0.35, 7, 0.35], tile: 'iron' },
    { at: [0, 5.1, 3.0], size: [0.2, 1.7, 2.6], tile: 'goldBlock' }
  ],
  moonRock: [{ at: [0, -0.6, 2.2], size: [2.4, 2.2, 2.6], tile: 'moonRock' }],
  alienPlant: [
    { at: [0, 0.6, 2], size: [0.5, 2.8, 0.5], tile: 'alien' },
    { at: [0, 2.4, 2], size: [1.6, 1.6, 1.6], tile: 'alien', glow: 0.35 }
  ]
}

/** Something standing on the platform, built of boxes: his hut, the telescope, the plant, the pet. */
export interface StageProp {
  x: number
  y: number
  z: number
  /** Size along each axis, in skin pixels. */
  sx: number
  sy: number
  sz: number
  ry?: number
  rx?: number
  rz?: number
  tile: BlockTile
  /** Lit from within (souvenirs that glow). */
  glow?: number
}

/** A block standing on the platform (the one being mined). */
export interface StageBlock {
  x: number
  z: number
  /** Edge length in skin pixels. */
  size: number
  tile: BlockTile
  /** 0 for none, 1–4 for the crack stages. */
  crack: number
  /** 0–1 while it pops in, 1 after; a little over 1 bounces. */
  grow: number
  /** A small shake when hit. */
  shake: number
}

export interface StageState {
  time: number
  /** 0–1: the platform fades in when the stage first appears. */
  strength: number
  /** Where and how long ago (seconds) something landed; a negative age means nothing did. */
  ripple: { x: number; z: number; age: number }
  block: StageBlock | null
  /** Whether the little cubes circle the platform. */
  orbiters: boolean
  /** Everything he has built and found, and the pet. */
  props: readonly StageProp[]
  /** A hole dug through the platform (radius 0: none). */
  hole: { x: number; z: number; r: number }
}

const ORBITERS: { radius: number; height: number; speed: number; phase: number; size: number; tile: BlockTile; tilt: number }[] = [
  { radius: 17.5, height: 9, speed: 0.32, phase: 0.4, size: 2.2, tile: 'goldBlock', tilt: 2.2 },
  { radius: 15.5, height: 3.5, speed: -0.22, phase: 2.7, size: 1.6, tile: 'prismarine', tilt: 1.5 },
  { radius: 19.5, height: 17, speed: 0.17, phase: 4.6, size: 1.3, tile: 'goldBlock', tilt: 0.9 }
]

/** Draws what's on the stage besides the character: the platform, a block being mined, and the orbiting cubes. */
export class StageRenderer {
  private readonly platformProgram: WebGLProgram
  private readonly blockProgram: WebGLProgram
  private readonly corners: WebGLBuffer | null
  private readonly cubeVertices: WebGLBuffer | null
  private readonly cubeIndices: WebGLBuffer | null
  private readonly cubeCount: number
  private readonly atlas: WebGLTexture | null
  private readonly model = mat4()
  private readonly normal = new Float32Array(9)
  private readonly u: {
    pViewProjection: WebGLUniformLocation | null
    pExtent: WebGLUniformLocation | null
    pTime: WebGLUniformLocation | null
    pRadius: WebGLUniformLocation | null
    pRipple: WebGLUniformLocation | null
    pHole: WebGLUniformLocation | null
    pStrength: WebGLUniformLocation | null
    bViewProjection: WebGLUniformLocation | null
    bModel: WebGLUniformLocation | null
    bNormal: WebGLUniformLocation | null
    bAtlas: WebGLUniformLocation | null
    bTile: WebGLUniformLocation | null
    bCrack: WebGLUniformLocation | null
    bTiles: WebGLUniformLocation | null
    bGlow: WebGLUniformLocation | null
    bKey: WebGLUniformLocation | null
    bFill: WebGLUniformLocation | null
  }

  constructor(
    private readonly gl: WebGLRenderingContext,
    private readonly key: Float32Array,
    private readonly fill: Float32Array
  ) {
    this.platformProgram = link(gl, PLATFORM_VERTEX, PLATFORM_FRAGMENT, ['aCorner'])
    this.blockProgram = link(gl, BLOCK_VERTEX, BLOCK_FRAGMENT, ['aPosition', 'aNormal', 'aUv'])
    const p = this.platformProgram
    const b = this.blockProgram
    this.u = {
      pViewProjection: gl.getUniformLocation(p, 'uViewProjection'),
      pExtent: gl.getUniformLocation(p, 'uExtent'),
      pTime: gl.getUniformLocation(p, 'uTime'),
      pRadius: gl.getUniformLocation(p, 'uRadius'),
      pRipple: gl.getUniformLocation(p, 'uRipple'),
      pHole: gl.getUniformLocation(p, 'uHole'),
      pStrength: gl.getUniformLocation(p, 'uStrength'),
      bViewProjection: gl.getUniformLocation(b, 'uViewProjection'),
      bModel: gl.getUniformLocation(b, 'uModel'),
      bNormal: gl.getUniformLocation(b, 'uNormal'),
      bAtlas: gl.getUniformLocation(b, 'uAtlas'),
      bTile: gl.getUniformLocation(b, 'uTile'),
      bCrack: gl.getUniformLocation(b, 'uCrack'),
      bTiles: gl.getUniformLocation(b, 'uTiles'),
      bGlow: gl.getUniformLocation(b, 'uGlow'),
      bKey: gl.getUniformLocation(b, 'uKey'),
      bFill: gl.getUniformLocation(b, 'uFill')
    }
    this.corners = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const { vertices, indices } = cube()
    this.cubeCount = indices.length
    this.cubeVertices = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeVertices)
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
    this.cubeIndices = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cubeIndices)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
    this.atlas = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.atlas)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, blockAtlas())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  /** The platform, under everything else: blended, and never hiding the character. */
  drawPlatform(viewProjection: Mat4, stage: StageState): void {
    const gl = this.gl
    if (stage.strength <= 0) return
    gl.useProgram(this.platformProgram)
    gl.disable(gl.DEPTH_TEST)
    gl.depthMask(false)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.uniformMatrix4fv(this.u.pViewProjection, false, viewProjection)
    gl.uniform1f(this.u.pExtent, EXTENT)
    gl.uniform1f(this.u.pTime, stage.time)
    gl.uniform1f(this.u.pRadius, PLATFORM_RADIUS)
    gl.uniform3f(this.u.pRipple, stage.ripple.x, stage.ripple.z, stage.ripple.age)
    gl.uniform3f(this.u.pHole, stage.hole.x, stage.hole.z, stage.hole.r)
    gl.uniform1f(this.u.pStrength, stage.strength)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners)
    gl.enableVertexAttribArray(0)
    gl.disableVertexAttribArray(1)
    gl.disableVertexAttribArray(2)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** The block being mined and the orbiting cubes: solid, sharing the depth buffer with the character. */
  drawBlocks(viewProjection: Mat4, stage: StageState): void {
    const gl = this.gl
    const hasBlock = stage.block && stage.block.grow > 0.01
    if (!hasBlock && !stage.orbiters && stage.props.length === 0) return
    gl.useProgram(this.blockProgram)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.depthMask(true)
    gl.enable(gl.CULL_FACE)
    gl.cullFace(gl.BACK)
    gl.disable(gl.BLEND)
    gl.uniformMatrix4fv(this.u.bViewProjection, false, viewProjection)
    gl.uniform3fv(this.u.bKey, this.key)
    gl.uniform3fv(this.u.bFill, this.fill)
    gl.uniform1f(this.u.bTiles, BLOCK_TILES.length)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.atlas)
    gl.uniform1i(this.u.bAtlas, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeVertices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cubeIndices)
    gl.enableVertexAttribArray(0)
    gl.enableVertexAttribArray(1)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0)
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12)
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24)

    const block = stage.block
    if (block && hasBlock) {
      const m = this.reset()
      const s = block.size * block.grow
      const jiggle = Math.sin(stage.time * 70) * block.shake * 0.35
      translate(m, block.x + jiggle, s / 2, block.z)
      rotateY(m, 0.18 + block.shake * 0.08)
      scale(m, s, s, s)
      this.drawCube(m, block.tile, block.crack, 0)
    }
    for (const prop of stage.props) {
      const m = this.reset()
      translate(m, prop.x, prop.y, prop.z)
      if (prop.ry) rotateY(m, prop.ry)
      if (prop.rx) rotateX(m, prop.rx)
      if (prop.rz) rotateZ(m, prop.rz)
      scale(m, prop.sx, prop.sy, prop.sz)
      this.drawCube(m, prop.tile, 0, prop.glow ?? 0)
    }
    if (stage.orbiters) {
      for (const o of ORBITERS) {
        const angle = o.phase + stage.time * o.speed
        const m = this.reset()
        translate(m, Math.cos(angle) * o.radius, o.height + Math.sin(stage.time * 0.9 + o.phase) * 0.8, Math.sin(angle) * o.radius)
        rotateY(m, stage.time * 0.6 + o.phase)
        rotateX(m, o.tilt + stage.time * 0.35)
        scale(m, o.size, o.size, o.size)
        this.drawCube(m, o.tile, 0, 0.12)
      }
    }
  }

  /**
   * Something in the right hand (`hand` is the right arm's matrix), grown by `amount`: a golden
   * pickaxe (handle forward from the fist, head across its far end), a block, a watering can, a
   * souvenir.
   */
  drawTool(viewProjection: Mat4, hand: Mat4, slim: boolean, amount: number, item: HandItem = 'pickaxe'): void {
    if (amount <= 0.01) return
    const gl = this.gl
    gl.useProgram(this.blockProgram)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.depthMask(true)
    gl.enable(gl.CULL_FACE)
    gl.cullFace(gl.BACK)
    gl.disable(gl.BLEND)
    gl.uniformMatrix4fv(this.u.bViewProjection, false, viewProjection)
    gl.uniform3fv(this.u.bKey, this.key)
    gl.uniform3fv(this.u.bFill, this.fill)
    gl.uniform1f(this.u.bTiles, BLOCK_TILES.length)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.atlas)
    gl.uniform1i(this.u.bAtlas, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeVertices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cubeIndices)
    gl.enableVertexAttribArray(0)
    gl.enableVertexAttribArray(1)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0)
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12)
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24)
    const gripX = slim ? -0.5 : -1
    for (const part of ITEMS[item]) {
      const m = this.model
      m.set(hand)
      translate(m, gripX, -9.6, 0)
      scale(m, amount, amount, amount)
      translate(m, part.at[0], part.at[1], part.at[2])
      if (part.rx) rotateX(m, part.rx)
      scale(m, part.size[0], part.size[1], part.size[2])
      this.drawCube(m, part.tile, 0, part.glow ?? 0.08)
    }
  }

  private reset(): Mat4 {
    const m = this.model
    m.fill(0)
    m[0] = m[5] = m[10] = m[15] = 1
    return m
  }

  private drawCube(model: Mat4, tile: BlockTile, crack: number, glow: number): void {
    const gl = this.gl
    gl.uniformMatrix4fv(this.u.bModel, false, model)
    gl.uniformMatrix3fv(this.u.bNormal, false, normalMatrix(this.normal, model))
    gl.uniform1f(this.u.bTile, tileIndex(tile))
    gl.uniform1f(this.u.bCrack, crack > 0 ? tileIndex(`crack${Math.min(4, crack)}` as BlockTile) : -1)
    gl.uniform1f(this.u.bGlow, glow)
    gl.drawElements(gl.TRIANGLES, this.cubeCount, gl.UNSIGNED_SHORT, 0)
  }

  dispose(): void {
    const gl = this.gl
    gl.deleteBuffer(this.corners)
    gl.deleteBuffer(this.cubeVertices)
    gl.deleteBuffer(this.cubeIndices)
    gl.deleteTexture(this.atlas)
    gl.deleteProgram(this.platformProgram)
    gl.deleteProgram(this.blockProgram)
  }
}
