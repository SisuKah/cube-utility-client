// What the stage on Home and the overlay over the whole launcher share about the character:
// whether he's out roaming the launcher (and on which trip), where home is on screen, and his
// skin. The stage hands him to the overlay when he hops off the platform, and gets him back.

/** His trips out into the launcher. */
export const TRIPS = [
  'walkBottom',
  'sitOnPlay',
  'kickHeadline',
  'crackPlay',
  'tugPlay',
  'swingTabs',
  'dangleTopBar',
  'leanStatus',
  'doodle',
  'stealLetter',
  'escape'
] as const
export type Trip = (typeof TRIPS)[number]

/** How he got back to the stage: walked home, zipped back because the launcher needed him, blasted off, or escaped. */
export type Return = 'walk' | 'zip' | 'launch' | 'escaped'

type Event = { kind: 'depart'; trip: Trip } | { kind: 'back'; how: Return }
type Listener = (event: Event) => void

class Life {
  /** On a trip (the stage doesn't draw him meanwhile). */
  out: Trip | null = null
  /** Home is on screen, so trips start and end there. */
  stageMounted = false
  /** Where he hops off and lands again, in window CSS pixels (the platform's front edge). */
  home: { x: number; y: number } | null = null
  /** The stage's size on screen there: CSS pixels per skin pixel. */
  homeScale = 11
  skin: { pixels: ImageData; slim: boolean } | null = null
  /** Overlays able to take him out into the launcher (none without WebGL). */
  takers = 0
  private readonly listeners = new Set<Listener>()

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The stage: he hopped off the platform, on `trip`. False when nothing out there takes him (no overlay). */
  depart(trip: Trip): boolean {
    if (this.takers === 0) return false
    this.out = trip
    for (const l of this.listeners) l({ kind: 'depart', trip })
    return true
  }

  /** The overlay: he's back (or gone for good, for now). */
  back(how: Return): void {
    this.out = null
    for (const l of this.listeners) l({ kind: 'back', how })
  }
}

export const life = new Life()
