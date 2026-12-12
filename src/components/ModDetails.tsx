import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { BookOpen, Bug, CodeXml, ExternalLink, Globe, LoaderCircle, MessageCircle, RotateCw, X } from 'lucide-react'
import { modInfo } from '../data/modInfo'
import { inApp, launcher, modrinth, type ModFacts, type ModrinthHit, type ModrinthProject } from '../native'
import { listNames, useModrinthProject } from '../state/useModrinth'
import { Markdown } from './Markdown'
import { compact, ModIcon } from './ModrinthBrowser'

/** What a mod is to the player, for the label under its name. */
export type ModKind = 'own' | 'extra' | 'inGame' | 'performance' | 'library' | 'modrinth' | 'library-modrinth' | 'jar' | 'browse'

/** Everything the screen knows about a mod before asking anyone. */
export interface ModSubject {
  /** Its card key: the pack's id, `modrinth:<project>` or `jar:mods/<file>`. */
  key: string
  /** The id the curated text is keyed by (the pack's id), when it's a pack mod. */
  infoId: string | null
  name: string
  version: string | null
  kind: ModKind
  /** The pack's or Modrinth's one-line description. */
  description: string | null
  projectId: string | null
  /** Modrinth's icon, for mods whose jar has none (or that aren't installed). */
  iconUrl: string | null
  /** The jar's size in bytes. */
  size: number | null
  updatedFrom?: string | null
  /** A search result: who made it and how often it was downloaded. */
  hit?: ModrinthHit
}

const KIND_LABEL: Record<ModKind, string> = {
  own: 'Cube Utility mod',
  extra: 'Extra · you choose',
  inGame: 'Get more · in the game',
  performance: 'Performance · always on',
  library: 'Library · always on',
  modrinth: 'From Modrinth · you added it',
  'library-modrinth': 'From Modrinth · came with another mod',
  jar: 'You put it in the mods folder',
  browse: 'On Modrinth'
}

const SIDE_LABEL: Record<string, string> = { required: 'needed', optional: 'optional', unsupported: 'not needed' }

const dateFormat = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric' })

export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatDate(iso: string): string | null {
  const time = Date.parse(iso)
  return Number.isNaN(time) ? null : dateFormat.format(time)
}

function titleCase(word: string): string {
  return word.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

/** Opens a page in the player's browser through the launcher, or a new tab in the browser preview. */
export function openExternal(url: string): void {
  if (!url.startsWith('https://')) return
  if (inApp) void launcher.openLink(url).catch(() => {})
  else window.open(url, '_blank', 'noopener,noreferrer')
}

function openModrinthPage(projectId: string): void {
  if (inApp) void modrinth.openPage(projectId).catch(() => {})
  else window.open(`https://modrinth.com/mod/${projectId}`, '_blank', 'noopener,noreferrer')
}

function Label({ children }: { children: string }) {
  return <h3 className="mb-2.5 text-[12px] font-bold tracking-[0.16em] text-gold">{children}</h3>
}

interface Props {
  subject: ModSubject
  facts: Record<string, ModFacts>
  /** Display names by card key, for what it needs and what needs it. */
  names: Record<string, string>
  /** Opens another installed mod's details (from its chip under Needs). */
  onOpen: (key: string) => void
  onClose: () => void
  /** The mod's own control: a switch, Install or Remove. */
  action?: ReactNode
  /** A line under the action: what an install did, why a switch failed. */
  actionNote?: ReactNode
}

/**
 * A mod's details, in a panel that slides in from the right: what it does in plain words, then
 * the facts (version, size, license, who made it), what it needs, its links, and for mods on
 * Modrinth their pictures, numbers and whole page. Escape or a click outside closes it.
 */
export function ModDetails({ subject, facts, names, onOpen, onClose, action, actionNote }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const jar = facts[subject.key]
  const info = subject.infoId ? modInfo(subject.infoId) : undefined
  const { project, loading, error, retry } = useModrinthProject(subject.projectId)

  // Escape closes; focus moves into the panel and back to where it was when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    closeButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      before?.focus?.()
    }
  }, [onClose])

  // A new mod opened from a chip starts at the top.
  useEffect(() => {
    panel.current?.scrollTo({ top: 0 })
  }, [subject.key])

  const authors = jar?.authors.length ? jar.authors : project?.team.length ? project.team : subject.hit?.author ? [subject.hit.author] : []
  const ownWords = jar?.description ?? subject.description ?? project?.description ?? null
  const icon = jar?.icon ?? subject.iconUrl ?? project?.iconUrl ?? null
  const version = subject.version ?? jar?.version ?? null

  return createPortal(
    <>
      <motion.div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-0 top-[76px] z-40 bg-[#050a0b]/55 backdrop-blur-[2px]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mod-details-title"
        className="fixed bottom-0 right-0 top-[76px] z-50 flex w-[min(540px,100vw)] flex-col rounded-tl-[22px] border-l border-t border-line-strong bg-[#0c1516]/97 shadow-[-24px_0_60px_rgb(0_0_0/0.45)] backdrop-blur-md"
        initial={{ x: 40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: 40, opacity: 0 }}
        transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <header className="flex shrink-0 items-start gap-4 border-b border-line px-6 pb-5 pt-6">
          <ModIcon url={icon} name={subject.name} tone={subject.kind === 'own' ? 'gold' : 'teal'} className="size-16 rounded-2xl text-lg" />
          <div className="min-w-0 flex-1">
            <h2 id="mod-details-title" className="text-[22px] font-semibold leading-tight tracking-[-0.01em] wrap-anywhere">
              {subject.name}
            </h2>
            <p className="mt-1 text-[13px] text-text-3">
              {[version && `Version ${version}`, KIND_LABEL[subject.kind]].filter(Boolean).join(' · ')}
            </p>
            {authors.length > 0 && <p className="mt-0.5 truncate text-[13px] text-text-2">by {listNames(authors)}</p>}
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            aria-label="Close the details"
            className="-mr-2 -mt-1 grid size-9 shrink-0 cursor-pointer place-items-center rounded-[10px] text-text-3 transition-colors hover:bg-white/6 hover:text-text focus-visible:outline-2 focus-visible:outline-gold-bright"
          >
            <X aria-hidden="true" className="size-5" strokeWidth={1.8} />
          </button>
        </header>

        <div ref={panel} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-5">
          {(action || actionNote) && (
            <div className="mb-6 flex flex-col gap-2">
              {action && <div className="flex flex-wrap items-center gap-3">{action}</div>}
              {actionNote}
            </div>
          )}

          <section className="mb-6">
            <Label>WHAT IT DOES</Label>
            {info ? (
              <>
                <p className="text-[15px] leading-[23px] text-text">{info.summary}</p>
                {info.about.length > 0 && (
                  <ul className="mt-3 flex flex-col gap-2">
                    {info.about.map((point) => (
                      <li key={point} className="flex gap-2.5 text-[14px] leading-[21px] text-text-2">
                        <span aria-hidden="true" className="mt-[9px] size-1.5 shrink-0 rounded-full bg-gold/70" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {info.getMore && subject.kind === 'inGame' && (
                  <p className="mt-3 rounded-xl border border-gold/20 bg-gold/[0.06] px-3.5 py-2.5 text-[13px] leading-[19px] text-[#d9c49b]">
                    It comes with the client, asleep until you switch it on. In Minecraft, press Right Shift, open Get more and press Get next to{' '}
                    <span className="font-semibold">{info.getMore}</span>: it’s on straight away, with no restart.
                  </p>
                )}
              </>
            ) : ownWords ? (
              <p className="text-[15px] leading-[23px] text-text">{ownWords}</p>
            ) : (
              <p className="text-[14px] text-text-3">{loading ? 'Asking Modrinth…' : 'This mod doesn’t say what it does.'}</p>
            )}
          </section>

          {info && ownWords && ownWords !== info.summary && (
            <section className="mb-6">
              <Label>IN ITS AUTHOR’S WORDS</Label>
              <p className="text-[13px] leading-[20px] text-text-2">{ownWords}</p>
            </section>
          )}

          <Facts subject={subject} jar={jar} project={project} />

          <Needs subject={subject} jar={jar} project={project} names={names} onOpen={onOpen} />

          <Links subject={subject} jar={jar} project={project} />

          {subject.projectId && <ModrinthPart project={project} loading={loading} error={error} retry={retry} full={subject.kind === 'browse'} />}
        </div>
      </motion.div>
    </>,
    document.body
  )
}

function Facts({ subject, jar, project }: { subject: ModSubject; jar: ModFacts | undefined; project: ModrinthProject | null }) {
  const rows: [string, string][] = []
  const version = subject.version ?? jar?.version
  if (version) rows.push(['Version', subject.updatedFrom ? `${version} (updated from ${subject.updatedFrom})` : version])
  if (subject.kind === 'browse' && project?.version) rows.push(['Installs', `${project.version.number}${project.version.kind !== 'release' ? ` (${project.version.kind})` : ''}`])
  if (subject.size) rows.push(['Size', formatSize(subject.size)])
  const license = jar?.license ?? project?.license?.name ?? project?.license?.id
  if (license) rows.push(['License', license])
  if (jar?.contributors.length) rows.push(['Helped by', listNames(jar.contributors)])
  const downloads = project?.downloads ?? subject.hit?.downloads
  if (downloads) rows.push(['Downloads', `${compact.format(downloads)} on Modrinth`])
  if (project?.followers) rows.push(['Followers', compact.format(project.followers)])
  const updated = project && formatDate(project.updated)
  if (updated) rows.push(['Last updated', updated])
  const published = project && formatDate(project.published)
  if (published && subject.kind === 'browse') rows.push(['First released', published])
  if (project && subject.kind === 'browse' && project.clientSide) {
    rows.push(['Runs on', `your game: ${SIDE_LABEL[project.clientSide] ?? project.clientSide} · servers: ${SIDE_LABEL[project.serverSide] ?? project.serverSide}`])
  }
  if (jar?.modId) rows.push(['Mod ID', jar.modId])
  if (subject.key.startsWith('jar:')) rows.push(['File', subject.key.slice('jar:mods/'.length)])
  if (rows.length === 0) return null
  return (
    <section className="mb-6">
      <Label>DETAILS</Label>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 rounded-[14px] border border-line bg-surface-1/70 px-4 py-3.5 text-[13px] leading-[19px]">
        {rows.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-text-3">{name}</dt>
            <dd className="min-w-0 text-[#d6dfde] wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {project && project.categories.length > 0 && (
        <ul aria-label="Categories" className="mt-3 flex flex-wrap gap-1.5">
          {project.categories.map((category) => (
            <li key={category} className="inline-flex h-[26px] items-center rounded-lg border border-white/6 bg-surface-2 px-2.5 text-[12px] text-[#c9d3d2]">
              {titleCase(category)}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const CHIP = 'inline-flex h-[28px] items-center rounded-lg border border-white/6 bg-surface-2 px-2.5 text-[12px] text-[#c9d3d2]'
const CHIPS_SHOWN = 12

function Chips({ keys, names, onOpen }: { keys: string[]; names: Record<string, string>; onOpen: (key: string) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? keys : keys.slice(0, CHIPS_SHOWN)
  return (
    <ul className="flex flex-wrap gap-1.5">
      {shown.map((key) => (
        <li key={key}>
          {names[key] ? (
            <button type="button" onClick={() => onOpen(key)} className={`${CHIP} cursor-pointer transition-colors hover:border-gold/40 hover:text-gold-bright focus-visible:outline-2 focus-visible:outline-gold-bright`}>
              {names[key]}
            </button>
          ) : (
            // A mod the pack only installs with another one that's switched off: nothing to open.
            <span className={CHIP}>{key.replace(/^(modrinth|jar):(mods\/)?/, '')}</span>
          )}
        </li>
      ))}
      {keys.length > shown.length && (
        <li>
          <button type="button" onClick={() => setAll(true)} className={`${CHIP} cursor-pointer text-gold-bright hover:border-gold/40`}>
            {keys.length - shown.length} more
          </button>
        </li>
      )}
    </ul>
  )
}

function Needs({ subject, jar, project, names, onOpen }: { subject: ModSubject; jar: ModFacts | undefined; project: ModrinthProject | null; names: Record<string, string>; onOpen: (key: string) => void }) {
  if (subject.kind === 'browse') {
    const needs = project?.version?.needs ?? []
    if (needs.length === 0) return null
    const where = { inPack: 'in the pack', installed: 'you have it', available: 'installs with it' } as const
    return (
      <section className="mb-6">
        <Label>NEEDS</Label>
        <ul className="flex flex-wrap gap-1.5">
          {needs.map((need) => (
            <li key={need.projectId} className={CHIP}>
              {need.title}
              <span className={`ml-1.5 ${need.status === 'available' ? 'text-gold-bright' : 'text-text-3'}`}>· {where[need.status]}</span>
            </li>
          ))}
        </ul>
      </section>
    )
  }
  if (!jar || (jar.needs.length === 0 && jar.neededBy.length === 0)) return null
  return (
    <section className="mb-6 flex flex-col gap-4">
      {jar.needs.length > 0 && (
        <div>
          <Label>NEEDS</Label>
          <Chips keys={jar.needs} names={names} onOpen={onOpen} />
        </div>
      )}
      {jar.neededBy.length > 0 && (
        <div>
          <Label>{`NEEDED BY ${jar.neededBy.length === 1 ? 'ONE MOD' : `${jar.neededBy.length} MODS`}`}</Label>
          <Chips keys={jar.neededBy} names={names} onOpen={onOpen} />
        </div>
      )}
    </section>
  )
}

function Links({ subject, jar, project }: { subject: ModSubject; jar: ModFacts | undefined; project: ModrinthProject | null }) {
  const links: { label: string; url?: string; icon: ReactNode; onClick: () => void }[] = []
  const seen = new Set<string>()
  const add = (label: string, url: string | null | undefined, icon: ReactNode) => {
    if (!url || seen.has(url.replace(/\/$/, ''))) return
    seen.add(url.replace(/\/$/, ''))
    links.push({ label, url, icon, onClick: () => openExternal(url) })
  }
  const iconClass = 'size-4 text-gold'
  if (subject.projectId) {
    const projectId = subject.projectId
    links.push({ label: 'Modrinth page', icon: <ExternalLink aria-hidden="true" className={iconClass} strokeWidth={1.7} />, onClick: () => openModrinthPage(projectId) })
  }
  for (const link of project?.links ?? []) {
    const icon = link.kind === 'issues' ? <Bug aria-hidden="true" className={iconClass} strokeWidth={1.7} /> : link.kind === 'wiki' ? <BookOpen aria-hidden="true" className={iconClass} strokeWidth={1.7} /> : link.kind === 'discord' ? <MessageCircle aria-hidden="true" className={iconClass} strokeWidth={1.7} /> : <CodeXml aria-hidden="true" className={iconClass} strokeWidth={1.7} />
    add(link.kind === 'source' ? 'Source code' : link.kind === 'issues' ? 'Report a problem' : link.kind === 'wiki' ? 'Wiki' : 'Discord', link.url, icon)
  }
  add('Source code', jar?.sources, <CodeXml aria-hidden="true" className={iconClass} strokeWidth={1.7} />)
  add('Report a problem', jar?.issues, <Bug aria-hidden="true" className={iconClass} strokeWidth={1.7} />)
  // A homepage that's just the Modrinth page again isn't worth a second button.
  if (!(subject.projectId && jar?.homepage?.includes('modrinth.com/mod/'))) add('Homepage', jar?.homepage, <Globe aria-hidden="true" className={iconClass} strokeWidth={1.7} />)
  if (links.length === 0) return null
  return (
    <section className="mb-6">
      <Label>LINKS</Label>
      <div className="flex flex-wrap gap-2">
        {links.map((link) => (
          <button
            key={link.label + (link.url ?? '')}
            type="button"
            onClick={link.onClick}
            title={link.url}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[10px] border border-white/10 bg-surface-2 px-3.5 text-[13px] font-semibold text-text-2 transition-colors hover:border-white/20 hover:text-text focus-visible:outline-2 focus-visible:outline-gold-bright"
          >
            {link.icon}
            {link.label}
            <span className="sr-only">(opens your browser)</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/** Modrinth's part: pictures, and the project's whole page (folded for installed mods). */
function ModrinthPart({ project, loading, error, retry, full }: { project: ModrinthProject | null; loading: boolean; error: string; retry: () => void; full: boolean }) {
  const [open, setOpen] = useState(full)
  if (loading && !project) {
    return (
      <p role="status" className="flex items-center gap-2 text-[13px] text-text-3">
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-gold" />
        Loading its Modrinth page…
      </p>
    )
  }
  if (error && !project) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-text-3">
        <span>Couldn’t load its Modrinth page. {error}</span>
        <button type="button" onClick={retry} className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-gold-bright hover:text-[#f1d7a6]">
          <RotateCw aria-hidden="true" className="size-3.5" />
          Try again
        </button>
      </p>
    )
  }
  if (!project) return null
  const body = project.body.trim()
  return (
    <>
      {project.gallery.length > 0 && (
        <section className="mb-6">
          <Label>PICTURES</Label>
          <ul className="grid grid-cols-2 gap-2">
            {project.gallery.slice(0, 6).map((image) => (
              <li key={image.url}>
                <button
                  type="button"
                  onClick={() => openExternal(image.url)}
                  title={image.description ?? image.title ?? 'Open the picture'}
                  className="group block w-full cursor-pointer overflow-hidden rounded-xl border border-line bg-surface-2 text-left focus-visible:outline-2 focus-visible:outline-gold-bright"
                >
                  <img src={image.url} alt={image.title ?? ''} loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                  {image.title && <span className="block truncate px-2.5 py-1.5 text-[12px] text-text-3">{image.title}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {body && (
        <section>
          <Label>ITS MODRINTH PAGE</Label>
          {open ? (
            <Markdown source={body} onOpenLink={openExternal} />
          ) : (
            <div className="relative max-h-[180px] overflow-hidden" inert>
              <Markdown source={body} onOpenLink={openExternal} />
              <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-[#0c1516] to-transparent" />
            </div>
          )}
          {!open && (
            <button type="button" onClick={() => setOpen(true)} className="mt-2 cursor-pointer text-[13px] font-semibold text-gold-bright hover:text-[#f1d7a6]">
              Read all of it
            </button>
          )}
        </section>
      )}
    </>
  )
}
