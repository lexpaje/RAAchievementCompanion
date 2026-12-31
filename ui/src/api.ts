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
  patches: number | null;
  patchable: boolean;
  made_from: string | null;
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
}

export interface Settings {
  rom_folders: string[];
  output_folder: string;
  card_folder: string;
  system_folders: Record<string, string>;
  handhelds: Handheld[];
  account: { name: string; ulid: string } | null;
  setup_done: boolean;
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
  games: Game[];
  problems: string[];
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
  state: "new" | "same" | "different" | "too_big" | "missing";
}

export interface Plan {
  items: Planned[];
  free: number | null;
}

export interface Report {
  copied: number;
  already_there: number;
  kept: string[];
  failed: [string, string][];
  stopped: boolean;
}

export interface Progress {
  task: "scan" | "lists" | "check" | "patch" | "copy";
  done: number;
  total: number;
}

export const api = {
  start: () => invoke<Snapshot>("start"),
  connect: (name: string, key: string) => invoke<Settings>("connect", { name, key }),
  disconnect: () => invoke<Settings>("disconnect"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  scan: (fresh: boolean) => invoke<Snapshot>("scan_games", { fresh }),
  checkPatches: () => invoke<Game[]>("check_patches"),
  patches: (system: string, gameId: number) => invoke<Patch[]>("patches", { system, gameId }),
  searchHacks: (text: string, system: string | null) =>
    invoke<Hack[]>("search_hacks", { text, system }),
  drives: () => invoke<Drive[]>("drives"),
  addHandheld: (name: string, path: string) => invoke<Settings>("add_handheld", { name, path }),
  connected: () => invoke<(string | null)[]>("connected"),
  preview: (ids: string[], card: string) => invoke<Plan>("preview", { ids, card }),
  send: (ids: string[], patch: Patch | null, card: string, replace: boolean) =>
    invoke<{ report: Report; games: Game[] }>("send", { ids, patch, card, replace }),
  stop: (task: "scan" | "check" | "send") => invoke<void>("stop", { task }),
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

export const labels: Record<Status, string> = {
  achievements: "Achievements",
  other_version: "Achievements with another version",
  unverified: "Achievements, file not checked",
  no_achievements: "No achievements",
  not_recognised: "Not recognised",
  not_checked: "Not checked yet",
};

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
