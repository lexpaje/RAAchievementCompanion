import { Search } from "lucide-react";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { api, count, labels, type Game, type Patch, type Progress, type System } from "./api";
import { Details } from "./Details";
import { Icon } from "./Icon";
import { List } from "./List";
import type { Runs } from "./PlayWith";

const filters = {
  all: "All",
  achievements: "Achievements",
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

export function Games(props: {
  games: Game[];
  systems: System[];
  hasKey: boolean;
  scanning: boolean;
  progress: Progress | null;
  picker: ReactNode;
  on: Runs;
  onSend: (ids: string[], patch: Patch | null, title: string) => void;
  onSettings: () => void;
}) {
  const { games, scanning, progress } = props;
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [system, setSystem] = useState("");
  const [open, setOpen] = useState<string | null>(null);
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
  const chosen = games.find((g) => g.id === open);
  const available = (Object.keys(filters) as Filter[]).filter(
    (f) => f !== "patched" || games.some((g) => g.made_from),
  );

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
            <h1>No games found</h1>
            <p className="quiet">Check that the right ROM folder is chosen in Settings.</p>
            <button className="main" onClick={props.onSettings}>
              Open Settings
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={chosen ? "split open" : "split"}>
      <section className="browse">
        <header>
          <label className="search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              placeholder={`Search ${count(games.length, "game")}`}
              aria-label="Search games"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <select aria-label="System" value={system} onChange={(e) => setSystem(e.target.value)}>
            <option value="">All systems</option>
            {present.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button className="plain" onClick={() => (picking ? stopPicking() : setPicking(true))}>
            {picking ? "Cancel" : "Select"}
          </button>
        </header>
        <div className="tabs" role="group" aria-label="Show">
          {available.map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {filters[f]}
            </button>
          ))}
        </div>
        {scanning && <Working progress={progress} small />}
        {shown.length ? (
          <List
            items={shown}
            label="Games"
            id={(g) => g.id}
            selected={picking ? null : open}
            onOpen={(g) => (picking ? toggle(g.id) : setOpen(g.id))}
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
            {(g) => <GameRow game={g} />}
          </List>
        ) : (
          <p className="empty quiet">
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
                props.onSend([...picked], null, count(picked.size, "game"));
                stopPicking();
              }}
            >
              Send {picked.size || ""} to handheld
            </button>
          </footer>
        )}
      </section>
      {chosen && (
        <Details
          key={chosen.id}
          game={chosen}
          hasKey={props.hasKey}
          picker={props.picker}
          on={props.on}
          onSend={props.onSend}
          onSettings={props.onSettings}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

export function GameRow({ game: g }: { game: Game }) {
  return (
    <>
      <Icon path={g.icon} title={g.title} />
      <span className="what">
        <b>{g.title}</b>
        <small>
          {g.system_name}
          {g.made_from && " · Patched"}
          {g.tags && ` · ${g.tags}`}
        </small>
      </span>
      <span className={`status ${g.status}`} title={g.by_name ? "Identified by file name only" : undefined}>
        {labels[g.status]}
      </span>
    </>
  );
}

function Working({ progress: p, small }: { progress: Progress | null; small?: boolean }) {
  const naming = p?.task === "lists";
  return (
    <div className={small ? "working small" : "working"}>
      {!small && <h1>{naming ? "Naming your games" : "Reading your games"}</h1>}
      <progress value={p?.done} max={p?.total || 1} aria-label="Reading your games" />
      {small ? (
        <span className="quiet">{naming ? "Updating names" : "Looking for changes"}</span>
      ) : (
        <p className="quiet">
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
