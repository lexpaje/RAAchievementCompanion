//! Copying games to an SD card, or any folder.

use crate::layouts::Layout;
use crate::scan::parts_of;
use crate::store::{Handheld, Volume};
use crate::Job;
use anyhow::{bail, ensure, Context, Result};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const FAT32_LIMIT: u64 = u32::MAX as u64;

#[derive(Debug, Clone, Serialize)]
pub struct Drive {
    pub path: PathBuf,
    pub name: String,
    pub total: u64,
    pub free: u64,
    pub removable: bool,
}

pub fn drives() -> Vec<Drive> {
    let mut out: Vec<Drive> = disks()
        .iter()
        .map(|d| Drive {
            path: d.mount_point().to_path_buf(),
            name: d.name().to_string_lossy().into_owned(),
            total: d.total_space(),
            free: d.available_space(),
            removable: d.is_removable(),
        })
        .collect();
    out.sort_by_key(|d| (!d.removable, d.path.clone()));
    out
}

fn disks() -> Vec<sysinfo::Disk> {
    sysinfo::Disks::new_with_refreshed_list().map_or_else(|_| vec![], Into::into)
}

fn volumes() -> Vec<Volume> {
    disks()
        .iter()
        .map(|d| Volume {
            mount: d.mount_point().to_path_buf(),
            label: d.name().to_string_lossy().into_owned(),
            total: d.total_space(),
        })
        .collect()
}

/// Drive letters of cards that Windows sees but can't read, as with the ext4 cards of some
/// Linux handhelds.
#[cfg(windows)]
pub fn unreadable() -> Vec<String> {
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_UNRECOGNIZED_VOLUME};
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW};
    const REMOVABLE: u32 = 2;
    // SAFETY: the path ends in a zero, and null pointers are allowed for everything not asked for.
    unsafe {
        let drives = GetLogicalDrives();
        (0..26u8)
            .filter(|i| drives & (1 << i) != 0)
            .map(|i| format!("{}:\\", (b'A' + i) as char))
            .filter(|drive| {
                let path: Vec<u16> = drive.encode_utf16().chain([0]).collect();
                GetDriveTypeW(path.as_ptr()) == REMOVABLE
                    && GetVolumeInformationW(
                        path.as_ptr(), null_mut(), 0, null_mut(), null_mut(), null_mut(), null_mut(), 0,
                    ) == 0
                    && GetLastError() == ERROR_UNRECOGNIZED_VOLUME
            })
            .collect()
    }
}

#[cfg(not(windows))]
pub fn unreadable() -> Vec<String> {
    vec![]
}

/// The volume a path is on, to recognise the same card later.
pub fn volume_of(path: &Path) -> Option<Volume> {
    volume_in(&volumes(), path)
}

fn volume_in(volumes: &[Volume], path: &Path) -> Option<Volume> {
    volumes
        .iter()
        .filter(|v| path.starts_with(&v.mount))
        .max_by_key(|v| v.mount.as_os_str().len())
        .cloned()
}

/// Where each handheld's card is now, or None while it isn't connected.
pub fn locate(handhelds: &[Handheld]) -> Vec<Option<PathBuf>> {
    let volumes = volumes();
    handhelds
        .iter()
        .map(|h| find_card(h, &volumes).filter(|p| p.is_dir()))
        .collect()
}

fn find_card(handheld: &Handheld, volumes: &[Volume]) -> Option<PathBuf> {
    let Some(known) = &handheld.volume else {
        return Some(handheld.path.clone());
    };
    let same = |v: &Volume| v.label == known.label && v.total == known.total;
    if volume_in(volumes, &handheld.path).is_some_and(|v| same(&v)) {
        return Some(handheld.path.clone());
    }
    // The same card under another letter.
    let inside = handheld.path.strip_prefix(&known.mount).ok()?;
    volumes.iter().find(|v| same(v)).map(|v| v.mount.join(inside))
}

/// One game to copy.
pub struct Item {
    pub id: String,
    pub title: String,
    pub system: String,
    pub path: PathBuf,
    /// Compare contents, not just size: two patched versions can be equally large.
    pub careful: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    New,
    Same,
    /// A different file with this name is already on the card.
    Different,
    TooBig,
    Missing,
    /// This handheld has no folder for the game's system.
    NoFolder,
}

#[derive(Debug, Clone, Serialize)]
pub struct Planned {
    pub id: String,
    pub title: String,
    pub folder: String,
    pub size: u64,
    pub state: State,
    #[serde(skip)]
    files: Vec<(PathBuf, PathBuf, u64)>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Plan {
    pub target: PathBuf,
    pub items: Vec<Planned>,
    pub free: Option<u64>,
}

#[derive(Debug, Default, Serialize)]
pub struct Report {
    pub copied: usize,
    /// Where the first game went, such as "Roms/snes".
    pub folder: String,
    pub already_there: usize,
    pub kept: Vec<String>,
    pub failed: Vec<(String, String)>,
    pub stopped: bool,
    /// The games that are on the card now.
    pub there: Vec<String>,
}

pub fn plan(items: Vec<Item>, card: &Path, layout: &Layout) -> Result<Plan> {
    ensure!(card.is_dir(), "That card or folder isn't available any more");
    let target = layout.root(card);
    let disks = disks();
    let disk = disks
        .iter()
        .filter(|d| card.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len());
    let fat32 = disk.is_some_and(|d| {
        matches!(
            d.file_system().to_string_lossy().to_lowercase().as_str(),
            "fat32" | "vfat" | "msdos"
        )
    });

    let mut taken: HashMap<String, PathBuf> = HashMap::new();
    let mut planned = Vec::new();
    for item in items {
        let place = layout.folder(&target, &item.system, &item.path);
        let supported = place.is_some();
        let folder = place.unwrap_or_default();
        let mut files = Vec::new();
        for from in sources(&item.path) {
            let base = item.path.parent().unwrap_or(Path::new(""));
            let to = folder.join(from.strip_prefix(base).unwrap_or(&from));
            let size = fs::metadata(&from).map_or(0, |m| m.len());
            files.push((from, to, size));
        }
        let state = if files.is_empty() || files.iter().any(|f| !f.0.is_file()) {
            State::Missing
        } else if !supported {
            State::NoFolder
        } else if fat32 && files.iter().any(|f| f.2 > FAT32_LIMIT) {
            State::TooBig
        } else {
            let mut state = State::Same;
            for (from, to, size) in &files {
                // Two of the user's folders can hold different files with the same name.
                let clash = taken
                    .insert(to.to_string_lossy().to_lowercase(), from.clone())
                    .is_some_and(|other| other != *from);
                if clash {
                    state = State::Different;
                    break;
                }
                match fs::metadata(to) {
                    Err(_) if state == State::Same => state = State::New,
                    Err(_) => {}
                    Ok(m) if m.len() != *size || (item.careful && checksum(from)? != checksum(to)?) => {
                        state = State::Different;
                        break;
                    }
                    Ok(_) => {}
                }
            }
            state
        };
        planned.push(Planned {
            id: item.id,
            title: item.title,
            folder: folder
                .strip_prefix(card)
                .unwrap_or(&folder)
                .display()
                .to_string(),
            size: files.iter().map(|f| f.2).sum(),
            state,
            files,
        });
    }
    Ok(Plan {
        target,
        items: planned,
        free: disk.map(|d| d.available_space()),
    })
}

/// The game's file, plus the files it needs, such as the tracks of a disc.
fn sources(path: &Path) -> Vec<PathBuf> {
    if path.is_dir() {
        return WalkDir::new(path)
            .into_iter()
            .flatten()
            .filter(|e| e.file_type().is_file())
            .map(|e| e.into_path())
            .collect();
    }
    let mut out = vec![path.to_path_buf()];
    for part in parts_of(path) {
        for p in std::iter::once(part.clone()).chain(parts_of(&part)) {
            if !out.contains(&p) {
                out.push(p);
            }
        }
    }
    out
}

pub fn copy(plan: &Plan, replace: bool, job: &Job) -> Result<Report> {
    let mut report = Report {
        folder: plan.items.first().map_or(String::new(), |i| i.folder.clone()),
        ..Report::default()
    };
    let todo: Vec<&Planned> = plan
        .items
        .iter()
        .filter(|i| match i.state {
            State::New => true,
            State::Different => replace,
            _ => false,
        })
        .collect();
    let needed: u64 = todo.iter().map(|i| i.size).sum();
    if plan.free.is_some_and(|free| needed > free) {
        bail!("There isn't enough free space on the card");
    }
    for item in &plan.items {
        match item.state {
            State::Same => {
                report.already_there += 1;
                report.there.push(item.id.clone());
            }
            State::Different if !replace => report.kept.push(item.title.clone()),
            State::TooBig => report.failed.push((
                item.title.clone(),
                "it's over 4 GB, which a FAT32 card can't hold".into(),
            )),
            State::Missing => report
                .failed
                .push((item.title.clone(), "the original file is gone".into())),
            State::NoFolder => report.failed.push((
                item.title.clone(),
                "this handheld has no folder for that system; you can give it one in Settings".into(),
            )),
            _ => {}
        }
    }
    let mut written = 0u64;
    let kb = |n: u64| (n / 1024) as usize;
    for item in todo {
        let mut ok = true;
        for (from, to, _) in &item.files {
            let start = written;
            let result = copy_file(from, to, &mut |n| {
                written += n;
                job.progress(kb(written), kb(needed).max(1));
                !job.cancelled()
            });
            if job.cancelled() {
                report.stopped = true;
                return Ok(report);
            }
            if let Err(e) = result {
                written = start;
                ok = false;
                report.failed.push((item.title.clone(), format!("{e:#}")));
                if !plan.target.parent().is_some_and(Path::is_dir) {
                    bail!("The card was removed. {} games were copied before that", report.copied);
                }
                break;
            }
        }
        if ok {
            report.copied += 1;
            report.there.push(item.id.clone());
        }
    }
    Ok(report)
}

/// Deletes one game from the card, only when it is exactly the file that was sent.
pub fn remove(item: Item, card: &Path, layout: &Layout) -> Result<()> {
    ensure!(item.path.is_file() && item.careful, "Only patched copies can be removed");
    let plan = plan(vec![item], card, layout)?;
    if let [Planned { state: State::Same, files, .. }] = plan.items.as_slice() {
        for (_, to, _) in files {
            fs::remove_file(to).context("Couldn't remove the copy from the card")?;
        }
    }
    Ok(())
}

/// Copies through a temporary name, then reads the copy back to check it.
fn copy_file(from: &Path, to: &Path, more: &mut dyn FnMut(u64) -> bool) -> Result<()> {
    let folder = to.parent().context("the destination isn't valid")?;
    fs::create_dir_all(folder).context("couldn't create the folder on the card")?;
    let mut part = to.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let result = (|| {
        let mut input = File::open(from).context("couldn't read the original")?;
        let mut output = File::create(&part).context("couldn't write to the card")?;
        let mut crc = crc32fast::Hasher::new();
        let mut buffer = vec![0; 1 << 20];
        loop {
            let n = input.read(&mut buffer).context("couldn't read the original")?;
            if n == 0 {
                break;
            }
            crc.update(&buffer[..n]);
            output.write_all(&buffer[..n]).context("couldn't write to the card")?;
            if !more(n as u64) {
                bail!("stopped");
            }
        }
        output.sync_all().context("couldn't finish writing to the card")?;
        drop(output);
        if checksum(&part).context("couldn't read the copy back")? != crc.finalize() {
            bail!("the copy on the card doesn't match the original");
        }
        fs::rename(&part, to).context("couldn't finish the copy")
    })();
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result
}

fn checksum(path: &Path) -> Result<u32> {
    let mut file = File::open(path)?;
    let mut crc = crc32fast::Hasher::new();
    let mut buffer = vec![0; 1 << 20];
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            return Ok(crc.finalize());
        }
        crc.update(&buffer[..n]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cards_are_told_apart_and_followed() {
        let volume = |mount: &str, label: &str, total| Volume {
            mount: mount.into(),
            label: label.into(),
            total,
        };
        let one = Handheld {
            name: "One".into(),
            path: "/e/games".into(),
            volume: Some(volume("/e", "ONE", 100)),
            layout: Layout::default(),
        };
        let at = |v: &[Volume]| find_card(&one, v);
        assert_eq!(at(&[volume("/e", "ONE", 100)]), Some("/e/games".into()));
        assert_eq!(at(&[volume("/e", "TWO", 200)]), None, "the other card in the same slot");
        assert_eq!(
            at(&[volume("/e", "TWO", 200), volume("/f", "ONE", 100)]),
            Some("/f/games".into())
        );
        assert_eq!(at(&[]), None);
    }
}
