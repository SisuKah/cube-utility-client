import { useCallback, useEffect, useState } from 'react'
import { alwaysOn, defaultExtras, extraMods, inGameMods, ownMods, sampleModFacts, sampleModrinthInstalls } from '../data/pack'
import { inApp, launcher, modrinth, type ModFacts, type ModsView } from '../native'

export interface ModsState {
  view: ModsView | null
  /** What each installed mod's jar says about itself (icons, authors, links), by card key. */
  facts: Record<string, ModFacts>
  /** Switches an optional mod on or off. */
  toggle: (id: string, on: boolean) => void
  error: string
  /** Removes a mod installed from Modrinth, with the libraries only it needed. */
  remove: (projectId: string) => void
  /** Mods being removed right now. */
  removing: string[]
  removeError: string
}

/** The keys the Mods screen and mod_facts.rs share for mods that aren't the pack's own. */
export const modrinthKey = (projectId: string) => `modrinth:${projectId}`
export const jarKey = (path: string) => `jar:${path}`

/** The Mods screen's data: the installed pack in the app, sample data in the browser preview. */
export function useMods(): ModsState {
  return inApp ? useAppMods() : useDemoMods()
}

function useAppMods(): ModsState {
  const [view, setView] = useState<ModsView | null>(null)
  const [facts, setFacts] = useState<Record<string, ModFacts>>({})
  const [error, setError] = useState('')

  // Fetch now, and again whenever the pack changes (an update, or a switch applied). The jars'
  // own facts come separately: Rust reads each jar once, so later loads cost almost nothing.
  useEffect(() => {
    let alive = true
    let stop: (() => void) | undefined
    const load = () => {
      launcher
        .modsView()
        .then((next) => alive && setView(next))
        .catch(() => {})
      launcher
        .modDetails()
        .then((next) => alive && setFacts(next))
        .catch(() => {})
    }
    launcher
      .onPackInfo(() => load())
      .then((unlisten) => (alive ? (stop = unlisten) : unlisten()))
      .catch(() => {})
    load()
    return () => {
      alive = false
      stop?.()
    }
  }, [])

  const toggle = useCallback((id: string, on: boolean) => {
    setError('')
    // Show the switch moved right away; the sync installs or removes the mod.
    setView((current) => current && { ...current, extras: current.extras.map((e) => (e.id === id ? { ...e, enabled: on } : e)) })
    launcher.setModEnabled(id, on).catch((reason: unknown) => {
      setError(String(reason))
      setView((current) => current && { ...current, extras: current.extras.map((e) => (e.id === id ? { ...e, enabled: !on } : e)) })
    })
  }, [])

  const [removing, setRemoving] = useState<string[]>([])
  const [removeError, setRemoveError] = useState('')
  const remove = useCallback((projectId: string) => {
    setRemoveError('')
    setRemoving((current) => [...current, projectId])
    // The list reloads on its own once Rust reports the mods folder changed.
    modrinth
      .remove(projectId)
      .catch((reason: unknown) => setRemoveError(String(reason)))
      .finally(() => setRemoving((current) => current.filter((id) => id !== projectId)))
  }, [])

  return { view, facts, toggle, error, remove, removing, removeError }
}

function useDemoMods(): ModsState {
  const [enabled, setEnabled] = useState(defaultExtras)
  const [removed, setRemoved] = useState<string[]>([])
  const sizeOf = (id: string) => 40_000 + ((id.length * 7919) % 900) * 1000
  // A removed sample mod takes the sample library that only it needed with it.
  const removedNames = sampleModrinthInstalls.filter((m) => removed.includes(m.projectId)).map((m) => m.name)
  const view: ModsView = {
    installed: true,
    own: ownMods.map((mod) => ({
      id: mod.id,
      name: mod.name,
      version: mod.version,
      description: mod.description,
      updatedFrom: mod.updatedFrom ?? null,
      group: 'own',
      projectId: mod.id.startsWith('cubecraft-') ? `demo-${mod.id}` : null,
      size: sizeOf(mod.id)
    })),
    extras: extraMods.map((mod) => ({
      id: mod.id,
      name: mod.name,
      version: mod.version,
      description: mod.description,
      enabled: Boolean(enabled[mod.id]),
      needs: mod.needs ?? [],
      projectId: `demo-${mod.id}`,
      size: sizeOf(mod.id)
    })),
    inGame: inGameMods.map((mod) => ({ ...mod, updatedFrom: null, projectId: `demo-${mod.id}`, size: sizeOf(mod.id) })),
    always: alwaysOn.map((mod) => ({ ...mod, updatedFrom: null, projectId: `demo-${mod.id}`, size: sizeOf(mod.id) })),
    modrinth: sampleModrinthInstalls.filter((m) => !removed.includes(m.projectId) && !m.neededBy.some((name) => removedNames.includes(name))),
    playerJars: ['mods/my-test-mod-1.0.jar'],
    disabledJars: [],
    allowExtraMods: true
  }
  const toggle = useCallback((id: string, on: boolean) => setEnabled((current) => ({ ...current, [id]: on })), [])
  const remove = useCallback((projectId: string) => setRemoved((current) => [...current, projectId]), [])
  return { view, facts: sampleModFacts, toggle, error: '', remove, removing: [], removeError: '' }
}

/** How many mods the view installs: own, in-game, always-on, the extras that are on and their libraries. */
export function countMods(view: ModsView): number {
  const on = view.extras.filter((e) => e.enabled)
  return view.own.length + view.inGame.length + view.always.length + on.length + new Set(on.flatMap((e) => e.needs)).size
}
