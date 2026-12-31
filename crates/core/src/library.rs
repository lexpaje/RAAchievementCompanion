//! Turning scanned files into named games with an achievement status.

use crate::names::{is_tagged, key, plain, ra_keys, subset};
use crate::net::{DatRom, Net, RaGame, RaHash};
use crate::scan::Rom;
use crate::store::{Made, Store};
use crate::systems::{self, System};
use crate::Job;
use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// This exact file is accepted by RetroAchievements.
    Achievements,
    /// The game has achievements, but not for this file.
    OtherVersion,
    /// The game has achievements; the file was too large to check.
    Unverified,
    NoAchievements,
    NotRecognised,
    /// The RetroAchievements list isn't available yet.
    NotChecked,
}

#[derive(Debug, Clone, Serialize)]
pub struct Game {
    pub id: String,
    pub title: String,
    /// Region and version tags, such as "(USA) (Rev 1)".
    pub tags: String,
    pub system: String,
    pub system_name: String,
    pub file: String,
    pub path: String,
    pub size: u64,
    pub status: Status,
    /// Identified by file name, not by contents.
    pub by_name: bool,
    pub game_id: Option<u32>,
    pub achievements: u32,
    pub icon: Option<String>,
    /// Patched versions on offer; None until the app has asked.
    pub patches: Option<usize>,
    pub patchable: bool,
    /// Made by this app; holds the name of the original.
    pub made_from: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PatchKind {
    Translation,
    Hack,
    Bonus,
    Fix,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatchOption {
    pub system: String,
    pub game_id: u32,
    pub game_title: String,
    pub md5: String,
    pub name: String,
    pub url: String,
    /// The patch's own file name, which often names its author.
    #[serde(default)]
    pub file: String,
    pub kind: PatchKind,
    pub language: Option<String>,
    #[serde(default)]
    pub made: bool,
}

#[derive(Default)]
pub struct Lists {
    dats: HashMap<&'static str, Dat>,
    ra: HashMap<&'static str, RaIndex>,
}

#[derive(Default)]
pub struct Dat {
    roms: Vec<DatRom>,
    crc: HashMap<u32, usize>,
    names: HashMap<String, usize>,
}

pub struct RaIndex {
    pub games: Vec<RaGame>,
    hashes: HashMap<String, usize>,
    /// Main entries only, not hacks or bonus sets.
    titles: HashMap<String, usize>,
    /// Bonus sets by the title of the game they belong to.
    subsets: HashMap<String, Vec<usize>>,
}

impl Dat {
    fn new(roms: Vec<DatRom>) -> Self {
        let (mut crc, mut names) = (HashMap::new(), HashMap::new());
        for (i, r) in roms.iter().enumerate() {
            crc.entry(r.crc).or_insert(i);
            names.entry(key(&r.game)).or_insert(i);
        }
        Dat { roms, crc, names }
    }

    pub fn by_crc(&self, crc: u32) -> Option<&DatRom> {
        self.crc.get(&crc).map(|&i| &self.roms[i])
    }
}

impl RaIndex {
    fn new(games: Vec<RaGame>) -> Self {
        let mut index = RaIndex {
            hashes: HashMap::new(),
            titles: HashMap::new(),
            subsets: HashMap::new(),
            games: vec![],
        };
        for (i, g) in games.iter().enumerate() {
            let sub = subset(&g.title);
            for h in &g.hashes {
                // A file can belong to a game and its bonus set; prefer the game.
                if sub.is_none() {
                    index.hashes.insert(h.clone(), i);
                } else {
                    index.hashes.entry(h.clone()).or_insert(i);
                }
            }
            if let Some((base, _)) = sub {
                for k in ra_keys(base) {
                    index.subsets.entry(k).or_default().push(i);
                }
            } else if !is_tagged(&g.title) {
                for k in ra_keys(&g.title) {
                    index.titles.entry(k).or_insert(i);
                }
            }
        }
        index.games = games;
        index
    }

    fn game(&self, id: u32) -> Option<&RaGame> {
        self.games.iter().find(|g| g.id == id)
    }

    /// The game itself and its bonus sets.
    fn family(&self, id: u32) -> Vec<&RaGame> {
        let Some(game) = self.game(id) else {
            return vec![];
        };
        let mut seen = HashSet::from([id]);
        let mut out = vec![game];
        for k in ra_keys(&game.title) {
            for &i in self.subsets.get(&k).into_iter().flatten() {
                if seen.insert(self.games[i].id) {
                    out.push(&self.games[i]);
                }
            }
        }
        out
    }
}

impl Lists {
    pub fn dat(&self, system: &str) -> Option<&Dat> {
        self.dats.get(system)
    }

    /// Fetches the lists the given systems need. Returns problems worth telling the user about.
    pub fn load(
        net: &Net,
        store: &Store,
        roms: &[Rom],
        key: Option<&str>,
        fresh: bool,
        job: &Job,
    ) -> Result<(Lists, Vec<String>)> {
        let used = used_systems(roms);
        let (mut lists, mut problems) = (Lists::default(), BTreeSet::new());
        let mut ra_down = false;
        for (n, system) in used.iter().enumerate() {
            job.check()?;
            job.progress(n, used.len());
            let mut known = Vec::new();
            for path in system.dats {
                match net.dat(store, path, fresh) {
                    Ok(d) => known.extend(d),
                    Err(e) => {
                        problems.insert(format!("Some games may be unnamed: {e:#}."));
                        known.extend(net.dat_cached(store, path).unwrap_or_default());
                    }
                }
            }
            lists.dats.insert(system.id, Dat::new(known));

            let Some(console) = system.ra_id else { continue };
            let games = match key {
                Some(key) if !ra_down => match net.ra_games(store, console, key, fresh) {
                    Ok(g) => Some(g),
                    Err(e) => {
                        // Don't repeat a failing request for every system.
                        ra_down = true;
                        problems.insert(format!("Achievements couldn't be checked: {e:#}."));
                        net.ra_games_cached(store, console)
                    }
                },
                _ => net.ra_games_cached(store, console),
            };
            if let Some(g) = games {
                lists.ra.insert(system.id, RaIndex::new(g));
            }
        }
        job.progress(used.len(), used.len());
        Ok((lists, problems.into_iter().collect()))
    }

    /// Lists built from data already at hand, for tests.
    pub fn from_parts(system: &'static str, dat: Vec<DatRom>, ra: Option<Vec<RaGame>>) -> Lists {
        let mut lists = Lists::default();
        lists.dats.insert(system, Dat::new(dat));
        if let Some(ra) = ra {
            lists.ra.insert(system, RaIndex::new(ra));
        }
        lists
    }

    pub fn games(&self, roms: &[Rom], made: &[Made], net: &Net, store: &Store) -> Vec<Game> {
        let mut asked: HashMap<u32, Option<Vec<RaHash>>> = HashMap::new();
        let mut games: Vec<Game> = roms.iter().map(|r| self.identify(r)).collect();
        for g in &mut games {
            let (Some(id), true) = (g.game_id, g.patchable) else { continue };
            let Some(ra) = self.ra.get(g.system.as_str()) else { continue };
            let family = ra.family(id);
            let mut count = Some(0);
            for member in family {
                let hashes = asked
                    .entry(member.id)
                    .or_insert_with(|| net.ra_hashes_cached(store, member.id));
                count = match (count, hashes) {
                    (Some(c), Some(h)) => {
                        Some(c + h.iter().filter(|h| h.patch_url.is_some()).count())
                    }
                    _ => None,
                };
            }
            g.patches = count;
        }
        for m in made {
            let Ok(meta) = m.path.metadata() else { continue };
            let listed = self.ra.get(m.system.as_str()).and_then(|r| r.game(m.game_id));
            games.push(Game {
                id: made_id(m),
                title: tidy(&m.title),
                tags: tags(&crate::rom::stem_of(&m.path.to_string_lossy())),
                system_name: systems::by_id(&m.system).map_or(m.system.clone(), |s| s.name.into()),
                system: m.system.clone(),
                file: m.path.file_name().unwrap_or_default().to_string_lossy().into(),
                path: m.path.display().to_string(),
                size: meta.len(),
                status: Status::Achievements,
                by_name: false,
                game_id: Some(m.game_id),
                achievements: listed.map_or(0, |g| g.achievements),
                icon: icon(listed),
                patches: None,
                patchable: false,
                made_from: Some(m.made_from.clone()),
                error: None,
            });
        }
        games.sort_by_cached_key(|g| (key(&g.title), g.system.clone(), g.file.clone()));
        games
    }

    fn identify(&self, rom: &Rom) -> Game {
        let system = systems::by_id(&rom.system);
        let dat = self.dats.get(rom.system.as_str());
        let ra = self.ra.get(rom.system.as_str());
        let stem = rom.stem();
        let stem_key = key(&stem);

        let exact = dat.and_then(|d| rom.prints.iter().find_map(|p| d.by_crc(p.crc)));
        let named = exact.is_none().then(|| dat?.names.get(&stem_key)).flatten().is_some();
        let hit = ra.and_then(|r| {
            let i = *r.hashes.get(rom.ra_hash.as_ref()?)?;
            Some(&r.games[i])
        });
        let same_title = ra.and_then(|r| {
            let k = exact.map_or(stem_key.clone(), |e| key(&e.game));
            r.titles.get(&k).map(|&i| &r.games[i])
        });

        let full = match (exact, hit) {
            (Some(e), _) => e.game.clone(),
            // A patched ROM the user already had. Its file name says more than the game's title,
            // unless the file name is unknown to every list.
            (None, Some(g)) if !named => tidy(&g.title),
            _ => stem.clone(),
        };
        let by_name = exact.is_none() && hit.is_none();
        let has_support = system.is_some_and(|s| s.ra_id.is_some());
        let status = match (hit, same_title) {
            (Some(g), _) if g.achievements > 0 => Status::Achievements,
            (Some(_), _) => Status::NoAchievements,
            (None, Some(g)) if g.achievements > 0 => {
                if rom.prints.is_empty() {
                    Status::Unverified
                } else {
                    Status::OtherVersion
                }
            }
            (None, Some(_)) => Status::NoAchievements,
            (None, None) if system.is_none() || rom.error.is_some() => Status::NotRecognised,
            (None, None) if !has_support => Status::NoAchievements,
            (None, None) if exact.is_some() || named => {
                if ra.is_some() {
                    Status::NoAchievements
                } else {
                    Status::NotChecked
                }
            }
            _ => Status::NotRecognised,
        };
        let found = hit.or(same_title);
        let recognised = !matches!(status, Status::NotRecognised);
        let title = if recognised { plain(&full) } else { stem.clone() };
        Game {
            id: rom.id.clone(),
            tags: if recognised { tags(&full) } else { String::new() },
            title: move_article(&title),
            system: rom.system.clone(),
            system_name: system.map_or(rom.system.clone(), |s| s.name.into()),
            file: rom.file_name(),
            path: rom.path.display().to_string(),
            size: rom.size,
            status,
            by_name: by_name && recognised,
            game_id: found.map(|g| g.id),
            achievements: found.map_or(0, |g| g.achievements),
            icon: icon(found),
            patches: None,
            patchable: system.is_some_and(|s| s.patchable),
            made_from: None,
            error: rom.error.clone(),
        }
    }

    /// Asks RetroAchievements which of the user's games have patched versions.
    pub fn check_patches(
        &self,
        games: &[Game],
        net: &Net,
        store: &Store,
        key: &str,
        job: &Job,
    ) -> Result<()> {
        let mut ids = BTreeSet::new();
        for g in games.iter().filter(|g| g.patchable) {
            if let (Some(id), Some(ra)) = (g.game_id, self.ra.get(g.system.as_str())) {
                ids.extend(ra.family(id).iter().map(|g| g.id));
            }
        }
        for (n, id) in ids.iter().enumerate() {
            job.check()?;
            job.progress(n, ids.len());
            net.ra_hashes(store, *id, key)?;
        }
        job.progress(ids.len(), ids.len());
        Ok(())
    }

    /// Patched versions of one RetroAchievements game, including its bonus sets.
    pub fn patches(
        &self,
        system: &str,
        game_id: u32,
        net: &Net,
        store: &Store,
        key: &str,
        made: &[Made],
    ) -> Result<Vec<PatchOption>> {
        let Some(ra) = self.ra.get(system) else {
            return Ok(vec![]);
        };
        let mut out = Vec::new();
        for game in ra.family(game_id) {
            for h in net.ra_hashes(store, game.id, key)? {
                let Some(url) = h.patch_url else { continue };
                let (kind, language) = classify(&url, &game.title);
                out.push(PatchOption {
                    system: system.into(),
                    game_id: game.id,
                    game_title: game.title.clone(),
                    made: made.iter().any(|m| m.md5 == h.md5 && m.path.is_file()),
                    name: if h.name.is_empty() { tidy(&game.title) } else { h.name },
                    md5: h.md5,
                    file: crate::net::patch_path(&url)
                        .and_then(|p| p.rsplit('/').next().map(Into::into))
                        .unwrap_or_default(),
                    url,
                    kind,
                    language,
                });
            }
        }
        Ok(out)
    }

    /// Hacks and other fan-made versions have entries of their own, so they are found by title.
    pub fn search_hacks(&self, text: &str, only: Option<&str>) -> Vec<Hack> {
        let words: Vec<String> = text.to_lowercase().split_whitespace().map(Into::into).collect();
        if words.is_empty() && only.is_none() {
            return vec![];
        }
        let mut out = Vec::new();
        let wanted = |s: &&System| s.patchable && only.is_none_or(|o| o == s.id);
        for system in systems::SYSTEMS.iter().filter(wanted) {
            let Some(ra) = self.ra.get(system.id) else { continue };
            for g in &ra.games {
                let title = g.title.to_lowercase();
                if g.achievements > 0
                    && title.starts_with("~hack~")
                    && subset(&g.title).is_none()
                    && words.iter().all(|w| title.contains(w.as_str()))
                {
                    out.push(Hack {
                        game_id: g.id,
                        title: tidy(&g.title),
                        system: system.id,
                        system_name: system.name,
                        achievements: g.achievements,
                        points: g.points,
                        icon: icon(Some(g)),
                    });
                }
            }
        }
        out.sort_by_cached_key(|h| h.title.to_lowercase());
        out
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Hack {
    pub game_id: u32,
    pub title: String,
    pub system: &'static str,
    pub system_name: &'static str,
    pub achievements: u32,
    pub points: u32,
    pub icon: Option<String>,
}

pub fn made_id(m: &Made) -> String {
    format!("made-{}-{}", m.system, m.md5)
}

pub fn used_systems(roms: &[Rom]) -> Vec<&'static System> {
    let used: HashSet<&str> = roms.iter().map(|r| r.system.as_str()).collect();
    systems::SYSTEMS.iter().filter(|s| used.contains(s.id)).collect()
}

/// "~Hack~ Foo" becomes "Foo", and "Foo [Subset - Bonus]" becomes "Foo: Bonus".
pub fn tidy(title: &str) -> String {
    let mut t = title.trim();
    while let Some((_, rest)) = t.strip_prefix('~').and_then(|r| r.split_once('~')) {
        t = rest.trim();
    }
    match subset(t) {
        Some((base, set)) => format!("{base}: {set}"),
        None => t.to_string(),
    }
}

fn icon(game: Option<&RaGame>) -> Option<String> {
    game.map(|g| g.icon.clone()).filter(|i| !i.is_empty())
}

/// The "(USA) (Rev 1)" part of a file name.
fn tags(name: &str) -> String {
    name.find(['(', '[']).map_or(String::new(), |i| name[i..].to_string())
}

fn move_article(title: &str) -> String {
    let (head, rest) = match title.split_once(" - ") {
        Some((h, r)) => (h, Some(r)),
        None => (title, None),
    };
    let head = match head.strip_suffix(", The") {
        Some(h) => format!("The {h}"),
        None => head.to_string(),
    };
    match rest {
        Some(r) => format!("{head} - {r}"),
        None => head,
    }
}

fn classify(url: &str, title: &str) -> (PatchKind, Option<String>) {
    let path = crate::net::patch_path(url).unwrap_or_default();
    let parts: Vec<&str> = path.split('/').collect();
    let folders = &parts[..parts.len().saturating_sub(1)];
    for (i, part) in folders.iter().enumerate() {
        let p = part.to_lowercase();
        if p.starts_with("translation") {
            return (PatchKind::Translation, folders.get(i + 1).map(|s| s.to_string()));
        }
        if p.starts_with("subset") {
            return (PatchKind::Bonus, None);
        }
        if p.starts_with("hack") {
            return (PatchKind::Hack, None);
        }
        if p.starts_with("fix") || p.starts_with("bug") {
            return (PatchKind::Fix, None);
        }
    }
    if subset(title).is_some() {
        (PatchKind::Bonus, None)
    } else if title.to_lowercase().starts_with("~hack~") {
        (PatchKind::Hack, None)
    } else {
        (PatchKind::Other, None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_come_from_the_folder_then_the_title() {
        let url = |p: &str| format!("https://github.com/RetroAchievements/RAPatches/raw/main/{p}");
        assert_eq!(
            classify(&url("MD/Translation/Russian/1-S.zip"), "Sonic"),
            (PatchKind::Translation, Some("Russian".into()))
        );
        assert_eq!(classify(&url("NES/Hacks/1-S.zip"), "x").0, PatchKind::Hack);
        assert_eq!(classify(&url("NES/1-S.zip"), "Mega Man [Subset - Bonus]").0, PatchKind::Bonus);
        assert_eq!(classify(&url("NES/1-S.zip"), "Mega Man").0, PatchKind::Other);
    }

    #[test]
    fn titles_read_naturally() {
        assert_eq!(tidy("~Hack~ Super Foo"), "Super Foo");
        assert_eq!(tidy("Foo [Subset - Bonus]"), "Foo: Bonus");
        assert_eq!(move_article("Legend of Zelda, The - Minish Cap"), "The Legend of Zelda - Minish Cap");
    }
}
