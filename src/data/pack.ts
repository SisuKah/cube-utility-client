// Sample data for the browser preview (`npm run dev:web`), where there's no Rust side.
// The app shows the real pack from the signed manifest instead.

import type { ModCard, ModFacts, ModrinthPage, ModrinthProject } from '../native'

export const pack = {
  version: '2026.11.10-1',
  minecraft: '26.3',
  fabricLoader: '0.20.1',
  java: 25,
  whatsNew: 'Cube Utility 1.7.0',
  whatsNewMore: 3
} as const

export interface OwnMod {
  id: string
  mono: string
  name: string
  version: string
  description: string
  updatedFrom?: string
}

export const ownMods: OwnMod[] = [
  {
    id: 'cubeutility',
    mono: 'CU',
    name: 'Cube Utility',
    version: '1.7.0',
    description: 'All-in-one CubeCraft toolkit: game timer, map and team layout, build limit, bridge lengths and more.',
    updatedFrom: '1.5.3'
  },
  {
    id: 'ewoptimizer',
    mono: 'EO',
    name: 'Eggwars Optimizer',
    version: '1.1.0',
    description: 'Client-side EggWars tweaks, like generator particles that follow your Particles setting.'
  },
  {
    id: 'armorhud',
    mono: 'AH',
    name: 'Armor Dura HUD',
    version: '1.0.0',
    description: 'Shows your armor and how much durability it has left. Press H to move it anywhere.'
  },
  {
    id: 'cubecraft-autovote',
    mono: 'AV',
    name: 'CubeCraft AutoVote',
    version: '1.2.0',
    description: 'Automatically votes for your preferred game options in pre-game lobbies.'
  },
  {
    id: 'cubecraft-level-rank',
    mono: 'LR',
    name: 'CubeCraft Level + Rank',
    version: 'V5',
    description: 'Shows each player’s CubeCraft level next to their nametag in EggWars.'
  }
]

export interface ExtraMod {
  id: string
  mono: string
  name: string
  version: string
  description: string
  defaultOn: boolean
  /** Libraries this mod needs. They are added automatically while it is on. */
  needs?: string[]
}

export const extraMods: ExtraMod[] = [
  {
    id: 'zoomify',
    mono: 'Z',
    name: 'Zoomify',
    version: '2.17.0',
    description: 'Zoom in with a key.',
    defaultOn: true,
    needs: ['YetAnotherConfigLib', 'Fabric Language Kotlin']
  },
  {
    id: 'morechathistory',
    mono: 'CH',
    name: 'More Chat History',
    version: '2.0.0',
    description: 'Keeps more of your chat history.',
    defaultOn: true
  },
  {
    id: 'cubes-without-borders',
    mono: 'CB',
    name: 'Cubes Without Borders',
    version: '5.0.0',
    description: 'Borderless fullscreen window.',
    defaultOn: true
  },
  {
    id: 'freelook',
    mono: 'FL',
    name: 'Freelook',
    version: '1.4.4',
    description: 'Look around without changing direction. Check CubeCraft’s rules first.',
    defaultOn: false
  },
  {
    id: 'variants-cit',
    mono: 'VC',
    name: 'Variants-CIT',
    version: '5.8.1',
    description: 'Custom item textures from resource packs.',
    defaultOn: false
  }
]

type DemoCard = Pick<ModCard, 'id' | 'name' | 'version' | 'description' | 'group'>

const card = (id: string, name: string, version: string, group: ModCard['group'], description: string): DemoCard => ({ id, name, version, group, description })

/** Performance mods and libraries that are always installed: performance first, then libraries. */
export const alwaysOn: DemoCard[] = [
  card('dynamic-fps', 'Dynamic FPS', '3.11.10', 'performance', 'Reduce resource usage while Minecraft is in the background, idle, or on battery.'),
  card('entityculling', 'Entity Culling', '1.11.3', 'performance', 'Using async path-tracing to hide Block-/Entities that are not visible.'),
  card('ferrite-core', 'FerriteCore', '9.0.0', 'performance', 'Memory usage optimizations.'),
  card('immediatelyfast', 'ImmediatelyFast', '1.17.1', 'performance', 'Speed up immediate mode rendering in Minecraft.'),
  card('krypton', 'Krypton', '0.3.2', 'performance', 'A mod to optimize the Minecraft networking stack.'),
  card('lithium', 'Lithium', '0.26.3', 'performance', 'No-compromises game logic optimization mod.'),
  card('reeses-sodium-options', 'Reese’s Sodium Options', '2.2.5', 'performance', 'Alternative Options Menu for Sodium.'),
  card('sodium', 'Sodium', '0.9.2', 'performance', 'A high-performance rendering engine replacement for Minecraft.'),
  card('sodium-extra', 'Sodium Extra', '0.9.5', 'performance', 'A Sodium addon that adds features that shouldn’t be in Sodium.'),
  card('cloth-config', 'Cloth Config API', '26.3.159', 'library', 'Configuration Library for Minecraft Mods.'),
  card('fabric-api', 'Fabric API', '0.166.0', 'library', 'Lightweight and modular API providing common hooks.'),
  card('modmenu', 'Mod Menu', '21.0.0', 'library', 'Adds a mod menu to view the list of mods you have installed.'),
  card('placeholder-api', 'Text Placeholder API', '3.2.0', 'library', 'Placeholder and Text manipulation library.')
]

/** Get more: installed asleep, switched on inside Minecraft. */
export const inGameMods: DemoCard[] = [
  card('keycps', 'KeyCps', '1.6.2', 'qol', 'Keystrokes + CPS overlay that follows your key bindings.'),
  card('toggle-sprint-display', 'Toggle Sprint Display', '2.0.2', 'qol', 'Shows whether you’re actually sprinting in the HUD.'),
  card('status-effect-bars', 'Status Effect Bars', '1.0.12', 'qol', 'Adds bars to the status effects overlay.'),
  card('mouse-tweaks', 'Mouse Tweaks', '2.31', 'qol', 'Enhances inventory management with the mouse buttons.'),
  card('appleskin', 'AppleSkin', '3.0.10', 'qol', 'Food/hunger-related HUD improvements.'),
  card('betterf3', 'BetterF3', '20.0.0', 'qol', 'A highly customizable, more human-readable F3 screen.')
]

/** A small square icon drawn as an SVG, standing in for a jar's own icon in the preview. */
function demoIcon(background: string, foreground: string, glyph: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${background}"/>` +
    `<text x="16" y="21.5" font-family="Segoe UI, sans-serif" font-size="15" font-weight="700" text-anchor="middle" fill="${foreground}">${glyph}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const facts = (icon: string | null, authors: string[], license: string, needs: string[] = [], neededBy: string[] = []): ModFacts => ({
  modId: null,
  name: null,
  version: null,
  description: null,
  authors,
  contributors: [],
  license,
  homepage: 'https://example.com/',
  sources: 'https://example.com/source',
  issues: null,
  icon,
  needs,
  neededBy
})

/** What the preview pretends each jar says about itself: made-up authors, links and icons. */
export const sampleModFacts: Record<string, ModFacts> = {
  cubeutility: facts(demoIcon('#2b2212', '#e4c084', 'CU'), ['Sample author'], 'MIT', ['fabric-api']),
  'cubecraft-autovote': facts(demoIcon('#13302e', '#46c2b8', 'AV'), [], 'MIT', ['fabric-api']),
  sodium: facts(demoIcon('#1b2a3a', '#8fd0ff', 'S'), ['Sample author'], 'Sample license', [], ['sodium-extra', 'reeses-sodium-options']),
  'sodium-extra': facts(demoIcon('#1b2a3a', '#c7e8ff', 'SE'), ['Sample author'], 'LGPL-3.0', ['sodium']),
  'reeses-sodium-options': facts(null, ['Sample author'], 'MIT', ['sodium']),
  lithium: facts(demoIcon('#14261b', '#7ddf9b', 'Li'), ['Sample author'], 'LGPL-3.0-only'),
  keycps: facts(demoIcon('#222', '#eee', 'K'), ['Sample author'], 'MIT', ['fabric-api']),
  appleskin: facts(demoIcon('#3a1414', '#ff8a8a', 'A'), ['Sample author'], 'Unlicense', ['fabric-api']),
  'fabric-api': facts(demoIcon('#2a2a22', '#d8d2b8', 'F'), ['Sample team'], 'Apache-2.0', [], ['cubeutility', 'cubecraft-autovote', 'keycps', 'appleskin', 'modmenu', 'cloth-config']),
  'cloth-config': facts(null, ['Sample author'], 'LGPL-3.0', ['fabric-api']),
  modmenu: facts(null, ['Sample author'], 'MIT', ['fabric-api']),
  zoomify: facts(demoIcon('#24183a', '#c8a8ff', 'Z'), ['Sample author'], 'GPL-3.0', ['yacl']),
  'modrinth:demo-shaders': facts(null, ['someone'], 'LGPL-3.0', ['modrinth:demo-library']),
  'modrinth:demo-library': facts(null, ['someone'], 'MIT', [], ['modrinth:demo-shaders']),
  'jar:mods/my-test-mod-1.0.jar': { ...facts(demoIcon('#30202a', '#f2a3b4', 'M'), ['You'], 'MIT'), name: 'My Test Mod', version: '1.0', description: 'A mod you added to the mods folder yourself.' }
}

export type ExtrasState = Record<string, boolean>

export function defaultExtras(): ExtrasState {
  return Object.fromEntries(extraMods.map((m) => [m.id, m.defaultOn]))
}

/** Mods "installed from Modrinth" in the preview: made-up, like the search results below. */
export const sampleModrinthInstalls = [
  { projectId: 'demo-shaders', name: 'Sample Shaders', version: '1.11.7', iconUrl: null, picked: true, neededBy: [] },
  { projectId: 'demo-library', name: 'Sample Library', version: '0.6.1', iconUrl: null, picked: false, neededBy: ['Sample Shaders'] }
]

/** The details view in the preview: made-up Modrinth pages for the sample search results. */
export function sampleModrinthProject(projectId: string): ModrinthProject {
  const hit = sampleModrinthPage.hits.find((h) => h.projectId === projectId)
  if (!hit) {
    // An installed sample mod: only made-up numbers, nothing that reads like the real project.
    return {
      projectId,
      slug: projectId,
      title: projectId,
      description: '',
      body: '',
      iconUrl: null,
      downloads: 1_234_567 + projectId.length * 98_765,
      followers: 4_321 + projectId.length * 37,
      categories: ['optimization'],
      clientSide: 'required',
      serverSide: 'unsupported',
      published: '2022-05-01T10:00:00Z',
      updated: '2026-11-20T12:00:00Z',
      license: null,
      links: [],
      gallery: [],
      team: [],
      version: null,
      status: 'inPack'
    }
  }
  return {
    projectId,
    slug: projectId,
    title: hit.title,
    description: hit.description,
    body: [
      `# ${hit.title}`,
      '',
      'A **made-up** mod for the browser preview, so the details view has something to show. Nothing here is a real project.',
      '',
      '## Features',
      '',
      '- Soft shadows and *waving* leaves',
      '- Better water, with `reflections` you can switch off',
      '- Works with the pack’s [Sodium](https://example.com/sodium)',
      '',
      '![A picture from somewhere else](https://example.com/screenshot.png)',
      '',
      '<p align="center"><b>Bold from HTML</b> stays as text.</p>',
      '',
      '### Settings',
      '',
      '1. Open the video settings',
      '2. Pick a preset',
      '',
      '> Tip: lower the render distance if your frame rate drops.'
    ].join('\n'),
    iconUrl: null,
    downloads: hit.downloads,
    followers: 12_345,
    categories: ['decoration', 'optimization'],
    clientSide: 'required',
    serverSide: 'unsupported',
    published: '2024-03-02T10:00:00Z',
    updated: '2026-11-28T18:30:00Z',
    license: { id: 'LGPL-3.0-only', name: 'GNU Lesser General Public License v3.0 only', url: null },
    links: [
      { kind: 'source', url: 'https://example.com/source' },
      { kind: 'issues', url: 'https://example.com/issues' }
    ],
    gallery: [],
    team: [hit.author],
    version: {
      number: '1.11.7+26.3',
      kind: 'release',
      published: '2026-11-28T18:30:00Z',
      needs: projectId === 'demo-shaders' ? [{ projectId: 'demo-library', title: 'Sample Library', status: 'available' }, { projectId: 'demo-sodium', title: 'Sodium', status: 'inPack' }] : []
    },
    status: hit.status
  }
}

/** Browse Modrinth in the browser preview: made-up mods, so nothing real is implied. */
export const sampleModrinthPage: ModrinthPage = {
  minecraft: pack.minecraft,
  offset: 0,
  nextOffset: 6,
  total: 6,
  hits: [
    { projectId: 'demo-shaders', title: 'Sample Shaders', author: 'someone', description: 'Soft shadows, waving leaves and better water. Needs a library, which installs with it.', iconUrl: null, downloads: 12_400_000, status: 'available' },
    { projectId: 'demo-sodium', title: 'Sodium', author: 'someone', description: 'Already part of the pack, so it shows as included.', iconUrl: null, downloads: 98_000_000, status: 'inPack' },
    { projectId: 'demo-hud', title: 'Sample HUD', author: 'someone else', description: 'Shows your coordinates, the time and your ping in a corner of the screen.', iconUrl: null, downloads: 3_200_000, status: 'available' },
    { projectId: 'demo-sounds', title: 'Sample Sounds', author: 'a third person', description: 'Quieter footsteps and clearer menu clicks.', iconUrl: null, downloads: 845_000, status: 'available' },
    { projectId: 'demo-chat', title: 'Sample Chat Heads', author: 'someone', description: 'Puts a tiny player head next to every chat message.', iconUrl: null, downloads: 2_100_000, status: 'available' },
    { projectId: 'demo-capes', title: 'Sample Capes', author: 'someone else', description: 'Shows capes from other cape mods.', iconUrl: null, downloads: 410_000, status: 'available' }
  ]
}
