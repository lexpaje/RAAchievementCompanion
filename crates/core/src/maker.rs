//! Making a patched copy: find the original, patch it, and keep the result only if
//! RetroAchievements would accept it.

use crate::copies::Origin;
use crate::hash::{md5_hex, ra_hash};
use crate::library::{tidy, Lists, PatchKind, PatchOption};
use crate::names::{key, labelled, plain, safe_file_name, tag_list};
use crate::net::Net;
use crate::offers::kind_of;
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

/// Keeps the result beside the original, in a zip of its own when the original is in an archive.
pub fn make(
    option: &PatchOption,
    roms: &[Rom],
    lists: &Lists,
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
        .filter(|r| r.system_fits(system.id))
        .collect();
    let tries = candidates(&patches, &clues, &pool, lists, option);

    let work = store.dir("work")?;
    // Whether a patch was applied to the very file it names.
    let mut applied = false;
    let mut loaded: Option<(&str, Vec<u8>)> = None;
    for (n, &(p, rom, variant, exact)) in tries.iter().enumerate() {
        job.check()?;
        // Two steps for each try: patching, then checking.
        job.progress(2 * n, 2 * tries.len());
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
        applied |= exact;
        job.progress(2 * n + 1, 2 * tries.len());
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
        let archive = rom::stem_of(&rom.path.to_string_lossy());
        let listed = output_name(option, &patches[p].name, &ext, system.exts);
        let mut name = format!("{}.{ext}", own_title(option, &rom::stem_of(&listed), &[&rom.stem(), &archive]));
        // The copy never shares the original's name, nor that of the archive the original is in.
        if [rom.stem(), archive].iter().any(|n| rom::stem_of(&name).eq_ignore_ascii_case(n)) {
            name = format!("{} (Patched).{ext}", rom::stem_of(&name));
        }
        let folder = rom.path.parent().context("The original has no folder")?;
        let zipped = rom.inner.is_some();
        let file = if zipped { format!("{}.zip", rom::stem_of(&name)) } else { name };
        let path = free_path(folder, &file, console, &option.md5);
        let mut origin = Origin::User;
        if !path.exists() {
            if zipped {
                // The game inside is called the same as its zip.
                result = rom::zip_one(&format!("{}.{ext}", rom::stem_of(&path.to_string_lossy())), &result)?;
            }
            write_atomic(&path, &result)
                .with_context(|| format!("Couldn't save the patched game in {}", folder.display()))?;
            origin = Origin::App(md5_hex(&result));
        }
        return Ok(Made {
            path,
            system: system.id.into(),
            game_id: option.game_id,
            title: option.game_title.clone(),
            md5: option.md5.clone(),
            made_from: rom.stem(),
            patch: patches[p].name.clone(),
            file: option.file.clone(),
            origin,
        });
    }

    if applied {
        bail!("The patched game didn't match the version RetroAchievements accepts, so it was thrown away");
    }
    match needed(&patches, &clues, &pool, lists, system.id) {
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

/// Which patch to try on which ROM, best guesses first, and whether the ROM is the one it names.
/// IPS and xDelta patches don't record their original, so a guess proves nothing by itself: only
/// the checksum of the result does.
fn candidates<'a>(
    patches: &[PatchFile],
    clues: &Clues,
    pool: &[&'a Rom],
    lists: &Lists,
    option: &PatchOption,
) -> Vec<(usize, &'a Rom, Variant, bool)> {
    let wanted = key(&tidy(&option.game_title));
    let base_title = crate::names::subset(&option.game_title).map(|(b, _)| key(b));
    // The user's versions of the game that the app offers this patch for.
    let offered: HashSet<&str> = pool
        .iter()
        .filter(|r| option.original.is_some() && lists.identify(r).game_id == option.original)
        .map(|r| r.id.as_str())
        .collect();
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
                    None if offered.contains(rom.id.as_str()) => 2,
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
    // An exact match and the offered game are never cut off; other guesses are.
    let sure = ranked.iter().filter(|r| r.0 <= 2).count();
    ranked.truncate(sure.max(MAX_TRIES));
    ranked.into_iter().map(|(rank, i, r, v)| (i, r, v, rank <= 1)).collect()
}

/// The original's name, to tell the user what is missing.
fn needed(patches: &[PatchFile], clues: &Clues, pool: &[&Rom], lists: &Lists, system: &str) -> Option<String> {
    let dat = lists.dat(system)?;
    patches
        .iter()
        .filter_map(|p| patch::source_crc(&p.data))
        .chain(clues.crcs.iter().copied())
        .filter(|crc| !pool.iter().any(|r| r.prints.iter().any(|p| p.crc == *crc)))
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

/// Launchers such as Cocoon look games up by title and skip the tags in brackets, so a copy that
/// differs only in its tags would be listed under the original's name.
fn own_title(option: &PatchOption, stem: &str, originals: &[&str]) -> String {
    let parts: Vec<&str> = option.file.split('/').collect();
    let (kind, language) = kind_of(&parts, &option.game_title).unwrap_or((PatchKind::Other, None));
    let title = key(stem);
    let same = originals.iter().any(|o| key(o) == title)
        // The original's file may have a name of the user's own.
        || (!matches!(kind, PatchKind::Hack | PatchKind::Subset) && key(&option.game_title) == title);
    if !same {
        return stem.to_string();
    }
    let known: Vec<&str> = originals.iter().flat_map(|o| tag_list(o)).collect();
    let label = match (kind, language) {
        (PatchKind::Translation, Some(language)) => language.to_string(),
        (PatchKind::Subset, _) => option.game_title.rsplit(": ").next().unwrap_or("Subset").to_string(),
        // What the patch adds is the last tag that the original doesn't have.
        (PatchKind::Improvement | PatchKind::Hack | PatchKind::Other, _) => tag_list(stem)
            .into_iter()
            .rfind(|t| !known.iter().any(|k| k.eq_ignore_ascii_case(t)))
            .unwrap_or("Patched")
            .to_string(),
        (PatchKind::Translation, None) => "Translation".to_string(),
    };
    safe_file_name(&labelled(stem, &label))
}

/// Never overwrites a different file that happens to have the same name.
fn free_path(folder: &Path, name: &str, console: u32, md5: &str) -> PathBuf {
    let fits = |d: &[u8]| ra_hash(console, d).as_deref() == Some(md5);
    let same = |p: &Path| {
        if !rom::is_archive(&ext_of(&p.to_string_lossy())) {
            return std::fs::read(p).is_ok_and(|d| fits(&d));
        }
        let mut found = false;
        let read = rom::each_in_archive(p, rom::MAX_ROM, &|_| true, &mut |_, d| {
            found |= fits(&d);
            Ok(())
        });
        read.is_ok() && found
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

#[cfg(test)]
mod tests {
    use super::*;

    fn titled(file: &str, game: &str, listed: &str, original: &str) -> String {
        let option = PatchOption {
            system: "nds".into(),
            game_id: 1,
            game_title: game.into(),
            original: None,
            md5: String::new(),
            name: String::new(),
            url: String::new(),
            file: file.into(),
        };
        own_title(&option, listed, &[original])
    }

    #[test]
    fn copies_differ_from_the_original_in_more_than_tags() {
        let gold = "Pokemon - HeartGold Version (USA)";
        let game = "Pokemon HeartGold Version";
        assert_eq!(
            titled("NDS/Improvements/1-x.zip", game, "Pokemon - HeartGold Version (USA) [Uncapped Framerate]", gold),
            "Pokemon - HeartGold Version - Uncapped Framerate (USA) [Uncapped Framerate]"
        );
        assert_eq!(
            titled("NDS/Translation/English/1-x.zip", "Foo", "Foo (Japan) [T-En by Bar v1.3]", "my own name"),
            "Foo - English (Japan) [T-En by Bar v1.3]"
        );
        assert_eq!(
            titled("NDS/Subset/1-x.zip", "Foo: Bonus", "Foo (USA) [Subset - Bonus]", "Foo (USA)"),
            "Foo - Bonus (USA) [Subset - Bonus]"
        );
        // A hack with a title of its own keeps it.
        let unbound = "Pokemon FireRed - Unbound (v2.1.1)";
        assert_eq!(titled("GBA/Hacks/Pokemon/1-x.zip", "Pokemon Unbound", unbound, "Pokemon - FireRed Version (USA)"), unbound);
    }
}
