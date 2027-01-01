//! Newer versions of the app itself, from its own releases on GitHub.
//!
//! A release is found when it isn't a draft or a pre-release, its tag is a version such as "v0.2.0",
//! and it holds the same files as a build: tassei-portable.exe and Tassei_<version>_arm64.apk.

use crate::net::Net;
use crate::store::Store;
use crate::Job;
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

const DAY: u64 = 86_400;
const MAX_SIZE: u64 = 300 << 20;
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// How the name of this device's file ends. Empty where the app can't update itself.
pub const FILE: &str = if cfg!(windows) {
    "tassei-portable.exe"
} else if cfg!(all(target_os = "android", target_arch = "aarch64")) {
    "_arm64.apk"
} else if cfg!(all(target_os = "android", target_arch = "x86_64")) {
    "_x86_64.apk"
} else {
    ""
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Update {
    pub version: String,
    pub size: u64,
    /// Where the release is described.
    pub page: String,
    url: String,
    sha256: String,
}

/// "v0.2.0" and "0.2" give (0, 2, 0). Anything else, such as "v0.2.0-test", isn't offered.
fn parts(version: &str) -> Option<(u32, u32, u32)> {
    let mut all = version.strip_prefix('v').unwrap_or(version).split('.').map(|n| n.parse().ok());
    let found = (all.next()??, all.next()??, all.next().unwrap_or(Some(0))?);
    all.next().is_none().then_some(found)
}

fn newer(version: &str, than: &str) -> bool {
    matches!((parts(version), parts(than)), (Some(a), Some(b)) if a > b)
}

fn read_release(release: &Value, file: &str, downloads: &str) -> Option<Update> {
    let tag = release["tag_name"].as_str()?;
    let (a, b, c) = parts(tag)?;
    let asset = release["assets"].as_array()?.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with(file)))?;
    let url = asset["browser_download_url"].as_str().filter(|u| u.starts_with(downloads))?;
    let sha256 = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    Some(Update {
        version: format!("{a}.{b}.{c}"),
        size: asset["size"].as_u64()?,
        page: release["html_url"].as_str()?.into(),
        url: url.into(),
        sha256: sha256.to_lowercase(),
    })
}

/// The newest version, when it is newer than `current`. Asked for once a day, or now when `fresh`.
pub fn find(net: &Net, store: &Store, current: &str, file: &str, fresh: bool) -> Result<Option<Update>> {
    if file.is_empty() {
        return Ok(None);
    }
    let kept = (!fresh).then(|| store.cached::<Option<Update>>("update", DAY)).flatten();
    let found = match kept {
        Some(found) => found,
        None => {
            let (status, body) = net.get(&net.releases, &[], 10 << 20)?;
            let found = match status {
                200 => {
                    let release = serde_json::from_slice(&body).context("GitHub sent an answer the app doesn't understand")?;
                    read_release(&release, file, &net.downloads)
                }
                // Nothing has been released yet.
                404 => None,
                403 | 429 => bail!("GitHub asked the app to slow down. Try again in an hour"),
                s => bail!("GitHub returned an error ({s})"),
            };
            store.put("update", &found)?;
            found
        }
    };
    Ok(found.filter(|u| newer(&u.version, current)))
}

fn sha256(mut from: impl Read, mut each: impl FnMut(&[u8]) -> Result<()>) -> Result<String> {
    let mut hash = Sha256::new();
    let mut part = vec![0; 1 << 16];
    loop {
        let n = match from.read(&mut part) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => bail!("the download was interrupted"),
        };
        hash.update(&part[..n]);
        each(&part[..n])?;
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Downloads the update to `to` and checks that it is the file that was released.
pub fn download(net: &Net, update: &Update, to: &Path, job: &Job) -> Result<()> {
    // Already here when the user said no to installing it the first time.
    if File::open(to).is_ok_and(|f| sha256(f, |_| Ok(())).is_ok_and(|s| s == update.sha256)) {
        return Ok(());
    }
    ensure!(update.size <= MAX_SIZE, "the new version is larger than the app expects");
    let folder = to.parent().context("no parent folder")?;
    fs::create_dir_all(folder)?;
    let mut file = tempfile::NamedTempFile::new_in(folder)?;
    let (status, body) = net.stream(&update.url, Duration::from_secs(1800))?;
    ensure!(status == 200, "the new version isn't available right now ({status})");
    let mut done = 0u64;
    let found = sha256(body.take(update.size + 1), |part| {
        job.check()?;
        done += part.len() as u64;
        job.progress(done as usize, update.size as usize);
        Ok(file.write_all(part)?)
    })?;
    ensure!(found == update.sha256, "the download is damaged. Try again");
    file.as_file().sync_all()?;
    file.persist(to)?;
    Ok(())
}

/// Where the old version waits until the new one has started.
fn old(app: &Path) -> PathBuf {
    let mut name = app.file_name().unwrap_or_default().to_owned();
    name.push(".old");
    app.with_file_name(name)
}

/// Puts `new` in the place of `app`, starts it with `start`, and goes back to the old one if that fails.
/// Windows lets a running program be renamed, but not overwritten.
pub fn replace(app: &Path, new: &Path, start: impl FnOnce(&Path) -> io::Result<()>) -> Result<()> {
    let old = old(app);
    fs::rename(app, &old).context("the old version couldn't be moved away")?;
    let swapped = fs::rename(new, app).and_then(|()| {
        start(app).inspect_err(|_| {
            let _ = fs::remove_file(app);
        })
    });
    if let Err(e) = swapped {
        fs::rename(&old, app).context("the old version couldn't be put back")?;
        return Err(e).context("the new version couldn't be started");
    }
    Ok(())
}

/// Removes the version from before an update. It can take a moment to close.
pub fn clean_up(app: &Path) {
    let old = old(app);
    for _ in 0..20 {
        if !old.exists() || fs::remove_file(&old).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const DOWNLOADS: &str = "https://github.com/lexpaje/Tassei/releases/download/";

    fn release(tag: &str, url: &str) -> Value {
        let asset = |name: &str| json!({"name": name, "size": 3, "digest": "sha256:AB", "browser_download_url": format!("{url}{tag}/{name}")});
        json!({"tag_name": tag, "html_url": "https://github.com/lexpaje/Tassei/releases/tag/x",
            "assets": [asset("tassei-portable.exe"), asset(&format!("Tassei_{tag}_arm64.apk"))]})
    }

    #[test]
    fn compares_versions_as_numbers() {
        assert!(newer("v0.10.0", "0.9.0") && newer("0.2", "0.1.9") && newer("v1.0.0", "0.9.9"));
        assert!(!newer("v0.1.0", "0.1.0") && !newer("v0.1", "0.1.0") && !newer("0.1.0", "0.2.0"));
        for odd in ["v0.2.0-test", "latest", "", "1", "1.2.3.4"] {
            assert!(!newer(odd, "0.1.0"), "{odd}");
        }
    }

    #[test]
    fn takes_the_file_for_this_device() {
        let all = release("v0.2.0", DOWNLOADS);
        assert_eq!(read_release(&all, "_arm64.apk", DOWNLOADS).unwrap().url, format!("{DOWNLOADS}v0.2.0/Tassei_v0.2.0_arm64.apk"));
        let exe = read_release(&all, "tassei-portable.exe", DOWNLOADS).unwrap();
        assert_eq!((exe.version.as_str(), exe.sha256.as_str()), ("0.2.0", "ab"));
        assert!(read_release(&all, "_x86_64.apk", DOWNLOADS).is_none());
        let elsewhere = release("v0.2.0", "https://github.com/someone/Tassei/releases/download/");
        assert!(read_release(&elsewhere, "_arm64.apk", DOWNLOADS).is_none());
        let mut unchecked = all.clone();
        unchecked["assets"][0]["digest"] = Value::Null;
        assert!(read_release(&unchecked, "tassei-portable.exe", DOWNLOADS).is_none());
    }

    /// An update would be offered forever if these were different.
    #[test]
    fn the_version_is_the_same_everywhere() {
        for file in ["../../src-tauri/tauri.conf.json", "../../package.json"] {
            let text = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join(file)).unwrap();
            let value: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(value["version"], VERSION, "{file}");
        }
    }

    #[test]
    fn a_version_that_does_not_start_is_undone() {
        let dir = tempfile::tempdir().unwrap();
        let [app, new] = ["app.exe", "new"].map(|n| dir.path().join(n));
        let put = || (fs::write(&app, "old").unwrap(), fs::write(&new, "new").unwrap());
        put();
        assert!(replace(&app, &new, |_| Err(io::ErrorKind::NotFound.into())).is_err());
        assert_eq!(fs::read(&app).unwrap(), b"old");
        put();
        replace(&app, &new, |_| Ok(())).unwrap();
        assert_eq!(fs::read(&app).unwrap(), b"new");
        assert_eq!(fs::read(old(&app)).unwrap(), b"old");
        clean_up(&app);
        assert!(!old(&app).exists() && app.exists());
        fs::remove_file(&new).ok();
        assert!(replace(&app, &new, |_| Ok(())).is_err());
        assert_eq!(fs::read(&app).unwrap(), b"new");
    }
}
