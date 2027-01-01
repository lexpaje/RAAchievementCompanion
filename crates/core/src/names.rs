//! Comparing game titles from different lists.

/// "Legend of Zelda, The - Link's Awakening (USA) [b]" becomes "thelegendofzeldalinksawakening".
pub fn key(title: &str) -> String {
    let base = plain(title);
    let mut parts: Vec<String> = Vec::new();
    for part in base.split(" - ").flat_map(|p| p.split(": ")) {
        let lower = part.trim().to_lowercase();
        let moved = ["the", "a", "an", "le", "la", "les", "der", "die", "das"]
            .iter()
            .find_map(|a| lower.strip_suffix(&format!(", {a}")).map(|r| format!("{a} {r}")));
        parts.push(moved.unwrap_or(lower));
    }
    deunicode::deunicode(&parts.join(" "))
        .to_lowercase()
        .replace('&', "and")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

/// The title without region and version tags.
pub fn plain(title: &str) -> String {
    let mut depth = 0;
    let mut out = String::new();
    for c in title.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    let out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if out.is_empty() {
        title.trim().to_string()
    } else {
        out
    }
}

/// The text of each region and version tag: "Game (USA) [b]" gives "USA" and "b".
pub fn tag_list(name: &str) -> Vec<&str> {
    name.split(['(', '['])
        .skip(1)
        .filter_map(|t| t.split([')', ']']).next())
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .collect()
}

/// Puts a label in the title itself, before the tags: "Game (USA)" becomes "Game - Label (USA)".
pub fn labelled(name: &str, label: &str) -> String {
    let (title, tags) = name.split_at(name.find(['(', '[']).unwrap_or(name.len()));
    format!("{} - {label} {tags}", title.trim_end()).trim_end().to_string()
}

/// RetroAchievements gives alternative titles as "One | Two".
pub fn ra_keys(title: &str) -> Vec<String> {
    title
        .split(" | ")
        .map(key)
        .filter(|k| !k.is_empty())
        .collect()
}

/// "Game [Subset - Bonus]" gives ("Game", "Bonus").
pub fn subset(title: &str) -> Option<(&str, &str)> {
    let (base, rest) = title.split_once(" [Subset - ")?;
    Some((base, rest.trim_end_matches(']')))
}

/// Hacks, homebrew and so on carry a "~Hack~" style prefix.
pub fn is_tagged(title: &str) -> bool {
    title.starts_with('~')
}

/// Makes a name from the internet safe to use as a file name on Windows and SD cards.
pub fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let clean: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .take(180)
        .collect();
    let clean = clean.trim().trim_end_matches(['.', ' ']).to_string();
    let stem = clean.split('.').next().unwrap_or("").to_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.ends_with(|c: char| c.is_ascii_digit()));
    if clean.is_empty() || reserved {
        format!("_{clean}")
    } else {
        clean
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_match_across_lists() {
        assert_eq!(
            key("Legend of Zelda, The - Link's Awakening (USA, Europe) (Rev 2)"),
            key("The Legend of Zelda: Link's Awakening")
        );
        assert_eq!(key("Pokemon - Red Version (USA)"), key("Pokémon: Red Version"));
        assert_eq!(key("Mario & Luigi"), key("Mario and Luigi"));
        assert_ne!(key("Mega Man 2 (USA)"), key("Mega Man (USA)"));
        assert_eq!(ra_keys("Rockman | Mega Man")[1], key("Mega Man (USA)"));
        assert_eq!(subset("Mega Man [Subset - Bonus]"), Some(("Mega Man", "Bonus")));
    }

    #[test]
    fn labels_go_before_the_tags() {
        assert_eq!(tag_list("Game (USA) (Rev 1) [Faster]"), ["USA", "Rev 1", "Faster"]);
        assert_eq!(labelled("Game (USA) [Faster]", "Faster"), "Game - Faster (USA) [Faster]");
        assert_eq!(labelled("Game", "French"), "Game - French");
    }

    #[test]
    fn file_names_are_safe() {
        assert_eq!(safe_file_name("../../evil.nes"), "evil.nes");
        assert_eq!(safe_file_name("..\\a: b?.gba"), "a_ b_.gba");
        assert_eq!(safe_file_name("con.nes"), "_con.nes");
        assert_eq!(safe_file_name(".."), "_");
    }
}
