//! The launcher's state, the commands the UI calls, pack updates, and running the game.
//! State changes go to the UI as `launcher://state` events, pack details as `pack://info`.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use cuc_manifest::Manifest;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};

#[cfg(debug_assertions)]
use crate::auth::AuthError;
use crate::auth::Auth;
use crate::config;
use crate::error::{Error, Result};
use crate::game::{self, launch, GamePlan};
use crate::net::{Download, Net, Progress};
use crate::paths::Paths;
use crate::settings::SettingsStore;
use crate::sync::{PackSync, Report};

pub mod background;

const STATE_EVENT: &str = "launcher://state";
const PACK_EVENT: &str = "pack://info";
/// The log line that means the game has finished loading to the title screen.
const READY_LINE: &str = "Sound engine started";
/// Log lines that mean Fabric refused the mods. It then shows its own error window and waits.
const FAILED_LINES: &[&str] = &["Incompatible mods found!", "Mod discovery failed!", "Mod resolution failed"];

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Phase {
    Checking,
    /// Downloading or applying a pack update.
    Syncing { done_bytes: u64, total_bytes: u64, current: String },
    /// Repair: checking every game file against its hash.
    Verifying { done_files: u64, total_files: u64 },
    NeedsInstall { download_bytes: u64 },
    Installing { done_bytes: u64, total_bytes: u64, current: String },
    Ready,
    Launching,
    Playing { started_at_ms: u64 },
    /// `crashed`: Minecraft itself closed with an error, so the game log is worth copying.
    Error { message: String, crashed: bool },
}

impl Phase {
    fn failed(error: &Error) -> Self {
        Phase::Error { message: error.to_string(), crashed: matches!(error, Error::Crashed(_)) }
    }
}

/// What the UI shows about the pack.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackInfo {
    /// A pack server is set. Release builds have none until the GitHub repo exists.
    pub configured: bool,
    pub channel: String,
    pub pack_version: Option<String>,
    pub minecraft: String,
    pub loader_version: String,
    pub java_major: Option<u32>,
    /// Mods installed from the pack.
    pub mod_count: usize,
    pub notes_title: Option<String>,
    pub notes: Option<String>,
    /// The last time the pack server answered (ms since 1970).
    pub checked_at_ms: Option<u64>,
    pub offline: bool,
    pub problem: Option<String>,
    /// A newer pack is waiting for the game to close.
    pub update_ready: bool,
    /// When the launcher last changed the mods while it was open (ms since 1970).
    pub updated_at_ms: Option<u64>,
    /// Jars the player added to the mods folder themselves.
    pub extra_mods: Vec<String>,
    /// Jars moved to mods-disabled because the pack doesn't allow extra mods.
    pub disabled_mods: Vec<String>,
    /// Something worth knowing that isn't a problem, like "no beta release right now".
    pub note: Option<String>,
}

impl PackInfo {
    fn describe(&mut self, manifest: Option<&Manifest>) {
        match manifest {
            Some(m) => {
                self.pack_version = Some(m.pack_version.clone());
                self.minecraft = m.minecraft.clone();
                self.loader_version = m.loader.version.clone();
                self.java_major = m.java.as_ref().map(|j| j.major);
                self.notes_title = m.notes.as_ref().map(|n| n.title.clone());
                self.notes = m.notes.as_ref().map(|n| n.markdown.clone());
            }
            None => {
                self.minecraft = config::DEFAULT_MINECRAFT_VERSION.to_string();
                self.loader_version = config::DEFAULT_FABRIC_LOADER_VERSION.to_string();
            }
        }
    }
}

pub struct Launcher {
    paths: Paths,
    net: Net,
    sync: PackSync,
    /// The channel the installed pack came from: beta when the player wants it and one is out.
    channel: Mutex<String>,
    phase: Mutex<Phase>,
    pack: Mutex<PackInfo>,
    /// The installed pack. It decides the Minecraft, Fabric and Java versions.
    manifest: Mutex<Option<Arc<Manifest>>>,
    plan: tokio::sync::Mutex<Option<(String, Arc<GamePlan>)>>,
    /// Held while a sync, an install, a repair or a game runs.
    work: tokio::sync::Mutex<()>,
    /// Set from PLAY or Repair until it's done, so a second click doesn't queue another.
    requested: AtomicBool,
    /// True from the moment the game starts until it exits.
    playing: AtomicBool,
    /// A switch flipped (or Beta updates changed) after the last sync started, so it has to
    /// run again. Whoever holds `work` when that happens catches up when it's done.
    resync: AtomicBool,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

impl Launcher {
    pub fn new(paths: Paths, net: Net, app_version: String, beta: bool) -> Self {
        let sync = PackSync::new(paths.clone(), net.clone(), app_version);
        // Show the installed pack right away, before the server has answered.
        let beta_pack = if beta { sync.installed(BETA) } else { None };
        let channel = if beta_pack.is_some() { BETA } else { config::DEFAULT_CHANNEL }.to_string();
        let manifest = beta_pack.or_else(|| sync.installed(config::DEFAULT_CHANNEL));
        let (checked_at_ms, mod_count) = sync.saved_status();
        let mut pack = PackInfo { configured: config::pack_base_url().is_some(), channel: channel.clone(), checked_at_ms, mod_count, ..Default::default() };
        pack.describe(manifest.as_deref());
        Self {
            paths,
            net,
            sync,
            channel: Mutex::new(channel),
            phase: Mutex::new(Phase::Checking),
            pack: Mutex::new(pack),
            manifest: Mutex::new(manifest),
            plan: tokio::sync::Mutex::new(None),
            work: tokio::sync::Mutex::new(()),
            requested: AtomicBool::new(false),
            playing: AtomicBool::new(false),
            resync: AtomicBool::new(false),
        }
    }

    fn current(&self) -> Phase {
        lock(&self.phase).clone()
    }

    /// Minecraft is running (started by this launcher).
    pub fn is_playing(&self) -> bool {
        self.playing.load(Ordering::SeqCst)
    }

    /// The installed pack.
    pub fn installed_manifest(&self) -> Option<Arc<Manifest>> {
        lock(&self.manifest).clone()
    }

    pub fn paths(&self) -> &Paths {
        &self.paths
    }

    pub fn net(&self) -> &Net {
        &self.net
    }

    /// Jars came or went outside a sync (installs from Modrinth): the Mods screen reloads.
    pub fn note_extras(&self, app: &AppHandle, added: &[String], removed: &[String]) {
        self.update_pack(app, |pack| {
            pack.extra_mods.retain(|path| !removed.contains(path));
            for path in added {
                if !pack.extra_mods.contains(path) {
                    pack.extra_mods.push(path.clone());
                }
            }
            pack.extra_mods.sort();
        });
        // A game waiting in the background was started without these changes.
        let app = app.clone();
        tauri::async_runtime::spawn(async move { background::stop(&app, "mods were added or removed").await });
    }

    fn set(&self, app: &AppHandle, phase: Phase) {
        *lock(&self.phase) = phase.clone();
        let _ = app.emit(STATE_EVENT, phase);
    }

    fn pack_info(&self) -> PackInfo {
        lock(&self.pack).clone()
    }

    fn update_pack(&self, app: &AppHandle, change: impl FnOnce(&mut PackInfo)) {
        let info = {
            let mut pack = lock(&self.pack);
            change(&mut pack);
            pack.clone()
        };
        let _ = app.emit(PACK_EVENT, info);
    }

    fn take_report(&self, app: &AppHandle, report: &Report, problem: Option<String>) {
        if report.manifest.is_some() {
            *lock(&self.manifest) = report.manifest.clone();
        }
        self.update_pack(app, |pack| {
            if report.manifest.is_some() {
                pack.describe(report.manifest.as_deref());
                pack.mod_count = report.mods_installed;
            }
            pack.checked_at_ms = report.checked_at_ms;
            pack.offline = report.offline;
            pack.problem = problem.or_else(|| report.problem.clone());
            pack.extra_mods = report.extras.clone();
            if !report.moved_extras.is_empty() {
                pack.disabled_mods = report.moved_extras.clone();
            }
            if report.changed {
                pack.updated_at_ms = Some(now_ms());
                pack.update_ready = false;
            }
        });
    }

    /// Minecraft, Fabric Loader and Java runtime, from the installed pack.
    fn game_target(&self) -> (String, String, Option<String>) {
        match lock(&self.manifest).as_ref() {
            Some(m) => (m.minecraft.clone(), m.loader.version.clone(), m.java.as_ref().map(|j| j.component.clone())),
            None => (config::DEFAULT_MINECRAFT_VERSION.to_string(), config::DEFAULT_FABRIC_LOADER_VERSION.to_string(), None),
        }
    }

    async fn plan(&self, refresh: bool) -> Result<Arc<GamePlan>> {
        let (minecraft, loader, java) = self.game_target();
        let key = format!("{minecraft}/{loader}/{}", java.as_deref().unwrap_or("-"));
        let mut cached = self.plan.lock().await;
        if let Some((cached_key, plan)) = cached.as_ref() {
            if !refresh && *cached_key == key {
                return Ok(plan.clone());
            }
        }
        let started = Instant::now();
        let plan = Arc::new(game::resolve(&self.net, &self.paths, &minecraft, &loader, java.as_deref()).await?);
        tracing::info!("resolved {} ({} files) in {:.1}s", plan.version.id, plan.downloads.len(), started.elapsed().as_secs_f32());
        *cached = Some((key, plan.clone()));
        Ok(plan)
    }

    fn channel(&self) -> String {
        lock(&self.channel).clone()
    }

    /// While the game runs, files can't change: only notes that an update is waiting.
    async fn check_while_playing(&self, app: &AppHandle) {
        if lock(&self.pack).update_ready {
            return;
        }
        if self.sync.peek(&self.channel()).await {
            tracing::info!("a pack update is ready; it applies when the game closes");
            self.update_pack(app, |pack| pack.update_ready = true);
        }
    }
}

/// At startup and then every few minutes: apply pack updates, and check the game is installed.
pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        refresh(&app, true).await;
        loop {
            tokio::time::sleep(config::PACK_CHECK_INTERVAL).await;
            refresh(&app, false).await;
        }
    });
}

async fn refresh(app: &AppHandle, startup: bool) {
    let launcher = app.state::<Launcher>();
    let mut startup = startup;
    loop {
        if launcher.playing.load(Ordering::SeqCst) {
            launcher.check_while_playing(app).await;
            return;
        }
        {
            // Something else is running (PLAY, an install, a repair, another sync): it syncs
            // anyway, and catches up when it's done if a switch flipped meanwhile.
            let Ok(_work) = launcher.work.try_lock() else { return };
            let changed = match sync_pack(app, &launcher, false).await {
                Ok(changed) => changed,
                Err(error) => {
                    tracing::error!("pack sync failed: {error}");
                    launcher.update_pack(app, |pack| pack.problem = Some(format!("Update failed: {error}")));
                    true
                }
            };
            let showing_progress = matches!(launcher.current(), Phase::Checking | Phase::Syncing { .. });
            if startup || changed || showing_progress {
                let phase = game_phase(&launcher, startup).await;
                launcher.set(app, phase);
            }
        }
        // Ready to play (and the lock is free again): the game can start in the background.
        if matches!(launcher.current(), Phase::Ready) {
            background::nudge(app);
        }
        // A switch flipped while that sync ran, so its own sync couldn't start: go again.
        if !launcher.resync.load(Ordering::SeqCst) {
            return;
        }
        startup = false;
    }
}

/// After PLAY or Repair let go of the lock: a switch that flipped while they ran applies now.
async fn catch_up(app: &AppHandle) {
    if app.state::<Launcher>().resync.load(Ordering::SeqCst) {
        refresh(app, false).await;
    }
}

/// Ready, or what still has to be downloaded before the game can start.
async fn game_phase(launcher: &Launcher, refresh: bool) -> Phase {
    match launcher.plan(refresh).await {
        Ok(plan) => {
            let missing = plan.missing();
            if missing.is_empty() {
                Phase::Ready
            } else {
                Phase::NeedsInstall { download_bytes: missing.iter().filter_map(|d| d.size).sum() }
            }
        }
        Err(error) => {
            tracing::error!("checking the game failed: {error}");
            Phase::failed(&error)
        }
    }
}

const BETA: &str = "beta";

/// Brings the mods in line with the newest pack, showing progress only when something
/// downloads or changes. If a new pack can't be downloaded, the installed one stays. Returns
/// whether the mods changed.
async fn sync_pack(app: &AppHandle, launcher: &Launcher, repair: bool) -> Result<bool> {
    // This sync reads the newest switches and settings; changes after this point set it again.
    launcher.resync.store(false, Ordering::SeqCst);
    let wants_beta = app.state::<SettingsStore>().get().beta_updates;
    let mut channel = if wants_beta { BETA } else { config::DEFAULT_CHANNEL };
    let mut prepared = launcher.sync.prepare(channel, true, repair).await?;
    let mut note = None;
    if wants_beta && !prepared.has_pack() {
        // Nothing published on beta yet: stay on the regular pack.
        channel = config::DEFAULT_CHANNEL;
        prepared = launcher.sync.prepare(channel, true, repair).await?;
        note = Some("There's no beta release right now, so you're on the regular pack.".to_string());
    }
    *lock(&launcher.channel) = channel.to_string();
    launcher.update_pack(app, |pack| {
        pack.channel = channel.to_string();
        pack.note = note;
    });
    let mut problem = None;
    if !prepared.downloads.is_empty() {
        let downloads = prepared.downloads.clone();
        let syncing = |done_bytes, total_bytes, current| Phase::Syncing { done_bytes, total_bytes, current };
        if let Err(error) = download_with_progress(app, downloads, 8, syncing).await {
            if !prepared.is_update() {
                return Err(error);
            }
            tracing::warn!("the pack update couldn't download ({error}); keeping the installed pack");
            let offline = prepared.report.offline;
            let checked_at_ms = prepared.report.checked_at_ms;
            prepared = launcher.sync.prepare(channel, false, false).await?;
            if !prepared.downloads.is_empty() {
                return Err(error);
            }
            prepared.report.offline = offline;
            prepared.report.checked_at_ms = checked_at_ms;
            problem = Some(format!("Update failed: {error}"));
        }
    }
    if prepared.has_changes() {
        // A game waiting in the background has the old mods open: it goes first.
        background::stop(app, "the mods are changing").await;
        launcher.set(app, Phase::Syncing { done_bytes: 0, total_bytes: 0, current: "Applying the update".into() });
    }
    let mut report = launcher.sync.finish(prepared).await?;
    // A mod the player installed from Modrinth that the pack now has itself: the pack's copy wins.
    if let Some(manifest) = report.manifest.clone() {
        let dropped = crate::modrinth::drop_pack_duplicates(&launcher.paths, &manifest).await;
        if !dropped.is_empty() {
            report.extras.retain(|path| !dropped.contains(path));
            report.changed = true;
        }
    }
    launcher.take_report(app, &report, problem);
    // CubeCraft's resource pack, so the game starts with it (see game::server_packs).
    if let Some(manifest) = launcher.installed_manifest() {
        game::server_packs::fetch(&launcher.net, &launcher.paths, &manifest.server_packs).await;
    }
    Ok(report.changed)
}

/// Downloads with the progress shown as `phase` a few times per second.
async fn download_with_progress(app: &AppHandle, items: Vec<Download>, concurrency: usize, phase: fn(u64, u64, String) -> Phase) -> Result<()> {
    let launcher = app.state::<Launcher>();
    let total: u64 = items.iter().filter_map(|d| d.size).sum();
    let count = items.len();
    let progress = Arc::new(Progress::default());
    progress.total_bytes.store(total, Ordering::Relaxed);
    tracing::info!("downloading {count} files ({:.1} MB)", total as f64 / 1_048_576.0);

    let ticker = {
        let app = app.clone();
        let progress = progress.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let state = phase(progress.done_bytes.load(Ordering::Relaxed), progress.total_bytes.load(Ordering::Relaxed), progress.current());
                app.state::<Launcher>().set(&app, state);
                tokio::time::sleep(Duration::from_millis(150)).await;
            }
        })
    };
    let started = Instant::now();
    let result = launcher.net.download_all(items, concurrency, progress).await;
    ticker.abort();
    result?;
    tracing::info!("downloaded {count} files in {:.1}s", started.elapsed().as_secs_f32());
    Ok(())
}

#[tauri::command]
pub fn launcher_state(launcher: tauri::State<'_, Launcher>) -> Phase {
    launcher.current()
}

#[tauri::command]
pub fn pack_info(launcher: tauri::State<'_, Launcher>) -> PackInfo {
    launcher.pack_info()
}

/// Checks for a pack update now (the "Retry" after a failed update).
#[tauri::command]
pub fn sync_now(app: AppHandle) {
    sync_soon(&app);
}

/// Starts a sync in the background. When other work holds the lock, that work runs the sync
/// once it's done instead.
pub fn sync_soon(app: &AppHandle) {
    app.state::<Launcher>().resync.store(true, Ordering::SeqCst);
    let app = app.clone();
    tauri::async_runtime::spawn(async move { refresh(&app, false).await });
}

/// Switches an optional mod on or off. It's installed or removed by the next sync, which
/// starts right away unless the game is running.
#[tauri::command]
pub fn set_mod_enabled(app: AppHandle, id: String, enabled: bool) -> Result<()> {
    let launcher = app.state::<Launcher>();
    // Only mods that the installed pack lets players switch.
    let switchable = lock(&launcher.manifest).as_ref().is_some_and(|m| m.files.iter().any(|f| f.id == id && crate::sync::is_switchable(f)));
    if !switchable {
        return Err(Error::Message(format!("'{id}' isn't a mod you can switch on or off.")));
    }
    launcher.sync.set_choice(&id, enabled)?;
    sync_soon(&app);
    Ok(())
}

/// What the Mods screen shows.
#[tauri::command]
pub fn mods_view(launcher: tauri::State<'_, Launcher>) -> crate::mods::ModsView {
    let manifest = lock(&launcher.manifest).clone();
    let pack = launcher.pack_info();
    let from_modrinth = crate::modrinth::installed(&launcher.paths);
    crate::mods::build(manifest.as_deref(), &launcher.sync.choices(), &launcher.sync.updated_from(), pack.extra_mods, pack.disabled_mods, &from_modrinth)
}

/// The end of the last game log, for "Copy log" after a crash.
#[tauri::command]
pub fn game_log(launcher: tauri::State<'_, Launcher>) -> Result<String> {
    const MAX: usize = 256 * 1024;
    let bytes = std::fs::read(launcher.paths.logs().join("game.log")).map_err(|_| Error::Message("There's no game log yet.".into()))?;
    let tail = &bytes[bytes.len().saturating_sub(MAX)..];
    Ok(String::from_utf8_lossy(tail).into_owned())
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Folder {
    Game,
    Logs,
}

/// Opens the game folder or the logs in File Explorer.
#[tauri::command]
pub fn open_folder(app: AppHandle, folder: Folder) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    let launcher = app.state::<Launcher>();
    let path = match folder {
        Folder::Game => launcher.paths.instance(),
        Folder::Logs => launcher.paths.logs(),
    };
    std::fs::create_dir_all(&path)?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| Error::Message(format!("couldn't open the folder: {e}")))
}

/// PLAY: updates the mods, installs whatever is missing, then starts the game. `target`
/// overrides the saved "Launch into" choice (the tray's Play CubeCraft).
#[tauri::command]
pub fn play(app: AppHandle, target: Option<launch::LaunchTarget>) -> Result<()> {
    start_play(app, target)
}

/// The tray's "Play CubeCraft".
pub fn play_from_tray(app: &AppHandle) {
    show_window(app);
    if let Err(error) = start_play(app.clone(), Some(launch::LaunchTarget::Cubecraft)) {
        tracing::info!("play from the tray: {error}");
    }
}

fn start_play(app: AppHandle, target: Option<launch::LaunchTarget>) -> Result<()> {
    let launcher = app.state::<Launcher>();
    if launcher.requested.swap(true, Ordering::SeqCst) {
        return Err(Error::Message("The game is already starting.".into()));
    }
    let settings = app.state::<SettingsStore>().get();
    let options = launch::LaunchOptions {
        target: target.unwrap_or(settings.launch_target),
        memory_gb: settings.memory_gb,
        hide_while_playing: settings.hide_while_playing,
        background: false,
    };
    tauri::async_runtime::spawn(async move {
        let launcher = app.state::<Launcher>();
        // Waits for a background sync to finish first.
        let work = launcher.work.lock().await;
        let result = run(&app, &launcher, options).await;
        launcher.playing.store(false, Ordering::SeqCst);
        // An update that came out, or switches flipped, while the game ran. After a crash they
        // wait for the next check, so the crash message stays up.
        let finished = result.is_ok();
        if finished && (lock(&launcher.pack).update_ready || launcher.resync.load(Ordering::SeqCst)) {
            if let Err(error) = sync_pack(&app, &launcher, false).await {
                tracing::error!("pack sync failed: {error}");
                launcher.update_pack(&app, |pack| pack.problem = Some(format!("Update failed: {error}")));
            }
        }
        let phase = match result {
            Ok(()) => game_phase(&launcher, false).await,
            Err(error) => {
                tracing::error!("play failed: {error}");
                show_window(&app);
                Phase::failed(&error)
            }
        };
        launcher.set(&app, phase);
        drop(work);
        launcher.requested.store(false, Ordering::SeqCst);
        if finished {
            catch_up(&app).await;
            // Ready for the next PLAY.
            background::nudge(&app);
        }
    });
    Ok(())
}

async fn run(app: &AppHandle, launcher: &Launcher, options: launch::LaunchOptions) -> Result<()> {
    launcher.set(app, Phase::Checking);
    // Who's playing comes first, so nothing downloads for a player who can't start the game.
    let account = account(app).await?;
    // The mods next, so the game never starts with a folder that's halfway through an update.
    sync_pack(app, launcher, false).await?;
    let plan = launcher.plan(false).await?;
    let missing = plan.missing();
    if !missing.is_empty() {
        install(app, &plan, missing).await?;
    }
    // A game that started in the background for this player: PLAY just shows it.
    if let Some(waiting) = background::claim(app, &account, options.memory_gb).await {
        return background::play(app, launcher, waiting, &options).await;
    }
    start_game(app, launcher, &plan, &account, options).await
}

/// The signed-in player. Development builds fall back to an offline test player.
async fn account(app: &AppHandle) -> Result<launch::Account> {
    match app.state::<Auth>().launch_account(app).await {
        Ok(Some(account)) => Ok(account),
        #[cfg(debug_assertions)]
        Ok(None) | Err(AuthError::NotApproved) => {
            tracing::info!("no Minecraft login; starting with the offline dev player");
            Ok(launch::dev_account())
        }
        #[cfg(not(debug_assertions))]
        Ok(None) => Err(Error::Message("Sign in with your Microsoft account to play.".into())),
        Err(error) => Err(Error::Message(error.to_string())),
    }
}

/// Repair: re-checks every mod and game file against its hash and downloads what's wrong.
#[tauri::command]
pub fn repair(app: AppHandle) -> Result<()> {
    let launcher = app.state::<Launcher>();
    if launcher.playing.load(Ordering::SeqCst) {
        return Err(Error::Message("Close Minecraft first, then repair.".into()));
    }
    if launcher.requested.swap(true, Ordering::SeqCst) {
        return Err(Error::Message("The launcher is busy. Wait a moment and try again.".into()));
    }
    tauri::async_runtime::spawn(async move {
        let launcher = app.state::<Launcher>();
        let work = launcher.work.lock().await;
        // A game waiting in the background holds the files Repair may replace.
        background::stop(&app, "repairing files").await;
        let result = repair_files(&app, &launcher).await;
        let finished = result.is_ok();
        let phase = match result {
            Ok(()) => game_phase(&launcher, false).await,
            Err(error) => {
                tracing::error!("repair failed: {error}");
                Phase::failed(&error)
            }
        };
        launcher.set(&app, phase);
        drop(work);
        launcher.requested.store(false, Ordering::SeqCst);
        if finished {
            catch_up(&app).await;
        }
    });
    Ok(())
}

async fn repair_files(app: &AppHandle, launcher: &Launcher) -> Result<()> {
    launcher.set(app, Phase::Checking);
    sync_pack(app, launcher, true).await?;
    let plan = launcher.plan(true).await?;
    let started = Instant::now();
    let broken = verify_all(app, plan.downloads.clone()).await?;
    tracing::info!("repair: checked {} game files in {:.1}s; {} need downloading again", plan.downloads.len(), started.elapsed().as_secs_f32(), broken.len());
    if !broken.is_empty() {
        install(app, &plan, broken).await?;
    }
    Ok(())
}

/// Hashes every file on all cores, showing progress. Returns the ones that are wrong.
async fn verify_all(app: &AppHandle, files: Vec<Download>) -> Result<Vec<Download>> {
    let total_files = files.len() as u64;
    let done = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let ticker = {
        let app = app.clone();
        let done = done.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let done_files = done.load(Ordering::Relaxed);
                app.state::<Launcher>().set(&app, Phase::Verifying { done_files, total_files });
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
    };
    let result = tokio::task::spawn_blocking(move || {
        let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).clamp(1, 8);
        let chunk = files.len().div_ceil(threads).max(1);
        std::thread::scope(|scope| {
            let workers: Vec<_> = files
                .chunks(chunk)
                .map(|part| {
                    let done = &done;
                    scope.spawn(move || {
                        part.iter()
                            .filter(|file| {
                                let ok = file.verify();
                                done.fetch_add(1, Ordering::Relaxed);
                                !ok
                            })
                            .cloned()
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            workers.into_iter().flat_map(|worker| worker.join().unwrap_or_default()).collect::<Vec<_>>()
        })
    })
    .await;
    ticker.abort();
    result.map_err(|e| Error::Message(format!("the file check stopped unexpectedly: {e}")))
}

async fn install(app: &AppHandle, plan: &GamePlan, missing: Vec<Download>) -> Result<()> {
    for dir in &plan.directories {
        tokio::fs::create_dir_all(dir).await?;
    }
    let installing = |done_bytes, total_bytes, current| Phase::Installing { done_bytes, total_bytes, current };
    download_with_progress(app, missing, 16, installing).await
}

/// Straight to the title screen: Minecraft's welcome screen is marked as done, and on the first
/// launch the player's settings come over from the Minecraft they already play. Keys for mods a
/// pack update brought get the pack's binding once, and so do the settings the pack decides, in
/// options.txt and in mods' config files (no lower frame rate while idle), and CubeCraft's
/// resource pack. The servers in the player's other installs join the server list, and the
/// screenshots and resource packs folders are the Minecraft Launcher's, with what the other
/// installs have in theirs copied in. A problem here never stops the game from starting.
async fn prepare_options(app: &AppHandle, launcher: &Launcher) {
    let paths = launcher.paths.clone();
    let server_packs = launcher.installed_manifest().map(|m| m.server_packs.clone()).unwrap_or_default();
    let (appdata, home) = (app.path().data_dir().ok(), app.path().home_dir().ok());
    let prepared = tokio::task::spawn_blocking(move || {
        let (others, other_servers, game_dirs) = match (&appdata, &home) {
            (Some(appdata), Some(home)) => (
                game::options::find_others(appdata, home),
                game::options::find_in(appdata, home, "servers.dat"),
                game::options::game_dirs(appdata, home).into_iter().map(|(dir, _)| dir).collect(),
            ),
            _ => (Vec::new(), Vec::new(), Vec::new()),
        };
        let prepared = game::options::prepare(&paths, &others);
        let keys = game::options::give_pack_keys(&paths);
        let settings = [game::options::give_pack_settings(&paths), game::mod_configs::give_pack_settings(&paths)];
        let servers = game::servers::bring_over(&paths, &other_servers);
        let minecraft = appdata.map(|appdata| appdata.join(".minecraft"));
        let shared = [game::shared_folders::SCREENSHOTS, game::shared_folders::RESOURCE_PACKS]
            .map(|folder| (folder.name, game::shared_folders::share(&paths, folder, minecraft.as_deref(), &game_dirs)));
        (prepared, keys, settings, game::server_packs::switch_on(&paths, &server_packs), servers, shared)
    })
    .await;
    let Ok((prepared, keys, settings, packs, servers, shared_folders)) = prepared else {
        tracing::warn!("couldn't prepare options.txt");
        return;
    };
    match servers {
        Ok(servers) if !servers.is_empty() => tracing::info!("added {} server(s) from the player's other Minecraft installs", servers.len()),
        Ok(_) => {}
        Err(error) => tracing::warn!("couldn't add the servers from the player's other Minecraft installs ({error})"),
    }
    for (name, result) in shared_folders {
        match result {
            Ok(shared) => {
                if let Some(folder) = &shared.linked {
                    tracing::info!("the {name} folder is now {} ({} of the client's own moved there)", folder.display(), shared.moved);
                }
                if shared.copied > 0 {
                    tracing::info!("copied {} from {name} in the player's other Minecraft installs", shared.copied);
                }
            }
            Err(error) => tracing::warn!("couldn't share the {name} folder ({error})"),
        }
    }
    match packs {
        Ok(packs) if !packs.is_empty() => tracing::info!("switched on {} so the game starts with it", packs.join(", ")),
        Ok(_) => {}
        Err(error) => tracing::warn!("couldn't switch on the server resource packs ({error})"),
    }
    match prepared {
        Ok(game::options::Prepared::Imported(from)) => tracing::info!("brought the player's Minecraft settings over from {from}"),
        Ok(game::options::Prepared::PackDefaults) => tracing::info!("started options.txt from the pack's default settings"),
        Ok(game::options::Prepared::SkippedWelcome) => tracing::info!("marked Minecraft's welcome screen as done"),
        Ok(game::options::Prepared::Unchanged) => {}
        Err(error) => tracing::warn!("couldn't prepare options.txt ({error}); Minecraft may show its welcome screen"),
    }
    match keys {
        Ok(keys) if !keys.is_empty() => tracing::info!("gave the player the pack's keys for {}", keys.join(", ")),
        Ok(_) => {}
        Err(error) => tracing::warn!("couldn't give the player the pack's keys ({error})"),
    }
    for result in settings {
        match result {
            Ok(settings) if !settings.is_empty() => tracing::info!("set the pack's choice for {}", settings.join(", ")),
            Ok(_) => {}
            Err(error) => tracing::warn!("couldn't set the settings the pack decides ({error})"),
        }
    }
}

/// Starts the game and waits until it exits. Ok when it closed normally.
async fn start_game(app: &AppHandle, launcher: &Launcher, plan: &GamePlan, account: &launch::Account, options: launch::LaunchOptions) -> Result<()> {
    launcher.set(app, Phase::Launching);
    let game = spawn_game(app, launcher, plan, account, &options).await?;
    launcher.playing.store(true, Ordering::SeqCst);
    watch_game(app, launcher, game, &options, false).await
}

/// A started Minecraft, with what's needed to follow it until it exits.
struct GameProcess {
    child: tokio::process::Child,
    /// A game started in the background takes the launcher's commands here (background.rs).
    stdin: Option<tokio::process::ChildStdin>,
    signals: tokio::sync::mpsc::Receiver<GameSignal>,
    /// The settings page in the game browses Modrinth and adds mods through the launcher.
    game_api: Option<crate::game_api::GameApi>,
    launched_at: SystemTime,
    log_path: PathBuf,
    game_dir: PathBuf,
}

/// Starts Java with the game. With `options.background` it starts hidden, at low priority, and
/// keeps its input open for the launcher (background.rs).
async fn spawn_game(app: &AppHandle, launcher: &Launcher, plan: &GamePlan, account: &launch::Account, options: &launch::LaunchOptions) -> Result<GameProcess> {
    for sub in ["java", "jna", "lwjgl", "netty"] {
        tokio::fs::create_dir_all(plan.natives_dir.join(sub)).await?;
    }
    tokio::fs::create_dir_all(launcher.paths.instance()).await?;
    prepare_options(app, launcher).await;

    let version = app.package_info().version.to_string();
    let command = launch::build(plan, &launcher.paths, account, options, &version);
    let how = if options.background { "in the background: " } else { "" };
    tracing::info!("starting {how}{} {}", command.java.display(), launch::describe(&command.args));

    // The game's output goes to logs/game.log. READY_LINE means it's up; FAILED_LINES mean
    // Fabric refused the mods and is showing its own error window.
    let log_path = launcher.paths.logs().join("game.log");
    let log = Arc::new(tokio::sync::Mutex::new(tokio::fs::File::create(&log_path).await?));

    let mut process = tokio::process::Command::new(&command.java);
    process
        .args(&command.args)
        .current_dir(&command.game_dir)
        .stdin(if options.background { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    process.creation_flags(0x0800_0000 | if options.background { background::BELOW_NORMAL_PRIORITY_CLASS } else { 0 }); // CREATE_NO_WINDOW
    // The settings page in the game browses Modrinth and adds mods through the launcher, and the
    // title screen's Accounts switches account without closing the game.
    let game_api = crate::game_api::GameApi::open(app, &launcher.paths).await;
    let mut child = process.spawn().map_err(|e| Error::Message(format!("couldn't start Java: {e}")))?;
    let launched_at = SystemTime::now();

    let (signal_tx, signals) = tokio::sync::mpsc::channel::<GameSignal>(4);
    if let Some(stdout) = child.stdout.take() {
        tauri::async_runtime::spawn(pipe_output(stdout, log.clone(), signal_tx.clone()));
    }
    if let Some(stderr) = child.stderr.take() {
        tauri::async_runtime::spawn(pipe_output(stderr, log.clone(), signal_tx.clone()));
    }
    drop(signal_tx);
    let stdin = child.stdin.take();
    Ok(GameProcess { child, stdin, signals, game_api, launched_at, log_path, game_dir: command.game_dir })
}

/// Follows a started game until it exits: "in game" once it's up (right away when `up`), then
/// the exit. Ok when it closed normally.
async fn watch_game(app: &AppHandle, launcher: &Launcher, mut game: GameProcess, options: &launch::LaunchOptions, up: bool) -> Result<()> {
    let mut playing = false;
    let mut hidden = false;
    if up {
        playing = true;
        hidden = mark_playing(app, launcher, options);
    }
    let mut refused: Option<String> = None;
    let status = loop {
        tokio::select! {
            status = game.child.wait() => break status?,
            Some(signal) = game.signals.recv() => match signal {
                GameSignal::Ready if !playing && refused.is_none() => {
                    playing = true;
                    hidden = mark_playing(app, launcher, options);
                }
                GameSignal::Refused(line) => {
                    tracing::warn!("Fabric refused the mods: {line}");
                    refused.get_or_insert(line);
                }
                GameSignal::Ready => {}
            },
            // Some setups never print READY_LINE; after a while, assume the game is up.
            _ = tokio::time::sleep(Duration::from_secs(45)), if !playing && refused.is_none() => {
                playing = true;
                hidden = mark_playing(app, launcher, options);
            }
        }
    };
    if let Some(api) = game.game_api.take() {
        api.close(app).await;
    }
    if hidden {
        show_window(app);
    }
    tracing::info!("the game exited with {status}");

    if status.success() {
        return Ok(());
    }
    let code = status.code().map_or_else(|| "unknown".to_string(), |c| c.to_string());
    let mut message = match &refused {
        Some(_) => "Fabric couldn't load the mods, so Minecraft didn't start. Repair files fixes damaged mods.".to_string(),
        None => format!("Minecraft closed with an error (exit code {code})."),
    };
    message.push_str(&format!(" The game log is in {}.", game.log_path.display()));
    if let Some(report) = new_crash_report(&game.game_dir, game.launched_at) {
        message.push_str(&format!(" Crash report: {}.", report.display()));
    }
    Err(Error::Crashed(message))
}

/// What the game's output says about how starting it went.
enum GameSignal {
    Ready,
    /// Fabric refused the mods (the line that said so).
    Refused(String),
}

/// Switches to "in game" and hides the launcher if the player wants that. Returns whether it hid.
fn mark_playing(app: &AppHandle, launcher: &Launcher, options: &launch::LaunchOptions) -> bool {
    launcher.set(app, Phase::Playing { started_at_ms: now_ms() });
    if options.hide_while_playing {
        if let Some(window) = app.get_webview_window("main") {
            return window.hide().is_ok();
        }
    }
    false
}

pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Copies the game's output into the log, line by line, and reports the lines that say how
/// starting went. Bytes that aren't UTF-8 are replaced instead of stopping the copy.
async fn pipe_output<R: AsyncRead + Unpin>(stream: R, log: Arc<tokio::sync::Mutex<tokio::fs::File>>, signals: tokio::sync::mpsc::Sender<GameSignal>) {
    let mut reader = BufReader::new(stream);
    let mut line = Vec::new();
    let (mut ready, mut refused) = (false, false);
    loop {
        line.clear();
        match reader.read_until(b'\n', &mut line).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                // Fabric refuses mods before the game is up, so later lines need no reading.
                if !ready {
                    let text = String::from_utf8_lossy(&line);
                    if text.contains(READY_LINE) {
                        ready = true;
                        let _ = signals.try_send(GameSignal::Ready);
                    } else if !refused && FAILED_LINES.iter().any(|failed| text.contains(failed)) {
                        refused = true;
                        let _ = signals.try_send(GameSignal::Refused(text.trim().to_string()));
                    }
                }
                let _ = log.lock().await.write_all(&line).await;
            }
        }
    }
}

fn new_crash_report(game_dir: &Path, since: SystemTime) -> Option<PathBuf> {
    std::fs::read_dir(game_dir.join("crash-reports"))
        .ok()?
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.metadata().and_then(|m| m.modified()).is_ok_and(|modified| modified >= since))
        .map(|entry| entry.path())
        .max()
}
