import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, count, type Game, type Progress } from "./api";
import { Castle, type Score } from "./Castle";
import { Details } from "./Details";
import type { Sending } from "./App";
import { Icon } from "./Icon";
import { List } from "./List";
import { Blocks } from "./Blocks";
import { Arrow, Glass, Star } from "./Pixels";
import type { Runs } from "./PlayWith";

const filters = {
  all: "All games",
  achievements: "With achievements",
  none: "No achievements",
  unknown: "Not recognised",
  patched: "Patched",
};
type Filter = keyof typeof filters;

function matches(g: Game, f: Filter) {
  switch (f) {
    case "all":
      return true;
    case "achievements":
      return ["achievements", "other_version", "unverified"].includes(g.status);
    case "none":
      return g.status === "no_achievements";
    case "unknown":
      return g.status === "not_recognised";
    case "patched":
      return g.made_from !== null;
  }
}

/** Achievements earned so far, by RetroAchievements game id. */
export type Scores = Map<number, Score>;

export function scoreOf(g: Game, scores: Scores): Score | null {
  if (g.status !== "achievements" && g.status !== "unverified") return null;
  const total = g.achievements;
  return (g.game_id !== null && scores.get(g.game_id)) || (total ? { earned: 0, total } : null);
}

const words = ["", "last", "last two", "last three", "last four", "last five", "last six", "last seven", "last eight", "last nine", "last ten"];
function cheer(g: Game, s: Score | null): string {
  if (!s) {
    if (g.status === "other_version") return "Achievements for another version";
    if (g.status === "not_checked") return "Connect RetroAchievements in Settings";
    return g.status === "not_recognised" ? "Not recognised" : "No achievements for this one";
  }
  const left = s.total - s.earned;
  if (left <= 0) return "Every window is lit";
  if (!s.earned) return "Earn one to light the first window";
  return left <= 10 ? `Light the ${words[left]} window${left === 1 ? "" : "s"}` : `${left} windows to light`;
}

export function Games(props: {
  games: Game[];
  scores: Scores;
  hasKey: boolean;
  scanning: boolean;
  progress: Progress | null;
  picker: ReactNode;
  target: ReactNode;
  handheld: string | null;
  on: Runs;
  onSend: (s: Sending) => void;
  onFolder: () => void;
  /** A game to open first. */
  first: string | null;
}) {
  const { games, scores, scanning, progress } = props;
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [system, setSystem] = useState("");
  const [current, setCurrent] = useState(props.first);
  // Small windows show either the list or the chosen game.
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const search = useDeferredValue(text.trim().toLowerCase());

  const present = useMemo(() => {
    const names = new Map(games.map((g) => [g.system, g.system_name]));
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [games]);
  const shown = useMemo(
    () =>
      games.filter(
        (g) =>
          matches(g, filter) &&
          (!system || g.system === system) &&
          (!search || `${g.title} ${g.file}`.toLowerCase().includes(search)),
      ),
    [games, filter, system, search],
  );
  const chosen = shown.find((g) => g.id === current) ?? shown[0];
  const available = (Object.keys(filters) as Filter[]).filter(
    (f) => f !== "patched" || games.some((g) => g.made_from),
  );
  useEffect(() => {
    if (!open) return;
    const back = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false);
    };
    addEventListener("keydown", back);
    return () => removeEventListener("keydown", back);
  }, [open]);

  const toggle = (id: string) =>
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const stopPicking = () => {
    setPicking(false);
    setPicked(new Set());
  };

  if (!games.length) {
    return (
      <div className="center">
        {scanning ? (
          <Working progress={progress} />
        ) : (
          <>
            <h1>No games yet</h1>
            <p>Choose the folder where you keep your own games. They are only read, never changed.</p>
            <button className="main" onClick={props.onFolder}>
              Choose folder
            </button>
          </>
        )}
      </div>
    );
  }

  const score = chosen ? scoreOf(chosen, scores) : null;
  return (
    <div className={open && chosen ? "games open" : "games"}>
      <header className="scene">
        <Castle castles={[score ?? { earned: 0, total: 0 }]} />
        {chosen && (
          <div className="hero">
            <h1 className={chosen.title.length <= 14 ? "big" : chosen.title.length <= 36 ? "" : "small"}>{chosen.title}</h1>
            {score && (
              <p className="score">
                {score.earned}/{score.total}
              </p>
            )}
            <p className="cheer">{cheer(chosen, score)}</p>
          </div>
        )}
      </header>
      <section className="browse">
        <header>
          <label className="search">
            <Glass />
            <input
              type="search"
              placeholder="Search"
              aria-label="Search games"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            {available.map((f) => (
              <option key={f} value={f}>
                {filters[f]}
              </option>
            ))}
          </select>
          <select aria-label="System" value={system} onChange={(e) => setSystem(e.target.value)}>
            <option value="">All systems</option>
            {present.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button className="link" onClick={() => (picking ? stopPicking() : setPicking(true))}>
            {picking ? "Cancel" : "Select"}
          </button>
        </header>
        {scanning && <Working progress={progress} small />}
        {shown.length ? (
          <List
            items={shown}
            label="Games"
            id={(g) => g.id}
            selected={picking ? null : chosen.id}
            onFocus={(g) => !picking && setCurrent(g.id)}
            onOpen={(g) => {
              if (picking) return toggle(g.id);
              setCurrent(g.id);
              setOpen(true);
            }}
            lead={
              picking
                ? (g) => (
                    <input
                      type="checkbox"
                      tabIndex={-1}
                      aria-label={`Select ${g.title}`}
                      checked={picked.has(g.id)}
                      onChange={() => toggle(g.id)}
                    />
                  )
                : undefined
            }
          >
            {(g) => <GameRow game={g} score={scoreOf(g, scores)} />}
          </List>
        ) : (
          <p className="empty">
            Nothing matches.{" "}
            <button
              className="link"
              onClick={() => {
                setText("");
                setSystem("");
                setFilter("all");
              }}
            >
              Show all games
            </button>
          </p>
        )}
        {picking && (
          <footer>
            <button className="link" onClick={() => setPicked(new Set(shown.map((g) => g.id)))}>
              Select all {shown.length.toLocaleString()}
            </button>
            <span className="grow" />
            {props.picker}
            <button
              className="main"
              disabled={!picked.size}
              onClick={() => {
                props.onSend({ ids: [...picked], patch: null, title: count(picked.size, "game"), icon: null, system: null });
                stopPicking();
              }}
            >
              Send {picked.size || ""}
            </button>
          </footer>
        )}
      </section>
      {chosen && !picking && (
        <Details
          key={chosen.id}
          game={chosen}
          hasKey={props.hasKey}
          target={props.target}
          handheld={props.handheld}
          on={props.on}
          onSend={props.onSend}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function GameRow({ game: g, score }: { game: Game; score: Score | null }) {
  const done = score && score.earned >= score.total;
  return (
    <>
      <Arrow />
      <Icon path={g.icon} />
      <b className="name">{g.title}</b>
      <small className="where">
        {g.system_name}
        {g.made_from ? ", patched" : g.tags && ` ${g.tags}`}
      </small>
      {score ? (
        <span className="number" title={g.by_name ? "Identified by file name only" : undefined}>
          {done && <Star />}
          {score.earned}/{score.total}
          <span className="sr">{done ? " achievements, finished" : " achievements"}</span>
        </span>
      ) : (
        <small className="number">
          {{ other_version: "other version", not_recognised: "not recognised", not_checked: "not checked" }[
            g.status as string
          ] ?? "none"}
        </small>
      )}
    </>
  );
}

function Working({ progress: p, small }: { progress: Progress | null; small?: boolean }) {
  const naming = p?.task === "lists";
  return (
    <div className={small ? "working small" : "working"}>
      {!small && <h1>{naming ? "Naming your games" : "Reading your games"}</h1>}
      <Blocks label="Reading your games" done={p?.done} total={p?.total} />
      {small ? (
        <span>{naming ? "Updating names" : "Looking for changes"}</span>
      ) : (
        <p>
          {p && !naming ? `${p.done.toLocaleString()} of ${p.total.toLocaleString()}. ` : ""}
          The first time can take a few minutes. Your files are only read, never changed.
        </p>
      )}
      <button className="link" onClick={() => api.stop("scan")}>
        Stop
      </button>
    </div>
  );
}
