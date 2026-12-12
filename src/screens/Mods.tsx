import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, LoaderCircle, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { ModDetails, type ModKind, type ModSubject } from '../components/ModDetails'
import { InstallButton, JobMessage, ModIcon, ModrinthBrowser } from '../components/ModrinthBrowser'
import { Switch } from '../components/Switch'
import { modInfo } from '../data/modInfo'
import type { ModCard, ModFacts, ModrinthHit, ModsView } from '../native'
import { jarKey, modrinthKey, type ModsState } from '../state/useMods'
import { listNames, useModrinth } from '../state/useModrinth'

interface Props {
  mods: ModsState
  modCount: number
}

type Panel = 'installed' | 'browse'

const PANELS: { id: Panel; label: string }[] = [
  { id: 'installed', label: 'Installed' },
  { id: 'browse', label: 'Browse Modrinth' }
]

function SectionLabel({ children, note }: { children: string; note?: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className="text-[13px] font-bold tracking-[0.16em] text-gold">{children}</h2>
      {note && <span className="text-[13px] text-text-3">{note}</span>}
    </div>
  )
}

/** Installed and Browse Modrinth, in the same pill as the main tabs. Arrow keys move between them. */
function PanelTabs({ panel, onPanel }: { panel: Panel; onPanel: (panel: Panel) => void }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = (index + (event.key === 'ArrowRight' ? 1 : PANELS.length - 1)) % PANELS.length
    const target = PANELS[next]
    if (target) onPanel(target.id)
    buttons.current[next]?.focus()
  }
  return (
    <div role="tablist" aria-label="Mods" className="flex gap-1 rounded-xl border border-line bg-surface-2/75 p-1">
      {PANELS.map((p, i) => {
        const active = p.id === panel
        return (
          <button
            key={p.id}
            ref={(el) => {
              buttons.current[i] = el
            }}
            type="button"
            role="tab"
            id={`mods-tab-${p.id}`}
            aria-selected={active}
            aria-controls="mods-panel"
            tabIndex={active ? 0 : -1}
            onClick={() => onPanel(p.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`h-[38px] cursor-pointer rounded-[9px] px-5 text-sm font-semibold transition-colors ${active ? 'bg-surface-3 text-gold-bright' : 'text-text-2 hover:text-text'}`}
          >
            {p.label}
          </button>
        )
      })}
    </div>
  )
}

/** The plain-words line for a mod: the pack's own text first, else what the mod says about itself. */
function blurb(id: string | null, description: string | null | undefined, facts: ModFacts | undefined): string | null {
  const info = id ? modInfo(id) : undefined
  return info?.summary ?? facts?.description ?? description ?? null
}

interface TileProps {
  name: string
  version: string | null
  text: string | null
  icon: string | null
  tone?: 'teal' | 'gold'
  /** Under the text: a badge or a note. */
  extra?: ReactNode
  onOpen: () => void
  /** Smaller tiles for the long lists of performance mods and libraries. */
  small?: boolean
}

/** A mod in a grid: the whole tile opens its details. */
function Tile({ name, version, text, icon, tone, extra, onOpen, small = false }: TileProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${name}: details`}
      className={`group flex cursor-pointer items-start rounded-[14px] border border-line bg-surface-1 text-left transition-colors hover:border-white/14 hover:bg-[#111c1d] focus-visible:outline-2 focus-visible:outline-gold-bright ${small ? 'gap-3 p-3.5' : 'gap-3.5 p-4'}`}
    >
      <ModIcon url={icon} name={name} tone={tone} className={small ? 'size-9 rounded-[10px]' : 'size-11 rounded-xl'} />
      <span className="block min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={`min-w-0 truncate font-semibold text-text ${small ? 'text-[14px]' : 'text-[15px]'}`}>{name}</span>
          {version && <span className="shrink-0 text-xs text-text-3">{version}</span>}
          <ChevronRight aria-hidden="true" className="ml-auto size-4 shrink-0 self-center text-text-3 opacity-0 transition-opacity group-hover:opacity-100" strokeWidth={2} />
        </span>
        {text && <span className={`mt-1 line-clamp-2 block text-text-2 ${small ? 'text-[12.5px] leading-[18px]' : 'text-[13px] leading-[19px]'}`}>{text}</span>}
        {extra}
      </span>
    </button>
  )
}

interface RowProps {
  name: string
  version: string | null
  text: string | null
  icon: string | null
  /** A small line under the text, like what comes with it. */
  note?: string | null
  onOpen: () => void
  /** The row's own control, next to it: a switch or Remove. */
  control: ReactNode
}

/** A mod in a list with a control of its own: the text opens its details. */
function Row({ name, version, text, icon, note, onOpen, control }: RowProps) {
  return (
    <div className="group flex items-center gap-2 rounded-[14px] border border-line bg-surface-1 pr-4 transition-colors hover:border-white/14">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${name}: details`}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-[14px] py-3.5 pl-4 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gold-bright"
      >
        <ModIcon url={icon} name={name} className="size-10 rounded-[11px]" />
        <span className="block min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-[15px] font-semibold text-text">{name}</span>
            {version && <span className="text-xs text-text-3">{version}</span>}
          </span>
          {text && <span className="mt-0.5 line-clamp-2 block text-[13px] leading-[19px] text-text-2">{text}</span>}
          {note && <span className="mt-1 block text-xs text-text-3">{note}</span>}
        </span>
      </button>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3'
const SMALL_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-2.5'

/** Display names by card key, for what each mod needs and is needed by. */
function namesOf(view: ModsView | null, facts: Record<string, ModFacts>): Record<string, string> {
  const names: Record<string, string> = {}
  if (!view) return names
  for (const card of [...view.own, ...view.extras, ...view.inGame, ...view.always]) names[card.id] = card.name
  for (const m of view.modrinth) names[modrinthKey(m.projectId)] = m.name
  for (const path of view.playerJars) names[jarKey(path)] = facts[jarKey(path)]?.name ?? path.replace(/^mods\//, '')
  return names
}

/** The details subject for an installed mod, by its card key. */
function subjectFor(key: string, view: ModsView | null, facts: Record<string, ModFacts>): ModSubject | null {
  if (!view) return null
  const fromCard = (card: Pick<ModCard, 'id' | 'name' | 'version' | 'description' | 'projectId' | 'size'> & { updatedFrom?: string | null }, kind: ModKind): ModSubject => ({
    key: card.id,
    infoId: card.id,
    name: card.name,
    version: card.version,
    kind,
    description: card.description,
    projectId: card.projectId,
    iconUrl: null,
    size: card.size,
    updatedFrom: card.updatedFrom ?? null
  })
  const own = view.own.find((c) => c.id === key)
  if (own) return fromCard(own, 'own')
  const extra = view.extras.find((c) => c.id === key)
  if (extra) return fromCard(extra, 'extra')
  const inGame = view.inGame.find((c) => c.id === key)
  if (inGame) return fromCard(inGame, 'inGame')
  const always = view.always.find((c) => c.id === key)
  if (always) return fromCard(always, always.group === 'library' ? 'library' : 'performance')
  const fromModrinth = view.modrinth.find((m) => modrinthKey(m.projectId) === key)
  if (fromModrinth) {
    return {
      key,
      infoId: null,
      name: fromModrinth.name,
      version: fromModrinth.version,
      kind: fromModrinth.picked ? 'modrinth' : 'library-modrinth',
      description: null,
      projectId: fromModrinth.projectId,
      iconUrl: fromModrinth.iconUrl,
      size: null
    }
  }
  const path = view.playerJars.find((p) => jarKey(p) === key)
  if (path) {
    const jar = facts[key]
    return { key, infoId: null, name: jar?.name ?? path.replace(/^mods\//, ''), version: jar?.version ?? null, kind: 'jar', description: null, projectId: null, iconUrl: null, size: null }
  }
  return null
}

function subjectForHit(hit: ModrinthHit): ModSubject {
  return {
    key: modrinthKey(hit.projectId),
    infoId: null,
    name: hit.title,
    version: null,
    kind: 'browse',
    description: hit.description,
    projectId: hit.projectId,
    iconUrl: hit.iconUrl,
    size: null,
    hit
  }
}

export function Mods({ mods, modCount }: Props) {
  const { view, facts } = mods
  const [panel, setPanel] = useState<Panel>('installed')
  const browser = useModrinth(panel === 'browse')
  // Packs can forbid extra mods; then there's nothing to browse for.
  const canBrowse = !view || view.allowExtraMods
  const shown: Panel = canBrowse ? panel : 'installed'
  const fromModrinth = view?.modrinth ?? []
  const picked = fromModrinth.filter((m) => m.picked)
  const installedIds = new Set(fromModrinth.map((m) => m.projectId))
  const remove = (projectId: string) => {
    browser.forget(projectId)
    mods.remove(projectId)
  }

  // The details panel: an installed mod (by key) or a search result.
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [openHit, setOpenHit] = useState<ModrinthHit | null>(null)
  const names = useMemo(() => namesOf(view, facts), [view, facts])
  const subject = openHit ? subjectForHit(openHit) : openKey ? subjectFor(openKey, view, facts) : null
  const close = useCallback(() => {
    setOpenKey(null)
    setOpenHit(null)
  }, [])
  const openInstalled = (key: string) => {
    if (!subjectFor(key, view, facts)) return
    setOpenHit(null)
    setOpenKey(key)
  }
  const openResult = (hit: ModrinthHit) => {
    setOpenKey(null)
    setOpenHit(hit)
  }
  const iconOf = (key: string, fallback: string | null = null) => facts[key]?.icon ?? fallback

  const performance = view?.always.filter((m) => m.group !== 'library') ?? []
  const libraries = view?.always.filter((m) => m.group === 'library') ?? []

  // What the details panel's own control is: the switch, Install, or Remove.
  const detailsAction = (() => {
    if (!subject) return null
    if (subject.kind === 'browse' && subject.hit) {
      const hit = subject.hit
      return { action: <InstallButton hit={hit} job={browser.jobs[hit.projectId]} installed={installedIds.has(hit.projectId)} onInstall={() => browser.install(hit)} />, note: <JobMessage job={browser.jobs[hit.projectId]} /> }
    }
    if (subject.kind === 'extra') {
      const extra = view?.extras.find((e) => e.id === subject.key)
      if (!extra) return null
      return {
        action: (
          <>
            <Switch checked={extra.enabled} onChange={(on) => mods.toggle(extra.id, on)} label={extra.name} />
            <span className="text-[14px] text-text-2">{extra.enabled ? 'On' : 'Off'} · changes apply right away, or when you close Minecraft.</span>
          </>
        ),
        note: mods.error ? (
          <p role="alert" className="text-[13px] text-[#f2a3b4]">
            {mods.error}
          </p>
        ) : null
      }
    }
    if (subject.kind === 'modrinth' && subject.projectId) {
      const projectId = subject.projectId
      return { action: <RemoveButton name={subject.name} removing={mods.removing.includes(projectId)} onRemove={() => remove(projectId)} />, note: null }
    }
    return null
  })()

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-[30px] px-8 pb-8 pt-2">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-[44px] font-light leading-[52px] tracking-[-0.02em]">Mods</h1>
          <p className="mt-2 text-base text-text-2">
            {shown === 'browse'
              ? 'Add more from Modrinth. Click a mod to read all about it, then one click puts it in your mods folder.'
              : view?.installed
                ? `${modCount} mods, kept up to date automatically. Click any mod to see what it does.`
                : 'Kept up to date automatically.'}
          </p>
        </div>
        {canBrowse && <PanelTabs panel={shown} onPanel={setPanel} />}
      </header>

      <motion.div
        key={shown}
        id="mods-panel"
        role={canBrowse ? 'tabpanel' : undefined}
        aria-labelledby={canBrowse ? `mods-tab-${shown}` : undefined}
        className="flex flex-col gap-[30px]"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
      >
        {shown === 'browse' ? (
          <ModrinthBrowser browser={browser} installedIds={installedIds} onDetails={openResult} />
        ) : (
          <>
            {!view && <p className="text-sm text-text-2">Loading your mods…</p>}
            {view && !view.installed && (
              <p className="rounded-[14px] border border-line bg-surface-1 p-5 text-sm text-text-2">Your mods show up here once the launcher has downloaded the pack.</p>
            )}

            {view?.installed && view.own.length > 0 && (
              <section>
                <SectionLabel note="Made for CubeCraft">CUBE UTILITY MODS</SectionLabel>
                <div className={GRID}>
                  {view.own.map((mod) => (
                    <Tile
                      key={mod.id}
                      name={mod.name}
                      version={mod.version}
                      text={blurb(mod.id, mod.description, facts[mod.id])}
                      icon={iconOf(mod.id)}
                      tone="gold"
                      onOpen={() => openInstalled(mod.id)}
                      extra={
                        mod.updatedFrom && (
                          <span className="mt-2.5 inline-flex h-[22px] items-center rounded-md border border-green/50 px-2 text-xs font-semibold text-green">Updated from {mod.updatedFrom}</span>
                        )
                      }
                    />
                  ))}
                </div>
              </section>
            )}

            {view?.installed && view.extras.length > 0 && (
              <section>
                <SectionLabel>EXTRAS · YOU CHOOSE</SectionLabel>
                <div className="flex flex-col gap-2">
                  {view.extras.map((mod) => (
                    <Row
                      key={mod.id}
                      name={mod.name}
                      version={mod.version}
                      text={blurb(mod.id, mod.description, facts[mod.id])}
                      icon={iconOf(mod.id)}
                      note={mod.needs.length > 0 ? `Comes with ${listNames(mod.needs)}` : null}
                      onOpen={() => openInstalled(mod.id)}
                      control={<Switch checked={mod.enabled} onChange={(on) => mods.toggle(mod.id, on)} label={mod.name} />}
                    />
                  ))}
                </div>
                <p className="mt-2.5 text-[13px] text-text-3">Changes apply right away, or when you close Minecraft if it’s running.</p>
                {mods.error && (
                  <p role="alert" className="mt-1.5 text-[13px] text-[#f2a3b4]">
                    {mods.error}
                  </p>
                )}
              </section>
            )}

            {view?.installed && view.inGame.length > 0 && (
              <section>
                <SectionLabel>GET MORE · IN THE GAME</SectionLabel>
                <div className={GRID}>
                  {view.inGame.map((mod) => {
                    const getMore = modInfo(mod.id)?.getMore
                    return (
                      <Tile
                        key={mod.id}
                        name={mod.name}
                        version={mod.version}
                        text={blurb(mod.id, mod.description, facts[mod.id])}
                        icon={iconOf(mod.id)}
                        onOpen={() => openInstalled(mod.id)}
                        extra={getMore && <span className="mt-1.5 block text-xs text-text-3">In Get more as “{getMore}”</span>}
                      />
                    )
                  })}
                </div>
                <p className="mt-3 flex items-start gap-2 text-[13px] text-text-3">
                  <Sparkles aria-hidden="true" className="mt-px size-4 shrink-0 text-gold" strokeWidth={1.6} />
                  <span>Already installed and waiting. In Minecraft, press Right Shift and open Get more to switch one on, with no restart.</span>
                </p>
              </section>
            )}

            {picked.length > 0 && (
              <section>
                <SectionLabel>FROM MODRINTH</SectionLabel>
                <div className="flex flex-col gap-2">
                  {picked.map((mod) => {
                    const key = modrinthKey(mod.projectId)
                    const libraries = fromModrinth.filter((m) => !m.picked && m.neededBy.includes(mod.name)).map((m) => m.name)
                    return (
                      <Row
                        key={mod.projectId}
                        name={mod.name}
                        version={mod.version}
                        text={facts[key]?.description ?? null}
                        icon={iconOf(key, mod.iconUrl)}
                        note={libraries.length > 0 ? `Comes with ${listNames(libraries)}` : null}
                        onOpen={() => openInstalled(key)}
                        control={<RemoveButton name={mod.name} removing={mods.removing.includes(mod.projectId)} onRemove={() => remove(mod.projectId)} />}
                      />
                    )
                  })}
                </div>
                <p className="mt-2.5 text-[13px] text-text-3">You added these from Modrinth. The pack doesn’t update them, and if it ever includes one itself, its copy takes over.</p>
                {mods.removeError && (
                  <p role="alert" className="mt-1.5 text-[13px] text-[#f2a3b4]">
                    {mods.removeError}
                  </p>
                )}
              </section>
            )}

            {view?.installed && performance.length > 0 && (
              <section>
                <SectionLabel note="Always on: they keep the game fast">PERFORMANCE</SectionLabel>
                <div className={SMALL_GRID}>
                  {performance.map((mod) => (
                    <Tile key={mod.id} small name={mod.name} version={mod.version} text={blurb(mod.id, mod.description, facts[mod.id])} icon={iconOf(mod.id)} onOpen={() => openInstalled(mod.id)} />
                  ))}
                </div>
              </section>
            )}

            {view?.installed && libraries.length > 0 && (
              <section>
                <SectionLabel note="Always on: the other mods need them to run">LIBRARIES</SectionLabel>
                <div className={SMALL_GRID}>
                  {libraries.map((mod) => (
                    <Tile key={mod.id} small name={mod.name} version={mod.version} text={blurb(mod.id, mod.description, facts[mod.id])} icon={iconOf(mod.id)} onOpen={() => openInstalled(mod.id)} />
                  ))}
                </div>
              </section>
            )}

            {view && (view.playerJars.length > 0 || view.disabledJars.length > 0) && (
              <section>
                <SectionLabel>YOUR EXTRA MODS</SectionLabel>
                <div className="flex flex-col gap-2">
                  {view.playerJars.map((path) => {
                    const key = jarKey(path)
                    const jar = facts[key]
                    const file = path.replace(/^mods\//, '')
                    return (
                      <Row
                        key={path}
                        name={jar?.name ?? file}
                        version={jar?.version ?? null}
                        text={jar?.description ?? null}
                        icon={jar?.icon ?? null}
                        note={jar?.name ? file : null}
                        onOpen={() => openInstalled(key)}
                        control={
                          <span role="img" aria-label="Not checked by the pack" title="Not checked by the pack">
                            <TriangleAlert aria-hidden="true" className="size-4 text-gold" />
                          </span>
                        }
                      />
                    )
                  })}
                </div>
                <p className="mt-2.5 text-[13px] text-text-3">
                  {view.disabledJars.length > 0
                    ? `This pack doesn’t allow extra mods, so ${listNames(view.disabledJars)} moved to the mods-disabled folder.`
                    : 'You added these yourself. They stay installed, but the pack doesn’t check them, so they might not work with it.'}
                </p>
              </section>
            )}
          </>
        )}
      </motion.div>

      <AnimatePresence>
        {subject && (
          <ModDetails key="mod-details" subject={subject} facts={facts} names={names} onOpen={openInstalled} onClose={close} action={detailsAction?.action} actionNote={detailsAction?.note} />
        )}
      </AnimatePresence>
    </div>
  )
}

function RemoveButton({ name, removing, onRemove }: { name: string; removing: boolean; onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      disabled={removing}
      aria-label={`Remove ${name}`}
      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-[10px] border border-white/10 bg-surface-2 px-3.5 text-sm text-text-2 enabled:hover:border-white/20 enabled:hover:text-text disabled:cursor-wait disabled:opacity-70"
    >
      {removing ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-gold" /> : <Trash2 aria-hidden="true" className="size-4 text-gold" strokeWidth={1.6} />}
      {removing ? 'Removing' : 'Remove'}
    </button>
  )
}
