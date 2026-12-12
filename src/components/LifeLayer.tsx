import { useEffect, useRef, useState } from 'react'
import type { Mood } from '../character/director'
import { crackSvg, doodleSvg } from '../life/decor'
import { installLifeDevTools } from '../life/dev'
import { Roamer } from '../life/roamer'
import { applyMarks, onWorld, world } from '../life/world'

interface Props {
  mood: Mood
}

/**
 * The character's life outside the stage, over the whole launcher and never in the way of a
 * click: the canvas he's drawn on while he roams, the effects he throws out there, and the
 * marks he left behind (a doodle, the crack where he broke out of the window).
 */
export function LifeLayer({ mood }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const effects = useRef<HTMLDivElement>(null)
  const [roamer, setRoamer] = useState<Roamer | null>(null)
  const [state, setState] = useState(world)

  useEffect(() => {
    const stop = onWorld(setState)
    // The stage may have counted this launch (and brought him back) before this subscribed.
    setState(world())
    applyMarks()
    return stop
  }, [])

  useEffect(() => {
    if (!canvas.current || !effects.current) return
    const created = Roamer.create(canvas.current, effects.current)
    setRoamer(created)
    const removeDevTools = import.meta.env.DEV ? installLifeDevTools(created) : undefined
    return () => {
      removeDevTools?.()
      created?.dispose()
    }
  }, [])

  useEffect(() => roamer?.setMood(mood), [roamer, mood])

  const { doodle } = state.marks
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {doodle && (
        <div className="absolute" style={{ left: doodle.x, bottom: doodle.y }} dangerouslySetInnerHTML={{ __html: doodleSvg(doodle.kind) }} />
      )}
      {state.away?.how === 'window' && (
        <div className="absolute right-0" style={{ top: 'calc(62% - 150px)' }} dangerouslySetInnerHTML={{ __html: crackSvg(3) }} />
      )}
      <canvas ref={canvas} className="absolute inset-0 block size-full" />
      <div ref={effects} className="absolute inset-0" />
    </div>
  )
}
