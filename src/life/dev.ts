import { life, TRIPS, type Trip } from './life'
import type { Roamer } from './roamer'
import { changeWorld, DOODLES, resetWorld, restartSession, SOUVENIRS, world, type Doodle, type Souvenir, type World } from './world'

/** `window.cucWorld` in the browser preview: his whole life, on demand. */
export interface WorldDevTools {
  /** The saved world. */
  state: () => World
  /** Starts his story over. */
  reset: () => void
  trips: readonly Trip[]
  /** Sends him on a trip into the launcher (from the stage on Home). */
  trip: (trip: Trip) => void
  /** Peeks in from a window edge (on a screen without the stage). */
  peek: () => void
  /** Runs away now: out through the window's edge, or digging through the platform. */
  escape: (how?: 'window' | 'dig') => void
  /** A mark for good: the cracked PLAY, the crooked headline, a doodle. */
  mark: (mark: 'crack' | 'crooked' | 'doodle', doodle?: Doodle) => void
  /** Adds hut or telescope pieces, as if he'd built them over that many launches. */
  build: (pieces?: number) => void
  /** Plants the sapling `daysAgo` days ago (it grows a size a day). */
  plant: (daysAgo?: number) => void
  /** The pet slime joins. */
  pet: () => void
  /** A souvenir on the platform, as if he'd brought it back. */
  souvenir: (kind?: Souvenir) => void
  /** Sets how many launches his story has had. */
  sessions: (count: number) => void
  /** Makes his time away long enough, and counts the next Home as a new launch: he comes back. */
  comeBack: () => void
  /** Counts the next time Home opens as a new launch. */
  newLaunch: () => void
  /** Any behaviour on the stage: build, water, plant, pat, jacks, telescope… */
  act: (name: string) => void
}

declare global {
  interface Window {
    cucWorld?: WorldDevTools
  }
}

const act = (name: string) => window.dispatchEvent(new CustomEvent('cuc:act', { detail: name }))

export function installLifeDevTools(roamer: Roamer | null): () => void {
  window.cucWorld = {
    state: () => world(),
    reset: () => resetWorld(),
    trips: TRIPS,
    trip: (trip) => act(`trip:${trip}`),
    peek: () => roamer?.peekNow(),
    escape: (how = 'window') => act(`escape:${how}`),
    mark: (mark, doodle) =>
      changeWorld((w) => {
        if (mark === 'crack') w.marks.crack = { at: 0.14, flip: false }
        if (mark === 'crooked') w.marks.crooked = -1.4
        if (mark === 'doodle') w.marks.doodle = { kind: doodle ?? DOODLES[0], x: 90, y: 70 }
      }),
    build: (pieces = 1) =>
      changeWorld((w) => {
        for (let i = 0; i < pieces; i++) {
          if (w.hut < 9) w.hut++
          else if (w.telescope < 5) w.telescope++
        }
      }),
    plant: (daysAgo = 0) => changeWorld((w) => void (w.sapling = Date.now() - daysAgo * 86_400_000)),
    pet: () => changeWorld((w) => void (w.pet ??= Date.now())),
    souvenir: (kind) =>
      changeWorld((w) => {
        const pick = kind ?? SOUVENIRS.find((s) => !w.souvenirs.includes(s)) ?? 'meteorite'
        w.souvenirs = [...w.souvenirs.filter((s) => s !== pick), pick]
      }),
    sessions: (count) => changeWorld((w) => void (w.sessions = count)),
    comeBack: () => {
      changeWorld((w) => {
        if (!w.away) return
        w.away.at = Date.now() - 7 * 60 * 60 * 1000
        w.away.session = w.sessions - 2
      })
      restartSession()
    },
    newLaunch: () => restartSession(),
    act
  }
  return () => {
    delete window.cucWorld
    void life
  }
}
