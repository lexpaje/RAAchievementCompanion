import { useEffect, useRef, useState } from "react";
import { count, day, type Achievement } from "./api";
import { Nav } from "./App";
import { useAchievements, useApp } from "./context";
import { device, enterPage, useLook, usingButtons } from "./device";
import { Next, ScoreBlock, Achieve } from "./GamePage";
import { Badge, Cells, Cup, Drawn, Go, Head, I, Icon, ListHints, Page, Points, Star, drawnBadges } from "./kit";
import { doneIn, scoreOf, type Scores } from "./model";

type Played = Scores extends Map<number, infer G> ? G : never;
type Chosen = { game: Played; badge: Achievement | null };
const MORE = 12;
/** Finished games shown before the rest is asked for, so that the ones being played stay in sight. */
const SHELF = 12;

/** The player's totals, the games they finished, and the badges of those they are playing. */
export function Mine() {
  const { mine, mineProblem, state, scores, goSetting, showGame, go, setOpen } = useApp();
  const look = useLook();
  const [some, setSome] = useState(MORE);
  const [every, setEvery] = useState(false);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const played = (mine?.games ?? []).filter((g) => g.earned > 0).sort((a, b) => (b.last ?? "").localeCompare(a.last ?? ""));
  const done = played.filter(doneIn).sort((a, b) => Number(doneIn(b) === "hard") - Number(doneIn(a) === "hard"));
  const mastered = done.filter((g) => doneIn(g) === "hard").length;
  const playing = played.filter((g) => !doneIn(g));

  if (!played.length) {
    const first = state.games.find((g) => g.status === "achievements" && !g.made_from && scoreOf(g, scores));
    const waiting = state.has_key && !mine;
    const [title, text, does, act]: [string, string, string, (() => void) | null] = !state.has_key
      ? ["Not connected yet", "Connect RetroAchievements to see the achievements you have earned.", "Connect RetroAchievements", () => goSetting("account")]
      : waiting
        ? ["Reading your achievements", mineProblem ? `${mineProblem}.` : "One moment…", "", null]
        : first
          ? ["No achievements yet", `${first.title} is in your folder and has ${count(first.achievements, "achievement")} to earn.`, `Show ${first.title}`, () => showGame(first.id)]
          : ["No achievements yet", "Play a game with achievements, signed in to RetroAchievements in your emulator.", "Show my games", () => go("games")];
    return (
      <>
        <div className="left">
          <Nav />
          <div className="mt">
            <h1>{title}</h1>
            <p>{text}</p>
            {act && (
              <Go look="lt" onClick={act}>
                {does}
              </Go>
            )}
          </div>
          <ListHints of={act ? [["A", does]] : []} />
        </div>
        <Page top={<h1 className="s">On this screen</h1>}>
          <div className="bdx">
            {(["star", "cup", "crown"] as const).map((k) => (
              <span className="bd" key={k}>
                <Drawn of={drawnBadges[k]} />
              </span>
            ))}
          </div>
          <p className="tip big">The badges you have earned, the games you have finished, and what is left to earn in each game.</p>
        </Page>
      </>
    );
  }

  const last = mine!.recent[0];
  const at: Chosen = chosen ?? { game: played.find((g) => g.game_id === last?.game_id) ?? played[0], badge: last ? { ...last } : null };
  const choose = (c: Chosen) => setChosen(c);
  const openIt = (c: Chosen) => (choose(c), setOpen(true), usingButtons() && enterPage());
  const shelf = !device ? (!look.name.includes("nar") ? SHELF : look.solo ? 6 : 4) : look.solo ? 6 : look.bars ? 8 : 5;
  const n = look.name === "win fhd" ? 14 : look.name === "and duo1" ? 12 : look.name === "win" ? 9 : 7;
  const earned = played.reduce((sum, g) => sum + g.earned, 0);
  return (
    <>
      <div className="left">
        <Nav />
        <div className="tot">
          <span>
            <b>{(mine!.points + mine!.softcore_points).toLocaleString()}</b> points
          </span>
          <span>
            <b>{earned.toLocaleString()}</b> {earned === 1 ? "achievement" : "achievements"}
          </span>
          <span>
            <b>{played.length.toLocaleString()}</b> {played.length === 1 ? "game" : "games"}
          </span>
        </div>
        <div className="lw">
          <div className="rows mine">
            {done.length > 0 && (
              <>
                <div className="gh">
                  <b>Finished</b>{" "}
                  <span>
                    {[mastered && `${mastered.toLocaleString()} mastered`, done.length > mastered && `${(done.length - mastered).toLocaleString()} completed`]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </div>
                <div className="shelf">
                  {done.slice(0, every ? done.length : shelf).map((g, i) => (
                    <button
                      key={g.game_id}
                      className={at.game.game_id === g.game_id && !at.badge ? "on" : ""}
                      aria-label={`${g.title}, ${doneIn(g) === "hard" ? "mastered" : "completed"}`}
                      title={g.title}
                      data-says="Show the game"
                      onClick={() => openIt({ game: g, badge: null })}
                      onFocus={() => usingButtons() && choose({ game: g, badge: null })}
                    >
                      <span className={`face ${doneIn(g)}`}>
                        <Icon path={g.icon || null}>
                          {doneIn(g) === "hard" && <Star nth={i} />}
                          <Cup done={doneIn(g)!} />
                        </Icon>
                      </span>
                      <small>{g.title}</small>
                    </button>
                  ))}
                </div>
                {done.length > shelf && !every && (
                  <button className="lk rest" data-says="Show all" onClick={() => setEvery(true)}>
                    Show all {done.length}
                  </button>
                )}
              </>
            )}
            {playing.length > 0 && (
              <div className="gh">
                <b>Playing</b> <span>{playing.length}</span>
              </div>
            )}
            {playing.slice(0, some).map((g) => (
              <Playing key={g.game_id} game={g} n={n} at={at} onChoose={choose} onOpen={openIt} />
            ))}
            {some < playing.length && <End onSeen={() => setSome((x) => x + MORE)} />}
          </div>
        </div>
        <ListHints of={[["A", ""]]} />
      </div>
      <MinePage at={at} />
    </>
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
const End = ({ onSeen }: { onSeen: () => void }) => <div ref={useSeen(onSeen)} style={{ height: 1 }} />;

function Playing(props: { game: Played; n: number; at: Chosen; onChoose: (c: Chosen) => void; onOpen: (c: Chosen) => void }) {
  const { game: g, n, at } = props;
  const [seen, setSeen] = useState(false);
  const box = useSeen(() => setSeen(true));
  const all = useAchievements(seen ? g.game_id : null, g.earned);
  const got = all?.filter((a) => a.date).sort((a, b) => a.date!.localeCompare(b.date!)) ?? [];
  // The newest ones, and at least one that is still to come.
  const row = [...got.slice(-(n - 1)), ...(all?.filter((a) => !a.date) ?? [])].slice(0, n);
  const mine = at.game.game_id === g.game_id;
  const chosen = mine ? at.badge?.id : null;
  return (
    <div className="pr" ref={box}>
      <button
        className={mine && !at.badge ? "pg on" : "pg"}
        data-says="Show the game"
        onClick={() => props.onOpen({ game: g, badge: null })}
        onFocus={() => usingButtons() && props.onChoose({ game: g, badge: null })}
      >
        <Cells>
          <Icon path={g.icon || null} />
          <span className="nm">
            <b>{g.title}</b>
            <small>{g.last && day(g.last)}</small>
          </span>
        </Cells>
      </button>
      <span className="bds">
        {all?.length
          ? row.map((a) => (
              <button
                key={a.id}
                data-says="Show the game"
                className={a.id === chosen ? "on" : ""}
                aria-label={`${a.title}${a.date ? "" : ", not earned yet"}`}
                onClick={() => props.onOpen({ game: g, badge: a })}
                onFocus={() => usingButtons() && props.onChoose({ game: g, badge: a })}
              >
                <Badge of={a} on={!!a.date} />
              </button>
            ))
          : Array.from({ length: Math.min(n, g.total) }, (_, i) => <Badge key={i} of={null} on={false} />)}
      </span>
      <Points score={{ earned: g.earned, total: g.total, done: null }} />
    </div>
  );
}

function MinePage({ at: { game: g, badge: a } }: { at: Chosen }) {
  const { mine, state, showGame, setOpen } = useApp();
  const all = useAchievements(a ? null : g.game_id, g.earned);
  const mineToo = state.games.find((x) => x.game_id === g.game_id && (x.status === "achievements" || x.status === "unverified"));
  const back = () => setOpen(false);
  const foot = mineToo ? (
    <Go look="ink" onClick={() => showGame(mineToo.id)}>
      Show the game
    </Go>
  ) : (
    <p className="tip">This game isn't in your ROM folder.</p>
  );
  if (!a) {
    return (
      <Page
        label={g.title}
        onBack={back}
        top={
          <>
            <Head icon={g.icon || null} title={g.title} star={doneIn(g) === "hard"}>
              <p>{g.system_name}</p>
            </Head>
            <ScoreBlock score={{ earned: g.earned, total: g.total, done: doneIn(g) }} all={all} />
          </>
        }
        foot={foot}
      >
        <Next all={all} n={4} finished={!!doneIn(g)} />
      </Page>
    );
  }
  const game = (
    <>
      <Icon path={g.icon || null} />
      <span>
        <b>{g.title}</b>
        <small>
          {g.earned} of {count(g.total, "achievement")}
        </small>
      </span>
    </>
  );
  return (
    <Page
      label={a.title}
      onBack={back}
      top={
        <div className="hero">
          <Badge of={a} on={!!a.date} />
          <h1 className="s">{a.title}</h1>
          <p>{a.description}</p>
          <p className="mut">
            {count(a.points, "point")}, {a.date ? `earned ${day(a.date)}` : "not earned yet"}
          </p>
        </div>
      }
    >
      {mineToo ? (
        <button className="made" onClick={() => showGame(mineToo.id)}>
          <Cells>
            {game}
            <I n="next" />
          </Cells>
        </button>
      ) : (
        <div className="made">{game}</div>
      )}
      {mine!.recent.length > 0 && <h2>Latest</h2>}
      {mine!.recent.slice(0, 5).map((r) => (
        <Achieve key={r.id} of={r} on sub={r.game_title} side={day(r.date)} />
      ))}
    </Page>
  );
}
