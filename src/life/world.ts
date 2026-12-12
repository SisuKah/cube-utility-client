// The character's world: what he has built, who joined him, the marks he left on the launcher,
// and whether he's off exploring. It lasts between launches (localStorage, a versioned key);
// nothing in it changes how the launcher works, only how it looks.

const KEY = 'cuc:world:v1'

export type Souvenir = 'meteorite' | 'crystal' | 'flag' | 'moonRock' | 'alienPlant'
export const SOUVENIRS: readonly Souvenir[] = ['meteorite', 'crystal', 'flag', 'moonRock', 'alienPlant']
export type Doodle = 'star' | 'cube' | 'smiley' | 'rocket'
export const DOODLES: readonly Doodle[] = ['star', 'cube', 'smiley', 'rocket']
export type EscapeWay = 'window' | 'dig'

/** Decorations he left behind, for good (until his story starts over). */
export interface Marks {
  /** A crack knocked into PLAY, at its left end (or its right, `flip`), clear of every label. */
  crack?: { at: number; flip: boolean }
  /** The headline, kicked crooked: degrees. */
  crooked?: number
  /** A little doodle, and where: pixels from the window's left and bottom edges. */
  doodle?: { kind: Doodle; x: number; y: number }
}

export interface World {
  version: 1
  /** Launches since his story began (counted once per launcher start, when Home first opens). */
  sessions: number
  firstSeen: number
  lastSeen: number
  /** Hut pieces placed, then telescope pieces (one a launch). */
  hut: number
  telescope: number
  /** The session he last built in, so it's one piece per launch. */
  builtIn: number
  /** When the sapling was planted (ms), and last watered. */
  sapling: number | null
  watered: number | null
  /** When the pet slime joined (ms). */
  pet: number | null
  souvenirs: Souvenir[]
  /** Off exploring: when, in which session, and how he got out. */
  away: { at: number; session: number; how: EscapeWay } | null
  /** The session he last came back in. */
  backIn: number
  marks: Marks
}

export const HUT_PIECES = 9
export const TELESCOPE_PIECES = 5
/** He never runs away before this many launches, nor again soon after coming back. */
export const ESCAPE_AFTER_SESSIONS = 6
export const ESCAPE_COOLDOWN = 8
/** Away for at least this many launches and this long. */
export const AWAY_SESSIONS = 2
export const AWAY_MS = 6 * 60 * 60 * 1000

function fresh(now = Date.now()): World {
  return {
    version: 1,
    sessions: 0,
    firstSeen: now,
    lastSeen: now,
    hut: 0,
    telescope: 0,
    builtIn: 0,
    sapling: null,
    watered: null,
    pet: null,
    souvenirs: [],
    away: null,
    backIn: 0,
    marks: {}
  }
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Reads the saved world; anything missing or broken falls back to a fresh start. */
function load(): World {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return fresh()
    const data = JSON.parse(raw) as Partial<World> & Record<string, unknown>
    if (data.version !== 1) return fresh()
    const base = fresh(num(data.firstSeen, Date.now()))
    const marks = (typeof data.marks === 'object' && data.marks) || {}
    const away = data.away && typeof data.away === 'object' ? data.away : null
    return {
      ...base,
      sessions: num(data.sessions, 0),
      lastSeen: num(data.lastSeen, base.firstSeen),
      hut: Math.min(HUT_PIECES, num(data.hut, 0)),
      telescope: Math.min(TELESCOPE_PIECES, num(data.telescope, 0)),
      builtIn: num(data.builtIn, 0),
      sapling: numOrNull(data.sapling),
      watered: numOrNull(data.watered),
      pet: numOrNull(data.pet),
      souvenirs: Array.isArray(data.souvenirs) ? data.souvenirs.filter((s): s is Souvenir => SOUVENIRS.includes(s as Souvenir)) : [],
      away:
        away && typeof away.at === 'number' && typeof away.session === 'number' && (away.how === 'window' || away.how === 'dig')
          ? { at: away.at, session: away.session, how: away.how }
          : null,
      backIn: num(data.backIn, 0),
      marks: {
        crack: marks.crack && typeof marks.crack.at === 'number' ? { at: marks.crack.at, flip: Boolean(marks.crack.flip) } : undefined,
        crooked: numOrNull(marks.crooked) ?? undefined,
        doodle:
          marks.doodle && DOODLES.includes(marks.doodle.kind) && typeof marks.doodle.x === 'number' && typeof marks.doodle.y === 'number'
            ? { kind: marks.doodle.kind, x: marks.doodle.x, y: marks.doodle.y }
            : undefined
      }
    }
  } catch {
    return fresh()
  }
}

type Listener = (world: World) => void

let current: World | null = null
const listeners = new Set<Listener>()
let sessionStarted = false
/** This launch's start, kept so every stage in it sees the same (his return shows once). */
let started: SessionStart = { session: 0, returned: null, way: null }

export function world(): World {
  current ??= load()
  return current
}

/** Changes the world, saves it and shows the marks. */
export function changeWorld(change: (world: World) => void): World {
  const next = structuredClone(world())
  change(next)
  current = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Without storage the world still changes for this launch.
  }
  applyMarks()
  for (const listener of listeners) listener(next)
  return next
}

export function onWorld(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Starts his story over: nothing built, no marks, he's home. */
export function resetWorld(): void {
  current = null
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing saved anyway.
  }
  changeWorld((w) => Object.assign(w, fresh()))
}

/** What the start of this launch brought: he came back from exploring this time (how he'd left). */
export interface SessionStart {
  session: number
  returned: Souvenir | null
  way: EscapeWay | null
}

/**
 * Counts this launch, once per launcher start (the first time Home opens). He comes back from
 * exploring if he's been gone long enough, with a souvenir.
 */
export function startSession(now = Date.now()): SessionStart {
  if (sessionStarted) return started
  sessionStarted = true
  let returned: Souvenir | null = null
  let way: EscapeWay | null = null
  changeWorld((w) => {
    w.sessions += 1
    w.lastSeen = now
    if (w.away && w.sessions - w.away.session >= AWAY_SESSIONS && now - w.away.at >= AWAY_MS) {
      way = w.away.how
      const left = SOUVENIRS.filter((s) => !w.souvenirs.includes(s))
      returned = (left.length > 0 ? left : SOUVENIRS)[Math.floor(Math.random() * (left.length > 0 ? left.length : SOUVENIRS.length))] ?? 'meteorite'
      w.souvenirs = [...w.souvenirs.filter((s) => s !== returned), returned].slice(-5)
      w.away = null
      w.backIn = w.sessions
    }
  })
  started = { session: world().sessions, returned, way }
  return started
}

/** His return has been shown on a stage that stayed up: later stages this launch don't repeat it. */
export function consumeReturn(): void {
  started = { ...started, returned: null, way: null }
}

/** For the dev tools: count the next Home as a new launch again. */
export function restartSession(): void {
  sessionStarted = false
}

/** Whether he may run away this launch (never in his first launches, nor soon after coming back). */
export function mayEscape(w = world()): boolean {
  return !w.away && w.sessions >= ESCAPE_AFTER_SESSIONS && w.sessions - w.backIn >= ESCAPE_COOLDOWN
}

/** The sapling's size, by whole days since it was planted: 0 a seed, 4 a little tree. */
export function saplingStage(w = world(), now = Date.now()): number {
  if (w.sapling === null) return -1
  return Math.max(0, Math.min(4, Math.floor((now - w.sapling) / 86_400_000)))
}

/** Shows the marks that live in CSS (the crooked headline, the cracked PLAY). */
export function applyMarks(): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const { marks } = world()
  if (marks.crooked !== undefined) {
    root.dataset.cucCrooked = ''
    root.style.setProperty('--cuc-crooked', `${marks.crooked}deg`)
  } else {
    delete root.dataset.cucCrooked
    root.style.removeProperty('--cuc-crooked')
  }
  if (marks.crack) {
    root.dataset.cucCrack = marks.crack.flip ? 'flip' : ''
    root.style.setProperty('--cuc-crack-x', `${Math.round(marks.crack.at * 100)}%`)
  } else {
    delete root.dataset.cucCrack
    root.style.removeProperty('--cuc-crack-x')
  }
}
