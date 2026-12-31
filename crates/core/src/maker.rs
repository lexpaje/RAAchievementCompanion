//! Making a patched copy: find the original, patch it, and keep the result only if
//! RetroAchievements would accept it.

use crate::hash::ra_hash;
use crate::library::{tidy, Lists, PatchOption};
use crate::names::{key, plain, safe_file_name};
use crate::net::Net;
use crate::rom::{self, ext_of, Variant};
use crate::scan::Rom;
use crate::store::{write_atomic, Made, Store};
use crate::{patch, systems, Job};
use anyhow::{bail, Context, Result};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

const MAX_TRIES: usize = 24;

struct PatchFile {
    name: String,
    data: Vec<u8>,
}

struct Clues {
    text: String,
    md5s: HashSet<String>,
    crcs: HashSet<u32>,
}

/// The original a patch needs, as far as the download tells.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Original {
    pub name: Option<String>,
    /// None when only trying the patch can tell.
    pub owned: Option<bool>,
}

/// Downloads the patch and looks up its original, without patching anything.
pub fn original(
    option: &PatchOption,
    roms: &[Rom],
    lists: &Lists,
    net: &Net,
    store: &Store,
) -> Result<Original> {
    let (patches, clues) = open(&net.patch(store, &option.url)?)?;
    if patches.is_empty() {
        bail!("The download has no patch the app can use");
    }
    let found = roms.iter().find(|r| {
        r.prints.iter().any(|p| {
            clues.crcs.contains(&p.crc)
                || clues.md5s.contains(&p.md5)
                || patches.iter().any(|f| patch::source_crc(&f.data) == Some(p.crc))
        })
    });
    let name = needed(&patches, &clues, lists, &option.system);
    Ok(match found {
        Some(rom) => Original {
            name: name.or_else(|| Some(rom.stem())),
            owned: Some(true),
        },
        None => Original {
            owned: name.is_some().then_some(false),
            name,
        },
    })
}

/// Keeps the result in its system's folder inside `output`, or beside the original without one.
pub fn make(
    option: &PatchOption,
    roms: &[Rom],
    lists: &Lists,
    output: Option<&Path>,
    net: &Net,
    store: &Store,
    job: &Job,
) -> Result<Made> {
    let system = systems::by_id(&option.system)
        .filter(|s| s.patchable)
        .context("Patching isn't available for this system yet")?;
    let console = system.ra_id.context("Patching isn't available for this system yet")?;

    let archive = net.patch(store, &option.url)?;
    job.check()?;
    let (patches, clues) = open(&archive)?;
    if patches.is_empty() {
        bail!("The download has no patch the app can use");
    }

    let pool: Vec<&Rom> = roms
        .iter()
        .filter(|r| !r.prints.is_empty())
        // Game Boy Color hacks are often made from Game Boy games, and the reverse.
        .filter(|r| {
            r.system == system.id
                || (matches!(system.id, "gb" | "gbc") && matches!(r.system.as_str(), "gb" | "gbc"))
        })
        .collect();
    let tries = candidates(&patches, &clues, &pool, option);

    let work = store.dir("work")?;
    let mut applied = false;
    let mut loaded: Option<(&str, Vec<u8>)> = None;
    for (n, &(p, rom, variant)) in tries.iter().enumerate() {
        job.check()?;
        job.progress(n, tries.len());
        if loaded.as_ref().map(|l| l.0) != Some(rom.id.as_str()) {
            match rom::read_rom(&rom.path, rom.inner.as_deref()) {
                Ok(data) => loaded = Some((&rom.id, data)),
                Err(_) => continue,
            }
        }
        let original = &loaded.as_ref().unwrap().1;
        let source = rom::as_variant(original, variant);
        let Ok(mut result) = patch::apply(&patches[p].data, &source, &work) else {
            continue;
        };
        applied = true;
        if variant == Variant::NesNoHeader && !result.starts_with(b"NES\x1a") {
            // Emulators need the header the patch was made without.
            result.splice(0..0, original[..16].iter().copied());
        }
        if ra_hash(console, &result).as_deref() != Some(option.md5.as_str()) {
            continue;
        }
        let ext = match variant {
            Variant::N64BigEndian => "z64".to_string(),
            _ => ext_of(&rom.file_name()),
        };
        let mut name = output_name(option, &patches[p].name, &ext, system.exts);
        // The copy never shares the original's name, not even when that one is zipped.
        if rom::stem_of(&name).eq_ignore_ascii_case(&rom.stem()) {
            name = format!("{} (Patched).{ext}", rom::stem_of(&name));
        }
        let folder = match output {
            Some(output) => output.join(system.id),
            None => rom.path.parent().context("The original has no folder")?.to_path_buf(),
        };
        std::fs::create_dir_all(&folder)
            .with_context(|| format!("Couldn't create the folder {}", folder.display()))?;
        let path = free_path(&folder, &name, console, &option.md5);
        if !path.exists() {
            write_atomic(&path, &result).context("Couldn't save the patched game")?;
        }
        return Ok(Made {
            path,
            system: system.id.into(),
            game_id: option.game_id,
            title: option.game_title.clone(),
            md5: option.md5.clone(),
            made_from: rom.stem(),
            patch: patches[p].name.clone(),
        });
    }

    if applied {
        bail!("The patched game didn't match the version RetroAchievements accepts, so it was thrown away");
    }
    match needed(&patches, &clues, lists, system.id) {
        Some(name) => bail!("This patch needs “{name}”, which isn't in your ROM folders"),
        None => bail!("None of your {} games fit this patch", system.name),
    }
}

fn open(archive: &Path) -> Result<(Vec<PatchFile>, Clues)> {
    let mut patches = Vec::new();
    let mut text = String::new();
    rom::each_in_archive(
        archive,
        512 << 20,
        &|n| !n.starts_with("__MACOSX"),
        &mut |name, data| {
            let ext = ext_of(&name);
            if patch::detect(&data).is_some() {
                patches.push(PatchFile { name: rom::stem_of(&name), data });
            } else if matches!(ext.as_str(), "txt" | "md" | "nfo") && data.len() < 1 << 20 {
                text.push_str(&String::from_utf8_lossy(&data));
                text.push('\n');
            }
            Ok(())
        },
    )?;
    let hex = |len: usize| {
        text.split(|c: char| !c.is_ascii_alphanumeric())
            .filter(move |w| w.len() == len && w.chars().all(|c| c.is_ascii_hexdigit()))
            .map(str::to_lowercase)
            .collect::<HashSet<String>>()
    };
    let clues = Clues {
        md5s: hex(32),
        crcs: hex(8)
            .iter()
            .filter_map(|c| u32::from_str_radix(c, 16).ok())
            .collect(),
        text: text.to_lowercase(),
    };
    Ok((patches, clues))
}

/// Which patch to try on which ROM, best guesses first.
fn candidates<'a>(
    patches: &[PatchFile],
    clues: &Clues,
    pool: &[&'a Rom],
    option: &PatchOption,
) -> Vec<(usize, &'a Rom, Variant)> {
    let wanted = key(&tidy(&option.game_title));
    let base_title = crate::names::subset(&option.game_title).map(|(b, _)| key(b));
    let mut ranked = Vec::new();
    for (i, p) in patches.iter().enumerate() {
        let source = patch::source_crc(&p.data);
        let patch_name = p.name.to_lowercase();
        for rom in pool {
            let name = plain(&rom.stem()).to_lowercase();
            let rom_key = key(&rom.stem());
            for print in &rom.prints {
                let rank = match source {
                    // The patch says exactly what it needs.
                    Some(crc) if crc == print.crc => 0,
                    Some(_) => continue,
                    None if clues.crcs.contains(&print.crc) || clues.md5s.contains(&print.md5) => 1,
                    None if clues.text.contains(&rom.stem().to_lowercase()) => 3,
                    None if rom_key == wanted || base_title.as_ref() == Some(&rom_key) => 4,
                    None if name.len() >= 4
                        && (patch_name.starts_with(&name) || clues.text.contains(&name)) =>
                    {
                        5
                    }
                    None => continue,
                };
                ranked.push((rank, i, *rom, print.variant));
            }
        }
    }
    // Keep attempts on one ROM together, so it is read once.
    ranked.sort_by(|a, b| (a.0, &a.2.id, a.1).cmp(&(b.0, &b.2.id, b.1)));
    // An exact match is never cut off; guesses are.
    let exact = ranked.iter().filter(|r| r.0 <= 1).count();
    ranked.truncate(exact.max(MAX_TRIES));
    ranked.into_iter().map(|(_, i, r, v)| (i, r, v)).collect()
}

/// The original's name, to tell the user what is missing.
fn needed(patches: &[PatchFile], clues: &Clues, lists: &Lists, system: &str) -> Option<String> {
    let dat = lists.dat(system)?;
    patches
        .iter()
        .filter_map(|p| patch::source_crc(&p.data))
        .chain(clues.crcs.iter().copied())
        .find_map(|crc| dat.by_crc(crc))
        .map(|r| r.game.clone())
}

fn output_name(option: &PatchOption, patch_name: &str, ext: &str, exts: &[&str]) -> String {
    let listed = safe_file_name(&option.name);
    if exts.contains(&ext_of(&listed).as_str()) {
        format!("{}.{ext}", rom::stem_of(&listed))
    } else {
        format!("{}.{ext}", safe_file_name(patch_name))
    }
}

/// Never overwrites a different file that happens to have the same name.
fn free_path(folder: &Path, name: &str, console: u32, md5: &str) -> PathBuf {
    let same = |p: &Path| {
        std::fs::read(p).is_ok_and(|d| ra_hash(console, &d).as_deref() == Some(md5))
    };
    let first = folder.join(name);
    if !first.exists() || same(&first) {
        return first;
    }
    let (stem, ext) = (rom::stem_of(name), ext_of(name));
    (2..)
        .map(|n| folder.join(format!("{stem} ({n}).{ext}")))
        .find(|p| !p.exists() || same(p))
        .unwrap()
}
