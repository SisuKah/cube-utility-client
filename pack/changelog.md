# Changelog

Patch notes, newest first. The newest section is what players see as "What's new" after the
next release. `npm run pack:add` adds a section for you.

## Cube Utility 1.10.1 and Launcher 1.3.1: walk while your stats update, and a character with a life of his own

- When Cube Utility reads your stats from your Profile in the background (about every 6 hours, in a lobby), you can keep walking now. For those few seconds only items, the hotbar and chat wait; Esc still stops it.
- Your character doesn't just stand on his platform any more. Now and then he hops off and goes exploring around the launcher: he sits on PLAY, swings from the tabs, kicks his own name, leans on the line under Launch into, scribbles, and flies home on his jetpack. Don't worry, PLAY and everything else keep working while he's out there.
- He has his own days, by your clock: stretching in the morning, building in the day, sitting on the edge in the evening, stargazing at night. Over your launches he builds a little hut and a telescope, plants a sapling that grows, and might get a pet.
- Once in a while he leaves a mark that stays. And very rarely he's had enough and breaks out of the launcher. If you find a note on an empty platform, he'll be back. Probably. (Settings has "Start his story over".)

## Spectator Inside 1.4.1: their hotbar keeps up

- Inside another player in spectator mode, their hotbar now keeps up when an item leaves their hand. The last block they place, anything they drop (a whole stack or their sword too), the last pearl or snowball they throw and a tool that breaks now leave that slot empty. Before, the item stayed in their hotbar and the highlight jumped to another slot, most of all on CubeCraft.
- A bucket they pour out or fill stays in its slot, pressing F to swap hands keeps the slot, and an item they pick up into an empty hand stays in the slot they have selected.

## Cube Utility Client 1.3.0: HUD editor, a space launcher and more about every mod

- New: **HUD editor**, in the Mods page (Right Shift), under Your stats. Move, resize or hide anything on your HUD in one place, whichever mod draws it: the hotbar, health, hunger, armour, experience bar, effects, boss bar, scoreboard, action bar, titles, chat and tab list, every Cube Utility widget, Keystrokes, Sprint status and the FPS counter. Press **Edit your HUD** and your HUD shows over the game: drag a part to move it, scroll over it to make it bigger or smaller, right-click it to hide it. Parts snap to the screen's edges, its middle and each other (hold Alt to place one freely), and they keep their place when the window changes size. The page also has a switch for every part, and Put everything back. A chat you moved stays there while you type.
- With launcher 1.3.0, which installs itself: the launcher looks like space. Stars drift and twinkle behind everything, and your character lives on its own little floating platform. Each time you open the launcher it's in the middle of something different: sitting on the edge, lying back stargazing, floating in zero gravity, dozing. It walks around, looks at your mouse, reacts when you click it, points at PLAY when you hover it, mines while your mods update, and blasts off when you press PLAY.
- Also with launcher 1.3.0: the Mods screen tells you much more. Every mod has its own icon and a few words on what it does, the performance mods and libraries too. Click any mod for the details: what it does, who made it, its license and size, what it needs, and links to its page and source, plus downloads and pictures for mods on Modrinth. Browse Modrinth shows the same before you install a mod, with its whole Modrinth page.

## Cube Utility Client 1.2.5: a faster start

- Minecraft loads about 10 seconds faster. Most of the loading screen went into setting up fonts, the client's own and CubeCraft's: that now takes a fraction of a second, so the window no longer stops responding while it loads.
- Playing in full screen? The launcher now gets Minecraft ready in the background for you too, so PLAY opens it straight away: it waits out of sight and goes full screen when you press PLAY. This comes with launcher 1.2.5, which installs itself.
- Fixed: when the launcher stopped a Minecraft that was getting ready in the background (for an update, or because you closed the launcher), the next start could switch full screen off.

## Cube Utility Client 1.2.5-beta.1 and Cube Utility 1.10.0: your own stats tab

- New: **Your stats**, at the top of the Mods page (Right Shift). It has your CubeCraft level, points and achievements and every game's numbers, with a button for each game and one for the old games. Only you can see it.
- Your stats now keep themselves up to date: about every 6 hours, while you stand in a lobby, Cube Utility reads them from your Profile in the background. You stand still for those few seconds, and Esc stops it. To switch it off: Mods, Cube Utility, Public Stats, "Update my stats automatically".
- The leaderboard website is now one question in chat: "Do you want to join the leaderboard website?" **Yes** also shows your stats there, for anyone to see. **No** keeps them just for you, and you won't be asked again. Changed your mind? Type /cu leaderboard join, or use Join at the top of Your stats.

## Cube Utility Client 1.2.4-beta.1+mc26.3: /sitereport

- /sitereport reports a player on CubeCraft's report site from the game: Tab picks the player and the offence, F2 screenshots get a [Report] button, and /sitereport login signs in once.
- Typing in the report site sign-in box works now: before, it took no keys.

## Cube Utility Client 1.2.3: no resource pack question on CubeCraft

- Joining CubeCraft no longer stops to ask about its resource pack: the pack loads on its own. If you'd rather play without it, set CubeCraft to "Disabled" under Server Resource Packs in Multiplayer, Edit, and that choice stays.

## Cube Utility 1.9.0: simpler /lb and party leaderboards

- Leaderboards are just **/lb** now, no /cu in front. Games CubeCraft runs today go by short names: /lb eggwars, /lb skywars, /lb luckyislands, /lb pillars, /lb ffa, /lb bedwars, /lb parkour. Old games that no longer run need their whole name, like /lb lucky_pillars.
- In a game, /lb on its own shows that game's leaderboard, and /lb 2, /lb 3 the next pages.
- New: your party can ask too. When someone in your party writes **?lb eggwars** (or just ?lb, or ?lb eggwars 2) in party chat, your game posts the top five back to party chat. If several of you play with Cube Utility Client, only one answers. You can switch it off in Mods, Cube Utility, Leaderboards.

## Launcher 1.2.2: Java's usual settings again

- Minecraft runs with Java's usual memory clearing and at normal priority again, the way it did before launcher 1.2.1: PvP felt off with the new settings. The rest of the last update stays: opponents, arrows and pearls coming out from behind walls still show up straight away, Packet Logger stays off, and Minecraft's network thread keeps its head start.

## Cube Utility Client 1.2.2: lower latency in PvP

- No more tiny freezes in fights. Java now clears Minecraft's memory while the game keeps running, instead of stopping it to do that: before, Minecraft stood still for 15 to 30 ms every few seconds (up to 55 ms on slower PCs), and a hit, a knockback or an opponent's move that came in then had to wait. The FPS counter can read a few percent lower, but frames now come evenly. This comes with launcher 1.2.1, which installs itself; PCs with fewer than four processor threads, and Windows 10 older than version 1803, keep the old way.
- While you play, Minecraft now runs a step ahead of your other programs, so a browser or an update in the background can't hold up a fight.
- Opponents stepping out from behind a wall, and arrows, pearls, fishing rods and potions coming over one, show up the moment you can see them. Before, they could stay invisible for up to a quarter of a second.
- Minecraft's network thread, which reads hits, knockback and positions from the server and sends yours, now gets the same head start as the game itself, so it never waits behind other work.
- Packet Logger, a tool for looking at what servers send, now starts switched off, because it slowed every packet down a little. F7 switches it back on.

## Cube Utility Client 1.2.1: smoother CubeCraft lobbies

- In CubeCraft's main lobby, floating decorations, cosmetics and holograms more than 16 blocks away are no longer drawn. They took about half of every lobby frame, so a full lobby now runs about 25% faster. Everything nearby, and everything in games, looks the same as before.

## Cube Utility Client 1.2.0: instant start, accounts and Browse Modrinth

- Minecraft gets ready in the background while the launcher is open: hidden, silent and at low priority. Once it has loaded, PLAY opens it instantly, straight into CubeCraft if that's where you play. The switch is in Settings, "Get Minecraft ready in the background". It uses about 2.5 GB of memory while it waits, and Minecraft starts the usual way when memory is short or you play in full screen.
- CubeCraft's resource pack comes downloaded and switched on before you join, so your first join no longer stops for about 25 seconds to load it.
- New: **Accounts**. Your face and name sit at the top left of the title screen: click them to see every Microsoft account you've signed in, and click another to play as it straight away, without closing Minecraft. **Add account** signs one more in through your browser. The launcher has the same list: click your name at the top right to switch accounts, add one, or sign one out. PLAY starts with the account you picked last.
- New: **Browse Modrinth**, under Get more on the Mods page: search Modrinth for any mod that works with this pack, popular ones first, and Add one. It's ready the next time Minecraft starts, with any libraries it needs. Remove takes it out again once you close Minecraft.
- Mods (Right Shift, or Mods on the title screen) now lists every mod you have, by its real name, with a line saying what it does, grouped into CubeCraft, Video and performance, Extras, Tools and Libraries. Search finds mods by what they do too (try "zoom").
- Every mod's page looks the same: what it does, then its settings as switches, sliders and choices. Cube Utility, Spectator Inside, CubeCraft Level + Rank and CubeCraft AutoVote show their settings right there now; mods with a screen of their own get an Open button. Eggwars Optimizer's page explains what it does.
- New: the tab list shows the launcher's mark, the gold cube, in front of everyone who plays with Cube Utility Client too.
- Every start is a second or two quicker, and the character on Home moves smoothly at your screen's full frame rate.
- Fixed: Get more showed nothing on the title screen, and Sodium showed a red warning about CubeCraft's resource pack on every start.

## Spectator Inside 1.4.0

- Inside another player in spectator mode you now see their hotbar where yours would be, pieced together from what you see them hold, with their off-hand item and the name of each item they switch to.
- While you're inside someone, the number keys, middle click and scroll wheel no longer open the spectator menu. Once you leave, they work as usual.
- Fixed their hands sometimes sitting in the bottom middle of the screen.

## Full frame rate, even when you're idle

- Minecraft no longer drops to 10 frames a second when you leave it alone for five minutes: Dynamic FPS's Idle Timeout is now Disabled.
- It keeps its full frame rate behind other windows too, and Minecraft's own Inactivity FPS Limit is on Minimized, so it never slows down while you're away from the keyboard.

## Cube Utility 1.8.0, one settings page, Get more and 16 more mods

- New: **Get more**, at the top of the settings page. Keystrokes, TNT timer, Sprint status, Effect timers, Faster inventory, Food info and a tidier F3 screen are already installed: press Get and one is on straight away, with no download and no restart, and gets its own tab with its settings. Remove puts it away again.
- Press Right Shift (or Mods on the title screen) for one settings page with every mod: pick a mod on the left, change its settings on the right. Video, Fullscreen, Eggwars, Background frame rate, Hidden mobs, Hidden blocks, Extra speed-ups and Server features all look alike, with switches, sliders and choices that save as soon as you change them.
- Cube Utility 1.8.0 has zoom, freelook, fullbright, an armour HUD, ping numbers and more chat history built in, so Zoomify, Freelook, More Chat History and Armor Dura HUD left the pack.
- Freelook: hold the middle mouse button to look around. The launcher puts it there for you, unless something else of yours is on that button; then pick a key for "Freelook (look around)" in Controls.
- New: Spectator Inside, KB Delay Meter, Packet Logger, Assistant Bridge, Text Layout Cache, BadOptimizations, MoreCulling, Fast IP Ping, Noxesium and Server Resource Pack Checker. Variants CIT is now on unless you switch it off.
- New players start with tuned settings for every mod.

## Cube Utility Client 1.0.0+mc26.3

- New look in the game itself: a space title screen with a slowly turning galaxy, the client's teal and gold in every menu, and a dark game window with the client's name and icon.

## Cube Utility 1.7.0 and 24 more mods

- Cube Utility 1.7.0, Eggwars Optimizer 1.1.0 and Armor Dura HUD 1.0.0.
- CubeCraft AutoVote and Level + Rank, always on their newest release.
- Sodium, Lithium and the rest of the Eggwars Optimized performance set.
- Optional extras you can switch on or off: Zoomify, More Chat History, Cubes Without Borders, Freelook and Variants CIT.
