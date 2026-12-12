import type { Mood } from '../character/director'
import { Character3D } from './Character3D'

interface Props {
  playerName: string
  skinUrl?: string
  slim?: boolean
  mood?: Mood
  playButton?: HTMLElement | null
  playHovered?: boolean
}

/** The player's character in 3D, on a floating glass platform with a teal glow under it. */
export function CharacterStage({ playerName, skinUrl, slim, mood, playButton, playHovered }: Props) {
  return (
    <section aria-label="Your character" className="flex min-w-0 max-w-[480px] flex-[1_1_360px] flex-col items-center gap-3.5">
      <div className="relative h-[500px] w-full">
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-[44%] -ml-[230px] -mt-[230px] size-[460px] animate-glow rounded-full"
          style={{ background: 'radial-gradient(circle, rgb(70 194 184 / 0.2) 0%, rgb(46 120 112 / 0.09) 42%, transparent 70%)' }}
        />
        {/* Light spilling under the platform. */}
        <div
          aria-hidden="true"
          className="absolute bottom-[-6px] left-1/2 h-[110px] w-[380px] -translate-x-1/2 rounded-[50%] animate-glow"
          style={{ background: 'radial-gradient(ellipse at 50% 40%, rgb(70 194 184 / 0.22), rgb(70 194 184 / 0.06) 45%, transparent 70%)' }}
        />
        <Character3D skinUrl={skinUrl} slim={slim} label="Your character" mood={mood} playButton={playButton} playHovered={playHovered} />
      </div>
      {/* His own name: the "headline" he kicks, now and then leaves crooked, and borrows letters from. */}
      <div data-cuc-target="headline" className="text-center text-lg font-semibold">
        {playerName}
      </div>
    </section>
  )
}
