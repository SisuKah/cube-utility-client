// What the Mods screen says about the pack's mods, in plain words, keyed by the manifest's ids
// (Modrinth slugs for mods from Modrinth, the pack's own ids for my jars). The in-game Mods page
// says the same things (mod/src/main/java/dev/cubeutilityclient/settings/ModInfo.java, and
// shelf.json for Get more). A mod that isn't here, like a newly added one, is described by its
// own jar and Modrinth instead, so adding a mod to the pack needs nothing here.

export interface ModInfo {
  /** A few words for the list. */
  line: string
  /** One or two sentences: what it's for. */
  summary: string
  /** What it does, one point each. */
  about: string[]
  /** Its name in Get more inside Minecraft, where that's different from its own. */
  getMore?: string
}

const info = (line: string, summary: string, ...about: string[]): ModInfo => ({ line, summary, about })

export const MOD_INFO: Record<string, ModInfo> = {
  // My own mods for CubeCraft.
  cubeutility: info(
    'CubeCraft helpers, HUDs and zoom',
    'An all-in-one CubeCraft toolkit, plus zoom, freelook and fullbright on any server.',
    'Helps in every game: a game timer, the map and team layout, build limit and bridge warnings, spawn protection and item cooldowns, durability and drop protection, an EggWars coach and clutch cues.',
    'Around your games: shop discounts, map briefings, an AFK alarm, an alt marker, a hidden chest finder, party tools, chat alerts, stats and leaderboards (/lb).',
    'Does things for you once you switch them on: auto GG, auto play, and your kit for each map.',
    'On any server: zoom, freelook, fullbright, an armour HUD, ping numbers and a longer chat history.',
    'Every feature switches on and off by itself. In Minecraft, Right Shift opens its settings; Edit HUD, under General, moves its widgets around the screen.'
  ),
  ewoptimizer: info(
    'Smoother, cleaner Eggwars',
    'Makes CubeCraft Eggwars run smoother, and keeps its chat and screen clean.',
    'Generator particles: CubeCraft forces the generators’ sparkles on, even when your Particles setting is Minimal. Here they follow your Particles setting instead, and far-away ones aren’t drawn at all.',
    'Dropped items: Minecraft draws up to five copies of every dropped stack, and the piles at the generators are mostly full stacks. Each stack is drawn once, so standing at a generator costs far fewer frames.',
    'Chat, on CubeCraft only: the same line sent again and again becomes one line with a count, shop messages move to the action bar, and rank ads, recruiting messages and join and leave lines are hidden.',
    'Type /ewo preset in chat for tested Eggwars video settings; /ewo preset restore puts yours back, and /ewo stats shows what it has cut so far.'
  ),
  'cubecraft-autovote': info(
    'Votes for you before games',
    'Votes for your favourite game options in CubeCraft’s waiting lobbies.',
    'When a game’s voting item shows up in your hotbar, it opens the voting menus and picks what you chose for that game: map size, health, time of day and the rest.',
    'With “Vote without showing the menus” on, it all happens out of sight; nothing pops up while you wait.',
    'Pick your options for each game in its settings (Right Shift in Minecraft). If CubeCraft moves its menus around, the layout editor there fixes the slots.'
  ),
  'cubecraft-level-rank': info(
    'Levels and ranks next to names',
    'Shows CubeCraft players’ levels and rank colours on nametags and in the tab list.',
    'Puts each player’s CubeCraft level next to their name, above their head and in the tab list, with a bar in their rank’s colour.',
    'Levels come from CubeCraft’s /who list. It can send /who for you when a lobby loads and keep the reply out of your chat, and it remembers players between sessions.'
  ),
  spectatorinside: info(
    'Watch from inside a player’s head',
    'In spectator mode, watch from inside another player’s head, with their HUD.',
    'In spectator mode, left-click any player or mob, even far away, to go inside their head. The arrow keys hop between players, and Sneak leaves.',
    'You see their hands and their hotbar, plus their health, keystrokes, combos, reach, opponent and kills on a HUD you can rearrange (press J).',
    'Your body follows them with the spectator menu’s teleport, so they never drop out of view and you hear what they hear.'
  ),
  cubeutilityclient: info(
    'The client’s look and Mods page',
    'The client itself inside Minecraft: the Mods page, the space title screen, the menus’ style and the dark window.',
    'Right Shift (or Mods on the title screen) opens one page for every mod’s settings, with Get more and Browse Modrinth at the top.',
    'The space title screen with Play CubeCraft, the client’s style in every Minecraft menu, and the dark game window with the client’s name and icon.',
    'Accounts: switch Minecraft accounts from the title screen without closing the game.',
    'The client’s gold cube in the tab list, in front of everyone else who plays with Cube Utility Client.'
  ),
  kbdelay: info(
    'How late knockback lands',
    'Measures how long each opponent’s knockback takes to show up after you hit them.',
    'Times how long each opponent’s knockback takes to show up after your hit: a live read on their real connection delay.',
    'Read-only: it only looks at packets your game already gets, and changes nothing you send.'
  ),
  packetlogger: info(
    'Logs network packets',
    'Logs the network packets you pick, for tracking down problems.',
    'Logs the network packets you pick, to chat or to log files that never grow too big.',
    'It starts switched off, because logging slows every packet down a little: F7 switches it on. F6 opens the packet picker, or type /packetlogger.'
  ),
  assistantbridge: info(
    'A link to your AI assistant',
    'Lets an AI assistant on this PC read performance numbers and try video settings.',
    'A link between this game and an AI assistant on the same PC: live performance numbers, video settings it can change, and timed A/B tests.',
    'It only listens on this PC (127.0.0.1), needs a secret token, sends nothing to servers and never touches your controls.'
  ),

  // Video and performance.
  textlayoutcache: info(
    'Faster scoreboard and tab list',
    'Remembers how text is laid out, so the scoreboard, tab list and HUDs draw faster.',
    'Remembers how each line of text is laid out, so the scoreboard, tab list and HUD text aren’t worked out again every frame.',
    'It changes nothing on screen; /textcache shows how often it helps.'
  ),
  sodium: info(
    'Video settings, faster drawing',
    'Draws the world much faster than Minecraft does, and holds the video settings.',
    'Replaces the way Minecraft draws the world with a much faster engine, for higher and steadier frame rates, most of all at long render distances.',
    'Its video settings (render distance, graphics, the frame rate limit and more) are on Sodium’s page when you press Right Shift in Minecraft.'
  ),
  'sodium-extra': info(
    'More video settings, the FPS counter',
    'Adds more video settings to Sodium’s page, and the FPS counter.',
    'Adds pages to Sodium’s video settings: Animations, Particles, Details, Render and Extras.',
    'Its FPS counter in the top-right corner is the client’s frame rate readout. In this pack it also keeps pop-up toasts off the screen.'
  ),
  'reeses-sodium-options': info(
    'A tidier video settings screen',
    'Gives Sodium’s video settings screen tabs and a search.',
    'Changes how the Video Settings screen in Minecraft’s Options looks. On the Mods page, those settings are on Sodium’s page.'
  ),
  entityculling: info(
    'Skips mobs you can’t see',
    'Skips drawing mobs, players and chests that are hidden behind blocks.',
    'Works out what’s hidden behind walls and leaves it out of the frame, so busy lobbies and bases cost less.',
    'In this pack it checks every tick instead of every fifth, so an opponent stepping out from behind a wall is drawn the moment they can be seen.',
    'It never hides players, or the arrows, pearls, rods and potions they throw.'
  ),
  moreculling: info(
    'Skips hidden leaves and signs',
    'Skips drawing leaves, signs, item frames and block faces you can’t see.',
    'Its settings are on Sodium’s page when you press Right Shift in Minecraft.'
  ),
  'dynamic-fps': info(
    'Background settings, limits off',
    'Can lower the frame rate in the background or while you’re away. In this pack those limits are off.',
    'Its Idle Timeout is Disabled and there’s no limit behind other windows, so Minecraft never drops to a low frame rate while you’re away or tabbed out.',
    'Minecraft’s own Inactivity FPS Limit stays on Minimized, so only a minimized game slows down.'
  ),
  badoptimizations: info(
    'Speed-ups besides drawing',
    'Optimizations for things other than drawing, like lighting and the sky’s colour.',
    'Skips work the game repeats every frame without needing to, such as recalculating lighting and the sky’s colour.'
  ),
  immediatelyfast: info(
    'Faster text and HUD drawing',
    'Draws text, HUDs, signs and maps much faster.',
    'Groups the drawing of text, HUD pieces, signs, maps and items together, so each frame needs far fewer draw calls.'
  ),
  lithium: info(
    'Faster game logic',
    'Speeds up the game’s own logic, like physics and mobs, for steadier frames.',
    'Optimizes game logic such as physics, mob behaviour and block updates without changing how the game plays.',
    'It helps most in singleplayer and LAN worlds, where your own PC runs that logic.'
  ),
  'ferrite-core': info(
    'Uses less memory',
    'Makes Minecraft use a lot less memory.',
    'Shares identical block and model data instead of keeping a copy of each, which frees a lot of memory.'
  ),
  krypton: info(
    'Lighter networking',
    'Makes Minecraft’s networking faster and lighter.',
    'Optimizes the code that sends and receives packets, so networking costs less processor time.'
  ),
  'fast-ip-ping': info(
    'Faster server list pings',
    'Servers added by their IP address show up in the server list straight away.',
    'Skips the slow reverse DNS lookup Minecraft does for servers added as a plain IP address.'
  ),

  // Extras.
  'cubes-without-borders': info('Borderless fullscreen', 'Borderless fullscreen that’s quick to switch in and out of.', 'Plays in a borderless window that fills the screen, so switching to other programs is instant.'),
  'variants-cit': info('Custom item textures', 'Shows the custom item textures of resource packs made for it.', 'Resource packs can give items with certain names or data their own textures; this draws them.'),
  noxesium: info(
    'Server extras and HUD sizes',
    'Extras servers can switch on, plus sizes and positions for the boss bar, scoreboard and more.',
    'Lets servers that support it adjust parts of the client, like on MCC Island.',
    'Has its own settings for the size and position of the boss bar, scoreboard and other HUD parts.'
  ),
  'server-resource-pack-checker': info(
    'Quicker server resource packs',
    'Loads a server’s resource pack only when it’s actually needed, so joining is quicker.',
    'Skips loading a server’s resource pack again when you already have it on.',
    'It also lists CubeCraft’s resource pack, which the launcher downloads ahead of time, so your first join doesn’t stop to load it.'
  ),

  // Get more: installed asleep, switched on inside Minecraft.
  keycps: {
    ...info(
      'Keystrokes and clicks per second',
      'Shows the keys you press and your clicks per second on screen.',
      'Shows your movement keys and mouse buttons light up as you press them, with your clicks per second.',
      'Follows your own key bindings, and everything about it can be set up in its settings.'
    ),
    getMore: 'Keystrokes'
  },
  'toggle-sprint-display': {
    ...info(
      'Shows sprint and sneak',
      'Shows when sprint or sneak is toggled on.',
      'Shows when you’re sprinting, sneaking or swimming, and whether sprint or sneak is toggled or held.',
      'Can show a small model of your player next to it.'
    ),
    getMore: 'Sprint status'
  },
  'status-effect-bars': {
    ...info('Time left on effects', 'A bar under each effect shows how long it has left.', 'Puts a bar under each status effect icon that shrinks as the effect runs out, on the HUD and in your inventory.'),
    getMore: 'Effect timers'
  },
  'mouse-tweaks': {
    ...info(
      'Faster inventory',
      'Drag and scroll to move items in menus faster.',
      'Hold a mouse button and drag over slots to pick up, place or move items quickly.',
      'Scroll over a stack to move items between your inventory and a chest.'
    ),
    getMore: 'Faster inventory'
  },
  appleskin: {
    ...info(
      'Hunger and saturation',
      'How much hunger and saturation food gives back.',
      'Shows how much hunger and saturation a food restores, in its tooltip and on your hunger bar.',
      'Shows your saturation and exhaustion on the hunger bar.'
    ),
    getMore: 'Food info'
  },
  betterf3: {
    ...info('A tidier F3 screen', 'A tidier, coloured F3 screen with the parts you choose.', 'Replaces the F3 debug screen with a cleaner, coloured one where you choose what it shows.'),
    getMore: 'F3 screen'
  },

  // Libraries.
  'fabric-api': info('Lets mods hook into the game', 'The toolkit almost every Fabric mod is built on.', 'Nothing to set up: most of the other mods need it to run.'),
  'cloth-config': info('Settings screens for mods', 'Builds settings screens for other mods.', 'Nothing to set up: other mods use it for their settings.'),
  yacl: info('Settings screens for mods', 'Builds settings screens for other mods.', 'Nothing to set up: other mods use it for their settings.'),
  modmenu: info('Gives mods a settings button', 'Gives every mod a settings button; the client’s Mods page uses those to show their settings.', 'In the game, Mod Menu lists only Cube Utility Client; every other mod stays installed and working.'),
  'placeholder-api': info('Text formatting for mods', 'Text formatting that other mods use.', 'Nothing to set up: Mod Menu needs it.')
}

export function modInfo(id: string): ModInfo | undefined {
  return Object.hasOwn(MOD_INFO, id) ? MOD_INFO[id] : undefined
}
