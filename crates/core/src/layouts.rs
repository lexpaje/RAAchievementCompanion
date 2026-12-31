//! Where games go on a card. Handhelds use different folder names, and some tell capital
//! letters apart, so folders that are already on the card always win over a list of names.

use crate::names::safe_file_name;
use crate::rom::ext_of;
use crate::systems::{self, System};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The folder names one kind of handheld expects. They come from each project's own
/// files and guides, except muOS's, which RomM's Grout lists.
#[derive(Debug, Serialize, Deserialize)]
pub struct Preset {
    pub id: String,
    pub name: String,
    /// "android" or "linux".
    pub runs: String,
    /// Empty when the system folders sit directly on the card.
    pub root: String,
    /// By system id. "wonderswan.wsc" is for one kind of file only.
    pub folders: BTreeMap<String, String>,
    /// Other names it knows, which a card may already use.
    #[serde(default, skip_serializing)]
    also: BTreeMap<String, String>,
}

pub fn presets() -> &'static [Preset] {
    static PRESETS: OnceLock<Vec<Preset>> = OnceLock::new();
    PRESETS.get_or_init(|| {
        serde_json::from_str(include_str!("layouts.json")).expect("layouts.json is checked by a test")
    })
}

/// What the user chose for one handheld.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Layout {
    /// A preset's id, or empty for a layout of the user's own.
    pub preset: String,
    /// Where the system folders are, when the user changed it.
    pub root: Option<String>,
    /// Folder names the user changed, by system id.
    pub folders: BTreeMap<String, String>,
}

/// The game folders a card already has.
#[derive(Debug, Clone, Serialize)]
pub struct Found {
    #[serde(skip)]
    pub root: PathBuf,
    pub systems: usize,
    /// The preset these names fit best, or empty.
    pub preset: String,
}

impl Layout {
    pub fn preset(&self) -> Option<&'static Preset> {
        presets().iter().find(|p| p.id == self.preset)
    }

    pub fn root(&self, card: &Path) -> PathBuf {
        let chosen = self.root.as_deref().filter(|r| !r.trim().is_empty());
        if chosen.is_none() {
            if let Some(found) = look(card) {
                return found.root;
            }
        }
        let name = chosen.unwrap_or_else(|| self.preset().map_or("Roms", |p| &p.root));
        name.split(['/', '\\'])
            .filter(|part| !part.trim().is_empty())
            .fold(card.to_path_buf(), |dir, part| existing(&dir, &safe_file_name(part)))
    }

    /// The folder for a game, or None when this handheld has no place for its system.
    pub fn folder(&self, root: &Path, system: &str, game: &Path) -> Option<PathBuf> {
        if let Some(name) = self.folders.get(system).filter(|n| !n.trim().is_empty()) {
            return Some(existing(root, &safe_file_name(name)));
        }
        let ext = ext_of(&game.to_string_lossy());
        let preset = self.preset();
        let expected = preset.and_then(|p| {
            p.folders.get(&format!("{system}.{ext}")).or_else(|| p.folders.get(system))
        });
        // "genesis" on the computer goes to "genesis" when the card also has a "megadrive".
        let source = game
            .ancestors()
            .skip(1)
            .filter_map(|p| p.file_name())
            .map(|n| n.to_string_lossy().to_lowercase())
            .find(|n| system_of(n).is_some_and(|s| s.id == system));
        let on_card = folders_in(root)
            .into_iter()
            .filter(|n| system_of(n).is_some_and(|s| s.id == system))
            .map(|n| {
                let same = source.as_deref() == Some(n.to_lowercase().as_str());
                let wanted = expected == Some(&n);
                (!wanted, !same, !has_games(&root.join(&n)), n)
            })
            // Arcade emulators each need their own set of files, so those are never mixed.
            .filter(|(other, different, _, _)| system != "arcade" || !other || !different)
            .min();
        if let Some((.., name)) = on_card {
            return Some(root.join(name));
        }
        match (expected, preset) {
            (Some(name), _) => Some(existing(root, name)),
            (None, Some(_)) if systems::by_id(system).is_some() => None,
            _ => Some(existing(root, &safe_file_name(system))),
        }
    }
}

/// Looks for system folders on the card, in a "roms" folder or directly on it.
pub fn look(card: &Path) -> Option<Found> {
    [(existing(card, "roms"), 1), (card.to_path_buf(), 2)].into_iter().find_map(|(root, least)| {
        let names = folders_in(&root);
        let mut systems: Vec<_> = names.iter().filter_map(|n| system_of(n)).map(|s| s.id).collect();
        systems.sort_unstable();
        systems.dedup();
        if systems.len() < least {
            return None;
        }
        let mut preset = ("", 0);
        for p in presets() {
            let fits = p.folders.values().chain(p.also.values()).filter(|f| names.contains(f)).count();
            if fits > preset.1 {
                preset = (&p.id, fits);
            }
        }
        Some(Found { systems: systems.len(), preset: preset.0.into(), root })
    })
}

/// Folders that look like the user's ROM folder, on these drives or one folder deeper.
pub fn rom_folders(drives: &[PathBuf]) -> Vec<Found> {
    let mut found: Vec<Found> = Vec::new();
    for drive in drives {
        let inside = folders_in(drive).into_iter().filter(|n| !n.starts_with('.')).map(|n| drive.join(n));
        for place in std::iter::once(drive.clone()).chain(inside) {
            if let Some(f) = look(&place) {
                if !found.iter().any(|o| o.root == f.root) {
                    found.push(f);
                }
            }
        }
    }
    found.sort_by_key(|f| std::cmp::Reverse(f.systems));
    found
}

/// What a folder chooser shows inside a folder.
pub fn subfolders(dir: &Path) -> Vec<PathBuf> {
    let mut names = folders_in(dir);
    names.retain(|n| !n.starts_with('.'));
    names.sort_by_key(|n| n.to_lowercase());
    names.into_iter().map(|n| dir.join(n)).collect()
}

/// The system a card's folder is for: "SFC", "snes" and "Super Nintendo (SFC)" are all SNES.
fn system_of(folder: &str) -> Option<&'static System> {
    let named = |name: &str| {
        systems::by_folder(name).or_else(|| {
            presets()
                .iter()
                .flat_map(|p| p.folders.iter().chain(&p.also))
                .find(|(_, f)| f.eq_ignore_ascii_case(name))
                .and_then(|(id, _)| systems::by_id(id.split('.').next()?))
        })
    };
    let tag = |name: &str| Some(name.trim_end().strip_suffix(')')?.rsplit_once('(')?.1.to_string());
    named(folder).or_else(|| {
        let own = tag(folder)?;
        presets()
            .iter()
            .flat_map(|p| &p.folders)
            .find(|(_, f)| tag(f).is_some_and(|t| t.eq_ignore_ascii_case(&own)))
            .and_then(|(id, _)| systems::by_id(id.split('.').next()?))
            .or_else(|| named(&own))
    })
}

fn folders_in(dir: &Path) -> Vec<String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect()
}

fn has_games(dir: &Path) -> bool {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .any(|e| systems::is_game_ext(&ext_of(&e.file_name().to_string_lossy())))
}

/// Reuses a folder that differs only in upper and lower case, with its own spelling.
fn existing(parent: &Path, name: &str) -> PathBuf {
    let names = folders_in(parent);
    let found = names
        .iter()
        .find(|n| *n == name)
        .or_else(|| names.iter().find(|n| n.eq_ignore_ascii_case(name)));
    parent.join(found.map_or(name, String::as_str))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(folders: &[&str]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        folders.iter().for_each(|f| fs::create_dir_all(dir.path().join(f)).unwrap());
        dir
    }

    fn goes(card: &Path, layout: &Layout, system: &str, game: &str) -> Option<String> {
        let folder = layout.folder(&layout.root(card), system, Path::new(game))?;
        Some(folder.strip_prefix(card).unwrap().to_string_lossy().replace('\\', "/"))
    }

    fn preset(id: &str) -> Layout {
        Layout { preset: id.into(), ..Layout::default() }
    }

    #[test]
    fn every_preset_is_usable() {
        for p in presets() {
            for (id, folder) in p.folders.iter().chain(&p.also) {
                let system = id.split('.').next().unwrap();
                assert!(systems::by_id(system).is_some(), "{}: {id}", p.id);
                assert_eq!(system_of(folder).map(|s| s.id), Some(system), "{}: {folder}", p.id);
                assert_eq!(&safe_file_name(folder), folder);
            }
            for main in ["nes", "snes", "gb", "gbc", "gba"] {
                assert!(p.folders.contains_key(main), "{}: {main}", p.id);
            }
            assert!(matches!(p.runs.as_str(), "android" | "linux"));
        }
    }

    #[test]
    fn empty_cards_follow_the_preset() {
        let c = card(&[]);
        let at = |id: &str, system: &str, game: &str| goes(c.path(), &preset(id), system, game);
        assert_eq!(at("onion", "snes", "a.sfc").unwrap(), "Roms/SFC");
        assert_eq!(at("minui", "nes", "a.nes").unwrap(), "Roms/Nintendo Entertainment System (FC)");
        assert_eq!(at("arkos", "psx", "a.chd").unwrap(), "psx", "ArkOS has no folder around them");
        assert_eq!(at("knulli", "wonderswan", "a.wsc").unwrap(), "roms/wswanc");
        assert_eq!(at("knulli", "wonderswan", "a.ws").unwrap(), "roms/wswan");
        assert_eq!(at("onion", "n64", "a.z64"), None, "Onion doesn't run it");
        assert_eq!(at("", "n64", "a.z64").unwrap(), "Roms/n64");
        assert_eq!(at("android", "mystery", "a.zip").unwrap(), "ROMs/mystery");
    }

    #[test]
    fn folders_on_the_card_win_and_keep_their_spelling() {
        let c = card(&["ROMS/SFC", "ROMS/Game Boy (GB)", "ROMS/1) Famicom (FC)", "ROMS/genesis", "ROMS/megadrive"]);
        let at = |id: &str, system: &str, game: &str| goes(c.path(), &preset(id), system, game).unwrap();
        assert_eq!(at("android", "snes", "a.sfc"), "ROMS/SFC");
        assert_eq!(at("", "gb", "a.gb"), "ROMS/Game Boy (GB)");
        assert_eq!(at("knulli", "nes", "a.nes"), "ROMS/1) Famicom (FC)");
        assert_eq!(at("", "megadrive", "/pc/Genesis/a.md"), "ROMS/genesis");
        assert_eq!(at("android", "megadrive", "/pc/x/a.md"), "ROMS/megadrive");
        assert_eq!(at("android", "gba", "a.gba"), "ROMS/gba", "a missing one is added");
        let found = look(c.path()).unwrap();
        assert_eq!((found.systems, found.preset.as_str()), (4, "android"));

        let c = card(&["nes", "GBA", "Android"]);
        assert_eq!(goes(c.path(), &preset(""), "gba", "a.gba").unwrap(), "GBA");
        assert!(look(card(&["DCIM", "Android", "nes"]).path()).is_none(), "one folder may be chance");
        let c = card(&["roms/Nintendo SNES - SFC", "roms/Nintendo Game Boy"]);
        assert_eq!(look(c.path()).unwrap().preset, "muos");
        assert_eq!(goes(c.path(), &preset("muos"), "snes", "a.sfc").unwrap(), "roms/Nintendo SNES - SFC");
        assert_eq!(look(card(&["Roms/FC", "Roms/GBA"]).path()).unwrap().preset, "onion");
    }

    #[test]
    fn arcade_sets_are_not_mixed() {
        let c = card(&["roms/mame", "roms/fbneo"]);
        let at = |game: &str| goes(c.path(), &preset("knulli"), "arcade", game);
        assert_eq!(at("/pc/fbneo/a.zip").unwrap(), "roms/fbneo");
        assert_eq!(at("/pc/arcade/a.zip"), None);
    }

    #[test]
    fn the_users_own_names_come_first() {
        let c = card(&["roms/snes"]);
        let own = Layout {
            preset: "knulli".into(),
            root: Some("Emulation/Games".into()),
            folders: BTreeMap::from([("snes".into(), "../Super".into())]),
        };
        assert_eq!(goes(c.path(), &own, "snes", "a.sfc").unwrap(), "Emulation/Games/Super");
        assert_eq!(goes(c.path(), &own, "nes", "a.nes").unwrap(), "Emulation/Games/nes");
    }
}
