//! Which games have a patch, from the file names in RetroAchievements' own collection.
//! Names are enough to show what there is; nothing is downloaded until someone wants a patch.

use crate::library::{tidy, PatchKind, RaIndex};
use crate::names::{is_tagged, key, plain, ra_keys, subset};
use crate::net::GameSet;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};

/// One file in the collection: its path, such as "NES/Hacks/Mega Man/14752-MM1-TheNewLands.zip".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Listed(pub String);

/// A patch someone can apply to a game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Offer {
    pub system: String,
    /// The RetroAchievements game that the patched copy counts as.
    pub game_id: u32,
    /// The RetroAchievements game it is made from, where the collection says so.
    pub original: Option<u32>,
    /// The original's name, for people who don't have it.
    pub from: String,
    /// What the copy is called.
    pub title: String,
    /// What this patch is called among the others of its game.
    pub name: String,
    pub kind: PatchKind,
    pub achievements: u32,
    pub points: u32,
    pub icon: Option<String>,
    pub file: String,
    /// Set when newer emulators load these achievements with the original game, without a patch.
    pub included: Option<Included>,
}

/// How an achievement set comes with the original game.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Included {
    /// By itself.
    Bonus,
    /// Once the player turns it on at RetroAchievements.
    Challenge,
}

/// The achievement sets of games, by system and game.
pub type Sets = HashMap<&'static str, HashMap<u32, Vec<GameSet>>>;

/// The collection's folder for each system the app can patch.
#[rustfmt::skip]
const FOLDERS: &[(&str, &str)] = &[
    ("NES", "nes"), ("SNES", "snes"), ("Game Boy", "gb"), ("GBC", "gbc"),
    ("GBA", "gba"), ("NDS", "nds"), ("N64", "n64"),
];

pub fn offers(files: &[Listed], ra: &HashMap<&'static str, RaIndex>, sets: &Sets) -> Vec<Offer> {
    let mut bases: HashMap<(&str, &str), Option<u32>> = HashMap::new();
    let mut out: Vec<Offer> = Vec::new();
    for Listed(file) in files {
        let parts: Vec<&str> = file.split('/').collect();
        let (Some(system), Some(name)) =
            (FOLDERS.iter().find(|(f, _)| *f == parts[0]).map(|(_, s)| *s), parts.last())
        else {
            continue;
        };
        let Some(ra) = ra.get(system) else { continue };
        let Some((id, rest)) = name.split_once('-').and_then(|(n, r)| Some((n.trim().parse().ok()?, r))) else {
            continue;
        };
        let Some(game) = ra.game(id).filter(|g| g.achievements > 0) else { continue };
        let Some((kind, detail)) = kind_of(&parts, &game.title) else { continue };
        let stem = rest.rsplit_once('.').map_or(rest, |(s, _)| s);
        // A few files only take the copy protection out of a game. The app leaves those alone.
        if stem.to_lowercase().contains("cracked") {
            continue;
        }

        let (original, from) = match kind {
            PatchKind::Hack => {
                let folder = parts[2..parts.len() - 1].first().copied().unwrap_or_default();
                let found = *bases.entry((system, folder)).or_insert_with(|| ra.titled(folder));
                let known = found.and_then(|i| ra.game(i)).map(|g| tidy(first_title(&g.title)));
                (found, known.unwrap_or_else(|| natural(folder)))
            }
            PatchKind::Subset => {
                let base = subset(&game.title).map_or(game.title.as_str(), |(b, _)| b);
                (ra.titled(base), tidy(first_title(base)))
            }
            _ => (Some(id), tidy(first_title(&game.title))),
        };
        let name = match kind {
            PatchKind::Translation => detail.unwrap_or("Another language").to_string(),
            PatchKind::Hack => tidy(&game.title),
            PatchKind::Subset => subset(&game.title).map_or_else(|| last_words(stem), |(_, s)| s.to_string()),
            _ => last_words(stem),
        };
        out.push(Offer {
            system: system.into(),
            game_id: id,
            original,
            title: match kind {
                PatchKind::Subset => format!("{from}: {name}"),
                _ => tidy(first_title(&game.title)),
            },
            from,
            name,
            kind,
            achievements: game.achievements,
            points: game.points,
            icon: Some(game.icon.clone()).filter(|i| !i.is_empty()),
            file: file.clone(),
            included: if kind == PatchKind::Subset { included(ra, sets.get(system), &game.title) } else { None },
        });
    }
    tell_apart(&mut out);
    out
}

/// The games of a system that have a subset in the collection.
pub fn with_subsets(files: &[Listed], system: &str, ra: &RaIndex) -> BTreeSet<u32> {
    let Some((folder, _)) = FOLDERS.iter().find(|(_, s)| *s == system) else { return BTreeSet::new() };
    files
        .iter()
        .filter_map(|Listed(file)| {
            let (place, name) = file.rsplit_once('/')?;
            let id = name.split_once('-')?.0.trim().parse().ok()?;
            (place.split('/').next() == Some(*folder)).then_some(())?;
            ra.exactly(subset(&ra.game(id)?.title)?.0)
        })
        .collect()
}

/// Only what RetroAchievements itself calls a bonus or challenge set needs no patch. Any doubt
/// means that it does: no answer, no such set, or two with the same name.
fn included(ra: &RaIndex, sets: Option<&HashMap<u32, Vec<GameSet>>>, title: &str) -> Option<Included> {
    let (base, name) = subset(title)?;
    let of_game = sets?.get(&ra.exactly(base)?)?;
    let mut same = of_game.iter().filter(|s| s.title.trim().eq_ignore_ascii_case(name.trim()));
    match (same.next()?.kind.as_str(), same.next()) {
        ("bonus", None) => Some(Included::Bonus),
        ("challenge", None) => Some(Included::Challenge),
        _ => None,
    }
}

/// The kind of patch comes from its folder. None is for what the app can't finish by itself.
pub(crate) fn kind_of<'a>(parts: &[&'a str], title: &str) -> Option<(PatchKind, Option<&'a str>)> {
    if parts.len() < 3 {
        return None;
    }
    let folder = parts[1].to_lowercase();
    let by_folder = match folder.as_str() {
        // These play only with separate music files.
        f if f.starts_with("msu") => return None,
        f if f.starts_with("translation") => (PatchKind::Translation, (parts.len() > 3).then(|| parts[2])),
        f if f.starts_with("hack") => (PatchKind::Hack, None),
        f if f.starts_with("subset") => (PatchKind::Subset, None),
        f if f.starts_with("fix") || f.starts_with("improve") => (PatchKind::Improvement, None),
        _ => (PatchKind::Other, None),
    };
    // A set of its own is never "the same achievements".
    Some(if subset(title).is_some() {
        (PatchKind::Subset, None)
    } else if by_folder.0 != PatchKind::Translation && title.to_lowercase().starts_with("~hack~") {
        (PatchKind::Hack, None)
    } else {
        by_folder
    })
}

fn first_title(title: &str) -> &str {
    title.split(" | ").next().unwrap_or(title)
}

/// "Legend of Zelda, The - Oracle of Ages" reads better with its article in front.
fn natural(name: &str) -> String {
    let name = name.replacen("LoZ - ", "The Legend of Zelda - ", 1);
    match name.split_once(", The") {
        Some((head, rest)) => format!("The {head}{rest}"),
        None => name,
    }
}

/// "CastlevaniaAdv-QuickFix" gives "Quick fix".
fn last_words(stem: &str) -> String {
    let last = stem.rsplit('-').find(|p| p.chars().any(char::is_alphabetic)).unwrap_or(stem);
    let mut out = String::new();
    let mut before = ' ';
    for c in last.chars().map(|c| if c == '_' { ' ' } else { c }) {
        if c.is_uppercase() && before.is_lowercase() {
            out.push(' ');
            out.extend(c.to_lowercase());
        } else {
            out.push(c);
        }
        before = c;
    }
    out.trim().to_string()
}

/// Two patches of one game with the same name, such as two English translations, get a detail.
fn tell_apart(offers: &mut [Offer]) {
    let mut seen: HashMap<(u32, PatchKind, String), usize> = HashMap::new();
    for o in offers.iter() {
        *seen.entry((o.game_id, o.kind, o.name.clone())).or_default() += 1;
    }
    let mut at: HashMap<(u32, PatchKind, String), usize> = HashMap::new();
    for o in offers.iter_mut() {
        let id = (o.game_id, o.kind, o.name.clone());
        if seen[&id] > 1 {
            let n = at.entry(id).or_default();
            *n += 1;
            o.name = format!("{} ({n})", o.name);
        }
    }
}

fn words(title: &str) -> Vec<String> {
    let title = plain(title).replacen("LoZ - ", "Legend of Zelda - ", 1);
    title
        .split(|c: char| c.is_whitespace() || matches!(c, '-' | ':' | ',' | '/' | '.' | '!'))
        .map(key)
        .filter(|w| !w.is_empty() && w != "the" && w != "a" && w != "an")
        .collect()
}

impl RaIndex {
    /// The one game with exactly this title.
    fn exactly(&self, title: &str) -> Option<u32> {
        let mut same = self.games.iter().filter(|g| g.title.trim() == title.trim());
        same.next().filter(|_| same.next().is_none()).map(|g| g.id)
    }

    /// The game with this title, or the one whose title starts with it: the collection's folders
    /// use short names, such as "Pokemon Red" and "Zelda II".
    pub fn titled(&self, name: &str) -> Option<u32> {
        if let Some(i) = ra_keys(name).iter().find_map(|k| self.titles.get(k)) {
            return Some(self.games[*i].id);
        }
        let mut wanted = vec![words(name)];
        // "Pokemon HeartGold and SoulSilver" is one game with two names.
        if let Some((one, _)) = name.split_once(" and ").or_else(|| name.split_once("-").filter(|(a, _)| !a.ends_with(' '))) {
            wanted.push(words(one));
        }
        wanted.retain(|w| !w.is_empty());
        for want in wanted {
            let best = self
                .games
                .iter()
                .filter(|g| !is_tagged(&g.title) && subset(&g.title).is_none())
                .flat_map(|g| g.title.split(" | ").map(move |t| (words(t), g.id)))
                .filter(|(t, _)| t.starts_with(&want))
                .min_by_key(|(t, _)| t.len());
            if let Some((_, id)) = best {
                return Some(id);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::net::RaGame;

    #[test]
    fn file_names_say_what_can_be_patched() {
        let game = |id, title: &str| RaGame {
            id,
            title: title.into(),
            achievements: 10,
            points: 100,
            icon: String::new(),
            hashes: vec![],
        };
        let gb = RaIndex::new(vec![
            game(1, "Test Red Version | Test Blue Version"),
            game(2, "Test Red Version 2"),
            game(3, "~Hack~ Test Brown"),
            game(4, "Legend of Test, The: Oracle"),
            game(5, "Test Red Version | Test Blue Version [Subset - Solo]"),
            game(6, "~Hack~ Lost"),
        ]);
        let ra = HashMap::from([("gb", gb)]);
        let files = [
            "Game Boy/Hacks/Test Blue/3-TestBrown.zip",
            "Game Boy/Hacks/Unheard Of/6-Lost.zip",
            "Game Boy/Translation/English/4-Oracle-English.zip",
            "Game Boy/Translation/English/4-Oracle-EnglishOther.zip",
            "Game Boy/Subset/5-Test-Solo.zip",
            "Game Boy/Fix/1-Test-SaveFix.zip",
            "Game Boy/MSU-1/1-Test.zip",
            "Game Boy/Hacks/Test Blue/999-NotInTheList.zip",
            "Removed/Hacks/Test Blue/3-TestBrown.zip",
            "README.md",
        ]
        .map(|f| Listed(f.into()));
        let all: Vec<_> = offers(&files, &ra, &Sets::new())
            .into_iter()
            .map(|o| (o.original, o.from, o.name, o.kind))
            .collect();
        let row = |o, f: &str, n: &str, k| (o, f.to_string(), n.to_string(), k);
        assert_eq!(all, [
            row(Some(1), "Test Red Version", "Test Brown", PatchKind::Hack),
            row(None, "Unheard Of", "Lost", PatchKind::Hack),
            row(Some(4), "Legend of Test, The: Oracle", "English (1)", PatchKind::Translation),
            row(Some(4), "Legend of Test, The: Oracle", "English (2)", PatchKind::Translation),
            row(Some(1), "Test Red Version", "Solo", PatchKind::Subset),
            row(Some(1), "Test Red Version", "Save fix", PatchKind::Improvement),
        ]);
        let ra = &ra["gb"];
        assert_eq!(ra.titled("Test Red and Blue"), Some(1));
        assert_eq!(ra.titled("Legend of Test - Oracle"), Some(4));
        assert_eq!(ra.titled("Tes"), None);
    }

    #[test]
    fn only_bonus_and_challenge_sets_need_no_patch() {
        let game = |id, title: &str| RaGame {
            id,
            title: title.into(),
            achievements: 10,
            points: 100,
            icon: String::new(),
            hashes: vec![],
        };
        let kinds = ["bonus", "challenge", "specialty", "exclusive", "will_be_bonus", "core", "something new"];
        let mut games = vec![game(1, "Test Red | Test Blue"), game(2, "Test Green"), game(3, "Test Red | Test Blue [Subset - Twice]")];
        games.extend((10..).zip(kinds).map(|(i, k)| game(i, &format!("Test Red | Test Blue [Subset - Set {k}]"))));
        games.push(game(30, "Test Green [Subset - Set bonus]"));
        games.push(game(31, "Test Yellow [Subset - Set bonus]"));
        let files: Vec<_> = games.iter().map(|g| Listed(format!("Game Boy/Subset/{}-X.zip", g.id))).collect();
        let ra = HashMap::from([("gb", RaIndex::new(games))]);
        assert_eq!(with_subsets(&files, "gb", &ra["gb"]), BTreeSet::from([1, 2]));
        assert!(with_subsets(&files, "gbc", &ra["gb"]).is_empty());

        let set = |title: &str, kind: &str| GameSet { title: title.into(), kind: kind.into() };
        let mut of_red: Vec<_> = kinds.iter().map(|k| set(&format!("Set {k}"), k)).collect();
        of_red.extend([set("Twice", "bonus"), set("Twice", "specialty")]);
        let sets = Sets::from([("gb", HashMap::from([(1, of_red), (2, vec![])]))]);
        let found: Vec<_> = offers(&files, &ra, &sets).into_iter().filter_map(|o| Some((o.game_id, o.included?))).collect();
        assert_eq!(found, [(10, Included::Bonus), (11, Included::Challenge)]);
        assert!(offers(&files, &ra, &Sets::new()).iter().all(|o| o.included.is_none()), "not known");
    }
}
