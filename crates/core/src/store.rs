//! Small JSON files in the app's data folder.

use anyhow::{Context, Result};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

pub struct Store {
    root: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub rom_folders: Vec<PathBuf>,
    pub output_folder: PathBuf,
    /// Folder on the card that holds one folder per system.
    pub card_folder: String,
    /// Folder names the user changed, by system id.
    pub system_folders: BTreeMap<String, String>,
    pub handhelds: Vec<Handheld>,
    pub account: Option<crate::net::Account>,
    pub setup_done: bool,
}

/// A card or folder the user gave a name.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Handheld {
    pub name: String,
    pub path: PathBuf,
    /// Tells two cards apart when Windows gives them the same letter.
    #[serde(default)]
    pub volume: Option<Volume>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Volume {
    pub mount: PathBuf,
    pub label: String,
    pub total: u64,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            rom_folders: vec![],
            output_folder: PathBuf::new(),
            card_folder: "Roms".into(),
            system_folders: BTreeMap::new(),
            handhelds: vec![],
            account: None,
            setup_done: false,
        }
    }
}

/// A patched game the app made.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Made {
    pub path: PathBuf,
    pub system: String,
    pub game_id: u32,
    pub title: String,
    pub md5: String,
    pub made_from: String,
}

impl Store {
    pub fn open(root: PathBuf) -> Result<Self> {
        fs::create_dir_all(root.join("cache")).context("couldn't create the app's data folder")?;
        Ok(Store { root })
    }

    pub fn dir(&self, name: &str) -> Result<PathBuf> {
        let d = self.root.join(name);
        fs::create_dir_all(&d)?;
        Ok(d)
    }

    pub fn load<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        serde_json::from_slice(&fs::read(self.root.join(format!("{name}.json"))).ok()?).ok()
    }

    pub fn save<T: Serialize>(&self, name: &str, value: &T) -> Result<()> {
        write_atomic(
            &self.root.join(format!("{name}.json")),
            &serde_json::to_vec(value)?,
        )
    }

    pub fn cached<T: DeserializeOwned>(&self, name: &str, max_age_secs: u64) -> Option<T> {
        let path = self.root.join("cache").join(format!("{name}.json"));
        let modified = fs::metadata(path).ok()?.modified().ok()?;
        let age = SystemTime::now()
            .duration_since(modified)
            .unwrap_or_default();
        (age.as_secs() <= max_age_secs)
            .then(|| self.load(&format!("cache/{name}")))
            .flatten()
    }

    pub fn put<T: Serialize>(&self, name: &str, value: &T) -> Result<()> {
        self.save(&format!("cache/{name}"), value)
    }
}

/// Writes beside the target and renames, so a crash never leaves half a file.
pub fn write_atomic(path: &Path, data: &[u8]) -> Result<()> {
    let parent = path.parent().context("no parent folder")?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
    tmp.write_all(data)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}
