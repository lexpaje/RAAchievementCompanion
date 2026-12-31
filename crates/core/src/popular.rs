//! The games most people play, per system and per well-known series.

use crate::names::is_tagged;
use crate::net::Net;
use crate::store::Store;
use crate::systems::{System, SYSTEMS};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Each series, and what its games have in their titles. A game can be in two of them.
#[rustfmt::skip]
const SERIES: &[(&str, &[&str])] = &[
    ("Pokémon", &["pokemon"]),
    ("Mario", &["mario"]),
    ("Zelda", &["zelda"]),
    ("Donkey Kong", &["donkey kong"]),
    ("Kirby", &["kirby", "kirbys"]),
    ("Metroid", &["metroid"]),
    ("Sonic", &["sonic"]),
    ("Mega Man", &["mega man", "megaman"]),
    ("Final Fantasy", &["final fantasy"]),
    ("Castlevania", &["castlevania"]),
    ("Fire Emblem", &["fire emblem"]),
];

/// One game as RetroAchievements counts it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Played {
    pub id: u32,
    pub title: String,
    pub icon: String,
    /// Everyone who has played it so far. None while the count isn't known.
    pub players: Option<u32>,
    pub achievements: u32,
    pub points: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct PopularGame {
    pub system: &'static str,
    pub series: Vec<&'static str>,
    #[serde(flatten)]
    pub game: Played,
}

#[derive(Debug, Default, Serialize)]
pub struct Popular {
    /// The series that have games here, in the order to show them.
    pub series: Vec<&'static str>,
    /// Most players first.
    pub games: Vec<PopularGame>,
    /// Why some of it is missing or old.
    pub problem: Option<String>,
}

/// The systems the app can patch, and any others the user has games for.
pub fn popular(net: &Net, store: &Store, key: &str, owned: &HashSet<&str>) -> Popular {
    let mut out = Popular::default();
    let wanted = |s: &&System| s.patchable || owned.contains(s.id);
    for system in SYSTEMS.iter().filter(wanted) {
        let Some(console) = system.ra_id else { continue };
        // Don't repeat a failing request for every system.
        let found = if out.problem.is_some() {
            net.most_played_cached(store, console)
        } else {
            net.most_played(store, console, key).or_else(|e| {
                out.problem = Some(format!("{e:#}"));
                net.most_played_cached(store, console).ok_or(())
            }).ok()
        };
        // Without the counts, the list of all games still shows the series.
        let (counted, games) = match found {
            Some(games) => (true, games),
            None => (false, net.ra_games_cached(store, console).unwrap_or_default().into_iter().map(|g| Played {
                id: g.id, title: g.title, icon: g.icon, players: None, achievements: g.achievements, points: g.points,
            }).collect()),
        };
        out.games.extend(games.into_iter()
            .filter(|g| g.achievements > 0 && !is_tagged(&g.title) && crate::names::subset(&g.title).is_none())
            .map(|g| PopularGame { system: system.id, series: series(&g.title), game: Played { title: readable(&g.title), ..g } })
            .filter(|g| counted || !g.series.is_empty()));
    }
    out.games.sort_by(|a, b| b.game.players.cmp(&a.game.players).then_with(|| a.game.title.cmp(&b.game.title)));
    out.series = SERIES.iter().map(|(name, _)| *name).filter(|s| out.games.iter().any(|g| g.series.contains(s))).collect();
    out
}

fn series(title: &str) -> Vec<&'static str> {
    let words: String = deunicode::deunicode(title)
        .to_lowercase()
        .replace('\'', "")
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let words = format!(" {words} ");
    SERIES
        .iter()
        .filter(|(_, names)| names.iter().any(|n| words.contains(&format!(" {n} "))))
        .map(|(name, _)| *name)
        .collect()
}

/// "Legend of Zelda, The: Oracle" becomes "The Legend of Zelda: Oracle". Both names of a pair stay.
fn readable(title: &str) -> String {
    let one = |t: &str| match t.split_once(", The") {
        Some((head, rest)) if rest.is_empty() || rest.starts_with([':', ' ']) => format!("The {head}{rest}"),
        _ => t.to_string(),
    };
    title.split(" | ").map(one).collect::<Vec<_>>().join(" / ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_say_which_series_a_game_is_in() {
        assert_eq!(series("Pokémon Red Version | Pokémon Blue Version"), ["Pokémon"]);
        assert_eq!(series("Mario vs. Donkey Kong"), ["Mario", "Donkey Kong"]);
        assert_eq!(series("Kirby's Adventure"), ["Kirby"]);
        assert_eq!(series("Legend of Zelda, The: Oracle"), ["Zelda"]);
        assert!(series("Marionette Supersonic").is_empty());
        assert_eq!(readable("Legend of Zelda, The: Oracle"), "The Legend of Zelda: Oracle");
        assert_eq!(readable("Some Red | Some Blue"), "Some Red / Some Blue");
    }
}
