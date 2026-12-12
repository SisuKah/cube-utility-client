import { Fragment, type ReactNode } from 'react'
import { ExternalLink, Image } from 'lucide-react'

// A small Markdown renderer for Modrinth's project pages. It builds React elements itself and
// never inserts HTML: what HTML the page has is turned into Markdown first (pictures, links,
// line breaks, bold) and every other tag is dropped. Links open in the player's browser through
// the launcher (https only); pictures show only from Modrinth's own CDN, which the window's
// content policy allows, and anything else becomes a link to it.

const PICTURE_ORIGIN = 'https://cdn.modrinth.com/'
/** Long pages are cut here; the full page is a click away on Modrinth. */
const MAX_BLOCKS = 300

interface Props {
  source: string
  onOpenLink: (url: string) => void
}

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'rule' }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'", mdash: '—', ndash: '–', hellip: '…', copy: '©' }

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return match ? (match[2] ?? match[3] ?? match[4] ?? null) : null
}

/** Turns the HTML a project page may hold into Markdown, and drops the tags it doesn't need. */
export function htmlToMarkdown(source: string): string {
  return (
    source
      .replace(/\r\n?/g, '\n')
      .replace(/<!--[\s\S]*?-->/g, '')
      // Pictures and links keep their address; everything inside a link is reduced to its text.
      .replace(/<img\b[^>]*>/gi, (tag) => {
        const src = attribute(tag, 'src')
        return src ? `![${(attribute(tag, 'alt') ?? '').replace(/[[\]]/g, '')}](${src})` : ''
      })
      .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_all, attrs: string, inner: string) => {
        const href = attribute(` ${attrs}`, 'href')
        const text = inner.replace(/<[^>]+>/g, '').trim()
        if (!href) return text
        // A picture that's a link stays a picture followed by the link.
        if (/!\[[^\]]*\]\([^)]*\)/.test(inner) && !text) return `${inner.trim()} [${href}](${href})`
        return text ? `[${text.replace(/[[\]]/g, '')}](${href})` : inner
      })
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_all, level: string, inner: string) => `\n\n${'#'.repeat(Number(level))} ${inner.replace(/<[^>]+>/g, '').trim()}\n\n`)
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<\/?(p|div|center|ul|ol|table|tr|section|details|summary|blockquote)\b[^>]*>/gi, '\n\n')
      .replace(/<\/?(b|strong)\b[^>]*>/gi, '**')
      .replace(/<\/?(i|em)\b[^>]*>/gi, '*')
      .replace(/<\/?(code|kbd)\b[^>]*>/gi, '`')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/&(#?[a-z0-9]+);/gi, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
  )
}

const LIST_ITEM = /^\s{0,8}([-*+]|\d{1,3}[.)])\s+(.*)$/

/** Splits Markdown into blocks: headings, paragraphs, lists, quotes, code and rules. */
export function parseBlocks(markdown: string): Block[] {
  const lines = htmlToMarkdown(markdown).split('\n')
  const blocks: Block[] = []
  let paragraph: string[] = []
  const flush = () => {
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim()
    if (text) blocks.push({ kind: 'paragraph', text })
    paragraph = []
  }
  for (let i = 0; i < lines.length && blocks.length < MAX_BLOCKS; i++) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()
    if (/^(```|~~~)/.test(trimmed)) {
      flush()
      const fence = trimmed.slice(0, 3)
      const code: string[] = []
      for (i++; i < lines.length && !(lines[i] ?? '').trim().startsWith(fence); i++) code.push(lines[i] ?? '')
      blocks.push({ kind: 'code', text: code.join('\n').replace(/\s+$/, '') })
      continue
    }
    if (!trimmed) {
      flush()
      continue
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(trimmed)
    if (heading) {
      flush()
      if (heading[2]) blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: heading[2] })
      continue
    }
    if (/^([-*_])(\s*\1){2,}$/.test(trimmed)) {
      flush()
      blocks.push({ kind: 'rule' })
      continue
    }
    if (trimmed.startsWith('>')) {
      flush()
      const quote: string[] = []
      for (; i < lines.length && (lines[i] ?? '').trim().startsWith('>'); i++) quote.push((lines[i] ?? '').trim().replace(/^>\s?/, ''))
      i--
      blocks.push({ kind: 'quote', text: quote.join(' ') })
      continue
    }
    const item = LIST_ITEM.exec(line)
    if (item) {
      flush()
      const ordered = /\d/.test(item[1] ?? '')
      const items: string[] = []
      for (; i < lines.length; i++) {
        const next = LIST_ITEM.exec(lines[i] ?? '')
        if (next) items.push(next[2] ?? '')
        else if ((lines[i] ?? '').trim() && /^\s{2,}/.test(lines[i] ?? '') && items.length > 0) items[items.length - 1] += ` ${(lines[i] ?? '').trim()}`
        else break
      }
      i--
      blocks.push({ kind: 'list', ordered, items })
      continue
    }
    if (trimmed.startsWith('|')) {
      // Tables become lines of text: cells joined with dots, the |---| rows dropped.
      flush()
      if (!/^\|?[\s:|-]+\|?$/.test(trimmed)) {
        const cells = trimmed.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter(Boolean)
        if (cells.length > 0) blocks.push({ kind: 'paragraph', text: cells.join(' · ') })
      }
      continue
    }
    paragraph.push(trimmed)
  }
  flush()
  return blocks
}

// Inline Markdown, earliest match first: pictures, links, autolinks, plain addresses, code,
// bold, strikethrough and italics.
const INLINE = new RegExp(
  [
    String.raw`!\[(?<alt>[^\]]*)\]\((?<src>[^)\s]+)(?:\s+"[^"]*")?\)`,
    String.raw`\[(?<label>(?:[^[\]]|\[[^\]]*\])*)\]\((?<href>[^)\s]+)(?:\s+"[^"]*")?\)`,
    String.raw`<(?<auto>https?:\/\/[^>\s]+)>`,
    String.raw`(?<bare>https:\/\/[^\s<>()[\]]+[^\s<>()[\].,;:!?'"])`,
    String.raw`\x60(?<code>[^\x60]+)\x60`,
    String.raw`\*\*(?<strong>[^*]+(?:\*(?!\*)[^*]*)*)\*\*`,
    String.raw`__(?<strong2>[^_]+)__`,
    String.raw`~~(?<strike>[^~]+)~~`,
    String.raw`(?<![\w*])\*(?<em>[^*\s](?:[^*]*[^*\s])?)\*(?![\w*])`,
    String.raw`(?<![\w_])_(?<em2>[^_\s](?:[^_]*[^_\s])?)_(?![\w_])`
  ].join('|'),
  'g'
)

function isPicture(src: string): boolean {
  return src.startsWith(PICTURE_ORIGIN)
}

interface InlineProps {
  text: string
  onOpenLink: (url: string) => void
  depth?: number
  /** Inside a link's text: no buttons there, since a button can't hold another one. */
  inLink?: boolean
}

function Inline({ text, onOpenLink, depth = 0, inLink = false }: InlineProps) {
  const out: ReactNode[] = []
  let last = 0
  let key = 0
  // matchAll works on its own copy of the pattern, so nested calls don't disturb each other.
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0
    if (at < last) continue
    if (at > last) out.push(text.slice(last, at))
    last = at + match[0].length
    const g = match.groups ?? {}
    const k = key++
    const nested = (inner: string, link = inLink) => (depth < 4 ? <Inline text={inner} onOpenLink={onOpenLink} depth={depth + 1} inLink={link} /> : inner)
    if (g.src !== undefined) {
      out.push(<Picture key={k} src={g.src} alt={g.alt ?? ''} onOpenLink={onOpenLink} inLink={inLink} />)
    } else if (g.href !== undefined) {
      const label = nested(g.label || g.href, true)
      out.push(
        inLink ? (
          <Fragment key={k}>{label}</Fragment>
        ) : (
          <LinkButton key={k} url={g.href} onOpenLink={onOpenLink}>
            {label}
          </LinkButton>
        )
      )
    } else if (g.auto !== undefined || g.bare !== undefined) {
      const url = g.auto ?? g.bare ?? ''
      const shown = url.replace(/^https?:\/\//, '')
      out.push(
        inLink ? (
          <Fragment key={k}>{shown}</Fragment>
        ) : (
          <LinkButton key={k} url={url} onOpenLink={onOpenLink}>
            {shown}
          </LinkButton>
        )
      )
    } else if (g.code !== undefined) {
      out.push(
        <code key={k} className="rounded-[5px] bg-white/[0.06] px-1.5 py-px font-mono text-[12px] text-[#d6dfde]">
          {g.code}
        </code>
      )
    } else if (g.strong !== undefined || g.strong2 !== undefined) {
      out.push(
        <strong key={k} className="font-semibold text-text">
          {nested(g.strong ?? g.strong2 ?? '')}
        </strong>
      )
    } else if (g.strike !== undefined) {
      out.push(<s key={k}>{nested(g.strike)}</s>)
    } else {
      out.push(<em key={k}>{nested(g.em ?? g.em2 ?? '')}</em>)
    }
  }
  if (last < text.length) out.push(text.slice(last))
  return <>{out}</>
}

/** A link in the text: opens in the player's browser when it's https, plain text otherwise. */
function LinkButton({ url, onOpenLink, children }: { url: string; onOpenLink: (url: string) => void; children: ReactNode }) {
  if (!url.startsWith('https://')) return <>{children}</>
  return (
    <button
      type="button"
      onClick={() => onOpenLink(url)}
      title={url}
      className="inline cursor-pointer rounded-sm text-left font-medium text-gold-bright underline decoration-gold/40 underline-offset-2 hover:decoration-gold-bright focus-visible:outline-1 focus-visible:outline-gold-bright"
    >
      {children}
    </button>
  )
}

/** A picture from Modrinth's CDN, or a link to one hosted anywhere else (just its words inside a link). */
function Picture({ src, alt, onOpenLink, inLink }: { src: string; alt: string; onOpenLink: (url: string) => void; inLink: boolean }) {
  if (isPicture(src)) {
    return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className="my-1 inline-block max-h-[360px] max-w-full rounded-lg align-middle" />
  }
  if (inLink) return alt.trim() ? <>{alt.trim()}</> : null
  if (!src.startsWith('https://')) return null
  return (
    <button
      type="button"
      onClick={() => onOpenLink(src)}
      title={src}
      className="mx-0.5 inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/8 bg-white/[0.03] px-1.5 py-px align-baseline text-[12px] text-text-3 hover:border-white/20 hover:text-text-2"
    >
      <Image aria-hidden="true" className="size-3" strokeWidth={1.8} />
      {alt.trim() || 'Picture'}
      <ExternalLink aria-hidden="true" className="size-2.5" strokeWidth={1.8} />
      <span className="sr-only">(opens your browser)</span>
    </button>
  )
}

const HEADING = ['text-[17px]', 'text-[16px]', 'text-[15px]', 'text-[14px]', 'text-[14px]', 'text-[14px]']

export function Markdown({ source, onOpenLink }: Props) {
  const blocks = parseBlocks(source)
  return (
    <div className="flex flex-col gap-3 text-[13px] leading-[20px] text-text-2 wrap-anywhere">
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'heading':
            return (
              <p key={i} role="heading" aria-level={Math.min(6, block.level + 2)} className={`${HEADING[block.level - 1] ?? 'text-[14px]'} mt-1 font-semibold leading-snug text-text`}>
                <Inline text={block.text} onOpenLink={onOpenLink} />
              </p>
            )
          case 'paragraph':
            return (
              <p key={i}>
                <Inline text={block.text} onOpenLink={onOpenLink} />
              </p>
            )
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul'
            return (
              <List key={i} className={`flex flex-col gap-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'} marker:text-gold/70`}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Inline text={item} onOpenLink={onOpenLink} />
                  </li>
                ))}
              </List>
            )
          }
          case 'quote':
            return (
              <blockquote key={i} className="border-l-2 border-gold/40 pl-3 text-text-3">
                <Inline text={block.text} onOpenLink={onOpenLink} />
              </blockquote>
            )
          case 'code':
            return (
              <pre key={i} className="scroll-area overflow-x-auto rounded-lg bg-black/30 p-3 font-mono text-[12px] leading-[18px] text-[#d6dfde]">
                {block.text}
              </pre>
            )
          case 'rule':
            return <hr key={i} className="border-line" />
          default:
            return <Fragment key={i} />
        }
      })}
    </div>
  )
}
