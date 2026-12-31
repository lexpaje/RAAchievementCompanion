//! Which emulators are on this computer, and whether they are set up for achievements.
//!
//! Emulator settings are only ever read. The sign-in details they hold never leave this file:
//! all that comes out is whether there are any.

use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use walkdir::WalkDir;

/// None always means that the app can't tell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Setup {
    pub name: &'static str,
    pub folder: PathBuf,
    pub achievements: Option<bool>,
    pub signed_in: Option<bool>,
    pub hardcore: Option<bool>,
    /// RetroArch only: the systems it has a core for that earns achievements.
    pub systems: Option<Vec<&'static str>>,
}

/// The Windows program of each emulator, in small letters. A star stands for any ending.
#[rustfmt::skip]
pub const PROGRAMS: &[(&str, &[&str])] = &[
    ("RetroArch", &["retroarch.exe"]),
    ("BizHawk", &["emuhawk.exe"]),
    ("Dolphin", &["dolphin.exe"]),
    ("DuckStation", &["duckstation*"]),
    ("Flycast", &["flycast.exe"]),
    ("Luna's Project64", &["project64.exe"]),
    ("PCSX2", &["pcsx2*"]),
    ("PPSSPP", &["ppssppwindows*"]),
    ("RAMeka", &["rameka.exe"]),
    ("RANes", &["ranes*"]),
    ("RAProject64", &["raproject64.exe"]),
    ("RASnes9x", &["rasnes9x*"]),
    ("RAVBA", &["ravba*", "ravisualboyadvance*"]),
    ("SkyEmu", &["skyemu.exe"]),
];

/// The RetroArch cores on RetroAchievements' emulator page, by file name.
#[rustfmt::skip]
const CORES: &[(&str, &[&str])] = &[
    ("nes", &["fceumm", "mesen", "quicknes"]),
    ("snes", &["snes9x", "mesen-s"]),
    ("gb", &["gambatte", "gearboy", "mgba", "vbam"]),
    ("gbc", &["gambatte", "gearboy", "mgba", "vbam"]),
    ("gba", &["mgba", "vbam", "mednafen_gba", "vba_next"]),
    ("nds", &["desmume", "melonds", "melondsds"]),
    ("n64", &["mupen64plus_next", "parallel_n64"]),
    ("megadrive", &["genesis_plus_gx", "picodrive"]),
    ("mastersystem", &["genesis_plus_gx", "gearsystem"]),
    ("gamegear", &["genesis_plus_gx", "gearsystem"]),
    ("sega32x", &["picodrive"]),
    ("segacd", &["genesis_plus_gx", "picodrive"]),
    ("saturn", &["mednafen_saturn"]),
    ("dreamcast", &["flycast"]),
    ("atari2600", &["stella", "stella2014"]),
    ("atari7800", &["prosystem"]),
    ("lynx", &["handy", "mednafen_lynx"]),
    ("pcengine", &["mednafen_supergrafx", "mednafen_pce_fast"]),
    ("ngpc", &["mednafen_ngp"]),
    ("wonderswan", &["mednafen_wswan"]),
    ("virtualboy", &["mednafen_vb"]),
    ("pokemini", &["pokemini"]),
    ("psx", &["mednafen_psx_hw", "mednafen_psx", "swanstation"]),
    ("psp", &["ppsspp"]),
    ("arcade", &["fbneo", "flycast"]),
];

/// Where emulators keep settings when not beside the program.
#[derive(Debug, Default)]
pub struct Places {
    pub documents: Option<PathBuf>,
    pub roaming: Option<PathBuf>,
    pub local: Option<PathBuf>,
    /// Dolphin's own note of where its settings are.
    pub dolphin: Option<PathBuf>,
    pub dolphin_is_portable: bool,
}

/// The emulators under a folder, first come first. Links are not followed.
pub fn look_in(root: &Path, depth: usize, skip: &[PathBuf], until: Instant) -> Vec<(&'static str, PathBuf)> {
    let mut out = vec![];
    let entries = WalkDir::new(root)
        .max_depth(depth)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !(e.file_type().is_dir() && (dull(e.path()) || skip.iter().any(|s| s == e.path()))));
    for entry in entries {
        if Instant::now() > until {
            break;
        }
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_file() {
            continue;
        }
        let (file, Some(folder)) = (entry.file_name().to_string_lossy(), entry.path().parent()) else { continue };
        if let Some(name) = program(&file, folder) {
            out.push((name, folder.to_path_buf()));
        }
    }
    out
}

fn dull(folder: &Path) -> bool {
    let name = folder.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    name.starts_with(['$', '.']) || ["windows", "system volume information", "node_modules"].contains(&name.as_str())
}

fn program(file: &str, folder: &Path) -> Option<&'static str> {
    let file = file.to_lowercase();
    if !file.ends_with(".exe") || ["unins", "setup", "install", "updater"].iter().any(|w| file.contains(w)) {
        return None;
    }
    let matches = |p: &&str| p.strip_suffix('*').map_or(file == **p, |start| file.starts_with(start));
    let (name, _) = PROGRAMS.iter().find(|(_, programs)| programs.iter().any(&matches))?;
    // The ordinary Project64 has the same file name, and no achievements.
    let luna = || folder.to_string_lossy().to_lowercase().contains("luna") || ra_prefs(folder).is_some();
    (*name != "Luna's Project64" || luna()).then_some(name)
}

/// Reads how an emulator in this folder is set up.
pub fn read(name: &'static str, folder: &Path, places: &Places) -> Setup {
    let mut out =
        Setup { name, folder: folder.to_path_buf(), achievements: None, signed_in: None, hardcore: None, systems: None };
    match name {
        "RetroArch" => {
            let beside = folder.join("retroarch.cfg");
            let file = if beside.is_file() { Some(beside) } else { under(&places.roaming, "RetroArch/retroarch.cfg") };
            let set = file.and_then(|f| ini(&f));
            out.systems = cores(folder, set.as_ref());
            if let Some(set) = set {
                retroarch(&mut out, &set);
            }
        }
        "DuckStation" => {
            let portable = folder.join("portable.txt").exists() || folder.join("settings.ini").exists();
            let home = if portable {
                Some(folder.to_path_buf())
            } else {
                under(&places.documents, "DuckStation")
                    .filter(|p| p.is_dir())
                    .or_else(|| under(&places.local, "DuckStation"))
            };
            if let Some(set) = home.and_then(|h| ini(&h.join("settings.ini"))) {
                out.achievements = Some(set.on("cheevos", "enabled", false));
                out.hardcore = Some(set.on("cheevos", "challengemode", false));
                out.signed_in = Some(set.has("cheevos", "token"));
            }
        }
        "PCSX2" => {
            let portable = ["portable.ini", "portable.txt"].iter().any(|f| folder.join(f).exists());
            let home = if portable { Some(folder.to_path_buf()) } else { under(&places.documents, "PCSX2") };
            if let Some((home, set)) = home.and_then(|h| Some((h.clone(), ini(&h.join("inis/PCSX2.ini"))?))) {
                let secrets = ini(&home.join("inis/secrets.ini"));
                out.achievements = Some(set.on("achievements", "enabled", false));
                out.hardcore = Some(set.on("achievements", "challengemode", false));
                let token = |s: &Ini| s.has("achievements", "token");
                out.signed_in = Some(token(&set) || secrets.as_ref().is_some_and(token));
            }
        }
        "Dolphin" => {
            let home = if folder.join("portable.txt").exists() || places.dolphin_is_portable {
                Some(folder.join("User"))
            } else {
                places
                    .dolphin
                    .clone()
                    .or_else(|| under(&places.documents, "Dolphin Emulator").filter(|p| p.is_dir()))
                    .or_else(|| under(&places.roaming, "Dolphin Emulator"))
            };
            let config = home.map(|h| h.join("Config")).filter(|c| c.is_dir());
            if let Some(config) = config {
                // Dolphin writes this file once something in it has been changed.
                let set = ini(&config.join("RetroAchievements.ini")).unwrap_or_default();
                out.achievements = Some(set.on("achievements", "enabled", false));
                out.hardcore = Some(set.on("achievements", "hardcoreenabled", true));
                out.signed_in = Some(set.has("achievements", "apitoken"));
            }
        }
        "PPSSPP" => {
            let home = match fs::read_to_string(folder.join("installed.txt")) {
                Ok(path) if !path.trim_matches(['\u{feff}', ' ', '\r', '\n']).is_empty() => {
                    Some(PathBuf::from(path.trim_matches(['\u{feff}', ' ', '\r', '\n'])))
                }
                Ok(_) => under(&places.documents, "PPSSPP"),
                Err(_) => Some(folder.join("memstick")),
            };
            let system = home.map(|h| h.join("PSP/SYSTEM"));
            if let Some((system, set)) = system.and_then(|s| Some((s.clone(), ini(&s.join("ppsspp.ini"))?))) {
                out.achievements = Some(set.on("achievements", "achievementsenable", false));
                out.hardcore = Some(set.on("achievements", "achievementschallengemode", true));
                let token = fs::metadata(system.join("ppsspp_retroachievements.dat"));
                out.signed_in = Some(token.is_ok_and(|m| m.len() > 0));
            }
        }
        "Flycast" => {
            if let Some(set) = ini(&folder.join("emu.cfg")) {
                out.achievements = Some(set.on("achievements", "enabled", false));
                out.hardcore = Some(set.on("achievements", "hardcoremode", false));
                out.signed_in = Some(set.has("achievements", "token"));
            }
        }
        "BizHawk" => {
            if let Some(set) = json(&folder.join("config.ini")) {
                out.achievements = Some(set["RACheevosActive"].as_bool().unwrap_or(true));
                out.hardcore = Some(set["RAHardcoreMode"].as_bool().unwrap_or(false));
                out.signed_in = Some(set["RAToken"].as_str().is_some_and(|t| !t.is_empty()));
            }
        }
        "SkyEmu" => {}
        // RetroAchievements' own emulators, where achievements can't be turned off.
        _ => {
            out.achievements = Some(true);
            if let Some(set) = ra_prefs(folder) {
                out.hardcore = Some(set["Hardcore Active"].as_bool().unwrap_or(true));
                out.signed_in = Some(set["Token"].as_str().is_some_and(|t| !t.is_empty()));
            }
        }
    }
    out
}

fn retroarch(out: &mut Setup, set: &Ini) {
    out.achievements = Some(set.on("", "cheevos_enable", false));
    out.hardcore = Some(set.on("", "cheevos_hardcore_mode_enable", true));
    // Newer versions keep the token elsewhere, so a name without one proves nothing.
    out.signed_in = match (set.has("", "cheevos_username"), set.has("", "cheevos_token")) {
        (false, _) => Some(false),
        (true, true) => Some(true),
        (true, false) if set.has("", "cheevos_password") => Some(true),
        (true, false) => None,
    };
}

/// RetroArch on Android. From Android 11 on, its settings can't be read by any other app.
pub fn retroarch_on_android(storage: &Path, package: &str) -> Option<Setup> {
    let folder = storage.join("Android/data").join(package).join("files");
    let set = ini(&folder.join("retroarch.cfg"))?;
    let mut out =
        Setup { name: "RetroArch", folder, achievements: None, signed_in: None, hardcore: None, systems: None };
    retroarch(&mut out, &set);
    Some(out)
}

fn cores(folder: &Path, set: Option<&Ini>) -> Option<Vec<&'static str>> {
    let named = set.and_then(|s| s.get("", "libretro_directory")).filter(|p| !p.is_empty() && *p != "default");
    let path = match named {
        // A colon in front stands for RetroArch's own folder.
        Some(p) if p.starts_with(':') => folder.join(p[1..].trim_start_matches(['\\', '/']).replace('\\', "/")),
        Some(p) => PathBuf::from(p),
        None => folder.join("cores"),
    };
    let files = match fs::read_dir(&path) {
        Ok(files) => files,
        // RetroArch without a cores folder has no cores.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && named.is_none() => return Some(vec![]),
        Err(_) => return None,
    };
    Some(systems_with(files.flatten().map(|f| f.file_name().to_string_lossy().into_owned())))
}

/// The systems that these core files run, in a way that earns achievements.
pub fn systems_with(files: impl IntoIterator<Item = String>) -> Vec<&'static str> {
    let there: HashSet<String> = files.into_iter().filter_map(|f| core_of(&f)).collect();
    let has = |names: &[&str]| names.iter().any(|n| there.contains(*n));
    CORES.iter().filter(|(_, names)| has(names)).map(|(system, _)| *system).collect()
}

/// "/data/x/cores/snes9x_libretro_android.so" gives "snes9x".
fn core_of(file: &str) -> Option<String> {
    let name = file.rsplit(['/', '\\']).next()?.to_lowercase();
    let stem = ["_libretro_android.so", "_libretro.so", "_libretro.dll"].iter().find_map(|e| name.strip_suffix(e))?;
    Some(stem.to_string())
}

fn under(place: &Option<PathBuf>, path: &str) -> Option<PathBuf> {
    place.as_ref().map(|p| p.join(path))
}

/// RetroAchievements' toolkit keeps one file for each emulator, beside the program.
fn ra_prefs(folder: &Path) -> Option<Value> {
    let mut files = fs::read_dir(folder).ok()?.flatten().map(|f| f.path());
    json(&files.find(|p| {
        let name = p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
        name.starts_with("raprefs_") && name.ends_with(".cfg")
    })?)
}

fn text(path: &Path) -> Option<String> {
    // Settings are small; anything else isn't what we are looking for.
    if fs::metadata(path).ok()?.len() > 8 << 20 {
        return None;
    }
    let text = String::from_utf8_lossy(&fs::read(path).ok()?).into_owned();
    Some(text.trim_start_matches('\u{feff}').to_string())
}

fn json(path: &Path) -> Option<Value> {
    serde_json::from_str(&text(path)?).ok()
}

#[derive(Default)]
struct Ini(HashMap<(String, String), String>);

fn ini(path: &Path) -> Option<Ini> {
    let mut out = Ini::default();
    let mut section = String::new();
    for line in text(path)?.lines().map(str::trim) {
        if let Some(name) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            section = name.trim().to_lowercase();
        } else if let Some((key, value)) = line.split_once('=').filter(|_| !line.starts_with(['#', ';'])) {
            let value = value.trim().trim_matches('"').to_string();
            out.0.insert((section.clone(), key.trim().to_lowercase()), value);
        }
    }
    Some(out)
}

impl Ini {
    fn get(&self, section: &str, key: &str) -> Option<&str> {
        self.0.get(&(section.to_string(), key.to_string())).map(String::as_str)
    }

    fn has(&self, section: &str, key: &str) -> bool {
        self.get(section, key).is_some_and(|v| !v.is_empty())
    }

    fn on(&self, section: &str, key: &str, default: bool) -> bool {
        match self.get(section, key).map(str::to_lowercase).as_deref() {
            Some("true" | "1" | "yes" | "on") => true,
            Some("false" | "0" | "no" | "off") => false,
            _ => default,
        }
    }
}

/// Every emulator on this computer, one of each. Folders the user pointed to come first.
pub fn find(pointed: &[PathBuf], rom_folders: &[PathBuf]) -> Vec<Setup> {
    let until = Instant::now() + Duration::from_secs(20);
    let (places, usual) = windows::places();
    let mut spots: Vec<(PathBuf, usize)> = pointed.iter().map(|p| (p.clone(), 1)).collect();
    spots.extend(usual);
    // Many people keep emulators beside their games, as in E:\Emulation\roms.
    spots.extend(rom_folders.iter().filter_map(|r| r.parent()).map(|p| {
        let whole_drive = p.parent().is_none();
        (p.to_path_buf(), if whole_drive { 2 } else { 4 })
    }));
    let mut found: Vec<Setup> = vec![];
    for (root, depth) in spots {
        for (name, folder) in look_in(&root, depth, rom_folders, until) {
            if !found.iter().any(|f| f.name == name) {
                found.push(read(name, &folder, &places));
            }
        }
    }
    found
}

#[cfg(not(windows))]
mod windows {
    pub fn places() -> (super::Places, Vec<(std::path::PathBuf, usize)>) {
        Default::default()
    }
}

#[cfg(windows)]
mod windows {
    use super::Places;
    use std::env::var_os;
    use std::path::{Path, PathBuf};
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
    use winreg::RegKey;

    /// Settings folders, then the folders to look in and how deep.
    pub fn places() -> (Places, Vec<(PathBuf, usize)>) {
        let folder = |name: &str| var_os(name).map(PathBuf::from);
        let user = RegKey::predef(HKEY_CURRENT_USER);
        let text = |key: &str, value: &str| -> Option<String> {
            user.open_subkey(key).ok()?.get_value::<String, _>(value).ok().filter(|v| !v.is_empty())
        };
        // Documents may have been moved, for example into OneDrive.
        let documents = text(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders", "Personal")
            .map(PathBuf::from)
            .or_else(|| Some(folder("USERPROFILE")?.join("Documents")));
        let dolphin = r"Software\Dolphin Emulator";
        let portable = user.open_subkey(dolphin).ok().is_some_and(|k| {
            k.get_value::<String, _>("LocalUserConfig").is_ok_and(|v| v == "1")
                || k.get_value::<u32, _>("LocalUserConfig").is_ok_and(|v| v == 1)
        });
        let places = Places {
            documents,
            roaming: folder("APPDATA"),
            local: folder("LOCALAPPDATA"),
            dolphin: text(dolphin, "UserConfigPath").map(PathBuf::from),
            dolphin_is_portable: portable,
        };

        let mut spots = installed();
        spots.extend(["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(|n| Some((folder(n)?, 2))));
        for steam in [text(r"Software\Valve\Steam", "SteamPath")].into_iter().flatten() {
            spots.push((Path::new(&steam).join(r"steamapps\common\RetroArch"), 1));
        }
        for (place, path, depth) in [
            (&places.local, "Programs", 2),
            (&places.local, r"Microsoft\WinGet\Packages", 3),
            (&places.roaming, "RetroArch", 1),
            (&places.roaming, r"EmuDeck\Emulators", 3),
        ] {
            spots.extend(super::under(place, path).map(|p| (p, depth)));
        }
        if let Some(home) = folder("USERPROFILE") {
            spots.extend(["Desktop", "Downloads"].map(|n| (home.join(n), 3)));
            spots.push((home.join(r"scoop\apps"), 3));
        }
        for drive in crate::card::drives().into_iter().filter(|d| !d.removable) {
            spots.push((drive.path.clone(), 2));
            spots.extend(
                ["Emulation", "Emulators", "Emulator", "Emu", "Games"].map(|n| (drive.path.join(n), 4)),
            );
        }
        (places, spots)
    }

    /// Folders of installed programs, from Windows' own list. Only names that look like an emulator.
    fn installed() -> Vec<(PathBuf, usize)> {
        let known = ["retroarch", "dolphin", "duckstation", "flycast", "pcsx2", "ppsspp", "bizhawk", "project64", "skyemu"];
        let mut out = vec![];
        let hives = [(HKEY_CURRENT_USER, 0), (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY), (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY)];
        for (hive, view) in hives {
            let path = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
            let Ok(list) = RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ | view) else { continue };
            for key in list.enum_keys().flatten().filter_map(|n| list.open_subkey_with_flags(n, KEY_READ | view).ok()) {
                let text = |value: &str| key.get_value::<String, _>(value).ok().filter(|v| !v.is_empty());
                let name = text("DisplayName").unwrap_or_default().to_lowercase();
                if !known.iter().any(|k| name.contains(k)) {
                    continue;
                }
                let place = text("InstallLocation").map(|p| PathBuf::from(p.trim_matches('"')));
                // Some installers only say where their icon or uninstaller is.
                let beside = ["DisplayIcon", "UninstallString"].iter().find_map(|v| {
                    let file = text(v)?;
                    let file = file.trim_start_matches('"').split('"').next()?.split(",0").next()?.to_string();
                    Path::new(&file).parent().filter(|p| p.is_absolute()).map(Path::to_path_buf)
                });
                out.extend(place.or(beside).map(|p| (p, 2)));
            }
        }
        out
    }
}
