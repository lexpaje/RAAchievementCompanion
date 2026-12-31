//! Checksums, plus RetroAchievements' own game hash (vendored rcheevos C code).

use std::ffi::{c_char, c_int, CStr};

extern "C" {
    fn rc_hash_generate_from_buffer(
        hash: *mut c_char,
        console_id: u32,
        buffer: *const u8,
        buffer_size: usize,
    ) -> c_int;
}

/// The hash RetroAchievements uses to recognise a game, or None if the data is not valid for the console.
pub fn ra_hash(console_id: u32, data: &[u8]) -> Option<String> {
    if data.is_empty() {
        return None;
    }
    let mut out = [0 as c_char; 33];
    // SAFETY: `out` holds the 33 bytes rcheevos writes, and `data` outlives the call.
    let ok = unsafe {
        rc_hash_generate_from_buffer(out.as_mut_ptr(), console_id, data.as_ptr(), data.len())
    };
    if ok == 0 {
        return None;
    }
    // SAFETY: rcheevos NUL-terminates within the 33 bytes, and the last byte starts as zero.
    let hash = unsafe { CStr::from_ptr(out.as_ptr()) };
    Some(hash.to_string_lossy().to_lowercase())
}

pub fn md5_hex(data: &[u8]) -> String {
    format!("{:x}", md5::compute(data))
}

pub fn crc32(data: &[u8]) -> u32 {
    crc32fast::hash(data)
}
