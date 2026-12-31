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
  /** The patch it was made with; the name usually holds the author. */
  patch: string | null;
  error: string | null;
}

export interface Patch {
  system: string;
  game_id: number;
  game_title: string;
  md5: string;
  name: string;
  url: string;
  kind: "translation" | "hack" | "bonus" | "fix" | "other";
  language: string | null;
  made: boolean;
}

export interface Hack {
  game_id: number;
  title: string;
  system: string;
  system_name: string;
  achievements: number;
  points: number;
  icon: string | null;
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
  output_folder: string;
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

export interface Snapshot {
  settings: Settings;
  has_key: boolean;
  systems: System[];
  layouts: Preset[];
  games: Game[];
  problems: string[];
  /** The app runs on the handheld itself, so there is nothing to send. */
  here: boolean;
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
  task: "scan" | "lists" | "patch" | "copy";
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
  patches: (system: string, gameId: number) => invoke<Patch[]>("patches", { system, gameId }),
  hacks: () => invoke<Hack[]>("search_hacks", { text: "", system: null }),
  original: (patch: Patch) => invoke<{ name: string | null; owned: boolean | null }>("original", { patch }),
  drives: () => invoke<Drive[]>("drives"),
  unreadableCards: () => invoke<string[]>("unreadable_cards"),
  cardLayout: (path: string) => invoke<{ systems: number; preset: string } | null>("card_layout", { path }),
  addHandheld: (name: string, path: string, layout: Layout) =>
    invoke<Settings>("add_handheld", { name, path, layout }),
  findEmulators: () => invoke<EmulatorSetup[]>("find_emulators"),
  addEmulator: (folder: string) => invoke<EmulatorSetup[]>("add_emulator", { folder }),
  androidRetroArch: (storage: string, name: string) =>
    invoke<EmulatorSetup | null>("android_retroarch", { storage, package: name }),
  connected: () => invoke<(string | null)[]>("connected"),
  preview: (ids: string[], handheld: string, card: string) =>
    invoke<Plan>("preview", { ids, handheld, card }),
  send: (ids: string[], patch: Patch | null, handheld: string, card: string, replace: boolean) =>
    invoke<{ report: Report; games: Game[] }>("send", { ids, patch, handheld, card, replace }),
  patchHere: (patch: Patch) => invoke<Game[]>("patch_here", { patch }),
  romFolders: (drives: string[]) => invoke<{ root: string; systems: number }[]>("rom_folders", { drives }),
  subfolders: (path: string) => invoke<string[]>("subfolders", { path }),
  achievements: (fresh: boolean) => invoke<Achievements | null>("achievements", { fresh }),
  gameAchievements: (gameId: number, earned: number) =>
    invoke<Achievement[]>("game_achievements", { gameId, earned }),
  stop: (task: "scan" | "send") => invoke<void>("stop", { task }),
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

/** The date only, in the user's own form. The server's times are in UTC. */
export const day = (date: string) =>
  new Date(`${date.replace(" ", "T")}Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function patchTitle(p: Patch): string {
  switch (p.kind) {
    case "translation":
      return p.language ? `${p.language} translation` : "Translation";
    case "bonus":
      return `Bonus set: ${/\[Subset - (.+)\]/.exec(p.game_title)?.[1] ?? p.game_title}`;
    case "fix":
      return "Fixed version";
    case "hack":
      return "Hack";
    default:
      return "Patched version";
  }
}
