import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export type Status =
  | "achievements"
  | "other_version"
  | "unverified"
  | "no_achievements"
  | "not_recognised"
  | "not_checked";

export interface Game {
  id: string;
  title: string;
  tags: string;
  system: string;
  system_name: string;
  file: string;
  path: string;
  size: number;
  status: Status;
  by_name: boolean;
  game_id: number | null;
  achievements: number;
  icon: string | null;
  patchable: boolean;
  made_from: string | null;
  /** Tassei wrote the file itself, so it may delete it. */
  ours: boolean;
  /** The id of the game it was made from, while that is still there. */
  original: string | null;
  /** The offer it was made with. */
  offer: string | null;
  /** The patch it was made with; the name usually holds the author. */
  patch: string | null;
  error: string | null;
}

export type Kind = "hack" | "translation" | "improvement" | "subset" | "other";

/** A patch someone can apply to a game. */
export interface Offer {
  system: string;
  game_id: number;
  /** The RetroAchievements game it is made from, where that is known. */
  original: number | null;
  from: string;
  title: string;
  name: string;
  kind: Kind;
  achievements: number;
  points: number;
  icon: string | null;
  file: string;
  /** Subsets only: newer emulators load it with the original game, a challenge once it is turned on. */
  included?: "bonus" | "challenge" | null;
  /** Hacks only: everyone who has played it so far, where that is known. */
  players?: number;
}

/** A game many people play. */
export interface PopularGame {
  id: number;
  system: string;
  series: string[];
  title: string;
  icon: string;
  /** Everyone who has played it so far, or null while that isn't known. */
  players: number | null;
  achievements: number;
  points: number;
}
export interface Popular {
  series: string[];
  /** Most players first. */
  games: PopularGame[];
  problem: string | null;
}

export interface Handheld {
  name: string;
  path: string;
  layout: Layout;
}

/** Where games go on a handheld's card. Blank names are chosen by the app. */
export interface Layout {
  /** A kind of handheld, or empty for the user's own names. */
  preset: string;
  root: string | null;
  folders: Record<string, string>;
}

export interface Preset {
  id: string;
  name: string;
  runs: "android" | "linux";
  root: string;
  folders: Record<string, string>;
}

export interface Settings {
  rom_folders: string[];
  handhelds: Handheld[];
  account: { name: string; ulid: string } | null;
  setup_done: boolean;
}

/** How an emulator is set up for achievements. null means that the app can't tell. */
export interface EmulatorSetup {
  name: string;
  folder: string;
  achievements: boolean | null;
  signed_in: boolean | null;
  hardcore: boolean | null;
  /** RetroArch only: the systems it has a core for that earns achievements. */
  systems: string[] | null;
}

export interface System {
  id: string;
  name: string;
  patchable: boolean;
}

export type Sent = Record<string, string[]>;

export interface Snapshot {
  settings: Settings;
  has_key: boolean;
  systems: System[];
  layouts: Preset[];
  games: Game[];
  problems: string[];
  /** The games that were on each handheld when the app last saw its card. */
  sent: Sent;
  /** The app runs on the handheld itself, so there is nothing to send. */
  here: boolean;
  version: string;
}

/** A newer version of Tassei. */
export interface Update {
  version: string;
  size: number;
  page: string;
}

export interface Drive {
  path: string;
  name: string;
  total: number;
  free: number;
  removable: boolean;
}

export interface Planned {
  id: string;
  title: string;
  folder: string;
  size: number;
  state: "new" | "same" | "different" | "too_big" | "missing" | "no_folder";
}

export interface Plan {
  items: Planned[];
  free: number | null;
}

export interface Report {
  copied: number;
  folder: string;
  already_there: number;
  kept: string[];
  failed: [string, string][];
  stopped: boolean;
}

export interface Progress {
  task: "scan" | "lists" | "patch" | "copy" | "update";
  done: number;
  total: number;
}

export interface Achievements {
  points: number;
  softcore_points: number;
  games: { game_id: number; title: string; system_name: string; icon: string; earned: number; total: number; award: string | null; last: string | null }[];
  recent: {
    id: number;
    title: string;
    description: string;
    points: number;
    hardcore: boolean;
    badge: string;
    game_id: number;
    game_title: string;
    system_name: string;
    date: string;
  }[];
}

export interface Achievement {
  id: number;
  title: string;
  description: string;
  points: number;
  badge: string;
  date: string | null;
}

export const api = {
  start: () => invoke<Snapshot>("start"),
  connect: (name: string, key: string) => invoke<Settings>("connect", { name, key }),
  disconnect: () => invoke<Settings>("disconnect"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  scan: (fresh: boolean) => invoke<Snapshot>("scan_games", { fresh }),
  /** Everything that can be patched, or null while that isn't known. */
  offers: () => invoke<Offer[] | null>("offers"),
  /** How many people have played these games. `next` is null once all are in. */
  players: (system: string, games: number[], ask: boolean) =>
    invoke<{ players: Record<number, number>; next: number | null }>("players", { system, games, ask }),
  popular: () => invoke<Popular | null>("popular_games"),
  removeCopy: (id: string, handheld: string | null, card: string | null) =>
    invoke<Snapshot>("remove_copy", { id, handheld, card }),
  drives: () => invoke<Drive[]>("drives"),
  unreadableCards: () => invoke<string[]>("unreadable_cards"),
  cardLayout: (path: string) => invoke<{ systems: number; preset: string } | null>("card_layout", { path }),
  addHandheld: (name: string, path: string, layout: Layout) =>
    invoke<Settings>("add_handheld", { name, path, layout }),
  findEmulators: () => invoke<EmulatorSetup[]>("find_emulators"),
  addEmulator: (folder: string) => invoke<EmulatorSetup[]>("add_emulator", { folder }),
  androidRetroArch: (storage: string, name: string) =>
    invoke<EmulatorSetup | null>("android_retroarch", { storage, package: name }),
  androidCores: (files: string[]) => invoke<string[]>("android_cores", { files }),
  connected: () => invoke<(string | null)[]>("connected"),
  preview: (ids: string[], handheld: string, card: string) =>
    invoke<Plan>("preview", { ids, handheld, card }),
  send: (ids: string[], offer: Offer | null, handheld: string, card: string, replace: boolean) =>
    invoke<{ report: Report; games: Game[]; sent: Sent; made: string | null }>("send", { ids, offer, handheld, card, replace }),
  patchHere: (offer: Offer) => invoke<[made: string, games: Game[]]>("patch_here", { offer }),
  romFolders: (drives: string[]) => invoke<{ root: string; systems: number }[]>("rom_folders", { drives }),
  subfolders: (path: string) => invoke<string[]>("subfolders", { path }),
  achievements: (fresh: boolean) => invoke<Achievements | null>("achievements", { fresh }),
  gameAchievements: (gameId: number, earned: number) =>
    invoke<Achievement[]>("game_achievements", { gameId, earned }),
  /** Asks at most once a day, or now when `fresh`. */
  findUpdate: (fresh: boolean) => invoke<Update | null>("find_update", { fresh }),
  /** Gives the downloaded file. On Windows the app closes instead and the new version opens. */
  getUpdate: () => invoke<string>("get_update"),
  stop: (task: "scan" | "send" | "update") => invoke<void>("stop", { task }),
};

/** The app fetches the picture once and then serves its own copy. */
export const picture = (path: string) =>
  convertFileSrc("", "picture").replace(/\/$/, "") + path;

export function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * The date only, in the user's own form. The server writes its times in UTC, either as
 * "2026-12-31 13:00:00" or with the time zone, as "2026-12-31T13:00:00+00:00".
 */
export const day = (date: string) =>
  new Date(/(Z|[+-]\d\d:?\d\d)$/.test(date) ? date : `${date.replace(" ", "T")}Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
