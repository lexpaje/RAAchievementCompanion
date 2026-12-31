//! The window and the commands its screens call.

mod secret;

use companion_core::card::{self, Drive, Item, Plan, Report};
use companion_core::layouts::{self, Layout, Preset};
use companion_core::library::{made_id, Game, Hack, Lists, PatchOption};
use companion_core::net::{Achievements, Net};
use companion_core::scan::{self, Rom};
use companion_core::store::{Handheld, Made, Settings, Store};
use companion_core::systems::{System, SYSTEMS};
use companion_core::{maker, Job};
use anyhow::Context;
use serde::Serialize;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

struct App {
    net: Net,
    store: Store,
    data: Mutex<Data>,
    scan: Task,
    check: Task,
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
        d.lists.games(&d.roms, &d.made, &self.net, &self.store)
    }

    fn snapshot(&self, problems: Vec<String>) -> Snapshot {
        Snapshot {
            settings: self.data().settings,
            has_key: secret::get().is_some(),
            systems: SYSTEMS,
            layouts: layouts::presets(),
            games: self.games(),
            problems,
        }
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

#[tauri::command]
async fn save_settings(app: State<'_, Arc<App>>, settings: Settings) -> Reply<()> {
    work(&app, move |app| {
        app.change(|s| {
            // The account only changes by connecting or disconnecting.
            let account = s.account.take();
            *s = Settings { account, ..settings };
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
        roms.retain(|r| !r.path.starts_with(&d.settings.output_folder));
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

/// Runs in the background when the user opens the patches.
#[tauri::command]
async fn check_patches(window: AppHandle, app: State<'_, Arc<App>>) -> Reply<Vec<Game>> {
    work(&app, move |app| {
        let _guard = begin(&app.check)?;
        if let Some(key) = secret::get() {
            let (games, lists) = (app.games(), app.data().lists);
            tracked(&window, &app.check, "check", |job| {
                lists.check_patches(&games, &app.net, &app.store, &key, job)
            })?;
        }
        Ok(app.games())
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
            let d = app.data();
            let made = tracked(&window, &app.send, "patch", |job| {
                job.progress(0, 1);
                maker::make(
                    &option,
                    &d.roms,
                    &d.lists,
                    &d.settings.output_folder,
                    &app.net,
                    &app.store,
                    job,
                )
            })?;
            ids = vec![made_id(&made)];
            let mut data = app.data.lock().unwrap();
            data.made.retain(|m| made_id(m) != ids[0]);
            data.made.push(made);
            app.store.save("made", &data.made)?;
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
        "check" => &app.check,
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
                check: Task::default(),
                send: Task::default(),
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start,
            connect,
            disconnect,
            achievements,
            save_settings,
            scan_games,
            check_patches,
            patches,
            original,
            search_hacks,
            drives,
            unreadable_cards,
            card_layout,
            add_handheld,
            connected,
            preview,
            send,
            stop
        ])
        .run(tauri::generate_context!())
        .expect("the app window couldn't be opened");
}
