import { useEffect, useRef, useState } from "react";
import { api, count, day, type Achievement, type Achievements } from "./api";
import { Badge } from "./Badge";
import { Hints } from "./device";
import { Castle } from "./Castle";
import { Icon } from "./Icon";
import { Star } from "./Pixels";

type Played = Achievements["games"][number];
interface Shown extends Achievement {
  game: string;
}
const MORE = 20;
/** Badges shown for one game before the rest is only counted. */
const BADGES = 60;

/** The player's points, their games with every badge, and the unlock they are looking at. */
export function Mine(props: {
  mine: Achievements | null;
  problem: string | null;
  hasKey: boolean;
  onGames: () => void;
  onSettings: () => void;
}) {
  const { mine } = props;
  const [some, setSome] = useState(MORE);
  const [picked, setPicked] = useState<Shown | null>(null);
  const played = (mine?.games ?? [])
    .filter((g) => g.earned > 0)
    .sort((a, b) => (b.last ?? "").localeCompare(a.last ?? ""));

  if (!props.hasKey || !mine || !played.length) {
    return (
      <div className="fill">
        <header className="scene">
          <Castle castles={[{ earned: 0, total: 40 }]} />
        </header>
        <div className="center">
          <h1>{props.hasKey && !mine ? "Reading your achievements" : "Your first window is waiting"}</h1>
          {props.hasKey && !mine ? (
            <p>{props.problem ? `${props.problem}.` : "One moment…"}</p>
          ) : (
            <p>
              Achievements are goals in old games, such as beating a boss without a hit. Each one you earn lights a window
              here.
            </p>
          )}
          {props.hasKey ? (
            mine && (
              <button className="main" onClick={props.onGames}>
                Choose a game
              </button>
            )
          ) : (
            <button className="main" onClick={props.onSettings}>
              Connect RetroAchievements
            </button>
          )}
        </div>
      </div>
    );
  }

  const latest = mine.recent[0];
  const shown: Shown | null = picked ?? (latest ? { ...latest, game: latest.game_title } : null);
  const total = played.reduce((n, g) => n + g.earned, 0);
  return (
    <div className="fill">
      <header className="scene">
        <Castle castles={played.slice(0, 3)} place="row" />
        <div className="hero">
          <h1 className="big gold">{(mine.points + mine.softcore_points).toLocaleString()}
            <span className="unit"> points</span>
          </h1>
          <p className="cheer">
            points from {count(total, "achievement")}
            <br />
            in {count(played.length, "game")}
          </p>
        </div>
      </header>
      <section className="shelf" aria-label="Your games">
        {played.slice(0, some).map((g) => (
          <GameBadges key={g.game_id} game={g} picked={shown} onPick={setPicked} />
        ))}
        {some < played.length && <End onSeen={() => setSome((n) => n + MORE)} />}
      </section>
      {shown && (
        <footer className="frame thin line" aria-live="polite">
          <Badge of={shown} />
          <span className="what">
            <b>{shown.title}</b>
            <span>{shown.description}</span>
          </span>
          <span className="what end">
            <b className="gold">{count(shown.points, "point")}</b>
            <span>
              {shown.game}
              {shown.date ? `, ${day(shown.date)}` : ", not earned yet"}
            </span>
          </span>
        </footer>
      )}
      <Hints a="Look" />
    </div>
  );
}

/** Calls back when it scrolls into view. */
function useSeen(onSeen: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    const watch = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && seen.current());
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  return box;
}
const End = ({ onSeen }: { onSeen: () => void }) => <div ref={useSeen(onSeen)} className="sr" />;

function GameBadges(props: {
  game: Played;
  picked: Shown | null;
  onPick: (a: Shown) => void;
}) {
  const { game: g } = props;
  const [all, setAll] = useState<Achievement[] | null>(null);
  const asked = useRef(false);
  const box = useSeen(() => {
    if (asked.current) return;
    asked.current = true;
    api.gameAchievements(g.game_id, g.earned).then(setAll, () => {});
  });
  const done = g.earned >= g.total;
  const sorted = all && [...all.filter((a) => a.date), ...all.filter((a) => !a.date)];
  return (
    <div className="played" ref={box}>
      <Icon path={g.icon || null} />
      <span className="what">
        <b>{g.title}</b>
        <span className="line">
          {done && <Star />}
          {done ? "Finished" : `${g.earned} of ${g.total}`}
        </span>
      </span>
      <div className="badges">
        {sorted
          ? sorted.slice(0, BADGES).map((a) => (
              <button
                key={a.id}
                className={props.picked?.id === a.id ? "on" : ""}
                aria-label={`${a.title}${a.date ? "" : ", not earned yet"}`}
                onClick={() => props.onPick({ ...a, game: g.title })}
                onFocus={() => props.onPick({ ...a, game: g.title })}
              >
                {a.date ? <Badge of={a} size={24} /> : <i />}
              </button>
            ))
          : Array.from({ length: Math.min(g.total, BADGES) }, (_, i) => <i key={i} className={i < g.earned ? "full" : ""} />)}
        {g.total > BADGES && <small>and {g.total - BADGES} more</small>}
      </div>
    </div>
  );
}
