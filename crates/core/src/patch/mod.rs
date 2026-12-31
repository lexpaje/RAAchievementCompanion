//! Applying ROM patches in memory.

mod bps;
mod ips;

use anyhow::{bail, Context, Result};
use std::path::Path;

/// Nothing this app patches comes close; it stops a damaged patch from exhausting memory.
const MAX_OUTPUT: usize = 1 << 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Ips,
    Bps,
    Ups,
    Xdelta,
}

pub fn detect(patch: &[u8]) -> Option<Format> {
    match patch {
        [b'P', b'A', b'T', b'C', b'H', ..] => Some(Format::Ips),
        [b'B', b'P', b'S', b'1', ..] => Some(Format::Bps),
        [b'U', b'P', b'S', b'1', ..] => Some(Format::Ups),
        [0xD6, 0xC3, 0xC4, ..] => Some(Format::Xdelta),
        _ => None,
    }
}

/// CRC32 of the ROM the patch was made for, for the formats that record it.
pub fn source_crc(patch: &[u8]) -> Option<u32> {
    match detect(patch)? {
        Format::Bps | Format::Ups => bps::footer(patch).ok().map(|f| f.source),
        _ => None,
    }
}

pub fn apply(patch: &[u8], source: &[u8], work_dir: &Path) -> Result<Vec<u8>> {
    match detect(patch) {
        Some(Format::Ips) => ips::apply(patch, source),
        Some(Format::Bps) => bps::apply_bps(patch, source),
        Some(Format::Ups) => bps::apply_ups(patch, source),
        Some(Format::Xdelta) => apply_xdelta(patch, source, work_dir),
        None => bail!("this patch format isn't supported"),
    }
}

fn apply_xdelta(patch: &[u8], source: &[u8], work_dir: &Path) -> Result<Vec<u8>> {
    let dir = tempfile::tempdir_in(work_dir).context("couldn't create a temporary folder")?;
    let (s, p, o) = (
        dir.path().join("source"),
        dir.path().join("patch"),
        dir.path().join("output"),
    );
    std::fs::write(&s, source)?;
    std::fs::write(&p, patch)?;
    xdelta_rs::decode(Some(&s), &p, &o, &mut |_| {})
        .map_err(|e| anyhow::anyhow!("the xDelta patch doesn't fit this ROM ({e})"))?;
    Ok(std::fs::read(&o)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_formats() {
        assert_eq!(detect(b"PATCHEOF"), Some(Format::Ips));
        assert_eq!(detect(b"BPS1"), Some(Format::Bps));
        assert_eq!(detect(b"UPS1"), Some(Format::Ups));
        assert_eq!(detect(&[0xD6, 0xC3, 0xC4, 0]), Some(Format::Xdelta));
        assert_eq!(detect(b"PK"), None);
    }
}
