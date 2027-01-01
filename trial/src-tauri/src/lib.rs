//! The trial app: answers whether the handhelds can run the real one. Not the real app.

use companion_core::card::{self, Item, State as CardState};
use companion_core::hash::{crc32, md5_hex, ra_hash};
use companion_core::layouts::Layout;
use companion_core::net::Net;
use companion_core::rom::each_in_archive;
use companion_core::store::Store;
use companion_core::{patch, scan, Job};
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

static CANCEL: AtomicBool = AtomicBool::new(false);
const WRITE_TEST_BYTES: usize = 64 << 20;

#[derive(Serialize)]
struct Check {
    name: &'static str,
    ok: bool,
    detail: String,
}

#[derive(Serialize)]
struct Listing {
    folders: Vec<String>,
    files: usize,
}

#[derive(Serialize)]
struct Written {
    megabytes: usize,
    seconds: f64,
}

#[derive(Serialize)]
struct Scanned {
    files: usize,
    recognisable: usize,
    unreadable: usize,
    systems: BTreeMap<String, usize>,
    seconds: f64,
    first_error: Option<String>,
}

async fn work<T: Send + 'static>(
    f: impl FnOnce() -> anyhow::Result<T> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "The test crashed".to_string())?
        .map_err(|e| format!("{e:#}"))
}

fn check(name: &'static str, f: impl FnOnce() -> anyhow::Result<String>) -> Check {
    match f() {
        Ok(detail) => Check { name, ok: true, detail },
        Err(e) => Check { name, ok: false, detail: format!("{e:#}") },
    }
}

/// Filler that looks nothing like a real game.
fn noise(len: usize) -> Vec<u8> {
    let mut x = 0x9E37_79B9_7F4A_7C15u64;
    (0..len)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x as u8
        })
        .collect()
}

fn made_up_nes() -> Vec<u8> {
    [&b"NES\x1a\x02\x01\0\0\0\0\0\0\0\0\0\0"[..], &noise(40960)].concat()
}

/// The simplest valid BPS: the whole result is stored in the patch.
fn bps(source: &[u8], target: &[u8]) -> Vec<u8> {
    fn number(mut n: usize, out: &mut Vec<u8>) {
        loop {
            let x = (n & 0x7f) as u8;
            n >>= 7;
            if n == 0 {
                return out.push(0x80 | x);
            }
            out.push(x);
            n -= 1;
        }
    }
    let mut p = b"BPS1".to_vec();
    number(source.len(), &mut p);
    number(target.len(), &mut p);
    number(0, &mut p);
    number(((target.len() - 1) << 2) | 1, &mut p);
    p.extend(target);
    p.extend(crc32(source).to_le_bytes());
    p.extend(crc32(target).to_le_bytes());
    let own = crc32(&p);
    p.extend(own.to_le_bytes());
    p
}

fn checks(dir: &Path) -> Vec<Check> {
    let rom = made_up_nes();
    vec![
        check("Game recognition (C code)", || {
            let hash = ra_hash(7, &rom);
            // For NES, RetroAchievements hashes everything after the 16-byte header.
            anyhow::ensure!(hash == Some(md5_hex(&rom[16..])), "wrong hash: {hash:?}");
            Ok("hash is right".into())
        }),
        check("IPS patch", || {
            let p = [&b"PATCH\0\0\x20\0\x05"[..], b"HELLO", b"EOF"].concat();
            let out = patch::apply(&p, &rom, dir)?;
            anyhow::ensure!(&out[32..37] == b"HELLO" && out.len() == rom.len(), "wrong result");
            Ok("result is right".into())
        }),
        check("BPS patch", || {
            let target = noise(50_000);
            anyhow::ensure!(patch::apply(&bps(&rom, &target), &rom, dir)? == target, "wrong result");
            Ok("result is right".into())
        }),
        check("xDelta patch", || {
            let source = include_bytes!("../../../crates/core/tests/data/source.bin");
            let p = include_bytes!("../../../crates/core/tests/data/nds.xdelta");
            let out = patch::apply(p, source, dir)?;
            anyhow::ensure!(
                out.len() == 40500 && &out[100..120] == b"TRANSLATED TEXT HERE",
                "wrong result"
            );
            Ok("result is right".into())
        }),
        check("Zip file", || {
            let file = dir.join("trial.zip");
            let mut w = zip::ZipWriter::new(fs::File::create(&file)?);
            w.start_file("game.nes", zip::write::SimpleFileOptions::default())?;
            w.write_all(&rom)?;
            w.finish()?;
            let mut same = false;
            each_in_archive(&file, 1 << 20, &|n| n == "game.nes", &mut |_, data| {
                same = data == rom;
                Ok(())
            })?;
            anyhow::ensure!(same, "wrong contents");
            Ok("contents are right".into())
        }),
    ]
}

#[tauri::command]
async fn self_test(app: AppHandle) -> Result<Vec<Check>, String> {
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    work(move || {
        fs::create_dir_all(&cache)?;
        let dir = tempfile::tempdir_in(&cache)?;
        Ok(checks(dir.path()))
    })
    .await
}

/// Downloads one public list of known games, with the real app's network code.
#[tauri::command]
async fn net_test(app: AppHandle) -> Result<usize, String> {
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    work(move || {
        let store = Store::open(cache.join("net"))?;
        Ok(Net::new().dat(&store, "no-intro/Nintendo - Game Boy", true)?.len())
    })
    .await
}

#[tauri::command]
async fn drives() -> Result<Vec<card::Drive>, String> {
    work(|| Ok(card::drives())).await
}

#[tauri::command]
async fn list_folder(path: PathBuf) -> Result<Listing, String> {
    work(move || {
        let mut out = Listing { folders: vec![], files: 0 };
        for entry in fs::read_dir(&path)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if entry.path().is_dir() {
                if !name.starts_with('.') {
                    out.folders.push(name);
                }
            } else {
                out.files += 1;
            }
        }
        out.folders.sort_by_key(|n| n.to_lowercase());
        Ok(out)
    })
    .await
}

fn write_and_check(cache: &Path, folder: &Path) -> anyhow::Result<Written> {
    fs::create_dir_all(cache)?;
    let source = tempfile::tempdir_in(cache)?;
    let file = source.path().join("Made-up game.nes");
    fs::write(&file, noise(WRITE_TEST_BYTES))?;

    let stamp = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis();
    let ours = folder.join(format!("RAAC-trial-{stamp}"));
    // create_dir, not create_dir_all: it fails if the folder exists, so only our own is ever deleted.
    fs::create_dir(&ours)?;
    let result = (|| {
        let item = || {
            vec![Item {
                id: "trial".into(),
                title: "Made-up game".into(),
                system: "nes".into(),
                path: file.clone(),
                careful: true,
            }]
        };
        let layout = Layout::default();
        let job = Job { cancel: &AtomicBool::new(false), report: &|_, _| {} };
        let start = Instant::now();
        let report = card::copy(&card::plan(item(), &ours, &layout)?, false, &job)?;
        let seconds = start.elapsed().as_secs_f64();
        if let Some((_, why)) = report.failed.first() {
            anyhow::bail!("{why}");
        }
        let again = card::plan(item(), &ours, &layout)?;
        anyhow::ensure!(
            report.copied == 1 && again.items[0].state == CardState::Same,
            "the copy doesn't match"
        );
        Ok(Written { megabytes: WRITE_TEST_BYTES >> 20, seconds })
    })();
    let removed = fs::remove_dir_all(&ours);
    let written = result?;
    removed.map_err(|e| anyhow::anyhow!("the copy worked, but the test folder {} couldn't be deleted: {e}", ours.display()))?;
    Ok(written)
}

/// Copies a made-up file with the real app's copy code, checks it, then deletes it.
#[tauri::command]
async fn write_test(app: AppHandle, path: PathBuf) -> Result<Written, String> {
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    work(move || write_and_check(&cache, &path)).await
}

/// Reads a folder of games with the real app's scanner. Nothing in it is changed.
#[tauri::command]
async fn scan_folder(app: AppHandle, path: PathBuf) -> Result<Scanned, String> {
    CANCEL.store(false, Ordering::Relaxed);
    work(move || {
        let start = Instant::now();
        let last = Mutex::new(start);
        let report = |done: usize, total: usize| {
            let mut last = last.lock().unwrap();
            if done == total || last.elapsed() > Duration::from_millis(100) {
                *last = Instant::now();
                let _ = app.emit("scan", (done, total));
            }
        };
        let roms = scan::scan(&[path], vec![], &Job { cancel: &CANCEL, report: &report })?;
        let mut systems = BTreeMap::new();
        for r in &roms {
            *systems.entry(r.system.clone()).or_insert(0) += 1;
        }
        Ok(Scanned {
            files: roms.len(),
            recognisable: roms.iter().filter(|r| !r.prints.is_empty()).count(),
            unreadable: roms.iter().filter(|r| r.error.is_some()).count(),
            systems,
            seconds: start.elapsed().as_secs_f64(),
            first_error: roms.iter().find_map(|r| r.error.clone()),
        })
    })
    .await
}

#[tauri::command]
fn stop_scan() {
    CANCEL.store(true, Ordering::Relaxed);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            self_test, net_test, drives, list_folder, write_test, scan_folder, stop_scan
        ])
        .run(tauri::generate_context!())
        .expect("the trial app couldn't be opened");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_self_check_passes() {
        let dir = tempfile::tempdir().unwrap();
        for c in checks(dir.path()) {
            assert!(c.ok, "{}: {}", c.name, c.detail);
        }
    }

    #[test]
    fn write_test_leaves_nothing_behind() {
        let (cache, card) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        write_and_check(cache.path(), card.path()).unwrap();
        assert_eq!(fs::read_dir(card.path()).unwrap().count(), 0);
        assert_eq!(fs::read_dir(cache.path()).unwrap().count(), 0);
    }
}
