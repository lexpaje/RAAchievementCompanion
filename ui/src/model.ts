import type { Achievements, Game, Kind, Offer } from "./api";

/** Which mark a game gets. */
export type Group = "copy" | "can" | "did" | "no" | "unk";

export interface Info {
  group: Group;
  /** Every patch worth making for this game, and those made already. */
  offers: Offer[];
  /** Subsets that only older emulators need a patch for. */
  included: Offer[];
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
/** What a kind is. */
export const kindSays: Record<Kind, string> = {
  improvement: "Bug fixes and small changes to the original game.",
  hack: "A new game built on an existing one, with its own levels, story or rules.",
  translation: "The original game in another language.",
  subset: "Extra achievements for the original game.",
  other: "Any other change to a game.",
};
/** What a copy was made with. A hack has a name of its own; the others keep the game's, so say which patch it is. */
export const madeWith = (o: Offer) => (o.name && !plain(o.title).includes(plain(o.name)) ? `${kinds[o.kind]}: ${o.name}` : kinds[o.kind]);
/** Patches of the same kind: hacks with the most players first, the rest by name. */
export const byPlayers = (a: Offer, b: Offer) => (a.kind === "hack" && b.kind === "hack" ? (b.players ?? -1) - (a.players ?? -1) : 0);
/** Which kinds a list of patches holds, each once. */
export const kindsIn = (all: { kind: Kind }[]) => kindOrder.filter((k) => all.some((o) => o.kind === k));
/** What a patch is called where it stands by itself. */
export const fullName = (o: Offer) => (o.kind === "hack" || o.kind === "subset" ? o.title : `${o.title}, ${o.name}`);

export const groups: Record<Group, string> = {
  can: "Can be patched",
  did: "Patched",
  copy: "Patched",
  no: "No patch",
  unk: "Not checked",
};

/** Whether newer emulators load this subset with the user's own file, which RetroAchievements must accept. */
export const needless = (o: Offer, from: Game | null) => !!o.included && from?.status !== "other_version";

/** What there is to know about each game's patches, by the game's id. */
export function look(games: Game[], offers: Offer[] | null): Map<string, Info> {
  const by = new Map<number, Offer[]>();
  for (const o of [...(offers ?? [])].sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || byPlayers(a, b) || byTitle(a.name, b.name)))
    if (o.original !== null) by.set(o.original, [...(by.get(o.original) ?? []), o]);
  const copies = new Map<string, Game[]>();
  for (const g of games) if (g.original) copies.set(g.original, [...(copies.get(g.original) ?? []), g]);

  return new Map(
    games.map((g) => {
      const mine = copies.get(g.id) ?? [];
      const every = (g.patchable && !g.made_from && g.game_id !== null && by.get(g.game_id)) || [];
      const made = (o: Offer) => mine.some((c) => c.offer === o.file);
      const all = every.filter((o) => !needless(o, g) || made(o));
      const left = all.filter((o) => !made(o));
      const known = g.status !== "not_recognised" && g.status !== "not_checked";
      const group = g.made_from ? "copy" : left.length ? "can" : mine.length ? "did" : known && (offers || !g.patchable) ? "no" : "unk";
      return [g.id, { group, offers: all, included: every.filter((o) => !all.includes(o)), left, copies: mine }];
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
