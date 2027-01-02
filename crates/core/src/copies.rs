//! Which files the app made itself. Only those are ever deleted, and only while they are unchanged.

use crate::hash::md5_hex;
use crate::library::made_id;
use crate::rom::{self, ext_of};
use crate::store::Made;
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

/// Where the file of a patched copy comes from.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    /// Remembered by version 0.1.0, which didn't write this down.
    #[default]
    Unknown,
    /// The app wrote it; holds the MD5 of the whole file.
    App(String),
    /// It was there already, or nothing proves that the app wrote it.
    User,
}

impl Made {
    pub fn is_ours(&self) -> bool {
        matches!(self.origin, Origin::App(_))
    }
}

/// Adds a copy to the list, in place of an earlier one of the same game.
pub fn remember(list: &mut Vec<Made>, mut made: Made) {
    let id = made_id(&made);
    // Found rather than written: it is still the app's own when the app wrote it before.
    if made.origin == Origin::User {
        if let Some(before) = list.iter().find(|m| made_id(m) == id && m.path == made.path) {
            made.origin = before.origin.clone();
        }
    }
    list.retain(|m| made_id(m) != id);
    list.push(made);
}

/// Finds out who made a file that version 0.1.0 remembered. Its zips can be told apart, because
/// zipping the game again gives the same bytes. A game without a zip looks the same whoever
/// patched it, so it counts as the user's.
pub fn origin_of(path: &Path) -> Origin {
    if !path.is_file() {
        // Perhaps on a card that isn't in.
        return Origin::Unknown;
    }
    if ext_of(&path.to_string_lossy()) != "zip" {
        return Origin::User;
    }
    let Ok(file) = fs::read(path) else { return Origin::Unknown };
    let mut inside = None;
    let read = rom::each_in_archive(path, rom::MAX_ROM, &|_| true, &mut |name, data| {
        ensure!(inside.is_none(), "more than one file");
        inside = Some((name, data));
        Ok(())
    });
    match (read, inside) {
        (Ok(()), Some((name, data))) if rom::zip_one(&name, &data).is_ok_and(|again| again == file) => {
            Origin::App(md5_hex(&file))
        }
        _ => Origin::User,
    }
}

/// Stops unless the file is the one the app wrote. A file that is gone is fine.
pub fn check(made: &Made) -> Result<()> {
    let Origin::App(md5) = &made.origin else {
        anyhow::bail!("Tassei isn't sure that it made this file, so it wasn't deleted");
    };
    if made.path.exists() {
        let now = fs::read(&made.path).context("Couldn't read the copy")?;
        ensure!(md5_hex(&now) == *md5, "This file has changed since Tassei made it, so it wasn't deleted");
    }
    Ok(())
}

/// Deletes a copy the app made.
pub fn remove(made: &Made) -> Result<()> {
    check(made)?;
    if made.path.exists() {
        fs::remove_file(&made.path).context("Couldn't remove the copy")?;
    }
    Ok(())
}
