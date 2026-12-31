use super::MAX_OUTPUT;
use anyhow::{bail, Context, Result};

pub fn apply(patch: &[u8], source: &[u8]) -> Result<Vec<u8>> {
    let damaged = "the IPS patch is damaged";
    let mut out = source.to_vec();
    let mut pos = 5;
    let mut take = |n: usize| -> Result<&[u8]> {
        let part = patch.get(pos..pos + n).context(damaged)?;
        pos += n;
        Ok(part)
    };
    loop {
        let head = take(3)?;
        if head == b"EOF" {
            break;
        }
        let offset = be(head);
        let len = be(take(2)?);
        let (len, fill) = if len == 0 {
            (be(take(2)?), true)
        } else {
            (len, false)
        };
        let end = offset + len;
        if end > MAX_OUTPUT {
            bail!(damaged);
        }
        if out.len() < end {
            out.resize(end, 0);
        }
        if fill {
            let value = take(1)?[0];
            out[offset..end].fill(value);
        } else {
            out[offset..end].copy_from_slice(take(len)?);
        }
    }
    // Some patches end with the final size, to cut the ROM short.
    if let Ok(size) = take(3) {
        out.truncate(be(size));
    }
    Ok(out)
}

fn be(bytes: &[u8]) -> usize {
    bytes.iter().fold(0, |n, b| n << 8 | *b as usize)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_fills_extends_and_truncates() {
        let mut p = b"PATCH".to_vec();
        p.extend([0, 0, 1, 0, 2, b'x', b'y']);
        p.extend([0, 0, 4, 0, 0, 0, 3, b'z']);
        p.extend(b"EOF");
        assert_eq!(apply(&p, b"abcde").unwrap(), b"axydzzz");
        p.extend([0, 0, 5]);
        assert_eq!(apply(&p, b"abcde").unwrap(), b"axydz");
    }

    #[test]
    fn rejects_cut_off_patch() {
        assert!(apply(b"PATCH\0\0\x01\0\x05ab", b"abc").is_err());
        assert!(apply(b"PATCH", b"abc").is_err());
    }
}
