use super::MAX_OUTPUT;
use crate::hash::crc32;
use anyhow::{bail, ensure, Context, Result};

const DAMAGED: &str = "the patch file is damaged";

pub struct Footer {
    pub source: u32,
    pub target: u32,
}

/// BPS and UPS both end with the CRC32 of the source, the target and the patch itself.
pub fn footer(patch: &[u8]) -> Result<Footer> {
    ensure!(patch.len() >= 16, DAMAGED);
    let at = patch.len() - 12;
    let word = |i: usize| u32::from_le_bytes(patch[at + i..at + i + 4].try_into().unwrap());
    ensure!(crc32(&patch[..patch.len() - 4]) == word(8), DAMAGED);
    Ok(Footer {
        source: word(0),
        target: word(4),
    })
}

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl Reader<'_> {
    fn done(&self) -> bool {
        self.pos >= self.data.len()
    }

    fn byte(&mut self) -> Result<u8> {
        let b = *self.data.get(self.pos).context(DAMAGED)?;
        self.pos += 1;
        Ok(b)
    }

    fn number(&mut self) -> Result<usize> {
        let (mut value, mut shift) = (0u64, 1u64);
        loop {
            let b = self.byte()? as u64;
            value = (b & 0x7f)
                .checked_mul(shift)
                .and_then(|v| v.checked_add(value))
                .context(DAMAGED)?;
            if b & 0x80 != 0 {
                return Ok(value as usize);
            }
            shift = shift.checked_mul(128).context(DAMAGED)?;
            value = value.checked_add(shift).context(DAMAGED)?;
        }
    }

    fn signed(&mut self) -> Result<isize> {
        let n = self.number()?;
        let size = (n >> 1) as isize;
        Ok(if n & 1 == 1 { -size } else { size })
    }
}

pub fn apply_bps(patch: &[u8], source: &[u8]) -> Result<Vec<u8>> {
    let foot = footer(patch)?;
    ensure!(
        crc32(source) == foot.source,
        "this patch was made for a different ROM"
    );
    let mut r = Reader {
        data: &patch[..patch.len() - 12],
        pos: 4,
    };
    ensure!(r.number()? == source.len(), DAMAGED);
    let size = r.number()?;
    ensure!(size <= MAX_OUTPUT, DAMAGED);
    let metadata = r.number()?;
    r.pos = r.pos.checked_add(metadata).context(DAMAGED)?;

    let mut out: Vec<u8> = Vec::with_capacity(size);
    let (mut source_at, mut target_at) = (0usize, 0usize);
    while !r.done() {
        let n = r.number()?;
        let (action, len) = (n & 3, (n >> 2) + 1);
        ensure!(len <= size - out.len(), DAMAGED);
        match action {
            0 => {
                let at = out.len();
                out.extend_from_slice(source.get(at..at + len).context(DAMAGED)?);
            }
            1 => {
                let end = r.pos.checked_add(len).context(DAMAGED)?;
                out.extend_from_slice(r.data.get(r.pos..end).context(DAMAGED)?);
                r.pos = end;
            }
            2 => {
                source_at = source_at.checked_add_signed(r.signed()?).context(DAMAGED)?;
                let end = source_at.checked_add(len).context(DAMAGED)?;
                out.extend_from_slice(source.get(source_at..end).context(DAMAGED)?);
                source_at = end;
            }
            _ => {
                target_at = target_at.checked_add_signed(r.signed()?).context(DAMAGED)?;
                // Byte by byte on purpose: the copy may read what it has just written.
                for _ in 0..len {
                    out.push(*out.get(target_at).context(DAMAGED)?);
                    target_at += 1;
                }
            }
        }
    }
    if out.len() != size || crc32(&out) != foot.target {
        bail!("the patched file didn't come out as the patch expects");
    }
    Ok(out)
}

pub fn apply_ups(patch: &[u8], source: &[u8]) -> Result<Vec<u8>> {
    let foot = footer(patch)?;
    ensure!(
        crc32(source) == foot.source,
        "this patch was made for a different ROM"
    );
    let mut r = Reader {
        data: &patch[..patch.len() - 12],
        pos: 4,
    };
    ensure!(r.number()? == source.len(), DAMAGED);
    let size = r.number()?;
    ensure!(size <= MAX_OUTPUT, DAMAGED);
    let mut out = source.to_vec();
    out.resize(size, 0);
    let mut at = 0usize;
    while !r.done() {
        at = at.checked_add(r.number()?).context(DAMAGED)?;
        loop {
            let b = r.byte()?;
            if let Some(slot) = out.get_mut(at) {
                *slot ^= b;
            }
            at += 1;
            if b == 0 {
                break;
            }
        }
    }
    ensure!(
        crc32(&out) == foot.target,
        "the patched file didn't come out as the patch expects"
    );
    Ok(out)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    fn number(mut n: usize, out: &mut Vec<u8>) {
        loop {
            let x = (n & 0x7f) as u8;
            n >>= 7;
            if n == 0 {
                out.push(0x80 | x);
                return;
            }
            out.push(x);
            n -= 1;
        }
    }

    fn finish(mut p: Vec<u8>, source: &[u8], target: &[u8]) -> Vec<u8> {
        p.extend(crc32(source).to_le_bytes());
        p.extend(crc32(target).to_le_bytes());
        p.extend(crc32(&p).to_le_bytes());
        p
    }

    #[test]
    fn bps_uses_all_four_actions() {
        let source = b"hello world";
        let target = b"helloXworldababab";
        let mut p = b"BPS1".to_vec();
        number(source.len(), &mut p);
        number(target.len(), &mut p);
        number(0, &mut p);
        number((5 - 1) << 2, &mut p); // source read "hello"
        number(1, &mut p); // target read "X"
        p.push(b'X');
        number((5 - 1) << 2 | 2, &mut p); // source copy "world"
        number(6 << 1, &mut p);
        number((2 - 1) << 2 | 1, &mut p); // target read "ab"
        p.extend(b"ab");
        number((4 - 1) << 2 | 3, &mut p); // overlapping target copy "abab"
        number(11 << 1, &mut p);
        let p = finish(p, source, target);
        assert_eq!(apply_bps(&p, source).unwrap(), target);
        assert!(apply_bps(&p, b"hello w0rld").is_err());
        let mut broken = p.clone();
        broken[8] ^= 1;
        assert!(apply_bps(&broken, source).is_err());
    }

    #[test]
    fn ups_xors() {
        let (source, target) = (b"abcdef", b"abXdefg");
        let mut p = b"UPS1".to_vec();
        number(source.len(), &mut p);
        number(target.len(), &mut p);
        number(2, &mut p);
        p.extend([b'c' ^ b'X', 0]);
        number(2, &mut p); // pointer is now 4
        p.extend([b'g', 0]);
        let p = finish(p, source, target);
        assert_eq!(apply_ups(&p, source).unwrap(), target);
    }
}
