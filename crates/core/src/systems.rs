//! The game systems the app knows, and how to tell which one a file belongs to.

use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct System {
    /// Also the default folder name on the handheld.
    pub id: &'static str,
    pub name: &'static str,
    #[serde(skip)]
    pub ra_id: Option<u32>,
    #[serde(skip)]
    pub folders: &'static [&'static str],
    #[serde(skip)]
    pub exts: &'static [&'static str],
    /// Path in libretro-database's `metadat` folder, without `.dat`.
    #[serde(skip)]
    pub dats: &'static [&'static str],
    pub patchable: bool,
    /// Small enough to read in full; the rest are identified by file name.
    #[serde(skip)]
    pub checksums: bool,
}

const fn sys(
    id: &'static str,
    name: &'static str,
    ra_id: Option<u32>,
    folders: &'static [&'static str],
    exts: &'static [&'static str],
    dats: &'static [&'static str],
) -> System {
    System { id, name, ra_id, folders, exts, dats, patchable: false, checksums: true }
}

const fn patchable(s: System) -> System {
    System { patchable: true, ..s }
}

const fn by_name(s: System) -> System {
    System { checksums: false, ..s }
}

#[rustfmt::skip]
pub static SYSTEMS: &[System] = &[
    patchable(sys("nes", "NES", Some(7), &["famicom", "fc"], &["nes", "unf", "unif"], &["no-intro/Nintendo - Nintendo Entertainment System"])),
    patchable(sys("snes", "SNES", Some(3), &["sfc", "superfamicom", "super famicom", "super nintendo"], &["sfc", "smc", "swc", "fig"], &["no-intro/Nintendo - Super Nintendo Entertainment System"])),
    patchable(sys("gb", "Game Boy", Some(4), &["gameboy", "game boy"], &["gb"], &["no-intro/Nintendo - Game Boy"])),
    patchable(sys("gbc", "Game Boy Color", Some(6), &["gameboy color", "game boy color"], &["gbc"], &["no-intro/Nintendo - Game Boy Color"])),
    patchable(sys("gba", "Game Boy Advance", Some(5), &["gameboy advance", "game boy advance"], &["gba", "agb"], &["no-intro/Nintendo - Game Boy Advance"])),
    patchable(sys("nds", "Nintendo DS", Some(18), &["ds", "nintendo ds"], &["nds"], &["no-intro/Nintendo - Nintendo DS"])),
    patchable(sys("n64", "Nintendo 64", Some(2), &["nintendo 64"], &["z64", "n64", "v64"], &["no-intro/Nintendo - Nintendo 64"])),
    sys("megadrive", "Mega Drive / Genesis", Some(1), &["genesis", "md", "mega drive"], &["md", "gen", "smd"], &["no-intro/Sega - Mega Drive - Genesis"]),
    sys("mastersystem", "Master System", Some(11), &["sms", "master system"], &["sms"], &["no-intro/Sega - Master System - Mark III"]),
    sys("gamegear", "Game Gear", Some(15), &["gg", "game gear"], &["gg"], &["no-intro/Sega - Game Gear"]),
    sys("sega32x", "Sega 32X", Some(10), &["32x"], &["32x"], &["no-intro/Sega - 32X"]),
    sys("atari2600", "Atari 2600", Some(25), &["2600"], &["a26"], &["no-intro/Atari - 2600"]),
    sys("atari7800", "Atari 7800", Some(51), &["7800"], &["a78"], &["no-intro/Atari - 7800"]),
    sys("lynx", "Atari Lynx", Some(13), &["atarilynx"], &["lnx"], &["no-intro/Atari - Lynx"]),
    sys("pcengine", "PC Engine / TurboGrafx-16", Some(8), &["pce", "tg16"], &["pce"], &["no-intro/NEC - PC Engine - TurboGrafx 16"]),
    sys("ngpc", "Neo Geo Pocket", Some(14), &["ngp", "neogeopocket"], &["ngc", "ngp"], &["no-intro/SNK - Neo Geo Pocket Color", "no-intro/SNK - Neo Geo Pocket"]),
    sys("wonderswan", "WonderSwan", Some(53), &["ws", "wsc", "wonderswancolor"], &["ws", "wsc"], &["no-intro/Bandai - WonderSwan", "no-intro/Bandai - WonderSwan Color"]),
    sys("virtualboy", "Virtual Boy", Some(28), &["vb"], &["vb"], &["no-intro/Nintendo - Virtual Boy"]),
    sys("pokemini", "Pokémon Mini", Some(24), &["pokemonmini"], &["min"], &["no-intro/Nintendo - Pokemon Mini"]),
    by_name(sys("psx", "PlayStation", Some(12), &["ps1", "ps", "playstation"], &["chd", "cue", "pbp", "iso", "img", "bin", "m3u"], &["redump/Sony - PlayStation"])),
    by_name(sys("ps2", "PlayStation 2", Some(21), &["playstation 2"], &["chd", "iso", "cso", "cue", "bin", "m3u"], &["redump/Sony - PlayStation 2"])),
    by_name(sys("psp", "PSP", Some(41), &["playstation portable"], &["iso", "cso", "chd", "pbp"], &["no-intro/Sony - PlayStation Portable", "redump/Sony - PlayStation Portable"])),
    by_name(sys("ps3", "PlayStation 3", None, &["playstation 3"], &["iso", "pkg"], &["redump/Sony - PlayStation 3"])),
    by_name(sys("gc", "GameCube", Some(16), &["gamecube", "ngc"], &["rvz", "iso", "gcm", "gcz", "ciso", "wbfs", "m3u"], &["redump/Nintendo - GameCube"])),
    by_name(sys("wii", "Wii", Some(19), &[], &["rvz", "iso", "wbfs", "wad", "gcz"], &["redump/Nintendo - Wii"])),
    by_name(sys("dreamcast", "Dreamcast", Some(40), &["dc"], &["chd", "gdi", "cdi", "cue", "bin", "m3u"], &["redump/Sega - Dreamcast"])),
    by_name(sys("saturn", "Saturn", Some(39), &["segasaturn"], &["chd", "cue", "iso", "bin", "m3u"], &["redump/Sega - Saturn"])),
    by_name(sys("segacd", "Sega CD", Some(9), &["megacd"], &["chd", "cue", "iso", "bin", "m3u"], &["redump/Sega - Mega-CD - Sega CD"])),
    by_name(sys("3ds", "Nintendo 3DS", None, &["n3ds"], &["3ds", "cci", "cia", "cxi", "3dsx", "zcci", "zcia"], &["no-intro/Nintendo - Nintendo 3DS"])),
    by_name(sys("switch", "Switch", None, &["nintendo switch"], &["nsp", "xci", "nsz", "xcz"], &[])),
    by_name(sys("switch2", "Switch 2", None, &["switch 2", "nintendo switch 2"], &["nsp", "xci", "nsz", "xcz"], &[])),
    by_name(sys("arcade", "Arcade", None, &["mame", "fbneo", "fba", "neogeo", "cps1", "cps2", "cps3"], &["zip", "7z", "chd"], &[])),
];

pub fn by_id(id: &str) -> Option<&'static System> {
    SYSTEMS.iter().find(|s| s.id == id)
}

pub fn by_folder(folder: &str) -> Option<&'static System> {
    let f = folder.to_lowercase();
    SYSTEMS
        .iter()
        .find(|s| s.id == f || s.folders.contains(&f.as_str()))
}

/// Only for extensions a single system uses.
pub fn by_ext(ext: &str) -> Option<&'static System> {
    let mut found = SYSTEMS
        .iter()
        .filter(|s| s.checksums && s.exts.contains(&ext));
    let first = found.next()?;
    found.next().is_none().then_some(first)
}

/// Formats that hold a game even when the folder is one the app doesn't know.
pub fn is_game_ext(ext: &str) -> bool {
    matches!(ext, "zip" | "7z" | "chd" | "iso") || SYSTEMS.iter().any(|s| s.exts.contains(&ext))
}
