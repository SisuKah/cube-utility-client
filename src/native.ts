// The UI's only door to the Rust side. Outside the app (`npm run dev:web` in a normal
// browser) nothing here is called, so the screens still work for design work.
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

export const inApp = isTauri()

export interface SystemInfo {
  totalMemoryGb: number
}

/** Facts about the player's PC, read in Rust. Returns null outside the app. */
export async function getSystemInfo(): Promise<SystemInfo | null> {
  return inApp ? invoke<SystemInfo>('system_info') : null
}

/** The launcher's state as Rust reports it (see src-tauri/src/launcher.rs). */
export type LauncherPhase =
  | { phase: 'checking' }
  | { phase: 'syncing'; doneBytes: number; totalBytes: number; current: string }
  | { phase: 'verifying'; doneFiles: number; totalFiles: number }
  | { phase: 'needsInstall'; downloadBytes: number }
  | { phase: 'installing'; doneBytes: number; totalBytes: number; current: string }
  | { phase: 'ready' }
  | { phase: 'launching' }
  | { phase: 'playing'; startedAtMs: number }
  /** `crashed`: Minecraft itself closed with an error, so the game log is worth copying. */
  | { phase: 'error'; message: string; crashed: boolean }

export type LaunchTarget = 'cubecraft' | 'title'

/** The player's settings, saved by Rust in state/settings.json (src-tauri/src/settings.rs). */
export interface SettingsView {
  memoryGb: number
  hideWhilePlaying: boolean
  betaUpdates: boolean
  launchTarget: LaunchTarget
  /** Minecraft loads, hidden, while the launcher is open (src-tauri/src/launcher/background.rs). */
  backgroundStart: boolean
  memory: { totalGb: number; maxGb: number; defaultGb: number }
  /** Nothing was saved yet. */
  fresh: boolean
}

export type SettingsChange = Partial<Pick<SettingsView, 'memoryGb' | 'hideWhilePlaying' | 'betaUpdates' | 'launchTarget' | 'backgroundStart'>>

export const settingsStore = {
  get: () => invoke<SettingsView>('get_settings'),
  update: (change: SettingsChange) => invoke<SettingsView>('update_settings', { change })
}

/** What a mod is in the pack for (Group in crates/manifest). */
export type ModGroup = 'own' | 'performance' | 'library' | 'qol'

/** What the Mods screen shows (src-tauri/src/mods.rs). */
export interface ModCard {
  id: string
  name: string
  version: string
  description: string | null
  /** The version before the latest update changed it. */
  updatedFrom: string | null
  group: ModGroup
  /** Its Modrinth project, for mods the pack takes from Modrinth. */
  projectId: string | null
  /** The jar's size in bytes. */
  size: number
}

export interface ExtraCard {
  id: string
  name: string
  version: string
  description: string | null
  enabled: boolean
  /** Libraries that come with it while it's on. */
  needs: string[]
  projectId: string | null
  size: number
}

/** A mod the player installed from Modrinth, or a library that came with one. */
export interface ModrinthCard {
  projectId: string
  name: string
  version: string
  iconUrl: string | null
  /** The player chose it. Libraries that came with a mod they chose aren't. */
  picked: boolean
  /** For libraries: the mods they came with. */
  neededBy: string[]
}

export interface ModsView {
  installed: boolean
  own: ModCard[]
  extras: ExtraCard[]
  /** Installed asleep; players switch them on inside Minecraft (Right Shift, Get more). */
  inGame: ModCard[]
  /** Always installed: performance mods first, then libraries. */
  always: ModCard[]
  modrinth: ModrinthCard[]
  /** Jars the player added to the mods folder by hand. */
  playerJars: string[]
  disabledJars: string[]
  allowExtraMods: boolean
}

/**
 * What an installed mod's own jar says about itself (src-tauri/src/mod_facts.rs). Keyed like
 * the Mods screen's cards: the pack's id, `modrinth:<project>` or `jar:mods/<file>`.
 */
export interface ModFacts {
  /** Its Fabric mod id. */
  modId: string | null
  name: string | null
  version: string | null
  description: string | null
  authors: string[]
  contributors: string[]
  license: string | null
  homepage: string | null
  sources: string | null
  issues: string | null
  /** The jar's icon, as a data: URL. */
  icon: string | null
  /** Other installed mods it needs, by key. */
  needs: string[]
  /** Installed mods that need it, by key. */
  neededBy: string[]
}

/** One Modrinth search result (src-tauri/src/modrinth.rs). */
export interface ModrinthHit {
  projectId: string
  title: string
  author: string
  description: string
  iconUrl: string | null
  downloads: number
  status: 'available' | 'installed' | 'inPack'
}

export interface ModrinthPage {
  hits: ModrinthHit[]
  /** How many mods match in all. */
  total: number
  offset: number
  /** Where the next page starts (the popular list leaves out mods the pack already has). */
  nextOffset: number
  /** The Minecraft version the results are for. */
  minecraft: string
}

export type ModrinthStatus = ModrinthHit['status']

/** Everything the details view shows about a mod on Modrinth (ProjectDetails in modrinth.rs). */
export interface ModrinthProject {
  projectId: string
  slug: string
  title: string
  description: string
  /** The project page's text, in Markdown. */
  body: string
  iconUrl: string | null
  downloads: number
  followers: number
  categories: string[]
  /** "required", "optional" or "unsupported". */
  clientSide: string
  serverSide: string
  published: string
  updated: string
  license: { id: string; name: string; url: string | null } | null
  links: { kind: 'source' | 'issues' | 'wiki' | 'discord'; url: string }[]
  gallery: { url: string; title: string | null; description: string | null }[]
  /** Who makes it, owners first. */
  team: string[]
  /** The version Install picks for the pack's game, and the mods it needs. */
  version: {
    number: string
    kind: string
    published: string
    needs: { projectId: string; title: string; status: ModrinthStatus }[]
  } | null
  status: ModrinthStatus
}

export interface InstallOutcome {
  /** What was downloaded: the mod first, then the libraries it needed. */
  installed: string[]
  /** Minecraft is running, so the mod loads the next time it starts. */
  nextLaunch: boolean
}

/** Browse Modrinth on the Mods screen: search, install into the mods folder, remove. */
export const modrinth = {
  search: (query: string, offset: number) => invoke<ModrinthPage>('modrinth_search', { query, offset }),
  install: (projectId: string) => invoke<InstallOutcome>('modrinth_install', { projectId }),
  remove: (projectId: string) => invoke<void>('modrinth_remove', { projectId }),
  /** A mod's page on Modrinth, for the details view. */
  project: (projectId: string) => invoke<ModrinthProject>('modrinth_project', { projectId }),
  /** Opens the mod's page on modrinth.com in the player's browser. */
  openPage: (projectId: string) => invoke<void>('open_modrinth_page', { projectId })
}

/** What Rust knows about the installed pack (PackInfo in src-tauri/src/launcher.rs). */
export interface PackInfo {
  /** A pack server is set. Release builds have none until the GitHub repo exists. */
  configured: boolean
  channel: string
  packVersion: string | null
  minecraft: string
  loaderVersion: string
  javaMajor: number | null
  modCount: number
  notesTitle: string | null
  notes: string | null
  /** The last time the pack server answered (ms since 1970). */
  checkedAtMs: number | null
  offline: boolean
  problem: string | null
  /** A newer pack is waiting for the game to close. */
  updateReady: boolean
  /** When the launcher last changed the mods while it was open (ms since 1970). */
  updatedAtMs: number | null
  extraMods: string[]
  disabledMods: string[]
  /** Something worth knowing that isn't a problem, like "no beta release right now". */
  note: string | null
}

export const launcher = {
  state: () => invoke<LauncherPhase>('launcher_state'),
  packInfo: () => invoke<PackInfo>('pack_info'),
  /**
   * Updates the mods, installs anything missing, then starts the game with the saved settings.
   * Progress arrives through onState.
   */
  play: (target?: LaunchTarget) => invoke<void>('play', { target: target ?? null }),
  modsView: () => invoke<ModsView>('mods_view'),
  /** What every installed mod's jar says about itself: icons, authors, links, what needs what. */
  modDetails: () => invoke<Record<string, ModFacts>>('mod_details'),
  /** Opens an https link from a mod's details in the player's browser. */
  openLink: (url: string) => invoke<void>('open_link', { url }),
  /** The end of the last game log, for "Copy log". */
  gameLog: () => invoke<string>('game_log'),
  openFolder: (folder: 'game' | 'logs') => invoke<void>('open_folder', { folder }),
  /** Re-checks every mod and game file and downloads what's damaged. */
  repair: () => invoke<void>('repair'),
  /** Looks for a pack update now. */
  syncNow: () => invoke<void>('sync_now'),
  setModEnabled: (id: string, enabled: boolean) => invoke<void>('set_mod_enabled', { id, enabled }),
  onState: (callback: (state: LauncherPhase) => void): Promise<UnlistenFn> =>
    listen<LauncherPhase>('launcher://state', (event) => callback(event.payload)),
  onPackInfo: (callback: (info: PackInfo) => void): Promise<UnlistenFn> =>
    listen<PackInfo>('pack://info', (event) => callback(event.payload))
}

/** How the account that plays is doing (AccountState in src-tauri/src/auth/mod.rs). */
export type AccountState =
  | { state: 'signedOut'; message: string | null }
  | { state: 'checking' }
  | { state: 'signingIn' }
  | { state: 'signedIn'; name: string; uuid: string; skin: string | null; slim: boolean }
  | { state: 'awaitingApproval'; gamertag: string | null }
  | { state: 'problem'; message: string }
  | { state: 'offline'; name: string; uuid: string; skin: string | null }

/** An account signed in on this PC (AccountSummary in src-tauri/src/auth/mod.rs). */
export interface SavedAccount {
  uuid: string
  name: string
  /** The skin as a data: URL. */
  skin: string | null
  /** PLAY starts with this one. */
  active: boolean
}

export type AccountInfo = AccountState & {
  /** Release builds only start the game for a signed-in player. */
  signInRequired: boolean
  /** Every account signed in on this PC, in the order they were added. */
  accounts: SavedAccount[]
  /** Why the last switch or added account didn't work, while the account that plays is fine. */
  notice: string | null
}

export const account = {
  state: () => invoke<AccountInfo>('account_state'),
  /** Opens Microsoft's sign-in page in the player's browser; the account that signs in is added and plays. */
  signIn: () => invoke<void>('sign_in'),
  cancelSignIn: () => invoke<void>('cancel_sign_in'),
  /** Signs out the account that plays; the next one on the list plays instead. */
  signOut: () => invoke<void>('sign_out'),
  /** PLAY starts with this account from now on. Fails with the reason when it can't sign in. */
  switchTo: (uuid: string) => invoke<void>('switch_account', { uuid }),
  /** Forgets an account on this PC. */
  remove: (uuid: string) => invoke<void>('remove_account', { uuid }),
  onState: (callback: (info: AccountInfo) => void): Promise<UnlistenFn> =>
    listen<AccountInfo>('account://state', (event) => callback(event.payload))
}

/** A newer launcher, downloaded and waiting to be installed. */
export interface LauncherUpdate {
  version: string
}

export const selfUpdate = {
  ready: () => (inApp ? invoke<LauncherUpdate | null>('update_ready') : Promise.resolve(null)),
  /** Installs the update now; the launcher closes and the new version opens. */
  restart: () => invoke<void>('restart_to_update'),
  onReady: (callback: (update: LauncherUpdate) => void): Promise<UnlistenFn> =>
    listen<LauncherUpdate>('update://ready', (event) => callback(event.payload))
}

/** Controls for the frameless window. */
export const appWindow = {
  minimize: () => (inApp ? getCurrentWindow().minimize() : Promise.resolve()),
  toggleMaximize: () => (inApp ? getCurrentWindow().toggleMaximize() : Promise.resolve()),
  close: () => (inApp ? getCurrentWindow().close() : Promise.resolve())
}
