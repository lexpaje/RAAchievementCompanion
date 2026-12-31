//! The window and the commands its screens call.

mod secret;

use companion_core::card::{self, Drive, Item, Plan, Report};
use companion_core::layouts::{self, Layout, Preset};
use companion_core::library::{made_id, Game, Hack, Lists, PatchOption};
use companion_core::net::{Achievement, Achievements, Net};
use companion_core::scan::{self, Rom};
use companion_core::store::{Handheld, Made, Settings, Store};
use companion_core::systems::{System, SYSTEMS};
use companion_core::{emulators, maker, Job};
use anyhow::Context;
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

struct App {
    net: Net,
    store: Store,
    data: Mutex<Data>,
    scan: Task,
    send: Task,
}

#[derive(Default, Clone)]
struct Data {
    settings: Settings,
    roms: Arc<Vec<Rom>>,
    made: Vec<Made>,
    lists: Arc<Lists>,
}

/// One kind of long work: only one runs at a time, and it can be stopped.
#[derive(Default)]
struct Task {
    running: Mutex<()>,
    cancel: AtomicBool,
}

#[derive(Clone, Serialize)]
struct Progress<'a> {
    task: &'a str,
    done: usize,
    total: usize,
}

#[derive(Serialize)]
struct Snapshot {
    settings: Settings,
    has_key: bool,
    systems: &'static [System],
    layouts: &'static [Preset],
    games: Vec<Game>,
    problems: Vec<String>,
    /// The app runs on the handheld itself, so there is nothing to send.
    here: bool,
}

#[derive(Serialize)]
struct Sent {
    report: Report,
    games: Vec<Game>,
}

type Reply<T> = Result<T, String>;

/// Runs slow work off the window's thread and turns errors into plain sentences.
async fn work<T: Send + 'static>(
    app: &State<'_, Arc<App>>,
    f: impl FnOnce(Arc<App>) -> anyhow::Result<T> + Send + 'static,
) -> Reply<T> {
    let app = app.inner().clone();
    tauri::async_runtime::spawn_blocking(move || f(app))
        .await
        .map_err(|_| "Something went wrong inside the app".to_string())?
        .map_err(sentence)
}

fn sentence(e: anyhow::Error) -> String {
    let text = format!("{e:#}");
    let mut chars = text.chars();
    match chars.next() {
        Some(c) => c.to_uppercase().chain(chars).collect(),
        None => text,
    }
}

impl App {
    fn data(&self) -> Data {
        self.data.lock().unwrap().clone()
    }

    fn change(&self, f: impl FnOnce(&mut Settings)) -> anyhow::Result<Settings> {
        let mut data = self.data.lock().unwrap();
        let mut settings = data.settings.clone();
        f(&mut settings);
        self.store.save("settings", &settings)?;
        data.settings = settings.clone();
        Ok(settings)
    }

    fn games(&self) -> Vec<Game> {
        let d = self.data();
        d.lists.games(&d.roms, &d.made)
    }

    fn snapshot(&self, problems: Vec<String>) -> Snapshot {
        Snapshot {
            settings: self.data().settings,
            has_key: secret::get().is_some(),
            systems: SYSTEMS,
            layouts: layouts::presets(),
            games: self.games(),
            problems,
            here: cfg!(target_os = "android"),
        }
    }

    /// Makes a patched copy and remembers it. Returns its id.
    fn make(&self, window: &AppHandle, option: &PatchOption, output: Option<&Path>) -> anyhow::Result<String> {
        let d = self.data();
        let made = tracked(window, &self.send, "patch", |job| {
            // No total yet: the patch is still being downloaded.
            job.progress(0, 0);
            maker::make(option, &d.roms, &d.lists, output, &self.net, &self.store, job)
        })?;
        let id = made_id(&made);
        let mut data = self.data.lock().unwrap();
        data.made.retain(|m| made_id(m) != id);
        data.made.push(made);
        self.store.save("made", &data.made)?;
        Ok(id)
    }

    fn layout(&self, handheld: &str) -> anyhow::Result<Layout> {
        let handhelds = self.data().settings.handhelds;
        let found = handhelds.into_iter().find(|h| h.name == handheld);
        Ok(found.context("That handheld isn't in the app any more")?.layout)
    }

    fn items(&self, ids: &[String]) -> Vec<Item> {
        let d = self.data();
        let ids: HashSet<&str> = ids.iter().map(String::as_str).collect();
        let titles: std::collections::HashMap<String, String> =
            self.games().into_iter().map(|g| (g.id, g.title)).collect();
        let title = |id: &str| titles.get(id).cloned().unwrap_or_default();
        let mut seen = HashSet::new();
        let mut items = Vec::new();
        for r in d.roms.iter().filter(|r| ids.contains(r.id.as_str())) {
            // Two ROMs in one archive are one file to copy.
            if seen.insert(r.path.clone()) {
                items.push(Item {
                    id: r.id.clone(),
                    title: title(&r.id),
                    system: r.system.clone(),
                    path: r.path.clone(),
                    careful: false,
                });
            }
        }
        for m in d.made.iter().filter(|m| ids.contains(made_id(m).as_str())) {
            items.push(Item {
                id: made_id(m),
                title: title(&made_id(m)),
                system: m.system.clone(),
                path: m.path.clone(),
                careful: true,
            });
        }
        items
    }
}

/// Runs `f` with progress events, a few times a second at most.
fn tracked<T>(
    window: &AppHandle,
    task: &Task,
    name: &str,
    f: impl FnOnce(&Job) -> anyhow::Result<T>,
) -> anyhow::Result<T> {
    let last = Mutex::new(None::<Instant>);
    let report = |done: usize, total: usize| {
        let mut last = last.lock().unwrap();
        if done < total && last.is_some_and(|t| t.elapsed() < Duration::from_millis(80)) {
            return;
        }
        *last = Some(Instant::now());
        let _ = window.emit("progress", Progress { task: name, done, total });
    };
    f(&Job { cancel: &task.cancel, report: &report })
}

fn begin(task: &Task) -> anyhow::Result<std::sync::MutexGuard<'_, ()>> {
    let guard = match task.running.try_lock() {
        Ok(g) => g,
        Err(std::sync::TryLockError::Poisoned(p)) => p.into_inner(),
        Err(_) => anyhow::bail!("That's already running"),
    };
    task.cancel.store(false, Ordering::Relaxed);
    Ok(guard)
}

#[tauri::command]
async fn start(app: State<'_, Arc<App>>) -> Reply<Snapshot> {
    work(&app, |app| Ok(app.snapshot(vec![]))).await
}

#[tauri::command]
async fn connect(app: State<'_, Arc<App>>, name: String, key: String) -> Reply<Settings> {
    work(&app, move |app| {
        let (name, key) = (name.trim(), key.trim());
        let account = app.net.account(key, name)?;
        secret::set(key)?;
        app.change(|s| s.account = Some(account))
    })
    .await
}

#[tauri::command]
async fn disconnect(app: State<'_, Arc<App>>) -> Reply<Settings> {
    work(&app, |app| {
        secret::clear()?;
        app.change(|s| s.account = None)
    })
    .await
}

/// The player's points, progress and recent unlocks, or None while not connected.
#[tauri::command]
async fn achievements(app: State<'_, Arc<App>>, fresh: bool) -> Reply<Option<Achievements>> {
    work(&app, move |app| {
        let (Some(key), Some(account)) = (secret::get(), app.data().settings.account) else {
            return Ok(None);
        };
        app.net.achievements(&app.store, &key, &account, fresh).map(Some)
    })
    .await
}

/// One game's achievements. `earned` is how many the player has, as far as the app knows.
#[tauri::command]
async fn game_achievements(app: State<'_, Arc<App>>, game_id: u32, earned: u32) -> Reply<Vec<Achievement>> {
    work(&app, move |app| {
        let (Some(key), Some(account)) = (secret::get(), app.data().settings.account) else {
            return Ok(vec![]);
        };
        app.net.game_achievements(&app.store, &key, &account, game_id, earned)
    })
    .await
}

#[tauri::command]
async fn save_settings(app: State<'_, Arc<App>>, settings: Settings) -> Reply<()> {
    work(&app, move |app| {
        app.change(|s| {
            // The account and the emulators have their own commands.
            let account = s.account.take();
            let emulator_folders = std::mem::take(&mut s.emulator_folders);
            *s = Settings { account, emulator_folders, ..settings };
        })
        .map(|_| ())
    })
    .await
}

#[tauri::command]
async fn scan_games(window: AppHandle, app: State<'_, Arc<App>>, fresh: bool) -> Reply<Snapshot> {
    work(&app, move |app| {
        let _guard = begin(&app.scan)?;
        let d = app.data();
        let mut roms = tracked(&window, &app.scan, "scan", |job| {
            scan::scan(&d.settings.rom_folders, d.roms.to_vec(), job)
        })?;
        // Patched games are listed separately, even when they sit inside a ROM folder.
        let made: HashSet<&PathBuf> = d.made.iter().map(|m| &m.path).collect();
        roms.retain(|r| !r.path.starts_with(&d.settings.output_folder) && !made.contains(&r.path));
        app.store.save("roms", &roms)?;
        let key = secret::get();
        let (lists, problems) = tracked(&window, &app.scan, "lists", |job| {
            Lists::load(&app.net, &app.store, &roms, key.as_deref(), fresh, job)
        })?;
        {
            let mut data = app.data.lock().unwrap();
            data.roms = Arc::new(roms);
            data.lists = Arc::new(lists);
        }
        Ok(app.snapshot(problems))
    })
    .await
}

#[tauri::command]
async fn patches(app: State<'_, Arc<App>>, system: String, game_id: u32) -> Reply<Vec<PatchOption>> {
    work(&app, move |app| {
        let Some(key) = secret::get() else {
            return Ok(vec![]);
        };
        let d = app.data();
        d.lists
            .patches(&system, game_id, &app.net, &app.store, &key, &d.made)
    })
    .await
}

/// Which original a hack needs, and whether the user has it.
#[tauri::command]
async fn original(app: State<'_, Arc<App>>, patch: PatchOption) -> Reply<maker::Original> {
    work(&app, move |app| {
        let d = app.data();
        maker::original(&patch, &d.roms, &d.lists, &app.net, &app.store)
    })
    .await
}

#[tauri::command]
async fn search_hacks(app: State<'_, Arc<App>>, text: String, system: Option<String>) -> Reply<Vec<Hack>> {
    work(&app, move |app| Ok(app.data().lists.search_hacks(&text, system.as_deref()))).await
}

#[tauri::command]
async fn drives(app: State<'_, Arc<App>>) -> Reply<Vec<Drive>> {
    work(&app, |_| Ok(card::drives())).await
}

/// Cards that are in the computer but that Windows can't read.
#[tauri::command]
async fn unreadable_cards(app: State<'_, Arc<App>>) -> Reply<Vec<String>> {
    work(&app, |_| Ok(card::unreadable())).await
}

/// The game folders a card already has, or None when there are none to go by.
#[tauri::command]
async fn card_layout(app: State<'_, Arc<App>>, path: PathBuf) -> Reply<Option<layouts::Found>> {
    work(&app, move |_| Ok(layouts::look(&path))).await
}

/// Saves a card or folder as a named handheld.
#[tauri::command]
async fn add_handheld(
    app: State<'_, Arc<App>>,
    name: String,
    path: PathBuf,
    layout: Layout,
) -> Reply<Settings> {
    work(&app, move |app| {
        anyhow::ensure!(path.is_dir(), "That card or folder isn't available any more");
        app.change(|s| {
            s.handhelds.retain(|h| h.name != name);
            s.handhelds.push(Handheld { name, volume: card::volume_of(&path), path, layout });
        })
    })
    .await
}

/// The emulators on this computer and how they are set up. Their settings are only read.
#[tauri::command]
async fn find_emulators(app: State<'_, Arc<App>>) -> Reply<Vec<emulators::Setup>> {
    work(&app, |app| {
        let settings = app.data().settings;
        Ok(emulators::find(&settings.emulator_folders, &settings.rom_folders))
    })
    .await
}

/// Remembers a folder with an emulator that the app didn't find by itself.
#[tauri::command]
async fn add_emulator(app: State<'_, Arc<App>>, folder: PathBuf) -> Reply<Vec<emulators::Setup>> {
    work(&app, move |app| {
        let until = Instant::now() + Duration::from_secs(20);
        let (_, there) =
            emulators::look_in(&folder, 3, &[], until).into_iter().next().context("There is no emulator the app knows in that folder")?;
        let settings = app.change(|s| {
            s.emulator_folders.retain(|f| *f != there);
            s.emulator_folders.insert(0, there);
        })?;
        Ok(emulators::find(&settings.emulator_folders, &settings.rom_folders))
    })
    .await
}

/// RetroArch's settings on Android 9 and 10. Newer versions keep them private, which gives None.
#[tauri::command]
async fn android_retroarch(app: State<'_, Arc<App>>, storage: PathBuf, package: String) -> Reply<Option<emulators::Setup>> {
    work(&app, move |_| Ok(emulators::retroarch_on_android(&storage, &package))).await
}

/// Where each handheld's card is, in the order they are saved.
#[tauri::command]
async fn connected(app: State<'_, Arc<App>>) -> Reply<Vec<Option<PathBuf>>> {
    work(&app, |app| Ok(card::locate(&app.data().settings.handhelds))).await
}

#[tauri::command]
async fn preview(
    app: State<'_, Arc<App>>,
    ids: Vec<String>,
    handheld: String,
    card: PathBuf,
) -> Reply<Plan> {
    work(&app, move |app| {
        card::plan(app.items(&ids), &card, &app.layout(&handheld)?)
    })
    .await
}

/// On the handheld itself: patch, check, and keep the copy beside the original.
#[tauri::command]
async fn patch_here(window: AppHandle, app: State<'_, Arc<App>>, patch: PatchOption) -> Reply<Vec<Game>> {
    work(&app, move |app| {
        let _guard = begin(&app.send)?;
        // Before Android 11, apps can't write to a card.
        app.make(&window, &patch, None).map_err(|e| match e.downcast_ref::<std::io::Error>() {
            Some(io) if io.kind() == std::io::ErrorKind::PermissionDenied => {
                anyhow::anyhow!("Android doesn't let apps save here. Copy the game to the handheld's own storage and try again")
            }
            _ => e,
        })?;
        Ok(app.games())
    })
    .await
}

/// Folders that look like the user's ROM folder.
#[tauri::command]
async fn rom_folders(app: State<'_, Arc<App>>, drives: Vec<PathBuf>) -> Reply<Vec<layouts::Found>> {
    work(&app, move |_| Ok(layouts::rom_folders(&drives))).await
}

#[tauri::command]
async fn subfolders(app: State<'_, Arc<App>>, path: PathBuf) -> Reply<Vec<PathBuf>> {
    work(&app, move |_| Ok(layouts::subfolders(&path))).await
}

/// The one button: patch and check when a patch is given, then copy and check the copy.
#[tauri::command]
async fn send(
    window: AppHandle,
    app: State<'_, Arc<App>>,
    ids: Vec<String>,
    patch: Option<PatchOption>,
    handheld: String,
    card: PathBuf,
    replace: bool,
) -> Reply<Sent> {
    work(&app, move |app| {
        let _guard = begin(&app.send)?;
        // Don't spend time patching for a card that isn't there.
        anyhow::ensure!(card.is_dir(), "That card or folder isn't available any more");
        let layout = app.layout(&handheld)?;
        let mut ids = ids;
        if let Some(option) = patch {
            let output = app.data().settings.output_folder;
            ids = vec![app.make(&window, &option, Some(&output))?];
        }
        let plan = card::plan(app.items(&ids), &card, &layout)?;
        let report = tracked(&window, &app.send, "copy", |job| {
            job.progress(0, 1);
            card::copy(&plan, replace, job)
        })?;
        Ok(Sent { report, games: app.games() })
    })
    .await
}

#[tauri::command]
fn stop(app: State<'_, Arc<App>>, task: String) {
    let task = match task.as_str() {
        "scan" => &app.scan,
        _ => &app.send,
    };
    task.cancel.store(true, Ordering::Relaxed);
}

/// Lets a development build talk to a stand-in service. Release builds ignore it.
fn redirect(_net: &mut Net) {
    #[cfg(debug_assertions)]
    if let Ok(base) = std::env::var("COMPANION_TEST_SERVER") {
        _net.ra_base = format!("{base}/api");
        _net.dat_base = format!("{base}/dat");
        _net.patch_base = format!("{base}/patches");
        _net.media_base = format!("{base}/media");
        _net.ra_gap = Duration::ZERO;
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Pictures come through the app, which keeps a copy of each one it has shown.
        .register_asynchronous_uri_scheme_protocol("picture", |context, request, responder| {
            let app = context.app_handle().state::<Arc<App>>().inner().clone();
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn_blocking(move || {
                let found = app.net.picture(&app.store, &path);
                let response = tauri::http::Response::builder()
                    .status(if found.is_ok() { 200 } else { 404 })
                    .header("Content-Type", "image/png")
                    .header("Cache-Control", "max-age=604800")
                    .body(found.unwrap_or_default());
                if let Ok(response) = response {
                    responder.respond(response);
                }
            });
        })
        .setup(|tauri| {
            let paths = tauri.path();
            #[cfg(target_os = "android")]
            secret::keep_in(paths.app_local_data_dir()?);
            let store = Store::open(paths.app_local_data_dir()?)?;
            let mut settings: Settings = store.load("settings").unwrap_or_default();
            if settings.output_folder.as_os_str().is_empty() {
                settings.output_folder = paths
                    .document_dir()
                    .or_else(|_| paths.app_local_data_dir())?
                    .join("Patched games");
            }
            let mut net = Net::new();
            redirect(&mut net);
            let mut roms = store.load("roms").unwrap_or_default();
            scan::drop_ignored(&mut roms);
            let data = Data {
                settings,
                roms: Arc::new(roms),
                made: store.load("made").unwrap_or_default(),
                lists: Arc::default(),
            };
            tauri.manage(Arc::new(App {
                net,
                store,
                data: Mutex::new(data),
                scan: Task::default(),
                send: Task::default(),
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start,
            connect,
            disconnect,
            achievements,
            game_achievements,
            save_settings,
            scan_games,
            patches,
            original,
            search_hacks,
            drives,
            unreadable_cards,
            card_layout,
            add_handheld,
            find_emulators,
            add_emulator,
            android_retroarch,
            connected,
            preview,
            send,
            patch_here,
            rom_folders,
            subfolders,
            stop
        ])
        .run(tauri::generate_context!())
        .expect("the app window couldn't be opened");
}
