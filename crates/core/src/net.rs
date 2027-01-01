//! Fetching the public lists, game data and patches. Nothing here ever fetches a ROM.

use crate::offers::Listed;
use crate::popular::Played;
use crate::store::Store;
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const DAY: u64 = 86_400;
/// RetroAchievements publishes no limit, so stay well clear of being a burden.
const RA_GAP: Duration = Duration::from_millis(1000);
/// Far more than any system has, in case the list never ends.
const MAX_PAGES: u32 = 60;
const PATCH_FILES: &str = "patch-files";
const MAX_PATCH: u64 = 150 << 20;

pub struct Net {
    agent: ureq::Agent,
    pub ra_base: String,
    /// Their newer API, the only one that can sort games by players.
    pub ra_v2_base: String,
    pub dat_base: String,
    pub patch_base: String,
    pub patch_list: String,
    pub media_base: String,
    /// The app's own newest release, and where its files have to be.
    pub releases: String,
    pub downloads: String,
    pub ra_gap: Duration,
    last_ra: Mutex<Option<Instant>>,
    /// At most this many pictures download at once.
    picture_gates: [Mutex<()>; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RaGame {
    pub id: u32,
    pub title: String,
    pub achievements: u32,
    #[serde(default)]
    pub points: u32,
    /// Such as "/Images/067895.png".
    #[serde(default)]
    pub icon: String,
    pub hashes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RaHash {
    pub md5: String,
    pub name: String,
    pub patch_url: Option<String>,
}

/// An achievement set that belongs to a game.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GameSet {
    pub title: String,
    /// RetroAchievements' own word for it, such as "core", "bonus" or "specialty".
    pub kind: String,
}

/// How many people have played some of a system's games so far.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Counts {
    pub players: HashMap<u32, u32>,
    /// The page to go on with after an interruption, or None when all are in.
    pub next: Option<u32>,
    /// How many games this round has found. The counts of the round before stay until then.
    found: usize,
}

/// The player's own account.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Account {
    pub name: String,
    /// Stays the same when the player changes their name.
    pub ulid: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Achievements {
    pub points: u32,
    /// Points earned with save states or cheats allowed.
    pub softcore_points: u32,
    pub games: Vec<Progress>,
    /// Newest first.
    pub recent: Vec<Unlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Progress {
    pub game_id: u32,
    pub title: String,
    pub system_name: String,
    pub icon: String,
    pub earned: u32,
    pub total: u32,
    /// Such as "beaten-hardcore" or "mastered".
    pub award: Option<String>,
    pub last: Option<String>,
}

/// What a player can do in a game. How the server detects it is never read or kept.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Achievement {
    pub id: u32,
    pub title: String,
    pub description: String,
    pub points: u32,
    pub badge: String,
    pub order: u32,
    /// When it was earned, in UTC.
    pub date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Unlock {
    pub id: u32,
    pub title: String,
    pub description: String,
    pub points: u32,
    pub hardcore: bool,
    pub badge: String,
    pub game_id: u32,
    pub game_title: String,
    pub system_name: String,
    /// UTC, as "2026-12-31 13:00:00".
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DatRom {
    pub game: String,
    pub file: String,
    pub crc: u32,
}

#[cfg(not(target_os = "android"))]
fn tls() -> ureq::tls::TlsConfig {
    ureq::tls::TlsConfig::builder()
        .provider(ureq::tls::TlsProvider::NativeTls)
        .root_certs(ureq::tls::RootCerts::PlatformVerifier)
        .build()
}

/// Android's own certificate check needs Java code, so use the bundled Mozilla list.
#[cfg(target_os = "android")]
fn tls() -> ureq::tls::TlsConfig {
    ureq::tls::TlsConfig::builder()
        .provider(ureq::tls::TlsProvider::Rustls)
        .root_certs(ureq::tls::RootCerts::WebPki)
        .build()
}

impl Default for Net {
    fn default() -> Self {
        Self::new()
    }
}

impl Net {
    pub fn new() -> Self {
        let config = ureq::Agent::config_builder()
            .user_agent(concat!("Tassei/", env!("CARGO_PKG_VERSION")))
            .timeout_connect(Some(Duration::from_secs(20)))
            .timeout_global(Some(Duration::from_secs(300)))
            .http_status_as_error(false)
            .tls_config(tls())
            .build();
        Net {
            agent: config.into(),
            ra_base: "https://retroachievements.org/API".into(),
            ra_v2_base: "https://api.retroachievements.org/v2".into(),
            dat_base: "https://raw.githubusercontent.com/libretro/libretro-database/master/metadat"
                .into(),
            patch_base: "https://raw.githubusercontent.com/RetroAchievements/RAPatches".into(),
            patch_list: "https://api.github.com/repos/RetroAchievements/RAPatches/git/trees/main?recursive=1".into(),
            media_base: "https://media.retroachievements.org".into(),
            // Only the builds that test updating set this, see .github/workflows/build.yml.
            releases: match option_env!("TASSEI_TEST_UPDATES") {
                Some(base) => format!("{base}/latest.json"),
                None => "https://api.github.com/repos/lexpaje/Tassei/releases/latest".into(),
            },
            downloads: match option_env!("TASSEI_TEST_UPDATES") {
                Some(base) => format!("{base}/"),
                None => "https://github.com/lexpaje/Tassei/releases/download/".into(),
            },
            ra_gap: RA_GAP,
            picture_gates: Default::default(),
            last_ra: Mutex::new(None),
        }
    }

    pub(crate) fn get(&self, url: &str, query: &[(&str, &str)], limit: u64) -> Result<(u16, Vec<u8>)> {
        let mut req = self.agent.get(url);
        for (k, v) in query {
            req = req.query(k, v);
        }
        Self::read(req, limit)
    }

    fn read(req: ureq::RequestBuilder<ureq::typestate::WithoutBody>, limit: u64) -> Result<(u16, Vec<u8>)> {
        let mut res = Self::call(req)?;
        let status = res.status().as_u16();
        let body = res
            .body_mut()
            .with_config()
            .limit(limit)
            .read_to_vec()
            .map_err(|_| anyhow::anyhow!("the download was interrupted or too large"))?;
        Ok((status, body))
    }

    fn call(req: ureq::RequestBuilder<ureq::typestate::WithoutBody>) -> Result<ureq::http::Response<ureq::Body>> {
        // The error is not passed on, because it can contain the address and so the API key.
        req.call().map_err(|e| match e {
            ureq::Error::Timeout(_) => anyhow::anyhow!("the server took too long to answer"),
            _ => anyhow::anyhow!("couldn't connect; check your internet connection"),
        })
    }

    /// For large files: the answer is read bit by bit, and may take as long as `limit`.
    pub(crate) fn stream(&self, url: &str, limit: Duration) -> Result<(u16, impl std::io::Read)> {
        let res = Self::call(self.agent.get(url).config().timeout_global(Some(limit)).build())?;
        Ok((res.status().as_u16(), res.into_body().into_reader()))
    }

    /// Keeps a pause between any two requests to RetroAchievements.
    fn wait_for_ra(&self) {
        let mut last = self.last_ra.lock().unwrap();
        if let Some(wait) = last.and_then(|t| self.ra_gap.checked_sub(t.elapsed())) {
            std::thread::sleep(wait);
        }
        *last = Some(Instant::now());
    }

    fn ra(&self, endpoint: &str, key: &str, args: &[(&str, &str)]) -> Result<Value> {
        self.wait_for_ra();
        let mut query = vec![("y", key)];
        query.extend_from_slice(args);
        let answer = self.get(&format!("{}/{endpoint}", self.ra_base), &query, 200 << 20);
        Self::ra_answer(answer)
    }

    /// The newer API takes the key in a header, so it must never follow a redirect elsewhere.
    fn ra_v2(&self, path: &str, key: &str, args: &[(&str, &str)]) -> Result<Value> {
        self.wait_for_ra();
        let mut req = self
            .agent
            .get(format!("{}/{path}", self.ra_v2_base))
            .config()
            .max_redirects(0)
            .build()
            .header("X-API-Key", key)
            .header("Accept", "application/vnd.api+json");
        for (k, v) in args {
            req = req.query(k, v);
        }
        Self::ra_answer(Self::read(req, 20 << 20))
    }

    fn ra_answer(answer: Result<(u16, Vec<u8>)>) -> Result<Value> {
        let (status, body) = answer.context("RetroAchievements didn't respond")?;
        match status {
            200 => serde_json::from_slice(&body)
                .context("RetroAchievements sent an answer the app doesn't understand"),
            401 | 403 | 419 => bail!("RetroAchievements didn't accept your API key"),
            429 => bail!("RetroAchievements asked the app to slow down. Try again in a few minutes"),
            s => bail!("RetroAchievements returned an error ({s})"),
        }
    }

    /// Checks the key and the name together, and finds the account's lasting id.
    pub fn account(&self, key: &str, name: &str) -> Result<Account> {
        let v = self.ra("API_GetUserProfile.php", key, &[("u", name)])?;
        match (v["User"].as_str(), v["ULID"].as_str()) {
            (Some(name), Some(ulid)) => Ok(Account {
                name: name.into(),
                ulid: ulid.into(),
            }),
            _ => bail!("RetroAchievements has no player called {name}"),
        }
    }

    /// The player's points, progress and unlocks of the last 30 days, at most 15 minutes old.
    pub fn achievements(
        &self,
        store: &Store,
        key: &str,
        account: &Account,
        fresh: bool,
    ) -> Result<Achievements> {
        let file = format!("player-{}", crate::names::safe_file_name(&account.ulid));
        // Even when asked to refresh, never more than once in five minutes.
        if let Some(hit) = store.cached(&file, if fresh { 300 } else { 900 }) {
            return Ok(hit);
        }
        let user = ("u", account.ulid.as_str());
        let profile = self.ra("API_GetUserProfile.php", key, &[user])?;
        let mut games = Vec::new();
        loop {
            let offset = games.len().to_string();
            let page = self.ra(
                "API_GetUserCompletionProgress.php",
                key,
                &[user, ("c", "500"), ("o", &offset)],
            )?;
            let rows = page["Results"].as_array().map_or(&[][..], Vec::as_slice);
            games.extend(rows.iter().map(parse_progress));
            let total = number(&page["Total"]).unwrap_or(0) as usize;
            if rows.is_empty() || games.len() >= total {
                break;
            }
        }
        let recent = self.ra("API_GetUserRecentAchievements.php", key, &[user, ("m", "43200")])?;
        let mut recent: Vec<Unlock> = recent
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(parse_unlock)
            .collect();
        recent.sort_by(|a, b| b.date.cmp(&a.date));
        let all = Achievements {
            points: number(&profile["TotalPoints"]).unwrap_or(0),
            softcore_points: number(&profile["TotalSoftcorePoints"]).unwrap_or(0),
            games: games.into_iter().flatten().collect(),
            recent,
        };
        store.put(&file, &all)?;
        Ok(all)
    }

    /// Asked again only when the player has earned something new, or after 30 days.
    pub fn game_achievements(
        &self,
        store: &Store,
        key: &str,
        account: &Account,
        game: u32,
        earned: u32,
    ) -> Result<Vec<Achievement>> {
        let file = format!("game-{}-{game}", crate::names::safe_file_name(&account.ulid));
        if let Some(hit) = store.cached::<Vec<Achievement>>(&file, 30 * DAY) {
            let known = hit.iter().filter(|a| a.date.is_some()).count();
            if known >= earned as usize || store.cached::<Vec<Achievement>>(&file, 900).is_some() {
                return Ok(hit);
            }
        }
        let id = game.to_string();
        let args = [("g", id.as_str()), ("u", account.ulid.as_str())];
        let value = self.ra("API_GetGameInfoAndUserProgress.php", key, &args)?;
        // An object by id, or an empty list when there are none.
        let mut all: Vec<Achievement> = match &value["Achievements"] {
            Value::Object(map) => map.values().filter_map(parse_achievement).collect(),
            _ => vec![],
        };
        all.sort_by_key(|a| (a.order, a.id));
        store.put(&file, &all)?;
        Ok(all)
    }

    /// Every game RetroAchievements lists for a system, with the hashes it accepts.
    /// Their documentation asks apps to keep this answer for a long time.
    pub fn ra_games(&self, store: &Store, console: u32, key: &str, fresh: bool) -> Result<Vec<RaGame>> {
        let file = format!("ra-games-{console}");
        // So refreshing asks again at most once a day.
        if let Some(games) = store.cached(&file, if fresh { DAY } else { 30 * DAY }) {
            return Ok(games);
        }
        let id = console.to_string();
        let value = self.ra("API_GetGameList.php", key, &[("i", &id), ("h", "1")])?;
        let games: Vec<RaGame> = value
            .as_array()
            .context("RetroAchievements sent an answer the app doesn't understand")?
            .iter()
            .filter_map(parse_game)
            .collect();
        store.put(&file, &games)?;
        Ok(games)
    }

    pub fn ra_games_cached(&self, store: &Store, console: u32) -> Option<Vec<RaGame>> {
        store.cached(&format!("ra-games-{console}"), u64::MAX)
    }

    /// A system's 100 games with the most players, asked for once a week.
    pub fn most_played(&self, store: &Store, console: u32, key: &str) -> Result<Vec<Played>> {
        let file = format!("most-played-{console}");
        if let Some(games) = store.cached(&file, 7 * DAY) {
            return Ok(games);
        }
        let games = self.by_players(console, 1, key)?;
        store.put(&file, &games)?;
        Ok(games)
    }

    /// 100 of a system's games, those with the most players first.
    fn by_players(&self, console: u32, page: u32, key: &str) -> Result<Vec<Played>> {
        let (id, number) = (console.to_string(), page.to_string());
        let mut args = vec![("filter[systemId]", id.as_str()), ("sort", "-playersTotal"), ("page[size]", "100")];
        if page > 1 {
            args.push(("page[number]", &number));
        }
        let value = self.ra_v2("games", key, &args)?;
        let games = value["data"].as_array().context("RetroAchievements sent an answer the app doesn't understand")?;
        Ok(games.iter().filter_map(parse_played).collect())
    }

    /// How many people have played each of these games of a system, as far as that is known.
    /// This reads the system's list page by page, once in 30 days, and only until every wanted
    /// game was in it. Without a key it only looks at what is already here.
    pub fn players(&self, store: &Store, console: u32, key: Option<&str>, wanted: &HashSet<u32>) -> Counts {
        let file = format!("players-{console}");
        let mut now = store.cached::<Counts>(&file, 30 * DAY).unwrap_or_else(|| Counts {
            next: Some(1),
            found: 0,
            ..store.cached(&file, u64::MAX).unwrap_or_default()
        });
        if wanted.is_empty() {
            now.next = None;
        }
        let mut first = None;
        while let (Some(page), Some(key)) = (now.next, key) {
            let games = if page == 1 { self.most_played(store, console, key) } else { self.by_players(console, page, key) };
            // What is in so far is worth showing. The rest follows the next time.
            let Ok(games) = games else { break };
            // The same page again means that there are no others.
            let repeated = first.is_some() && first == games.first().map(|g| g.id);
            first = games.first().map(|g| g.id);
            if !repeated {
                for g in games.iter().filter(|g| wanted.contains(&g.id)) {
                    now.players.extend(g.players.map(|n| (g.id, n)));
                    now.found += 1;
                }
            }
            // After the first game without players, all others have none.
            let more = !repeated && games.len() == 100 && games.last().is_some_and(|g| g.players > Some(0));
            now.next = (more && page < MAX_PAGES && now.found < wanted.len()).then_some(page + 1);
            let _ = store.put(&file, &now);
        }
        now
    }

    /// The achievement sets of these games of a system, by game. Asked for once a week, 100 games at a time.
    pub fn game_sets(&self, store: &Store, console: u32, games: &BTreeSet<u32>, key: &str, fresh: bool) -> Result<HashMap<u32, Vec<GameSet>>> {
        let file = format!("game-sets-{console}");
        if let Some(sets) = store.cached(&file, if fresh { DAY } else { 7 * DAY }) {
            return Ok(sets);
        }
        let mut sets = HashMap::new();
        let ids: Vec<String> = games.iter().map(u32::to_string).collect();
        for some in ids.chunks(100) {
            let args = [("filter[id]", &*some.join(",")), ("include", "achievementSets"), ("page[size]", "100")];
            sets.extend(parse_game_sets(&self.ra_v2("games", key, &args)?)?);
        }
        store.put(&file, &sets)?;
        Ok(sets)
    }

    pub fn game_sets_cached(&self, store: &Store, console: u32) -> Option<HashMap<u32, Vec<GameSet>>> {
        store.cached(&format!("game-sets-{console}"), u64::MAX)
    }

    pub fn most_played_cached(&self, store: &Store, console: u32) -> Option<Vec<Played>> {
        store.cached(&format!("most-played-{console}"), u64::MAX)
    }

    pub fn ra_hashes(&self, store: &Store, game: u32, key: &str) -> Result<Vec<RaHash>> {
        if let Some(hit) = self.ra_hashes_cached(store, game) {
            return Ok(hit);
        }
        let id = game.to_string();
        let value = self.ra("API_GetGameHashes.php", key, &[("i", &id)])?;
        let list: Vec<RaHash> = value["Results"]
            .as_array()
            .context("RetroAchievements sent an answer the app doesn't understand")?
            .iter()
            .filter_map(parse_hash)
            .collect();
        store.put(&format!("ra-hashes-{game}"), &list)?;
        Ok(list)
    }

    pub fn ra_hashes_cached(&self, store: &Store, game: u32) -> Option<Vec<RaHash>> {
        store.cached(&format!("ra-hashes-{game}"), 30 * DAY)
    }

    /// The libretro database's list of known dumps.
    pub fn dat(&self, store: &Store, path: &str, fresh: bool) -> Result<Vec<DatRom>> {
        let file = format!("dat-{}", path.replace(['/', ' '], "_"));
        if let Some(d) = store.cached(&file, if fresh { DAY } else { 30 * DAY }) {
            return Ok(d);
        }
        let url = format!("{}/{}.dat", self.dat_base, encode_path(path));
        let (status, body) = self
            .get(&url, &[], 60 << 20)
            .context("couldn't download the list of known games")?;
        ensure!(status == 200, "the list of known games isn't available ({status})");
        let roms = parse_dat(&String::from_utf8_lossy(&body));
        ensure!(!roms.is_empty(), "the list of known games couldn't be read");
        store.put(&file, &roms)?;
        Ok(roms)
    }

    pub fn dat_cached(&self, store: &Store, path: &str) -> Option<Vec<DatRom>> {
        store.cached(&format!("dat-{}", path.replace(['/', ' '], "_")), u64::MAX)
    }

    /// A game icon or achievement badge. Downloaded once, then read from this computer.
    pub fn picture(&self, store: &Store, path: &str) -> Result<Vec<u8>> {
        let (folder, name) = path
            .trim_start_matches('/')
            .split_once('/')
            .context("not a picture")?;
        let number = name.strip_suffix(".png").unwrap_or_default();
        ensure!(
            matches!(folder, "Images" | "Badge")
                && !number.is_empty()
                && number.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'),
            "not a picture"
        );
        let file = store.dir("pictures")?.join(format!("{folder}-{name}"));
        if let Ok(data) = std::fs::read(&file) {
            return Ok(data);
        }
        let slot = number.bytes().map(usize::from).sum::<usize>() % self.picture_gates.len();
        let _turn = self.picture_gates[slot].lock().unwrap_or_else(|e| e.into_inner());
        if let Ok(data) = std::fs::read(&file) {
            return Ok(data);
        }
        let (status, data) = self.get(&format!("{}/{folder}/{name}", self.media_base), &[], 5 << 20)?;
        ensure!(status == 200 && data.starts_with(b"\x89PNG"), "the picture isn't available");
        crate::store::write_atomic(&file, &data)?;
        Ok(data)
    }

    /// The names of all files in RetroAchievements' patch collection, asked for once a week.
    pub fn patch_files(&self, store: &Store, fresh: bool) -> Result<Vec<Listed>> {
        if let Some(files) = store.cached(PATCH_FILES, if fresh { DAY } else { 7 * DAY }) {
            return Ok(files);
        }
        let (status, body) = self.get(&self.patch_list, &[], 50 << 20)?;
        ensure!(status == 200, "the list of patches isn't available right now ({status})");
        let value: Value = serde_json::from_slice(&body).context("the list of patches couldn't be read")?;
        ensure!(value["truncated"] != true, "the list of patches isn't complete");
        let files: Vec<Listed> = value["tree"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|f| f["path"].as_str())
            .filter(|p| crate::rom::is_archive(&crate::rom::ext_of(p)))
            .map(|p| Listed(p.into()))
            .collect();
        ensure!(!files.is_empty(), "the list of patches couldn't be read");
        store.put(PATCH_FILES, &files)?;
        Ok(files)
    }

    pub fn patch_files_cached(&self, store: &Store) -> Option<Vec<Listed>> {
        store.cached(PATCH_FILES, u64::MAX)
    }

    /// Downloads a patch archive. Only RetroAchievements' own collection is accepted.
    pub fn patch(&self, store: &Store, url: &str) -> Result<std::path::PathBuf> {
        let path = patch_path(url)
            .context("this patch isn't in RetroAchievements' collection, so the app won't download it")?;
        let ext = crate::rom::ext_of(&path);
        ensure!(crate::rom::is_archive(&ext), "this patch isn't a zip or 7z file");
        let file = store
            .dir("patches")?
            .join(format!("{}.{ext}", crate::hash::md5_hex(path.as_bytes())));
        if file.exists() {
            return Ok(file);
        }
        let (status, body) = self
            .get(&format!("{}/{}", self.patch_base, encode_path(&path)), &[], MAX_PATCH)
            .context("couldn't download the patch")?;
        ensure!(status == 200, "the patch isn't available right now ({status})");
        crate::store::write_atomic(&file, &body)?;
        Ok(file)
    }
}

/// "https://github.com/RetroAchievements/RAPatches/raw/main/NES/x.zip" gives "main/NES/x.zip".
pub fn patch_path(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://")?;
    let (host, path) = rest.split_once('/')?;
    let path = percent_decode(path.split(['?', '#']).next()?);
    let mut parts: Vec<&str> = path.split('/').collect();
    let raw = host.eq_ignore_ascii_case("raw.githubusercontent.com");
    if !raw && !host.eq_ignore_ascii_case("github.com") {
        return None;
    }
    if parts.len() < 4
        || !parts[0].eq_ignore_ascii_case("RetroAchievements")
        || !parts[1].eq_ignore_ascii_case("RAPatches")
        || parts.iter().any(|p| matches!(*p, "" | "." | ".."))
    {
        return None;
    }
    parts.drain(..2);
    if !raw {
        if !matches!(parts[0], "raw" | "blob") {
            return None;
        }
        parts.remove(0);
    }
    if parts.starts_with(&["refs", "heads"]) {
        parts.drain(..2);
    }
    (parts.len() >= 2).then(|| parts.join("/"))
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = (b[i] == b'%')
            .then(|| b.get(i + 1..i + 3))
            .flatten()
            .and_then(|h| std::str::from_utf8(h).ok())
            .and_then(|h| u8::from_str_radix(h, 16).ok());
        if let Some(v) = hex {
            out.push(v);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn encode_path(path: &str) -> String {
    let mut out = String::new();
    for b in path.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// The API gives some numbers as text.
fn number(v: &Value) -> Option<u32> {
    v.as_u64()
        .map(|n| n as u32)
        .or_else(|| v.as_str()?.trim().parse().ok())
}

fn parse_game(v: &Value) -> Option<RaGame> {
    Some(RaGame {
        id: number(&v["ID"])?,
        title: v["Title"].as_str()?.to_string(),
        achievements: number(&v["NumAchievements"]).unwrap_or(0),
        points: number(&v["Points"]).unwrap_or(0),
        icon: text(&v["ImageIcon"]),
        hashes: v["Hashes"]
            .as_array()
            .map(|h| {
                h.iter()
                    .filter_map(|x| x.as_str())
                    .map(str::to_lowercase)
                    .collect()
            })
            .unwrap_or_default(),
    })
}

fn parse_played(v: &Value) -> Option<Played> {
    let a = &v["attributes"];
    Some(Played {
        id: number(&v["id"])?,
        title: a["title"].as_str()?.to_string(),
        // The whole address; the app keeps only the "/Images/067895.png" at its end.
        icon: a["badgeUrl"].as_str().and_then(|u| Some(u[u.find("/Images/")?..].to_string())).unwrap_or_default(),
        players: Some(number(&a["playersTotal"])?),
        achievements: number(&a["achievementsPublished"]).unwrap_or(0),
        points: number(&a["pointsTotal"]).unwrap_or(0),
    })
}

/// Each game names its sets by id; the sets themselves are in a list beside the games.
fn parse_game_sets(v: &Value) -> Result<HashMap<u32, Vec<GameSet>>> {
    let games = v["data"].as_array().context("RetroAchievements sent an answer the app doesn't understand")?;
    let sets: HashMap<&str, &Value> = v["included"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| s["type"] == "achievement-sets")
        .filter_map(|s| Some((s["id"].as_str()?, &s["attributes"])))
        .collect();
    let set = |id: &Value, game: u32| {
        let set = sets.get(id.as_str()?)?;
        let types = set["types"].as_array()?;
        // A set that two games share is listed once, with the type it has for one of them.
        let own = types.iter().find(|t| number(&t["gameId"]) == Some(game)).or(types.first())?;
        Some(GameSet {
            title: text(&set["title"]),
            kind: own["type"].as_str()?.to_string(),
        })
    };
    Ok(games
        .iter()
        .filter_map(|g| {
            let id = number(&g["id"])?;
            let all = g["relationships"]["achievementSets"]["data"].as_array()?;
            Some((id, all.iter().filter_map(|s| set(&s["id"], id)).collect()))
        })
        .collect())
}

fn text(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_string()
}

fn parse_progress(v: &Value) -> Option<Progress> {
    Some(Progress {
        game_id: number(&v["GameID"])?,
        title: text(&v["Title"]),
        system_name: text(&v["ConsoleName"]),
        icon: text(&v["ImageIcon"]),
        earned: number(&v["NumAwarded"]).unwrap_or(0),
        total: number(&v["MaxPossible"]).unwrap_or(0),
        award: v["HighestAwardKind"].as_str().map(Into::into),
        last: v["MostRecentAwardedDate"].as_str().map(Into::into),
    })
}

fn parse_achievement(v: &Value) -> Option<Achievement> {
    Some(Achievement {
        id: number(&v["ID"])?,
        title: text(&v["Title"]),
        description: text(&v["Description"]),
        points: number(&v["Points"]).unwrap_or(0),
        badge: text(&v["BadgeName"]),
        order: number(&v["DisplayOrder"]).unwrap_or(0),
        date: v["DateEarned"].as_str().or_else(|| v["DateEarnedHardcore"].as_str()).map(Into::into),
    })
}

fn parse_unlock(v: &Value) -> Option<Unlock> {
    Some(Unlock {
        id: number(&v["AchievementID"])?,
        title: text(&v["Title"]),
        description: text(&v["Description"]),
        points: number(&v["Points"]).unwrap_or(0),
        hardcore: number(&v["HardcoreMode"]).unwrap_or(0) == 1,
        badge: text(&v["BadgeName"]),
        game_id: number(&v["GameID"])?,
        game_title: text(&v["GameTitle"]),
        system_name: text(&v["ConsoleName"]),
        date: text(&v["Date"]),
    })
}

fn parse_hash(v: &Value) -> Option<RaHash> {
    Some(RaHash {
        md5: v["MD5"].as_str()?.to_lowercase(),
        name: v["Name"].as_str().unwrap_or_default().to_string(),
        patch_url: v["PatchUrl"]
            .as_str()
            .filter(|u| !u.is_empty())
            .map(str::to_string),
    })
}

/// Reads the clrmamepro text format. One line holds one ROM.
pub fn parse_dat(text: &str) -> Vec<DatRom> {
    let quoted = |line: &str| -> Option<String> {
        let start = line.find("name \"")? + 6;
        let rest = &line[start..];
        Some(rest[..rest.find('"')?].to_string())
    };
    let mut roms = Vec::new();
    let mut game = String::new();
    for line in text.lines().map(str::trim) {
        if line.starts_with("rom (") {
            let Some(file) = quoted(line) else { continue };
            // Look after the quoted name, which may itself contain "crc".
            let after = &line[line.find(&file).unwrap_or(0) + file.len()..];
            let crc = after
                .split_once(" crc ")
                .and_then(|(_, r)| r.split_whitespace().next())
                .and_then(|c| u32::from_str_radix(c, 16).ok());
            if let Some(crc) = crc {
                roms.push(DatRom {
                    game: if game.is_empty() { file.clone() } else { game.clone() },
                    file,
                    crc,
                });
            }
        } else if line.starts_with("name \"") {
            game = quoted(line).unwrap_or_default();
        } else if line.starts_with("game (") {
            game.clear();
        }
    }
    roms
}

pub fn by_crc(roms: &[DatRom]) -> HashMap<u32, &DatRom> {
    let mut map = HashMap::new();
    for r in roms {
        map.entry(r.crc).or_insert(r);
    }
    map
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_official_collection_is_accepted() {
        let ok = "https://github.com/RetroAchievements/RAPatches/raw/main/MD/Translation/Russian/1-Sonic1-Russian.zip";
        assert_eq!(patch_path(ok).unwrap(), "main/MD/Translation/Russian/1-Sonic1-Russian.zip");
        let spaced = "https://github.com/RetroAchievements/RAPatches/raw/refs/heads/main/Sega%20CD/a.7z";
        assert_eq!(patch_path(spaced).unwrap(), "main/Sega CD/a.7z");
        for bad in [
            "https://evil.example/RetroAchievements/RAPatches/raw/main/a.zip",
            "http://github.com/RetroAchievements/RAPatches/raw/main/a.zip",
            "https://github.com/RetroAchievements/RAPatches/raw/main/../../../x/y/a.zip",
            "https://github.com/RetroAchievements/RAPatches/raw/main/%2e%2e/%2e%2e/a.zip",
            "https://github.com/someone/RAPatches/raw/main/a.zip",
            "https://github.com/RetroAchievements/RAPatches/issues/1/a.zip",
        ] {
            assert_eq!(patch_path(bad), None, "{bad}");
        }
    }

    #[test]
    fn reads_dat_entries() {
        let text = "clrmamepro (\n\tname \"List\"\n)\n\ngame (\n\tname \"Foo (USA)\"\n\tserial \"X\"\n\trom ( name \"Foo (USA).z64\" size 4 crc 002C3B2A md5 AA sha1 BB serial \"X\" )\n)\n";
        assert_eq!(
            parse_dat(text),
            [DatRom { game: "Foo (USA)".into(), file: "Foo (USA).z64".into(), crc: 0x002C3B2A }]
        );
    }

    #[test]
    fn reads_api_answers() {
        let g = serde_json::json!({"Title":"A","ID":"12","NumAchievements":3,"Points":30,"ImageIcon":"/Images/1.png","Hashes":["ABCD"]});
        assert_eq!(
            parse_game(&g).unwrap(),
            RaGame { id: 12, title: "A".into(), achievements: 3, points: 30, icon: "/Images/1.png".into(), hashes: vec!["abcd".into()] }
        );
        let h = serde_json::json!({"MD5":"AB","Name":"x.nes","Labels":[],"PatchUrl":null});
        assert_eq!(parse_hash(&h).unwrap().patch_url, None);
    }
}
