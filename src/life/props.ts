import type { StageProp } from '../character/stage'
import type { BlockTile } from '../character/blocks'
import { HUT_PIECES, saplingStage, type Souvenir, type World } from './world'

// What stands on the platform, built up over many launches: his hut (a piece a launch), then a
// telescope, a plant in a pot that grows by the day, and the souvenirs he brought back.

/** Where things stand: out near the rim, outside where he walks. */
export const HUT = { x: -9.4, z: -7.4, ry: 0.5 }
export const TELESCOPE = { x: 8.8, z: -7.8 }
export const POT = { x: 10.6, z: 3.4 }
/** Where he stands to build, water, or look through the telescope. */
export const WORK_SPOTS = {
  hut: { x: -5.6, z: -3.6, yaw: -2.3 },
  telescope: { x: 6.0, z: -4.6, yaw: 2.6 },
  pot: { x: 7.2, z: 2.6, yaw: 1.3 }
}
/** Souvenirs, in the order they arrive: around the front left of the rim. */
const SOUVENIR_SPOTS: readonly [number, number][] = [
  [-11, 3.4],
  [-9.8, 6.6],
  [-7.2, 9.2],
  [-11.6, 0.0],
  [-4.2, 11]
]

/** A box at (x, y, z) in a frame turned by `ry` around (ox, oz). */
function turned(ox: number, oz: number, ry: number, x: number, y: number, z: number, size: [number, number, number], tile: BlockTile, glow?: number): StageProp {
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  return { x: ox + x * c + z * s, y, z: oz - x * s + z * c, sx: size[0], sy: size[1], sz: size[2], ry, tile, glow }
}

const B = 2.4

/** The hut's pieces, in the order he places them. */
function hutPiece(i: number): StageProp {
  const { x, z, ry } = HUT
  const block = (bx: number, by: number, bz: number) => turned(x, z, ry, bx * B, (by + 0.5) * B, bz * B, [B, B, B], 'planks')
  switch (i) {
    case 0:
      return block(-1, 0, -0.5)
    case 1:
      return block(0, 0, -0.5)
    case 2:
      return block(1, 0, -0.5)
    case 3:
      return block(-1, 0, 0.5)
    case 4:
      return block(1, 0, 0.5)
    case 5:
      return block(-1, 1, -0.5)
    case 6:
      return block(1, 1, -0.5)
    case 7:
      return turned(x, z, ry, 0, 2.2 * B, 0, [3.7 * B, 0.55 * B, 2.9 * B], 'roof')
    default:
      return turned(x, z, ry, 1.05 * B, 2.75 * B, -0.55 * B, [0.55 * B, 0.55 * B, 0.55 * B], 'goldBlock', 0.6)
  }
}

/** The telescope's pieces: three legs, the tube, the lens. */
function telescopePiece(i: number): StageProp {
  const { x, z } = TELESCOPE
  const ry = 2.6
  const rx = -0.7
  switch (i) {
    case 0:
      return { x: x - 1.3, y: 2.8, z: z + 0.8, sx: 0.4, sy: 6, sz: 0.4, rz: 0.25, rx: -0.2, tile: 'iron' }
    case 1:
      return { x: x + 1.3, y: 2.8, z: z + 0.8, sx: 0.4, sy: 6, sz: 0.4, rz: -0.25, rx: -0.2, tile: 'iron' }
    case 2:
      return { x, y: 2.8, z: z - 1.4, sx: 0.4, sy: 6, sz: 0.4, rx: 0.3, tile: 'iron' }
    case 3:
      return { x, y: 6.4, z, sx: 1.3, sy: 1.3, sz: 8, ry, rx, tile: 'iron' }
    default: {
      // At the tube's far end: along its axis, turned the same way.
      const dx = Math.cos(-rx) * Math.sin(ry)
      const dy = Math.sin(-rx)
      const dz = Math.cos(-rx) * Math.cos(ry)
      return { x: x + dx * 4.1, y: 6.4 + dy * 4.1, z: z + dz * 4.1, sx: 1.7, sy: 1.7, sz: 0.5, ry, rx, tile: 'lens', glow: 0.25 }
    }
  }
}

function pot(stage: number): StageProp[] {
  const { x, z } = POT
  const out: StageProp[] = [
    { x, y: 1.3, z, sx: 2.8, sy: 2.6, sz: 2.8, tile: 'pot' },
    { x, y: 2.66, z, sx: 2.4, sy: 0.3, sz: 2.4, tile: 'dirt' }
  ]
  if (stage === 0) out.push({ x, y: 2.95, z, sx: 0.6, sy: 0.35, sz: 0.6, tile: 'dirt' })
  if (stage === 1) {
    out.push({ x, y: 3.6, z, sx: 0.35, sy: 1.6, sz: 0.35, tile: 'leaves' })
    out.push({ x: x + 0.4, y: 4.4, z, sx: 0.9, sy: 0.5, sz: 0.6, tile: 'leaves', rz: 0.4 })
  }
  if (stage === 2) {
    out.push({ x, y: 4.2, z, sx: 0.4, sy: 3, sz: 0.4, tile: 'leaves' })
    out.push({ x: x + 0.6, y: 5.2, z, sx: 1.3, sy: 0.7, sz: 0.8, tile: 'leaves', rz: 0.4 })
    out.push({ x: x - 0.6, y: 4.6, z, sx: 1.2, sy: 0.6, sz: 0.8, tile: 'leaves', rz: -0.4 })
  }
  if (stage >= 3) {
    const trunk = stage === 3 ? 5 : 7
    const leaf = stage === 3 ? 1.9 : 2.5
    out.push({ x, y: 2.8 + trunk / 2, z, sx: 0.7, sy: trunk, sz: 0.7, tile: 'wood' })
    const top = 2.8 + trunk
    const cluster: [number, number, number][] =
      stage === 3
        ? [
            [0, 0.4, 0],
            [0.9, -0.3, 0.3],
            [-0.9, -0.2, -0.3]
          ]
        : [
            [0, 0.8, 0],
            [1.2, -0.2, 0.4],
            [-1.2, 0, -0.4],
            [0.3, -0.4, 1.2],
            [-0.3, -0.3, -1.2]
          ]
    for (const [cx, cy, cz] of cluster) out.push({ x: x + cx, y: top + cy, z: z + cz, sx: leaf, sy: leaf, sz: leaf, tile: 'leaves' })
  }
  return out
}

function souvenir(kind: Souvenir, x: number, z: number): StageProp[] {
  switch (kind) {
    case 'meteorite':
      return [{ x, y: 1.4, z, sx: 2.8, sy: 2.6, sz: 2.8, rx: 0.4, ry: 0.7, tile: 'meteorite', glow: 0.25 }]
    case 'crystal':
      return [
        { x, y: 2.1, z, sx: 1.2, sy: 4.2, sz: 1.2, rz: 0.15, tile: 'crystal', glow: 0.3 },
        { x: x + 1, y: 1.5, z: z + 0.4, sx: 0.9, sy: 2.8, sz: 0.9, rz: -0.35, tile: 'crystal', glow: 0.3 }
      ]
    case 'flag':
      return [
        { x, y: 4, z, sx: 0.35, sy: 8, sz: 0.35, tile: 'iron' },
        { x: x + 1.5, y: 7, z, sx: 2.8, sy: 1.8, sz: 0.2, tile: 'goldBlock' }
      ]
    case 'moonRock':
      return [
        { x, y: 1.2, z, sx: 2.4, sy: 2.4, sz: 2.4, ry: 0.5, tile: 'moonRock' },
        { x: x + 1.6, y: 0.7, z: z + 0.6, sx: 1.4, sy: 1.4, sz: 1.4, ry: 0.2, tile: 'moonRock' }
      ]
    case 'alienPlant':
      return [
        { x, y: 1.6, z, sx: 0.5, sy: 3.2, sz: 0.5, tile: 'alien' },
        { x, y: 3.8, z, sx: 1.8, sy: 1.8, sz: 1.8, ry: 0.6, tile: 'alien', glow: 0.35 }
      ]
  }
}

/**
 * Everything on the platform for this world. `hide` leaves out a souvenir he's still carrying,
 * and `building` the piece he's placing right now, until it's placed.
 */
export function worldProps(w: World, now = Date.now(), hide?: Souvenir | null): StageProp[] {
  const out: StageProp[] = []
  for (let i = 0; i < Math.min(w.hut, HUT_PIECES); i++) out.push(hutPiece(i))
  for (let i = 0; i < w.telescope; i++) out.push(telescopePiece(i))
  const stage = saplingStage(w, now)
  if (stage >= 0) out.push(...pot(stage))
  w.souvenirs.forEach((kind, i) => {
    if (kind === hide) return
    const spot = SOUVENIR_SPOTS[i % SOUVENIR_SPOTS.length]
    out.push(...souvenir(kind, spot[0], spot[1]))
  })
  return out
}

/** The pet slime: a cube that squashes when it lands. */
export function slimeProp(x: number, z: number, hop: number, squash: number, yaw: number): StageProp {
  const s = 3.2
  return { x, y: hop + (s * (1 - squash)) / 2, z, sx: s * (1 + squash * 0.5), sy: s * (1 - squash), sz: s * (1 + squash * 0.5), ry: yaw, tile: 'slime', glow: 0.12 }
}
