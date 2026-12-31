//! Reading ROMs, on their own or inside zip and 7z files.

use crate::hash::{crc32, md5_hex};
use crate::systems::System;
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::fs::File;
use std::io::{Cursor, Read, Write};
use std::path::Path;

/// Bigger than any cartridge or DS game.
pub const MAX_ROM: u64 = 1 << 30;

pub fn ext_of(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

pub fn stem_of(name: &str) -> String {
    Path::new(name)
        .file_stem()
        .map(|e| e.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub fn is_archive(ext: &str) -> bool {
    matches!(ext, "zip" | "7z")
}

/// Calls `visit` with the name and contents of each file in the archive that `want` accepts.
pub fn each_in_archive(
    path: &Path,
    limit: u64,
    want: &dyn Fn(&str) -> bool,
    visit: &mut dyn FnMut(String, Vec<u8>) -> Result<()>,
) -> Result<()> {
    let read = |r: &mut dyn Read| -> Result<Vec<u8>> {
        let mut data = Vec::new();
        r.take(limit + 1).read_to_end(&mut data)?;
        anyhow::ensure!(data.len() as u64 <= limit, "a file in the archive is too large");
        Ok(data)
    };
    if ext_of(&path.to_string_lossy()) == "7z" {
        let mut failed = None;
        let mut archive = sevenz_rust2::ArchiveReader::open(path, sevenz_rust2::Password::empty())
            .context("couldn't open the 7z file")?;
        archive
            .for_each_entries(|entry, r| {
                if entry.is_directory() || !want(entry.name()) {
                    // Solid archives must be read in order, even past files we don't want.
                    std::io::copy(r, &mut std::io::sink())?;
                    return Ok(true);
                }
                if let Err(e) = read(r).and_then(|d| visit(entry.name().to_string(), d)) {
                    failed = Some(e);
                    return Ok(false);
                }
                Ok(true)
            })
            .context("couldn't read the 7z file")?;
        return failed.map_or(Ok(()), Err);
    }
    let mut zip =
        zip::ZipArchive::new(std::io::BufReader::new(File::open(path)?)).context("couldn't open the zip file")?;
    for i in 0..zip.len() {
        let mut f = zip.by_index(i).context("couldn't read the zip file")?;
        let name = f.name().context("couldn't read the zip file")?.into_owned();
        if f.is_dir() || !want(&name) {
            continue;
        }
        let data = read(&mut f)?;
        visit(name, data)?;
    }
    Ok(())
}

/// Reads a ROM from a plain file, or `inner` from an archive.
pub fn read_rom(path: &Path, inner: Option<&str>) -> Result<Vec<u8>> {
    let Some(inner) = inner else {
        let size = std::fs::metadata(path)?.len();
        anyhow::ensure!(size <= MAX_ROM, "the file is too large");
        return Ok(std::fs::read(path)?);
    };
    let mut found = None;
    each_in_archive(path, MAX_ROM, &|n| n == inner, &mut |_, data| {
        found = Some(data);
        Ok(())
    })?;
    found.context("the ROM is no longer in the archive")
}

/// A zip with one file in it.
pub fn zip_one(name: &str, data: &[u8]) -> Result<Vec<u8>> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    zip.start_file(name, zip::write::SimpleFileOptions::default())?;
    zip.write_all(data)?;
    Ok(zip.finish()?.into_inner())
}

/// Calls `visit` for every ROM of the system in the archive.
pub fn each_rom(
    path: &Path,
    system: &System,
    visit: &mut dyn FnMut(String, Vec<u8>) -> Result<()>,
) -> Result<()> {
    each_in_archive(
        path,
        MAX_ROM,
        &|n| system.exts.contains(&ext_of(n).as_str()),
        visit,
    )
}

/// Ways the same game is commonly stored. A patch may expect any one of them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Variant {
    AsIs,
    /// SNES without the 512 bytes some copiers added.
    SnesNoHeader,
    /// NES without its 16-byte iNES header.
    NesNoHeader,
    /// N64 in its native byte order (z64).
    N64BigEndian,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Fingerprint {
    pub variant: Variant,
    pub crc: u32,
    pub md5: String,
}

pub fn variants(system: &System, data: &[u8]) -> Vec<Variant> {
    let mut v = vec![Variant::AsIs];
    match system.id {
        "snes" if data.len() % 1024 == 512 => v.push(Variant::SnesNoHeader),
        "nes" if data.starts_with(b"NES\x1a") && data.len() > 16 => v.push(Variant::NesNoHeader),
        "n64" if matches!(data, [0x37, 0x80, ..] | [0x40, 0x12, ..]) => {
            v.push(Variant::N64BigEndian)
        }
        _ => {}
    }
    v
}

pub fn as_variant(data: &[u8], variant: Variant) -> Cow<'_, [u8]> {
    match variant {
        Variant::AsIs => Cow::Borrowed(data),
        Variant::SnesNoHeader => Cow::Borrowed(&data[512.min(data.len())..]),
        Variant::NesNoHeader => Cow::Borrowed(&data[16.min(data.len())..]),
        Variant::N64BigEndian => {
            // v64 swaps each pair of bytes, n64 reverses each group of four.
            let width = if data.first() == Some(&0x37) { 2 } else { 4 };
            let mut out = data.to_vec();
            out.chunks_exact_mut(width).for_each(|c| c.reverse());
            Cow::Owned(out)
        }
    }
}

pub fn fingerprints(system: &System, data: &[u8]) -> Vec<Fingerprint> {
    variants(system, data)
        .into_iter()
        .map(|variant| {
            let d = as_variant(data, variant);
            Fingerprint {
                variant,
                crc: crc32(&d),
                md5: md5_hex(&d),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{hash::ra_hash, systems::by_id};

    #[test]
    fn n64_byte_orders_agree() {
        let z64: Vec<u8> = [0x80, 0x37, 0x12, 0x40].into_iter().chain(0..=251).collect();
        let mut v64 = z64.clone();
        v64.chunks_exact_mut(2).for_each(|c| c.reverse());
        let mut n64 = z64.clone();
        n64.chunks_exact_mut(4).for_each(|c| c.reverse());
        for other in [&v64, &n64] {
            assert_eq!(as_variant(other, Variant::N64BigEndian).as_ref(), &z64[..]);
            assert_eq!(ra_hash(2, other), ra_hash(2, &z64));
        }
        assert_eq!(variants(by_id("n64").unwrap(), &z64).len(), 1);
    }

    #[test]
    fn ra_hash_ignores_nes_and_snes_headers() {
        let body = vec![7u8; 32768];
        let nes = [b"NES\x1a".as_slice(), &[0; 12], &body].concat();
        assert_eq!(ra_hash(7, &nes).unwrap(), md5_hex(&body));
        let snes = [vec![0u8; 512], body.clone()].concat();
        assert_eq!(ra_hash(3, &snes).unwrap(), md5_hex(&body));
        assert_eq!(ra_hash(4, &body).unwrap(), md5_hex(&body));
    }
}
