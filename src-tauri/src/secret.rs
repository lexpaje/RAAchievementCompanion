//! The RetroAchievements API key, kept in the system's credential storage.

use anyhow::{Context, Result};
use std::sync::OnceLock;

fn entry() -> Result<&'static keyring::Entry> {
    static ENTRY: OnceLock<Option<keyring::Entry>> = OnceLock::new();
    ENTRY
        .get_or_init(|| keyring::Entry::new("RAAchievementCompanion", "web-api-key").ok())
        .as_ref()
        .context("Windows' credential storage isn't available")
}

pub fn get() -> Option<String> {
    entry().ok()?.get_password().ok()
}

pub fn set(key: &str) -> Result<()> {
    entry()?
        .set_password(key)
        .context("the key couldn't be saved")
}

pub fn clear() -> Result<()> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => anyhow::bail!("the key couldn't be removed"),
    }
}
