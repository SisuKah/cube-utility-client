# Cube Utility Client

A fast launcher for the Cube Utility CubeCraft modpack, written in Rust with Tauri. Players press PLAY, and the launcher keeps their mods in sync with whatever was published last, so nobody updates mods by hand.

The full spec is in `cube-utility-client-prompt.md`.

**Players:** download `CubeUtilityClient_<version>_x64-setup.exe` from the [newest launcher release](https://github.com/SisuKah/cube-utility-client/releases/latest) and run it. After that, the launcher and the mods update themselves. (Release builds can't start the game until Mojang approves the sign-in; see milestone 4.)

## Status

- [x] Milestone 1: shell and style (Tauri + Rust; Home, Mods and Settings with sample data)
- [x] Milestone 2: install and launch Minecraft 26.3 with Fabric, in Rust (dev builds use an offline "DevPlayer" until sign-in)
- [x] Milestone 3: the pack tool (`pack.toml` → signed manifest) and the sync engine (signature and replay checks, crash-safe updates, rollback, repair)
- [ ] Milestone 4: Microsoft sign-in, skins and Quick Play. Sign-in is built: Microsoft and Xbox sign-in work, and the token stays in the Windows Credential Manager. Minecraft's own login answers 403 until Mojang approves the Azure app (requested 2026-11-11, reply by email); then the player's skin shows and PLAY joins play.cubecraft.net with no code changes.
- [x] Milestone 5: self-update ("Launcher update ready · Restart"), CI (checks, pack publishing, launcher releases) and the per-user installer
- [x] Milestone 6: the Mods switches install and remove mods, settings are saved by the launcher, a beta channel, "Minecraft crashed" with Copy log, the tray menu (Play CubeCraft, Quit), and an accessibility pass
- [x] Milestone 7: the in-game look, a Fabric mod in the pack: a space title screen with Play CubeCraft, the launcher's style in Minecraft's menus, and a dark game window with the client's name and icon

## Requirements

- Rust (stable), installed with rustup
- Visual Studio Build Tools with the C++ workload (MSVC)
- WebView2 (already part of Windows 10 and 11)
- Node.js 22 or newer

## Develop

```bash
npm install
npm run dev        # the app: hot reload for the UI, automatic rebuild when Rust changes
npm run dev:web    # only the UI, in a browser at http://localhost:1420
npm run typecheck
npm run build      # release build and installer, in target/release/bundle/nsis (signs the update files when src-tauri/updater.key exists)
```

Rust checks, from the repo root (one Cargo workspace: the launcher, `crates/manifest` and `tools/pack`):

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

In the browser preview (`dev:web`), a small "Dev" button in the bottom-left corner switches the fake launcher between the update, up-to-date and offline states.

## How I ship an update

### Mods: push `pack/`

`pack/pack.toml` is the modpack's source of truth. Change it (or drop in a new build of one of my mods), commit, and push to `main`. GitHub Actions (`publish-pack.yml`) builds and signs the manifest, attaches my jars to a `pack-<version>` release, and puts the manifest on GitHub Pages. Every launcher checks at start, every 10 minutes and before each PLAY, and brings its mods folder in line.

```bash
npm run pack:add -- "C:\path\to\cube-utility-1.8.0+mc26.1-26.3.jar" --notes "- What changed"
```
```bash
git commit -am "Cube Utility 1.8.0" && git push
```

- `pack:add` reads the jar's mod id, replaces the older jar of the same mod in `pack/jars/`, updates `pack.toml` and adds the notes to `pack/changelog.md`. A jar with a new mod id is added as a new mod. (Add new jars to git too: `git add pack/jars`.)
- The build resolves every Modrinth entry to an exact version for the pack's Minecraft version and loader, adds what the mods need (from Modrinth and from each jar's `fabric.mod.json`), and checks that every jar accepts this Minecraft, Fabric Loader and Java version. It stops with a clear message when something is missing or incompatible, and publishes nothing when nothing changed. `npm run pack:build` runs the same checks on your PC.
- The newest section of `pack/changelog.md` becomes "What's new" on Home. If you don't add a section, the notes describe what changed, with Modrinth's changelog for mods marked `version = "latest"`.
- Every 30 minutes the same workflow re-checks mods marked `version = "latest"` (my own Modrinth projects) and publishes when one has a new release, so those reach players with no steps at all. GitHub pauses scheduled workflows after 60 days without commits: if that happens, open the repo's **Actions** tab, pick **Publish pack** and click **Enable workflow**.
- To roll players back to an older pack: `gh workflow run "Publish pack" -f rollback_to=2026.11.11-1` (or **Run workflow** on the Actions tab). It republishes that release's files under a new number. `pack.toml` still lists the newer mods, so change it before the next push.

### The in-game look: `mod/`

Minecraft's own screens get the launcher's style from a small Fabric mod in `mod/`, shipped in the pack as `cubeutilityclient`: the title screen (a turning galaxy, **Play CubeCraft**, Singleplayer, Multiplayer, and round Mods, Settings and Quit buttons), glass buttons and sliders with Manrope labels in every menu, Manrope text in the menus outside a world, the window's title, icon and dark title bar. It also has **the Mods page**: Right Shift (or Mods on the title screen) opens it. Down the left is every installed mod under its own name, with a short line saying what it does, grouped into CubeCraft, Video and performance, Extras, Tools and Libraries, and a search that also knows what each mod is for (try "zoom" or "video"). Picking one shows the same page for every mod on the right: its name, version and who made it, **What it does** in a few points, then its settings, drawn by the page itself: switches, sliders, choices, text fields and buttons, with chips for a mod's categories and a feature's own settings indented under its switch. Changes save straight away, through the mod's own saving. The readers are in `mod/src/main/java/dev/cubeutilityclient/settings/model/` (reflection, so no extra dependencies): Sodium's options (Sodium, Sodium Extra, and pages mods add to it, like MoreCulling's), YACL, Cloth Config, screens built like Minecraft's own Options screens (an `OptionsList`, as in Spectator Inside and CubeCraft Level + Rank, read with the mod's own names, values and tooltips: `ListScreenSettings`), and readers of their own for Cube Utility (every feature by category, plus General and Edit HUD: `CubeUtilitySettings`), CubeCraft AutoVote, Noxesium, EntityCulling and BadOptimizations' settings file. A reader that no longer finds what it expects (a mod renamed something) gives up quietly, and the mod gets the row below instead. A mod they can't read gets a row with **Open** for its own settings screen (no mod's screen is ever shown inside the page), a mod whose settings live on another mod's page (Sodium Extra's) gets a row to that page, and a mod with nothing to set up says so. What the page says about the pack's mods (names, lines, What it does, groups, search words) is in `mod/src/main/java/dev/cubeutilityclient/settings/ModInfo.java`; a mod that isn't there, like a newly added one, is described from its own fabric.mod.json and listed under Extras (or Libraries), so adding a mod to the pack needs no code. Mod Menu lists only Cube Utility Client; every other mod stays installed and working.

**Your stats**, the first row of the Mods page (Right Shift), is a private tab with the player's own CubeCraft stats: a chip for the profile and each game (and one for the old games), each with its numbers as CubeCraft writes them. Cube Utility reads them from the player's Profile by itself, in a lobby about every 6 hours, and keeps them on the player's computer whether or not they joined the leaderboard website; the row at the top of the tab says whether they're on it and has its Join or Leave. The tab reads everything from Cube Utility by reflection (`settings/StatsPanel.java`, through `PublicStats.yourStats()`, `leaderboardAction()` and `readingNow()`, Cube Utility 1.10.0 or newer) and isn't listed without it. Cube Utility asks "Do you want to join the leaderboard website?" once in chat, with Yes and No.

**The HUD editor**, under Your stats (the first row when Your stats isn't listed), moves, resizes and hides everything on the HUD in one place, whichever mod draws it. Its page has **Edit your HUD** (only in a world) and a switch for every part, by who draws it: Minecraft (hotbar, health, armour, hunger, experience bar, item name, effects, boss bar, scoreboard, action bar, title, chat, tab list, and air and mount health once seen), Cube Utility's widgets one by one, and other mods' HUDs. **Edit your HUD** (or an "Open the HUD editor" key, unbound unless a player picks one) opens `hud/HudEditorScreen.java` over the running game: every part has a frame, parts with nothing on screen right now show where they'd be, drag moves a part (it snaps to the screen's edges and middle and to other parts; Alt places it freely), scroll resizes it, right-click hides or shows it, and the chosen part's tag has Reset and Hide. How it works (`mod/src/main/java/dev/cubeutilityclient/hud/`): `HudParts` wraps every layer in Fabric's HUD registry once all mods have started (so a new mod's HUD needs no code); around each layer the GUI drawing is moved and scaled to where the player put it, and `GuiRenderStateMixin` measures where each part's drawing lands, so the next frame knows where it naturally sits. A moved part keeps its distance from the corner, edge middle or centre it's nearest to and stays inside the screen. Cube Utility draws all its widgets in one layer, so `CubeUtilityParts` changes each widget's own place, size and visibility in Cube Utility's settings instead (its own Edit HUD shows the same). Two pack mods draw outside the registry: Sodium Extra's FPS line (`SodiumExtraHudMixin`) and Toggle Sprint Display (at the end of the saving indicator: `HudSavingIndicatorMixin` and `GuiHudMixin`). While the player types, the chat screen draws the chat itself: a moved chat stays where it was put there too, with hovering and clicking links matched to its new place (`ChatScreenMixin`). The full-screen overlays, the crosshair, sleeping and the demo timer stay put; Spectator Inside keeps its own HUD editor (J). Where each part is goes to `config/cubeutilityclient/hud.json` (only what changed, plus where each part was last seen, so the editor can show it while it's away).

**Get more**, under the HUD editor, offers popular mods every player already has: Keystrokes, TNT timer (part of this mod), Sprint status, Effect timers, Faster inventory, Food info and F3 screen. Minecraft can't load a mod while it runs, so they're in the pack like any other mod, and the client keeps them asleep: their own on/off settings are off and their keys unbound (and hidden in Controls), which costs no frame time because each one checks its setting before drawing anything. **Get** switches one on there and then, with no download or restart and a little burst of gold, and it joins the list under "Added mods"; **Remove** puts it back to sleep and remembers how it was set up. In `pack.toml` they're quality-of-life mods that aren't optional (the launcher's Mods screen lists them under "Get more · in the game"). Which mods are there, their names, and which settings and keys put each to sleep is in `mod/src/main/resources/assets/cubeutilityclient/shelf.json`; what each player got is in their `config/cubeutilityclient/shelf.json`. To add one: put it in `pack.toml` the same way, find the boolean settings that hide everything it draws (a path like `com.keyshow.KeyShowConfig.get().enabled`) and its key names, add it to `shelf.json`, and check in a test game that it shows nothing until it's got. If a new version renames those settings, the mod simply stays on as an ordinary mod and leaves Get more, with a warning in the log.

**Browse Modrinth**, under Get more, is the launcher's Modrinth search inside the game: mods for the pack's Minecraft and Fabric, popular ones first, and **Add** has the launcher install a mod with the libraries it needs, exactly as its Mods screen does (the same checks, the same **From Modrinth** list). A running game can't load a new mod, so it's ready the next time Minecraft starts; **Remove** marks a mod to go when the game closes, since Windows keeps a running game's jars locked (hovering it again offers **Keep**). The game reaches the launcher through a small server the launcher opens on 127.0.0.1 while it runs the game (`src-tauri/src/game_api.rs`): a random port, and a random token that every request must carry, both new each launch and written to `config/cubeutilityclient/launcher.json`, which goes when the game closes. A game started any other way (like `./gradlew runClient`) has no such file, and the panel says to use the launcher. The panel is `settings/ModrinthPanel.java`, its connection `settings/ModrinthLink.java`; icons come from Modrinth's image server when they're PNGs, and as two letters otherwise.

**Accounts** (the alt manager) switches the account Minecraft plays with, without closing the game. The account that plays sits at the top left of the title screen (`screen/AccountButton.java`); clicking it opens `screen/AccountsScreen.java`, which lists every account the launcher has signed in. The launcher keeps all of them (each one's refresh token in the Credential Manager, `state/accounts.json` for names and which one plays) and has the same list in its top bar. Picking one asks the launcher for that account's Minecraft login over the same doorway Browse Modrinth uses (`/accounts` in `game_api.rs`; `account/AccountLink.java` in the mod), then `account/SessionSwitch.java` rebuilds everything Minecraft made for the old account at start: the login, the account's settings (multiplayer, chat, friends), chat signing keys, friends and presence, reports, telemetry and Realms, plus the name sent with server resource pack downloads (`PackDownloaderMixin`). Joining a server afterwards signs in as the new account. **Add account** has the launcher open Microsoft's sign-in in the browser and plays as the new account when it's done. Switching only happens outside worlds. Faces come from the launcher's copies of the skins (`account/Faces.java`).

**/sitereport** reports a player on CubeCraft's report site, reports.cubecraft.net, without leaving the game (`report/`). `/sitereport <player> <offence> <YouTube link> [time] [extra info]` is for cheating, teaming, trolling and the like; `/sitereport <player> <offence> [extra info]` is for chat offences and sends the newest screenshot (F2 with chat open, from the last 15 minutes; or name screenshots, or write `screenshot`). Tab offers the players in the tab list and those seen there in the last three hours (`RecentPlayers`, memory only), and the site's offences by short name (`killaura`, `reach`, `swearing`, `spamming`…, made from the site's own names in `Offences`). Several players go comma-separated, up to the site's limit for the offence. Every F2 screenshot gets a **[Report]** button after "Saved screenshot as …" that starts the command with that screenshot. The game does what the site's own page (/report/create) does: it reads the offences, asks the site which evidence each one takes and how many players (/report/change_offence), runs the site's own check (/validate_report) and shows its complaints in chat, and only after **[Send report]** (or `/sitereport send`) posts the report with its screenshots to /report. CubeCraft's site only takes YouTube links as video evidence (it answers "Please use a valid youtube link" to Medal links), so a Medal link gets a note to share the clip to YouTube first; screenshots older than 14 days aren't sent (the site's rules). **Signing in** (`/sitereport login`, or **[Sign in]** in chat) opens a small box with a masked password, so it never sits in chat: the site's own account (an email, made in the game with /registerreports on CubeCraft) is tried first, then CubeCraft Passport (the forums' account, at passport.cubecraft.net, with its authenticator code if it asks). The password only goes to those two CubeCraft addresses and is never kept; the sites' cookies are, encrypted for the Windows account with Windows' data protection (`config/cubeutilityclient/reports-sign-in.bin`), and `/sitereport logout` signs out. The site is read like a browser reads it (`ReportSite`, `Html`, `CookieJar`), so if CubeCraft changes its pages the command says so and asks to report on the website for now. CubeCraft's own /report (the in-game report to staff online) is untouched.

After changing the mod, build the jar and add it like my other mods:

```bash
cd mod && ./gradlew build
```
```bash
npm run pack:add -- mod/build/libs/cube-utility-client-1.2.0+mc26.3.jar --notes "- What changed"
```

Then commit and push as above. Raise `mod_version` in `mod/gradle.properties` for each release, so the jar's name changes with it.

- Gradle starts with any Java 17 or newer and downloads Java 25 for the build by itself (`mod/gradle/gradle-daemon-jvm.properties`).
- `./gradlew runClient` opens a test game with only this mod (offline, no launcher) in a 1280 × 720 window. `-Pwidth=854 -Pheight=480` tries Minecraft's default window size, and `-Ppreview=options` (or `video`, `multiplayer`, `worlds`) opens that menu straight away.
- The textures (star glows, the galaxy's dust lane, the menu backgrounds) are drawn by `mod/tools/GenTextures.java`; after changing it, run `./gradlew genTextures`. The icons are shapes in `LineIcon.java`, drawn at their exact pixel size.
- Manrope comes from Google Fonts under the SIL Open Font License (`mod/src/main/resources/licenses/`). Minecraft draws font glyphs without smoothing, so every text size the screens use has its own font definition in `assets/cubeutilityclient/font/`, each drawing one of three Manrope weights at exactly that size.
- **The tab marker** (`tab/`): the launcher's mark (the gold outline cube with its sparkle, `src/components/Logo.tsx`) in front of the names in the tab list of players who play with the client too, the way other clients show their logo there (you always get it). While the game is on a server or hosts a LAN world, it proves its account to the Cube Utility stats site every 10 minutes, the same Mojang check the stats mod uses (the login only ever goes to Mojang), and every 2 minutes it downloads who did so in the last 25 minutes, as short hashes of UUIDs. The site's side is `web/src/lib/client.ts` in the cubecraft-utility repo, and `OnlineHashTest` checks that both compute the same hashes. The mark is a glyph with one font per GUI scale (`font/badge_N.json`), whose pictures `GenTextures.java` draws from Logo.tsx's shapes pixel for pixel, a step brighter so the thin lines show over the game. `-Dcubeutilityclient.tabMarker=off` turns it off; `-Dcubeutilityclient.tabMarkerApi=http://localhost:3000/api/v1` tries a local copy of the site.

### A beta first (optional)

Players who turn on **Beta updates** in Settings get the beta pack while one is published, and the regular pack otherwise. To try changes on them first, make them on a branch instead of `main` (pushing another branch publishes nothing):

```bash
git switch -c beta
```

Change the pack and commit as above, then push the branch and publish it to beta:

```bash
git push -u origin beta
```
```bash
gh workflow run "Publish pack" --ref beta -f channel=beta
```

Beta jars go to `pack-beta-<version>` pre-releases. Beta players only get what's published to beta, so when the beta is done, merge it into `main` (that publishes it for everyone) and publish beta once more from `main`, which puts them back on the regular mods: `gh workflow run "Publish pack" -f channel=beta`.

### The launcher: tag a release

```bash
npm run release:launcher -- patch
```

This bumps the version (`patch`, `minor`, `major` or an exact one like `1.2.0`), commits, tags `launcher-v<version>` and pushes. GitHub Actions (`release-launcher.yml`) builds the installer, signs the update files with the updater key, and publishes them with `latest.json`. Installed launchers find it within 30 minutes, download it in the background and show "Launcher update ready · Restart"; if the player ignores it, it installs when they close the launcher. Launchers never downgrade.

New players download `CubeUtilityClient_<version>_x64-setup.exe` from the newest launcher release. It installs for their Windows account only, without administrator rights. Until the installer is code-signed, Windows SmartScreen warns about it ("More info", then "Run anyway").

### Keys

Two key pairs sign everything players download. Both secret halves stay out of git; back them up somewhere safe.

| Key | Made by | Secret on this PC | GitHub secret | Without it |
|---|---|---|---|---|
| Pack | `npm run keys:generate` | `pack/signing-key.secret` | `PACK_SIGNING_KEY` | launchers refuse new packs until they get a new build |
| Launcher updates | `npm run keys:updater` | `src-tauri/updater.key` + `.password` | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | installed launchers can't update themselves anymore |

```bash
gh secret set PACK_SIGNING_KEY < pack/signing-key.secret
```
```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY < src-tauri/updater.key
```
```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD < src-tauri/updater.key.password
```

The public halves are built into the app: `PACK_SIGNING_PUBLIC_KEY` in `src-tauri/src/config.rs` and `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

### Test a pack locally

```bash
npm run pack:serve   # serves pack/out at http://127.0.0.1:8799
npm run dev          # debug builds sync from there (or from CUC_PACK_URL)
```

Edit `pack.toml`, run `npm run pack:build`, and the running launcher picks it up within 30 seconds (debug builds check that often). Stop `pack:serve` before changing the pack tool's own code, since Windows can't replace a running program.

## Layout

- `src/`: the UI (React + TypeScript). `src/native.ts` is its only bridge to Rust; outside the app (`dev:web`) those calls do nothing, so the screens still work for design work. Home is drawn over a starfield (`src/space/starfield.ts`, mounted by `components/SpaceBackdrop.tsx`), and the player's character stands on a floating platform in WebGL (`src/character/`): `director.ts` decides what it does (a different opening scene each time the launcher opens, walking about, looking at the mouse, emotes, zero-g floats, reacting to clicks and to PLAY, mining while mods update, blasting off on launch), `moves.ts` has the moves and `stage.ts` the platform. He also has a life of his own around the whole launcher (`src/life/`, drawn by `components/LifeLayer.tsx` over everything and never in the way of a click): trips off the platform to sit on PLAY, swing from the tabs, kick his own name and lean on the status line, routines by the time of day, a hut, a telescope, a plant and a pet that build up over launches, rare marks that stay (a crack in PLAY's edge, his name kicked crooked, a doodle), and once in a long while he breaks out and stays gone for a while, leaving a note. Elements he visits carry `data-cuc-target`; what he has done is kept in the window's localStorage (`cuc:world:v1`), and Settings has "Start his story over".
- `src-tauri/`: the launcher's Rust core. `src/config.rs` holds deployment values, `src/sync/` the pack sync engine, and `capabilities/` limits what the UI may do.
- `crates/manifest/`: the manifest format, its checks, and ed25519 signing, shared by the launcher and the pack tool.
- `tools/pack/`: the pack tool behind the `pack:*` scripts.
- `pack/`: `pack.toml`, my jars (`jars/`), default configs (`configs/`) and `changelog.md`. `out/` (the built manifest) and `.cache/` (downloaded Modrinth jars) aren't committed.
- `mod/`: the in-game look, a Fabric mod (Java, Gradle). `screen/` has the title screen and its buttons, `render/` the drawing helpers and the menu style, `space/` the galaxy, `window/` the title bar and icon, `settings/` the Mods page, Get more and Browse Modrinth, `hud/` the HUD editor, `shelf/` how Get more's mods sleep and wake, `report/` /sitereport and its sign-in, and `mixin/` the hooks into Minecraft.
- `app-icon.svg`: the source for the app icons (`npx tauri icon app-icon.svg`).

## On the player's PC

Everything lives in `%APPDATA%\.cubeutilityclient`: `shared/` (Minecraft, libraries, assets, Java), `instance/` (the game folder with `mods/`), `cache/` (pack files by hash, so rollbacks don't download again), `state/` (the installed manifest, `sync-state.json`, `mod-choices.json`, `modrinth-mods.json`, `settings.json`) and `logs/` (the launcher's log and `game.log`).

- Updates never touch files while the game runs; they apply when it closes. The same goes for the switches on the Mods screen: they install or remove a mod right away, or when Minecraft closes.
- New files are copied in under temp names first, and the state lists every file before anything is swapped, so a crash halfway is finished by the next sync.
- Jars players add themselves stay (listed as extra mods) while the pack has `allowExtraMods = true`.
- **Browse Modrinth** on the Mods screen searches Modrinth for mods that work with the pack's Minecraft and Fabric version, and installs one with a click: the newest release, the libraries it needs, each file checked against Modrinth's SHA-512, straight into `mods/`. They show under **From Modrinth** with a **Remove** button. They're the player's own extra mods, so the launcher doesn't update them, and if the pack later includes the same mod, the pack's copy replaces theirs. `state/modrinth-mods.json` records what came from Modrinth. The tab is hidden when the pack sets `allowExtraMods = false`. The Mods page inside the game has the same search (Browse Modrinth, under Get more), through the launcher; mods added there show here too.
- Every mod on the Mods screen shows its own icon and a line saying what it does, and clicking one opens its details: what it does in plain words, then its version, size, license, who made it, what it needs and what needs it, and links to its source and its Modrinth page; for mods on Modrinth (and every Browse Modrinth result) also its numbers, pictures and whole project page, and Install or the mod's switch right there. The plain words for the pack's mods are in `src/data/modInfo.ts` (the in-game Mods page says the same in `ModInfo.java`); everything else comes from each jar's `fabric.mod.json`, read once per jar by `src-tauri/src/mod_facts.rs`, and from Modrinth (`modrinth_project` in `src-tauri/src/modrinth.rs`, kept for 10 minutes). Links open in the browser only over https, and project pages show pictures only from Modrinth's own CDN.
- **Repair files** (in Settings, and shown when the game fails to start) re-hashes every mod and game file and downloads what's damaged.
- When Minecraft crashes, Home says so and offers **Copy log** (the end of `game.log`) for asking someone for help.
- The tray icon has **Play CubeCraft** and **Quit**; clicking it brings the launcher back while it hides during play.
- Minecraft opens straight on its title screen: before every launch the launcher marks the game's welcome screen (narrator, accessibility, language) as done. On the first launch it also copies the player's settings from the Minecraft they already play, whichever of the Minecraft Launcher (and its profiles), Modrinth App, Prism Launcher, CurseForge or Lunar Client was used last: keybinds, video, sound and language, but not resource pack choices. Anything their file doesn't have (like the keys for the pack's mods) comes from the pack's defaults, `pack/configs/config/cubeutilityclient/default-options.txt` (my own settings); a player with no other Minecraft gets those defaults whole. A file it replaces is kept as `state/options-before-import.txt`. Keys that arrive later, with a mod a pack update brings (Minecraft writes a new mod's key unbound when the mod has none of its own, like Cube Utility's freelook), get the pack's binding before the next launch, once each: a key the player set themselves stays theirs, and a pack key waits while its button holds another of the player's keys that the pack keeps elsewhere (vanilla's Pick Block on the middle mouse). `state/pack-keys-given.txt` lists the keys already handed out.
- The player's old servers, screenshots and resource packs are in the client. Before every launch the servers in their other installs' `servers.dat` (the same launchers as above) that the client's list doesn't have are added to the end of it, with names and icons, once per address: a server removed in the client stays removed (`state/servers-given.txt`). The client's `screenshots` folder is a junction to the Minecraft Launcher's `.minecraft\screenshots`, so old screenshots are there and new ones land next to them; the client's own screenshots move there first, and the other installs' screenshots are copied in once each (`state/screenshots-given.txt`). The `resourcepacks` folder works the same way: a junction to `.minecraft\resourcepacks`, with the other installs' packs (zipped or unzipped) copied in once each (`state/resourcepacks-given.txt`), so every pack the player has shows in the game's resource pack list. Without a `.minecraft` folder the client keeps its own.
- The pack's mods start with my own settings (`pack/configs`, "if-missing", so a player's changes always stay). To refresh them from my game, copy the files from my `.minecraft\config` again, without anything personal: no stats or caches, no OBS password in Cube Utility's `config.json`, and never `assistant-bridge.json` (its token) or Packet Logger's choices (its pack copy only switches it off).
- **Fast start.** Two things keep the loading screen short:
  - Font loading takes milliseconds instead of about 8 seconds (`render/FontSelection.java`, `mixin/FontSetMixin.java`, `mixin/FontManagerMixin.java`). Minecraft builds each font by asking every provider about every code point the font has, and this mod's menu fonts (about 90, each falling back to the default font) times CubeCraft's 55 extra default-font providers times the Unicode font's 115,000 code points made that the longest step of every start, with the window not responding. For Minecraft's own provider types the answer is exactly the code points a provider lists, so the same choice comes out of a few bit operations; other providers are still asked one by one, and the glyphs-by-width table (only for obfuscated text) is made when it's first needed. Checked against Minecraft's own walk for all 97 font sets with CubeCraft's pack: same providers, same tables. A leftover walk over every code point in `FontManager.finalizeProviderLoading`, whose answers were thrown away, is skipped too.
  - Players who play in full screen get a game ready in the background too. It waits in a hidden window of the usual size and goes full screen when PLAY shows it (`background/FullscreenLater.java`). With Cubes Without Borders on, that mod does the switch itself once loading is done, so the launcher doesn't start the game early when Cubes Without Borders is set to go full screen before that. When the launcher stops a waiting game (a pack update, closing the launcher), it clears the unclean-start mark Minecraft leaves until it has loaded, because Minecraft would otherwise turn full screen off and switch the graphics API on the next start, as after a crash.
- **Low latency for PvP.** Nothing between a click and the server, or between the server and the screen, waits longer than it has to:
  - Packet Logger starts switched off (F7 switches it on). On, it formats every packet before an attack or a click leaves and before what the server sends reaches the game.
  - EntityCulling looks where things are every tick instead of every fifth, and never hides players or what they shoot and throw, so an opponent stepping out from behind a wall is drawn the moment they can be seen, not up to a quarter of a second later.
  - The Cube Utility Client mod runs the thread that reads and writes the server's packets at the game thread's priority (`mixin/ConnectionMixin.java`).
  - The settings for players who already had the files reach them once, through the launcher (`mod_configs.rs`), like Dynamic FPS's. What's deliberately not touched: when clicks are handled (each one goes out with the next game tick, as in vanilla, because sending them between ticks looks like a cheat to anticheats) and how other players' movement is smoothed (over the two ticks between their position updates; less would make them stutter). Tried and taken back out: ZGC as Java's garbage collector and above-normal priority for the game (launcher 1.2.1, gone again in 1.2.2). ZGC never stopped the game to collect, where G1 stops it for 14 to 34 ms every few seconds on a fast PC (up to 55 ms on two cores), but in the first CubeCraft session with them the frame rate in fights was lower (about 470 instead of 750, though in busier games) and PvP felt off, so the game starts with Java's defaults and normal priority, as before.
- While Minecraft is on a server, the game tells the Cube Utility stats site every 10 minutes that this account plays with the client, so other players with the client see the client's mark by its name in the tab list. The site keeps only the UUID and when it last heard, deletes them after a day, and publishes nothing but a short hash of the UUID for 25 minutes. The account doesn't join the leaderboard and gets no page there.

## Notes

- The first `npm run dev` compiles about 350 Rust crates and takes a few minutes. After that, rebuilds take seconds.
- The window is frameless. Empty parts of the top bar drag it (`data-tauri-drag-region`), and the minimize, maximize and close buttons are part of the UI.
- Release builds sync the pack from GitHub Pages: https://sisukah.github.io/cube-utility-client/stable/manifest.json (`PACK_BASE_URL` in `src-tauri/src/config.rs`). Debug builds use the local `pack:serve` instead.
- Launcher updates come from `releases/latest/download/latest.json` (`plugins.updater` in `src-tauri/tauri.conf.json`), so pack releases are never marked "latest".
- In a world, menu text keeps Minecraft's own font (only buttons and sliders change), because servers like CubeCraft draw parts of their menus with extra glyphs in that font. Sodium's video settings keep Sodium's own look.
- The dark title bar needs Windows 10 version 1809 or newer. Its exact colours (instead of Windows' dark grey) need Windows 11.
