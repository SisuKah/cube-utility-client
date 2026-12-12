import type { Opening } from '../character/openings'
import type { Trip } from './life'
import type { World } from './world'

// His days follow the player's clock: stretches and watering in the morning, building and trips
// out into the launcher in the day, sitting on the edge in the evening, the telescope at night.

export type Daypart = 'morning' | 'day' | 'evening' | 'night'

export function daypart(date = new Date()): Daypart {
  const h = date.getHours()
  if (h >= 5 && h < 11) return 'morning'
  if (h >= 11 && h < 17) return 'day'
  if (h >= 17 && h < 21) return 'evening'
  return 'night'
}

/** How likely each opening scene is at this time of day. */
export const OPENING_WEIGHTS: Record<Daypart, Record<Opening, number>> = {
  morning: { stretch: 3, wander: 2, emote: 1, gaze: 1, edge: 1, float: 1, doze: 0.6, stargaze: 0.3 },
  day: { wander: 2, emote: 2, float: 2, edge: 1.5, gaze: 1, stretch: 1, doze: 0.5, stargaze: 0.5 },
  evening: { edge: 3, gaze: 2, emote: 1.5, stargaze: 1, float: 1, wander: 1, stretch: 0.5, doze: 1 },
  night: { stargaze: 3, doze: 2.5, gaze: 1.5, edge: 1, float: 0.8, wander: 0.6, emote: 0.4, stretch: 0.3 }
}

/** How often he goes on a trip into the launcher when he's free, by time of day. */
export const TRIP_CHANCE: Record<Daypart, number> = { morning: 0.28, day: 0.4, evening: 0.3, night: 0.16 }

/** Picks one of `items` with the given weights. */
export function weighted<T extends string>(items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + Math.max(0, weight(item)), 0)
  let r = Math.random() * total
  for (const item of items) {
    r -= Math.max(0, weight(item))
    if (r <= 0) return item
  }
  return items[items.length - 1]
}

/** Where he goes on a trip. The ones that leave a mark for good are rare. */
export function pickTrip(part: Daypart, w: World): Trip {
  const trips: Trip[] = ['walkBottom', 'sitOnPlay', 'dangleTopBar', 'leanStatus', 'swingTabs', 'kickHeadline', 'tugPlay', 'stealLetter', 'doodle', 'crackPlay']
  return weighted(trips, (trip) => {
    switch (trip) {
      case 'walkBottom':
        return 3
      case 'sitOnPlay':
        return part === 'evening' ? 3.5 : 2.5
      case 'dangleTopBar':
        return part === 'night' ? 3 : 2.2
      case 'leanStatus':
        return 2
      case 'swingTabs':
        return part === 'morning' ? 2.5 : 1.8
      case 'kickHeadline':
        return 2
      case 'tugPlay':
        return 1.2
      case 'stealLetter':
        return 1
      case 'doodle':
        return w.marks.doodle ? 0.15 : 0.5
      case 'crackPlay':
        return w.marks.crack || w.sessions < 3 ? 0 : 0.3
      default:
        return 0
    }
  })
}
