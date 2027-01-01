import { createContext, useContext, useEffect, useState } from "react";
import { api, type Achievement, type Achievements, type Game, type Handheld, type Offer, type Settings, type Snapshot, type System } from "./api";
import type { EmuState } from "./Emulators";
import type { Card, FlowControl } from "./flow";
import type { Info, Scores } from "./model";
import type { Updates } from "./updates";

export type View = "games" | "discover" | "popular" | "mine" | "settings";
export type Setting = "folder" | "account" | "add" | "emus" | "buttons" | "screens" | "intro" | "updates" | "report" | "about" | `hand:${string}`;

/** What every screen can see and do. */
export interface App {
  state: Snapshot;
  change: (part: Partial<Snapshot>) => void;
  save: (s: Settings) => Promise<void>;
  /** null while it isn't known what can be patched. */
  offers: Offer[] | null;
  info: Map<string, Info>;
  mine: Achievements | null;
  mineProblem: string | null;
  scores: Scores;
  /** The systems the user has games for. */
  owned: System[];
  scanning: boolean;
  scan: (fresh?: boolean) => void;
  chooseFolder: () => Promise<boolean>;
  /** The handheld that games go to, and its card while that is in. */
  hand: Handheld | null;
  card: Card | null;
  cards: (Card | null)[];
  chooseHand: (name: string) => void;
  isOn: (g: Game) => boolean;
  emus: EmuState;
  flow: FlowControl;
  updates: Updates;
  view: View;
  /** The page covers the list, on small screens. */
  open: boolean;
  setOpen: (yes: boolean) => void;
  go: (view: View) => void;
  goSetting: (s: Setting) => void;
  setting: Setting;
  selected: string | null;
  select: (id: string) => void;
  /** The game that showGame was last asked for. */
  sought: { id: string } | null;
  /** Goes to a game, whatever is on the screen now. */
  showGame: (id: string) => void;
  startIntro: () => void;
}
const Context = createContext<App | null>(null);
export const AppProvider = Context.Provider;
export const useApp = () => useContext(Context)!;

const known = new Map<string, Achievement[]>();
/** A game's achievements, asked for only once someone stays on it. null while they are on their way. */
export function useAchievements(game: number | null, earned: number): Achievement[] | null {
  const { has_key } = useApp().state;
  const id = `${game} ${earned}`;
  const [all, setAll] = useState<{ id: string; list: Achievement[] } | null>(null);
  useEffect(() => {
    if (!game || !has_key || known.has(id)) return;
    let live = true;
    const timer = setTimeout(
      () =>
        api.gameAchievements(game, earned).then(
          (list) => (known.set(id, list), live && setAll({ id, list })),
          () => live && setAll({ id, list: [] }),
        ),
      400,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, has_key]);
  if (!game || !has_key) return [];
  return known.get(id) ?? (all?.id === id ? all.list : null);
}
