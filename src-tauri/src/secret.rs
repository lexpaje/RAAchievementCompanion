//! The RetroAchievements API key, kept in the system's credential storage.

#[cfg(target_os = "android")]
pub use store::keep_in;
pub use store::{clear, get, set};

#[cfg(not(target_os = "android"))]
mod store {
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
        entry()?.set_password(key).context("the key couldn't be saved")
    }

    pub fn clear() -> Result<()> {
        match entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => anyhow::bail!("the key couldn't be removed"),
        }
    }
}

/// Android gives every app a private folder that other apps can't open, and this one is left out
/// of backups.
#[cfg(target_os = "android")]
mod store {
    use anyhow::{Context, Result};
    use std::path::PathBuf;
    use std::sync::OnceLock;

    static FILE: OnceLock<PathBuf> = OnceLock::new();

    pub fn keep_in(folder: PathBuf) {
        let _ = FILE.set(folder.join("web-api-key"));
    }

    pub fn get() -> Option<String> {
        std::fs::read_to_string(FILE.get()?).ok()
    }

    pub fn set(key: &str) -> Result<()> {
        let file = FILE.get().context("the app's private folder isn't available")?;
        std::fs::create_dir_all(file.parent().context("no folder")?)?;
        std::fs::write(file, key).context("the key couldn't be saved")
    }

    pub fn clear() -> Result<()> {
        match FILE.get().map(std::fs::remove_file) {
            Some(Err(e)) if e.kind() != std::io::ErrorKind::NotFound => {
                Err(e).context("the key couldn't be removed")
            }
            _ => Ok(()),
        }
    }
}
