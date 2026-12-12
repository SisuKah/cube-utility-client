import { useState } from 'react'
import { ArrowRight, Check, Copy, RotateCw, Wrench } from 'lucide-react'
import type { Mood } from '../character/director'
import { config } from '../config'
import { launcher as native } from '../native'
import { CharacterStage } from '../components/CharacterStage'
import { PlayButton, type ButtonOverride } from '../components/PlayButton'
import { StripedProgress } from '../components/StripedProgress'
import type { AccountView } from '../state/useAccount'
import type { LaunchTarget, LauncherState, Phase } from '../state/useLauncher'

interface Props {
  launcher: LauncherState
  account: AccountView
  onPlay: () => void
  onRepair: () => void
  onRetryUpdate: () => void
  target: LaunchTarget
  onTarget: (target: LaunchTarget) => void
  onOpenMods: () => void
}

/** What Home says instead while sign-in stands between the player and PLAY. */
interface SignInGate {
  line: string
  button: ButtonOverride
}

/** Release builds need a signed-in player before PLAY does anything. */
function signInGate(account: AccountView): SignInGate | null {
  const { info } = account
  if (!info.signInRequired) return null
  switch (info.state) {
    case 'signedIn':
    case 'offline':
      return null
    case 'checking':
      return { line: 'Making sure you’re still signed in to Microsoft.', button: { label: 'CHECKING', busy: true } }
    case 'signingIn':
      return { line: 'Finish signing in in your browser, then come back here.', button: { label: 'SIGNING IN', busy: true } }
    case 'awaitingApproval':
      return {
        line: `You’re signed in${info.gamertag ? ` as ${info.gamertag}` : ''}, but Mojang hasn’t approved this launcher’s sign-in yet. PLAY works as soon as they do.`,
        button: { label: 'WAITING FOR MOJANG' }
      }
    case 'problem':
      return { line: info.message, button: { label: 'SIGN IN', onClick: account.signIn } }
    case 'signedOut':
      return {
        line:
          info.message ??
          (account.accounts.length > 0
            ? 'Choose one of your accounts at the top right, or sign in with another.'
            : 'Use the Microsoft account that owns Minecraft: Java Edition.'),
        button: { label: 'SIGN IN', onClick: account.signIn }
      }
  }
}

const COLORS = {
  busy: '#46c2b8',
  gold: '#e4c084',
  muted: '#9aaba9',
  bad: '#ef5a7a'
}

interface Status {
  text: string
  color: string
  blink: boolean
  /** Offer "Retry" for a failed or offline update check. */
  retry?: boolean
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function ago(ms: number): string {
  const minutes = Math.round((Date.now() - ms) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

const LINK_BUTTON = 'inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-gold-bright hover:text-[#f1d7a6]'

/** What the character on the stage makes of the launcher's state. */
export function moodOf(phase: Phase): Mood {
  switch (phase) {
    case 'updating':
    case 'installing':
    case 'repairing':
      return 'busy'
    case 'launching':
      return 'launching'
    case 'playing':
      return 'playing'
    case 'error':
      return 'error'
    default:
      return 'idle'
  }
}

/** "Copy log": puts the end of the game log on the clipboard, for asking for help. */
function useCopyLog() {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = () => {
    native
      .gameLog()
      .then((log) => navigator.clipboard.writeText(log))
      .then(() => setResult('copied'))
      .catch(() => setResult('failed'))
      .finally(() => setTimeout(() => setResult('idle'), 2500))
  }
  return { result, copy }
}

/** PLAY, where it launches into, and one line under them: what's going on, or what's new. */
export function Home({ launcher, account, onPlay, onRepair, onRetryUpdate, target, onTarget, onOpenMods }: Props) {
  const { phase, demo, pack } = launcher
  const copyLog = useCopyLog()
  const [playButton, setPlayButton] = useState<HTMLButtonElement | null>(null)
  const [playHovered, setPlayHovered] = useState(false)
  // Only when nothing else is going on: downloads and errors keep their own line.
  const gate = phase === 'idle' || phase === 'offline' || phase === 'needsInstall' ? signInGate(account) : null
  const game = `Minecraft ${pack.minecraft}`

  const status: Status | null = (() => {
    switch (phase) {
      case 'idle':
        // Up to date says nothing: the what's new line takes its place.
        return pack.problem ? { text: pack.problem, color: COLORS.gold, blink: false, retry: true } : null
      case 'needsInstall':
        return {
          text: `${game} isn’t installed yet${launcher.installMb > 0 ? ` · about ${Math.round(launcher.installMb)} MB to download` : ''}`,
          color: COLORS.gold,
          blink: false
        }
      case 'checking':
        return { text: 'Checking for updates', color: COLORS.busy, blink: true }
      case 'repairing':
        return { text: `Checking files · ${launcher.percent}%`, color: COLORS.busy, blink: true }
      case 'launching':
        return { text: target === 'cubecraft' ? `Starting ${game}, then joining CubeCraft` : `Starting ${game}`, color: COLORS.busy, blink: true }
      case 'playing':
        return {
          text: `In game for ${clock(launcher.playSeconds)}${pack.updateReady ? ' · an update installs when you close the game' : ''}`,
          color: COLORS.gold,
          blink: true
        }
      case 'offline':
        return {
          text: pack.checkedAtMs ? `Offline · last synced ${ago(pack.checkedAtMs)}` : 'Offline · not synced yet',
          color: COLORS.muted,
          blink: false,
          retry: true
        }
      case 'error':
        return { text: launcher.error || 'Something went wrong', color: COLORS.bad, blink: false }
      default:
        return null
    }
  })()

  const downloading = phase === 'installing' || phase === 'updating'

  const line = (() => {
    if (gate) return <p className="max-w-[440px] text-sm leading-[22px] text-text-2">{gate.line}</p>
    if (downloading) {
      return (
        <div className="w-full max-w-[420px]">
          <div className="mb-2 flex justify-between gap-3 text-[13px] text-text-2">
            <span className="truncate">{launcher.totalMb > 0 ? `Downloading ${launcher.currentFile}` : launcher.currentFile}</span>
            {launcher.totalMb > 0 && (
              <span className="whitespace-nowrap tabular-nums">
                {launcher.doneMb.toFixed(1)} / {launcher.totalMb.toFixed(1)} MB
              </span>
            )}
          </div>
          <StripedProgress percent={launcher.percent} label={phase === 'installing' ? 'Install progress' : 'Update progress'} />
        </div>
      )
    }
    if (status) {
      return (
        <div role="status" data-cuc-target="status" className="flex max-w-[460px] items-start gap-2.5 text-sm leading-[22px] text-[#c9d3d2]">
          <span
            aria-hidden="true"
            className={`mt-[7px] block size-2 shrink-0 rounded-full ${status.blink ? 'animate-blink' : ''}`}
            style={{ background: status.color, boxShadow: `0 0 10px ${status.color}` }}
          />
          <span className={`wrap-anywhere ${phase === 'error' ? 'select-text text-[#f2a3b4]' : ''}`}>
            {status.text}
            {status.retry && (
              <button
                type="button"
                onClick={onRetryUpdate}
                className="ml-2.5 inline-flex cursor-pointer items-center gap-1.5 align-top font-semibold text-gold-bright hover:text-[#f1d7a6]"
              >
                <RotateCw aria-hidden="true" className="size-3.5 self-center" />
                Retry
              </button>
            )}
          </span>
        </div>
      )
    }
    if (phase === 'idle' && pack.whatsNew) {
      return (
        <button
          type="button"
          onClick={onOpenMods}
          data-cuc-target="status"
          className="inline-flex cursor-pointer items-center gap-2 self-start text-left text-sm font-semibold text-gold-bright hover:text-[#f1d7a6]"
        >
          New in this update: {pack.whatsNew}
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </button>
      )
    }
    return null
  })()

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-1 flex-wrap-reverse content-center items-center justify-center gap-x-14 gap-y-4 px-8 pb-6 pt-2">
      <section className="flex min-w-0 max-w-[540px] flex-[1_1_420px] flex-col items-start gap-6">
        <div className="flex w-full flex-col items-start gap-3.5">
          <PlayButton
            phase={phase}
            percent={launcher.percent}
            onPlay={onPlay}
            override={gate?.button}
            buttonRef={setPlayButton}
            onHoverChange={setPlayHovered}
          />
          <label className="flex items-center gap-2.5 text-sm text-text-2">
            Launch into
            <select
              value={target}
              onChange={(e) => onTarget(e.target.value as LaunchTarget)}
              className="h-9 cursor-pointer rounded-[9px] border border-white/10 bg-surface-2 px-2.5 text-sm text-text"
            >
              <option value="cubecraft">CubeCraft ({config.quickPlayServer})</option>
              <option value="title">Title screen</option>
            </select>
          </label>
        </div>

        {line && (
          <div className="flex w-full flex-col gap-3.5">
            {line}
            {phase === 'error' && !demo && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {launcher.crashed && (
                  <button type="button" onClick={copyLog.copy} className={LINK_BUTTON}>
                    {copyLog.result === 'copied' ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
                    {copyLog.result === 'copied' ? 'Log copied' : copyLog.result === 'failed' ? 'Couldn’t copy the log' : 'Copy log'}
                  </button>
                )}
                <button type="button" onClick={onRepair} className={LINK_BUTTON}>
                  <Wrench aria-hidden="true" className="size-4" />
                  Repair files
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <CharacterStage
        playerName={account.name}
        skinUrl={account.skin}
        slim={account.slim}
        mood={moodOf(phase)}
        playButton={playButton}
        playHovered={playHovered}
      />
    </div>
  )
}
