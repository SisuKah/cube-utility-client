// The little blocks on the stage, drawn pixel by pixel like Minecraft's 16×16 textures: the
// ores the character mines while mods download, the cubes that orbit the platform, and the
// cracks that spread as a block is hit.

export const TILE = 16

/** Tiles in the atlas, left to right. */
export const BLOCK_TILES = [
  'stone',
  'goldOre',
  'diamondOre',
  'emeraldOre',
  'goldBlock',
  'prismarine',
  'wood',
  'crack1',
  'crack2',
  'crack3',
  'crack4',
  // What he builds and finds over many launches.
  'planks',
  'roof',
  'dirt',
  'pot',
  'leaves',
  'slime',
  'iron',
  'lens',
  'meteorite',
  'crystal',
  'moonRock',
  'alien',
  'water'
] as const
export type BlockTile = (typeof BLOCK_TILES)[number]

/** Blocks the character mines, in turn. */
export const ORES = ['goldOre', 'diamondOre', 'stone', 'emeraldOre'] as const satisfies readonly BlockTile[]
export type Ore = (typeof ORES)[number]

/** The colours that fly off a block when it's hit, light to dark. */
export const BITS: Record<Ore, readonly string[]> = {
  stone: ['#a3a3a3', '#8a8a8a', '#6f6f6f'],
  goldOre: ['#fcee4b', '#e6b422', '#8a8a8a'],
  diamondOre: ['#a1fbe8', '#2bc7ac', '#8a8a8a'],
  emeraldOre: ['#41f384', '#17a64c', '#8a8a8a']
}

export function tileIndex(tile: BlockTile): number {
  return BLOCK_TILES.indexOf(tile)
}

/** A small seeded random generator, so the textures come out the same every time. */
function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Rgb = readonly [number, number, number]

const hex = (value: string): Rgb => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)]

function shade([r, g, b]: Rgb, by: number): Rgb {
  return [Math.max(0, Math.min(255, r + by)), Math.max(0, Math.min(255, g + by)), Math.max(0, Math.min(255, b + by))]
}

class Painter {
  constructor(
    private readonly data: Uint8ClampedArray,
    private readonly width: number,
    private readonly x0: number
  ) {}

  set(x: number, y: number, [r, g, b]: Rgb, a = 255): void {
    if (x < 0 || y < 0 || x >= TILE || y >= TILE) return
    const i = (y * this.width + this.x0 + x) * 4
    this.data[i] = r
    this.data[i + 1] = g
    this.data[i + 2] = b
    this.data[i + 3] = a
  }
}

function stone(p: Painter, rnd: () => number): void {
  const base = hex('#7d7d7d')
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = rnd()
      p.set(x, y, shade(base, n < 0.12 ? -26 : n < 0.3 ? -12 : n > 0.9 ? 16 : n > 0.75 ? 7 : 0))
    }
  }
}

/** Ore specks: little clusters of a light, a mid and a dark shade on stone. */
function ore(p: Painter, rnd: () => number, colors: readonly [string, string, string]): void {
  stone(p, rnd)
  const [light, mid, dark] = colors.map(hex) as [Rgb, Rgb, Rgb]
  const spots: [number, number][] = [
    [3, 3],
    [10, 2],
    [6, 7],
    [12, 9],
    [2, 11],
    [8, 12]
  ]
  for (const [sx, sy] of spots) {
    const cells: [number, number][] = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1]
    ]
    if (rnd() < 0.6) cells.push([2, 1])
    if (rnd() < 0.5) cells.push([1, 2])
    for (const [dx, dy] of cells) p.set(sx + dx, sy + dy, mid)
    p.set(sx, sy, light)
    p.set(sx + 1, sy + 1, dark)
  }
}

function goldBlock(p: Painter, rnd: () => number): void {
  const base = hex('#f5cf47')
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const edge = x === 0 || y === 0 ? 34 : x === TILE - 1 || y === TILE - 1 ? -46 : 0
      p.set(x, y, shade(base, edge + Math.round((rnd() - 0.5) * 14)))
    }
  }
  for (let i = 2; i < 6; i++) p.set(i, 2, hex('#fff6b8'))
  p.set(2, 3, hex('#fff6b8'))
}

/** Oak planks: four boards with dark seams and a nail or two. */
function planks(p: Painter, rnd: () => number, base: Rgb): void {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const seam = y % 4 === 3 ? -34 : 0
      const joint = (x + (Math.floor(y / 4) % 2) * 8) % 16 === 0 ? -26 : 0
      p.set(x, y, shade(base, seam + joint + Math.round((rnd() - 0.5) * 16)))
    }
  }
}

/** Speckled: a base colour with lighter and darker flecks. */
function speckled(p: Painter, rnd: () => number, base: Rgb, spread: number): void {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = rnd()
      p.set(x, y, shade(base, n < 0.15 ? -spread : n > 0.85 ? spread : Math.round((n - 0.5) * spread * 0.6)))
    }
  }
}

/** A slime: see-through green with a darker core and a face. */
function slime(p: Painter, rnd: () => number): void {
  speckled(p, rnd, hex('#7ed957'), 14)
  for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) p.set(x, y, shade(hex('#5fb83e'), Math.round((rnd() - 0.5) * 10)))
  const eye: Rgb = [24, 40, 20]
  p.set(5, 6, eye)
  p.set(5, 7, eye)
  p.set(10, 6, eye)
  p.set(10, 7, eye)
  p.set(7, 10, eye)
  p.set(8, 10, eye)
}

/** Dark space rock with glowing orange veins. */
function meteorite(p: Painter, rnd: () => number): void {
  speckled(p, rnd, hex('#3a3336'), 16)
  const vein: Rgb = [255, 150, 60]
  for (const [x, y] of [
    [2, 3],
    [3, 4],
    [4, 4],
    [5, 5],
    [9, 9],
    [10, 10],
    [11, 10],
    [12, 11],
    [6, 12],
    [7, 11],
    [12, 3],
    [11, 4]
  ]) {
    p.set(x, y, vein)
  }
}

/** A pickaxe handle: brown wood with darker grain along it. */
function wood(p: Painter, rnd: () => number): void {
  const base = hex('#8a6235')
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const grain = (x + Math.floor(y / 5)) % 4 === 0 ? -24 : 0
      p.set(x, y, shade(base, grain + Math.round((rnd() - 0.5) * 12)))
    }
  }
}

function prismarine(p: Painter, rnd: () => number): void {
  const base = hex('#3e9f97')
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = rnd()
      const edge = x === 0 || y === 0 ? 22 : x === TILE - 1 || y === TILE - 1 ? -30 : 0
      p.set(x, y, shade(base, edge + (n < 0.15 ? -22 : n > 0.85 ? 26 : 0)))
    }
  }
}

/** Cracks: dark lines from the middle outward, longer with each stage. */
function crack(p: Painter, stage: number): void {
  const paths: [number, number][][] = [
    [
      [7, 7],
      [8, 6],
      [9, 6],
      [10, 5],
      [11, 4],
      [12, 4],
      [13, 3]
    ],
    [
      [7, 8],
      [6, 9],
      [5, 9],
      [4, 10],
      [3, 11],
      [2, 12],
      [2, 13]
    ],
    [
      [8, 8],
      [9, 9],
      [9, 10],
      [10, 11],
      [11, 12],
      [12, 12],
      [13, 13]
    ],
    [
      [7, 6],
      [6, 5],
      [5, 4],
      [5, 3],
      [4, 2],
      [3, 2],
      [2, 1]
    ]
  ]
  const dark: Rgb = [24, 24, 24]
  paths.slice(0, stage).forEach((path, i) => {
    const length = Math.min(path.length, 3 + stage + i)
    for (const [x, y] of path.slice(0, length)) p.set(x, y, dark, 230)
  })
}

/** The atlas: every tile side by side, as pixels for a texture. */
export function blockAtlas(): ImageData {
  const width = TILE * BLOCK_TILES.length
  const image = new ImageData(width, TILE)
  BLOCK_TILES.forEach((tile, i) => {
    const p = new Painter(image.data, width, i * TILE)
    const rnd = random(1234 + i * 977)
    switch (tile) {
      case 'stone':
        return stone(p, rnd)
      case 'goldOre':
        return ore(p, rnd, ['#fcee4b', '#e6b422', '#a87d14'])
      case 'diamondOre':
        return ore(p, rnd, ['#d5fff6', '#4aedd9', '#1d9c8a'])
      case 'emeraldOre':
        return ore(p, rnd, ['#a7ffc2', '#17dd62', '#0c8c38'])
      case 'goldBlock':
        return goldBlock(p, rnd)
      case 'prismarine':
        return prismarine(p, rnd)
      case 'wood':
        return wood(p, rnd)
      case 'planks':
        return planks(p, rnd, hex('#b48a52'))
      case 'roof':
        return planks(p, rnd, hex('#6b4a2b'))
      case 'dirt':
        return speckled(p, rnd, hex('#7a5536'), 18)
      case 'pot':
        return speckled(p, rnd, hex('#b6603c'), 10)
      case 'leaves':
        return speckled(p, rnd, hex('#3f9a3a'), 26)
      case 'slime':
        return slime(p, rnd)
      case 'iron':
        return speckled(p, rnd, hex('#c9d0d1'), 12)
      case 'lens':
        return speckled(p, rnd, hex('#8fe3f0'), 18)
      case 'meteorite':
        return meteorite(p, rnd)
      case 'crystal':
        return speckled(p, rnd, hex('#6ff0e0'), 30)
      case 'moonRock':
        return speckled(p, rnd, hex('#a9a69c'), 22)
      case 'alien':
        return speckled(p, rnd, hex('#a56ae8'), 26)
      case 'water':
        return speckled(p, rnd, hex('#4aa3e0'), 14)
      default:
        return crack(p, Number(tile.slice(5)))
    }
  })
  return image
}
