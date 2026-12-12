import { useEffect, useRef } from 'react'
import { Starfield } from '../space/starfield'

/** Deep space behind every screen: drifting, twinkling stars, shooting stars and a ringed planet. */
export function SpaceBackdrop() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!canvas.current) return
    const sky = new Starfield(canvas.current)
    return () => sky.dispose()
  }, [])

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 block size-full" />
}
