//! Turning scanned files into named games with an achievement status.

use crate::names::{is_tagged, key, plain, ra_keys, subset};
use crate::net::{DatRom, Net, RaGame};
use crate::scan::Rom;
use crate::offers::{self, Listed, Offer};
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
    pub patchable: bool,
    /// Made by this app; holds the name of the original.
    pub made_from: Option<String>,
    /// The app wrote the file itself, so it may delete it.
    pub ours: bool,
    /// The id of that original, while it is still there.
    pub original: Option<String>,
    /// The file in the collection it was made with.
    pub offer: Option<String>,
    /// The patch it was made with; the name usually holds the author.
    pub patch: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PatchKind {
    Translation,
    Hack,
    /// Extra achievements that need a game of their own.
    Subset,
    /// The same game, but nicer to play, fixes included.
    Improvement,
    /// The collection doesn't say clearly, such as new colours or another file format.
    Other,
}

#[derive(Debug, Clone)]
pub struct PatchOption {
    pub system: String,
    pub game_id: u32,
    pub game_title: String,
    /// The game it is offered for, where the collection says so.
    pub original: Option<u32>,
    pub md5: String,
    pub name: String,
    pub url: String,
    /// Its place in the collection.
    pub file: String,
}

#[derive(Default)]
pub struct Lists {
    dats: HashMap<&'static str, Dat>,
    ra: HashMap<&'static str, RaIndex>,
    /// The names in RetroAchievements' patch collection.
    files: Option<Vec<Listed>>,
    /// The achievement sets of the games that have a subset there.
    sets: offers::Sets,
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
    pub titles: HashMap<String, usize>,
    ids: HashMap<u32, usize>,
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
    pub fn new(games: Vec<RaGame>) -> Self {
        let mut index = RaIndex {
            hashes: HashMap::new(),
            titles: HashMap::new(),
            ids: HashMap::new(),
            games: vec![],
        };
        for (i, g) in games.iter().enumerate() {
            index.ids.insert(g.id, i);
            let sub = subset(&g.title);
            for h in &g.hashes {
                // A file can belong to a game and its bonus set; prefer the game.
                if sub.is_none() {
                    index.hashes.insert(h.clone(), i);
                } else {
                    index.hashes.entry(h.clone()).or_insert(i);
                }
            }
            if sub.is_none() && !is_tagged(&g.title) {
                for k in ra_keys(&g.title) {
                    index.titles.entry(k).or_insert(i);
                }
            }
        }
        index.games = games;
        index
    }

    pub fn game(&self, id: u32) -> Option<&RaGame> {
        self.ids.get(&id).map(|&i| &self.games[i])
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
        if used.iter().any(|s| s.patchable) {
            lists.files = match net.patch_files(store, fresh) {
                Ok(files) => Some(files),
                Err(e) => {
                    problems.insert(format!("Patches couldn't be checked: {e:#}."));
                    net.patch_files_cached(store)
                }
            };
        }
        // Without this every subset counts as one that needs a patch, which works everywhere.
        for system in used.iter().filter(|s| s.patchable) {
            job.check()?;
            let Some(console) = system.ra_id else { continue };
            let games = lists.with_subsets(system.id);
            if games.is_empty() {
                continue;
            }
            let asked = key.filter(|_| !ra_down).map(|key| net.game_sets(store, console, &games, key, fresh));
            ra_down |= matches!(asked, Some(Err(_)));
            if let Some(sets) = asked.and_then(Result::ok).or_else(|| net.game_sets_cached(store, console)) {
                lists.sets.insert(system.id, sets);
            }
        }
        job.progress(used.len(), used.len());
        Ok((lists, problems.into_iter().collect()))
    }

    /// What the app already has from an earlier time, without asking anyone.
    pub fn cached(net: &Net, store: &Store, roms: &[Rom]) -> Lists {
        let mut lists = Lists { files: net.patch_files_cached(store), ..Lists::default() };
        for system in used_systems(roms) {
            let known = system.dats.iter().flat_map(|path| net.dat_cached(store, path).unwrap_or_default());
            lists.dats.insert(system.id, Dat::new(known.collect()));
            if let Some(games) = system.ra_id.and_then(|id| net.ra_games_cached(store, id)) {
                lists.ra.insert(system.id, RaIndex::new(games));
            }
            if let Some(sets) = system.ra_id.and_then(|id| net.game_sets_cached(store, id)) {
                lists.sets.insert(system.id, sets);
            }
        }
        lists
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

    pub fn games(&self, roms: &[Rom], made: &[Made]) -> Vec<Game> {
        let mut games: Vec<Game> = roms.iter().map(|r| self.identify(r)).collect();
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
                patchable: false,
                made_from: Some(m.made_from.clone()),
                ours: m.is_ours(),
                original: roms.iter().find(|r| r.system_fits(&m.system) && r.stem() == m.made_from).map(|r| r.id.clone()),
                offer: Some(m.file.clone()).filter(|f| !f.is_empty()),
                patch: Some(m.patch.clone()).filter(|p| !p.is_empty()),
                error: None,
            });
        }
        games.sort_by_cached_key(|g| (key(&g.title), g.system.clone(), g.file.clone()));
        games
    }

    pub(crate) fn identify(&self, rom: &Rom) -> Game {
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
            patchable: system.is_some_and(|s| s.patchable),
            made_from: None,
            ours: false,
            original: None,
            offer: None,
            patch: None,
            error: rom.error.clone(),
        }
    }

    /// Everything that can be patched, or None while the collection's list isn't here.
    pub fn offers(&self) -> Option<Vec<Offer>> {
        Some(offers::offers(self.files.as_ref()?, &self.ra, &self.sets))
    }

    fn with_subsets(&self, system: &str) -> BTreeSet<u32> {
        match (&self.files, self.ra.get(system)) {
            (Some(files), Some(ra)) => offers::with_subsets(files, system, ra),
            _ => BTreeSet::new(),
        }
    }

    /// The versions of a game that one file in the collection makes, as RetroAchievements lists them.
    pub fn patches(&self, offer: &Offer, net: &Net, store: &Store, key: &str) -> Result<Vec<PatchOption>> {
        let found = net.ra_hashes(store, offer.game_id, key)?.into_iter().filter_map(|h| {
            let url = h.patch_url?;
            let path = crate::net::patch_path(&url)?;
            // The first part is the branch.
            (path.split_once('/')?.1 == offer.file).then(|| PatchOption {
                system: offer.system.clone(),
                game_id: offer.game_id,
                game_title: offer.title.clone(),
                original: offer.original,
                name: if h.name.is_empty() { offer.title.clone() } else { h.name },
                md5: h.md5,
                url,
                file: offer.file.clone(),
            })
        });
        Ok(found.collect())
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_read_naturally() {
        assert_eq!(tidy("~Hack~ Super Foo"), "Super Foo");
        assert_eq!(tidy("Foo [Subset - Bonus]"), "Foo: Bonus");
        assert_eq!(move_article("Legend of Zelda, The - Minish Cap"), "The Legend of Zelda - Minish Cap");
    }
}
