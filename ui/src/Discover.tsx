import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, count, type Achievement, type Game, type Hack, type System } from "./api";
import { Badge } from "./Badge";
import { Castle } from "./Castle";
import { Hints, useBack } from "./device";
import { Details } from "./Details";
import type { Sending } from "./App";
import { Icon } from "./Icon";
import { List } from "./List";
import { Arrow, Glass } from "./Pixels";
import type { Runs } from "./PlayWith";

interface Row extends Hack {
  /** A game the user has whose name the hack starts with. */
  from: Game | null;
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Hacks named after a game the user has come first; those are the easiest to say yes to. */
function match(hacks: Hack[], games: Game[]): Row[] {
  const owned = new Map<string, Game>();
  for (const g of games) if (!g.made_from) owned.set(`${g.system} ${key(g.title)}`, g);
  const rows = hacks.map((h) => {
    const words = key(h.title).split(" ");
    for (let n = words.length; n > 0; n--) {
      const from = owned.get(`${h.system} ${words.slice(0, n).join(" ")}`);
      if (from) return { ...h, from };
    }
    return { ...h, from: null };
  });
  return [...rows.filter((r) => r.from), ...rows.filter((r) => !r.from)];
}

export function Discover(props: {
  games: Game[];
  systems: System[];
  hasKey: boolean;
  scanning: boolean;
  here: boolean;
  target: ReactNode;
  handheld: string | null;
  on: Runs;
  onSend: (s: Sending) => void;
  onSettings: () => void;
}) {
  const { games, scanning } = props;
  const [text, setText] = useState("");
  const [system, setSystem] = useState("");
  const [hacks, setHacks] = useState<Hack[] | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const search = useDeferredValue(key(text));
  useBack(open, () => setOpen(false));

  useEffect(() => {
    if (!scanning) api.hacks().then(setHacks, () => setHacks([]));
  }, [scanning]);
  const rows = useMemo(() => match(hacks ?? [], games), [hacks, games]);
  const present = props.systems.filter((s) => hacks?.some((h) => h.system === s.id));
  const shown = rows.filter((h) => (!system || h.system === system) && (!search || key(h.title).includes(search)));
  const chosen = shown.find((h) => h.game_id === current) ?? shown[0];

  if (!props.hasKey || !hacks?.length) {
    const busy = props.hasKey && (scanning || !hacks);
    return (
      <div className="center">
        <h1>New games from old ones</h1>
        <p>A hack is a fan-made version of an old game. The app makes it from the original in your ROM folder.</p>
        {busy ? (
          <p>Looking for hacks…</p>
        ) : props.hasKey ? (
          <p>There are no hacks for the systems in your ROM folder yet.</p>
        ) : (
          <button className="main" onClick={props.onSettings}>
            Connect RetroAchievements
          </button>
        )}
      </div>
    );
  }
  return (
    <div className={open && chosen ? "games open" : "games"}>
      <header className="scene">
        <Castle castles={[{ earned: 0, total: chosen?.achievements ?? 0 }]} />
        {chosen && (
          <div className="hero">
            <h1 className={chosen.title.length <= 14 ? "big" : chosen.title.length <= 36 ? "" : "small"}>{chosen.title}</h1>
            <p className="score">{chosen.achievements} to earn</p>
            <p className="cheer">A hack is a fan-made version of an old game.</p>
          </div>
        )}
      </header>
      <section className="browse">
        <header>
          <label className="search">
            <Glass />
            <input type="search" placeholder="Search" aria-label="Search hacks" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <span className="grow" />
          <select aria-label="System" value={system} onChange={(e) => setSystem(e.target.value)}>
            <option value="">All systems</option>
            {present.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </header>
        {chosen ? (
          <List
            items={shown}
            label="Hacks"
            id={(h) => h.game_id}
            selected={chosen.game_id}
            onFocus={(h) => setCurrent(h.game_id)}
            onOpen={(h) => {
              setCurrent(h.game_id);
              setOpen(true);
            }}
          >
            {(h) => (
              <>
                <Arrow />
                {h.from ? (
                  <span className="from">
                    <Icon path={h.from.icon} />
                    <small>{h.from.title}</small>
                    <Arrow plain />
                  </span>
                ) : (
                  <small className="from">{h.system_name}</small>
                )}
                <Icon path={h.icon} />
                <b className="name">{h.title}</b>
                <span className="number">
                  {h.achievements}
                  <span className="sr"> achievements</span>
                </span>
              </>
            )}
          </List>
        ) : (
          <p className="empty">Nothing matches.</p>
        )}
      </section>
      {chosen && (
        <Details
          key={chosen.game_id}
          hack={chosen}
          hasKey
          here={props.here}
          target={props.target}
          handheld={props.handheld}
          on={props.on}
          onSend={props.onSend}
          onClose={() => setOpen(false)}
        />
      )}
      {open ? <Hints a="Choose" b="Back" /> : <Hints a="Open" x="Search" y="System" />}
    </div>
  );
}

/** A taste of what there is to earn. */
export function Taste({ game }: { game: number }) {
  const [some, setSome] = useState<Achievement[]>([]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        api.gameAchievements(game, 0).then(
          (all) => {
            // From easy to hard: the lowest, the middle and the highest number of points.
            const by = [...all].sort((a, b) => a.points - b.points);
            const pick = by.length > 3 ? [by[0], by[by.length >> 1], by[by.length - 1]] : by;
            if (live) setSome(pick);
          },
          () => {},
        ),
      500,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [game]);
  if (!some.length) return null;
  return (
    <div className="taste">
      <p className="label">Some of its achievements</p>
      {some.map((a) => (
        <div className="line" key={a.id}>
          <Badge of={a} />
          <span className="what">
            <b>{a.title}</b>
            <small>{a.description}</small>
          </span>
          <span className="number gold" aria-label={count(a.points, "point")}>
            {a.points}
          </span>
        </div>
      ))}
    </div>
  );
}
