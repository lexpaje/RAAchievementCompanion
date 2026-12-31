import type { Achievements, Game, Kind, Offer } from "./api";

/** Which mark a game gets. */
export type Group = "copy" | "can" | "did" | "no" | "unk";

export interface Info {
  group: Group;
  /** Every patch for this game. */
  offers: Offer[];
  /** Those the user hasn't made yet. */
  left: Offer[];
  copies: Game[];
}

export const kinds: Record<Kind, string> = {
  hack: "Hack",
  translation: "Translation",
  improvement: "Improvement",
  subset: "Subset",
  other: "Patch",
};
/** In the order they are shown: what makes the same game nicer comes first. */
export const kindOrder: Kind[] = ["improvement", "hack", "translation", "subset", "other"];
/** The kinds with a mark of their own. */
export const ownKinds = kindOrder.slice(0, 4);
export const kindsMany: Record<Kind, string> = {
  hack: "Hacks",
  translation: "Translations",
  improvement: "Improvements",
  subset: "Subsets",
  other: "Patches",
};
/** What a kind is, said about `game`. */
export const kindSays = (k: Kind, game = "one you have") =>
  ({
    improvement: "The same game, nicer to play. It fixes bugs or adds small comforts.",
    hack: `A new game built from ${game}, with its own levels, story or rules.`,
    translation: "The same game in another language.",
    subset: "The same game with extra achievements to earn.",
    other: "A changed copy of the same game.",
  })[k];
export const kindShort: Record<Kind, string> = {
  improvement: "The same game, nicer to play",
  hack: "A new game built from this one",
  translation: "The same game in another language",
  subset: "Extra achievements for this game",
  other: "A changed copy of this game",
};
/** Which kinds a list of patches holds, each once. */
export const kindsIn = (all: { kind: Kind }[]) => kindOrder.filter((k) => all.some((o) => o.kind === k));
/** What a patch is called where it stands by itself. */
export const fullName = (o: Offer) => (o.kind === "hack" ? o.title : o.kind === "subset" ? `${o.from}: ${o.name}` : `${o.title}, ${o.name}`);

export const groups: Record<Group, string> = {
  can: "Can be patched",
  did: "Patched",
  copy: "Patched",
  no: "No patch",
  unk: "Not checked",
};

/** What there is to know about each game's patches, by the game's id. */
export function look(games: Game[], offers: Offer[] | null): Map<string, Info> {
  const by = new Map<number, Offer[]>();
  for (const o of [...(offers ?? [])].sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || byTitle(a.name, b.name)))
    if (o.original !== null) by.set(o.original, [...(by.get(o.original) ?? []), o]);
  const copies = new Map<string, Game[]>();
  for (const g of games) if (g.original) copies.set(g.original, [...(copies.get(g.original) ?? []), g]);

  return new Map(
    games.map((g) => {
      const mine = copies.get(g.id) ?? [];
      const all = (g.patchable && !g.made_from && g.game_id !== null && by.get(g.game_id)) || [];
      const left = all.filter((o) => !mine.some((c) => c.offer === o.file));
      const known = g.status !== "not_recognised" && g.status !== "not_checked";
      const group = g.made_from ? "copy" : left.length ? "can" : mine.length ? "did" : known && (offers || !g.patchable) ? "no" : "unk";
      return [g.id, { group, offers: all, left, copies: mine }];
    }),
  );
}

/** Achievements earned so far, by RetroAchievements game id. */
export type Scores = Map<number, Achievements["games"][number]>;
export interface Score {
  earned: number;
  total: number;
  /** Every achievement, and all of them in hardcore. */
  done: "hard" | "soft" | null;
}

export const doneIn = (g: { earned: number; total: number; award: string | null }): Score["done"] =>
  g.total > 0 && g.earned >= g.total ? (g.award === "mastered" ? "hard" : "soft") : null;

export function scoreOf(g: Game, scores: Scores): Score | null {
  if ((g.status !== "achievements" && g.status !== "unverified") || !g.achievements) return null;
  const s = g.game_id !== null ? scores.get(g.game_id) : undefined;
  return s ? { earned: s.earned, total: s.total, done: doneIn(s) } : { earned: 0, total: g.achievements, done: null };
}

/** The patch that lets this version earn the game's own achievements, when it can't by itself. */
export const cure = (g: Game, info: Info) =>
  g.status === "other_version" ? info.left.find((o) => o.game_id === g.game_id) : undefined;

const short: Record<string, string> = {
  snes: "SNES", nes: "NES", gb: "Game Boy", gbc: "GBC", gba: "GBA", nds: "DS", n64: "N64",
};
export const systemName = (g: { system: string; system_name: string }, brief: boolean) =>
  brief ? (short[g.system] ?? g.system_name) : g.system_name;
/** "(USA) (Rev 1)" reads "USA, Rev 1". */
export const region = (tags: string) => tags.replace(/^\(|\)$/g, "").replace(/\) ?\(/g, ", ");
/** "Remix 2" comes before "Remix 10". */
export const byTitle = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
