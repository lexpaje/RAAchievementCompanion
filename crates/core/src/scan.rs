//! Finding games in the user's folders. Read-only: nothing in them is ever changed.

use crate::hash::ra_hash;
use crate::rom::{self, ext_of, is_archive, stem_of, Fingerprint};
use crate::systems::{self, System};
use crate::Job;
use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rom {
    /// Stable across scans.
    pub id: String,
    pub path: PathBuf,
    /// The ROM's name inside its archive.
    pub inner: Option<String>,
    /// A system id, or the folder's name when the system is unknown.
    pub system: String,
    pub size: u64,
    modified: u64,
    pub ra_hash: Option<String>,
    /// Empty when the game is identified by name only.
    pub prints: Vec<Fingerprint>,
    pub error: Option<String>,
}

impl Rom {
    /// Game Boy Color hacks are often made from Game Boy games, and the reverse.
    pub fn system_fits(&self, system: &str) -> bool {
        self.system == system || (matches!(system, "gb" | "gbc") && matches!(self.system.as_str(), "gb" | "gbc"))
    }

    pub fn file_name(&self) -> String {
        let own = self.path.file_name().unwrap_or_default().to_string_lossy();
        match &self.inner {
            Some(i) => i.rsplit(['/', '\\']).next().unwrap_or(i).to_string(),
            None => own.into_owned(),
        }
    }

    pub fn stem(&self) -> String {
        // A folder's name may contain dots that aren't an extension.
        if self.inner.is_none() && self.path.is_dir() {
            self.file_name()
        } else {
            stem_of(&self.file_name())
        }
    }
}

const SKIP: &[&str] = &[
    "media", "images", "videos", "manuals", "saves", "states", "savestates", "bios", "screenshots",
    "downloaded_images", "downloaded_media", "cheats", "themes",
];

/// Removes games of systems the app leaves out, which an earlier version may have saved.
pub fn drop_ignored(roms: &mut Vec<Rom>) {
    roms.retain(|r| !systems::ignored(&r.system));
}

struct Found {
    path: PathBuf,
    system: Option<&'static System>,
    label: String,
}

/// The folders that can't be opened, such as one on an SD card that is out.
pub fn missing(roots: &[PathBuf]) -> Vec<&PathBuf> {
    roots.iter().filter(|r| std::fs::read_dir(r).is_err()).collect()
}

/// Reads the folders that can be opened. Games in the others stay as they were in `previous`.
pub fn scan(roots: &[PathBuf], previous: Vec<Rom>, job: &Job) -> Result<Vec<Rom>> {
    let missing = missing(roots);
    let mut files = Vec::new();
    for root in roots.iter().filter(|r| !missing.contains(r)) {
        find(root, &mut files);
    }
    let mut seen = HashSet::new();
    files.retain(|f| seen.insert(f.path.clone()));

    // One chosen folder can hold another, so the closest one decides.
    let root_of = |path: &Path| roots.iter().filter(|r| path.starts_with(r)).max_by_key(|r| r.components().count());
    let kept: Vec<Rom> = previous
        .iter()
        .filter(|r| root_of(&r.path).is_some_and(|root| missing.contains(&root)))
        .cloned()
        .collect();

    let mut known: HashMap<PathBuf, Vec<Rom>> = HashMap::new();
    for r in previous {
        known.entry(r.path.clone()).or_default().push(r);
    }

    let total = files.len();
    let (next, done) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let out = Mutex::new(Vec::new());
    // DS games can be 512 MB each, so a few at a time.
    let workers = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 4));
    std::thread::scope(|s| {
        for _ in 0..workers {
            s.spawn(|| {
                while let Some(file) = files.get(next.fetch_add(1, Ordering::Relaxed)) {
                    if job.cancelled() {
                        return;
                    }
                    let roms = read(file, known.get(&file.path));
                    out.lock().unwrap().extend(roms);
                    job.progress(done.fetch_add(1, Ordering::Relaxed) + 1, total);
                }
            });
        }
    });
    job.check()?;
    let mut roms = out.into_inner().unwrap();
    roms.extend(kept);
    roms.sort_by(|a, b| (&a.path, &a.inner).cmp(&(&b.path, &b.inner)));
    Ok(roms)
}

/// Tells the user which folders couldn't be read.
pub fn missing_note(roots: &[PathBuf]) -> Option<String> {
    let names: Vec<String> = missing(roots).iter().map(|m| m.display().to_string()).collect();
    match names.as_slice() {
        [] => None,
        [one] => Some(format!("The folder {one} can't be opened, so its games weren't checked.")),
        all => Some(format!("These folders can't be opened, so their games weren't checked: {}.", all.join(", "))),
    }
}

fn find(root: &Path, out: &mut Vec<Found>) {
    // The chosen folder may itself be a system folder, such as D:\roms\snes.
    let root_name = root.file_name().unwrap_or_default().to_string_lossy();
    if systems::ignored(&root_name) {
        return;
    }
    let mut hidden = HashSet::new();
    let mut found = Vec::new();
    let mut walk = WalkDir::new(root).into_iter();
    while let Some(entry) = walk.next() {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        let path = entry.path();
        let folders: Vec<String> = path
            .parent()
            .and_then(|p| p.strip_prefix(root).ok())
            .map(|p| p.iter().map(|c| c.to_string_lossy().into_owned()).collect())
            .unwrap_or_default();
        let from_folder = folders
            .iter()
            .rev()
            .find_map(|f| systems::by_folder(f))
            .or_else(|| systems::by_folder(&root_name));

        if entry.file_type().is_dir() {
            if entry.depth() == 0 {
                continue;
            }
            if name.starts_with('.')
                || SKIP.contains(&name.to_lowercase().as_str())
                || (from_folder.is_none() && systems::ignored(&name))
                || path.join("PS3_GAME").is_dir()
            {
                walk.skip_current_dir();
            }
            continue;
        }
        if name.starts_with('.') {
            continue;
        }
        let ext = ext_of(&name);
        let system = match from_folder {
            Some(s) if s.exts.contains(&ext.as_str()) || is_archive(&ext) => Some(s),
            // A .gbc file in the gb folder, and the like.
            Some(_) => match systems::by_ext(&ext) {
                Some(s) => Some(s),
                None => continue,
            },
            None => systems::by_ext(&ext),
        };
        if system.is_none() && !systems::is_game_ext(&ext) {
            continue;
        }
        if matches!(ext.as_str(), "cue" | "gdi" | "m3u") {
            hidden.extend(parts_of(path));
        }
        let label = system.map(|s| s.id.to_string()).unwrap_or_else(|| {
            folders.first().cloned().unwrap_or_else(|| root_name.to_string())
        });
        found.push(Found { path: path.to_path_buf(), system, label });
    }
    out.extend(found.into_iter().filter(|f| !hidden.contains(&f.path)));
}

/// The files a cue, gdi or m3u file refers to, as long as they sit beside it.
pub fn parts_of(path: &Path) -> Vec<PathBuf> {
    let ext = ext_of(&path.to_string_lossy());
    if !matches!(ext.as_str(), "cue" | "gdi" | "m3u") {
        return vec![];
    }
    let too_big = std::fs::metadata(path).map_or(true, |m| m.len() > 1 << 20);
    let Some(dir) = path.parent().filter(|_| !too_big) else {
        return vec![];
    };
    let text = String::from_utf8_lossy(&std::fs::read(path).unwrap_or_default()).into_owned();
    text.lines()
        .filter_map(|line| {
            let line = line.trim().trim_start_matches('\u{feff}');
            match ext.as_str() {
                "m3u" => (!line.is_empty() && !line.starts_with('#')).then(|| line.to_string()),
                "cue" if !line.to_uppercase().starts_with("FILE") => None,
                _ => match line.split('"').nth(1) {
                    Some(quoted) => Some(quoted.to_string()),
                    None if ext == "gdi" => line.split_whitespace().nth(4).map(str::to_string),
                    None => line.split_whitespace().nth(1).map(str::to_string),
                },
            }
        })
        .filter(|name| !name.contains(['/', '\\']) && name != "..")
        .map(|name| dir.join(name))
        .filter(|p| p.is_file() && p != path)
        .collect()
}

fn read(file: &Found, known: Option<&Vec<Rom>>) -> Vec<Rom> {
    let meta = std::fs::metadata(&file.path);
    let size = meta.as_ref().map_or(0, |m| if m.is_dir() { 0 } else { m.len() });
    let modified = meta
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs());
    if let Some(known) = known {
        if known
            .iter()
            .all(|r| r.size == size && r.modified == modified && r.system == file.label && r.error.is_none())
        {
            return known.clone();
        }
    }
    let base = |inner: Option<String>| Rom {
        id: crate::hash::md5_hex(
            format!("{}|{}", file.path.display(), inner.as_deref().unwrap_or("")).as_bytes(),
        ),
        path: file.path.clone(),
        inner,
        system: file.label.clone(),
        size,
        modified,
        ra_hash: None,
        prints: vec![],
        error: None,
    };
    let Some(system) = file.system.filter(|s| s.checksums) else {
        return vec![base(None)];
    };
    let identify = |inner: Option<String>, data: &[u8]| Rom {
        ra_hash: system.ra_id.and_then(|id| ra_hash(id, data)),
        prints: rom::fingerprints(system, data),
        ..base(inner)
    };
    let mut roms = Vec::new();
    let result = if is_archive(&ext_of(&file.path.to_string_lossy())) {
        rom::each_rom(&file.path, system, &mut |name, data| {
            roms.push(identify(Some(name), &data));
            Ok(())
        })
    } else {
        rom::read_rom(&file.path, None).map(|data| roms.push(identify(None, &data)))
    };
    match result {
        Err(e) if roms.is_empty() => vec![Rom { error: Some(e.to_string()), ..base(None) }],
        _ if roms.is_empty() => vec![base(None)],
        _ => roms,
    }
}
