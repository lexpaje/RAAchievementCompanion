import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, count, day, size, type Achievement, type Game, type Offer, type Plan } from "./api";
import { useAchievements, useApp } from "./context";
import { device, refocus, useLook, type Hint } from "./device";
import { EmulatorsFor, PlayRow } from "./Emulators";
import { FlowPage, sentence } from "./flow";
import type { Panel } from "./Games";
import { Badge, Bar, Console, Cup, Go, Head, Held, I, Icon, Kv, Line, Opt, Page, Recommended, Sq } from "./kit";
import { cure, kinds, kindShort, region, scoreOf, systemName, type Score } from "./model";

/** Versions of one kind shown before the rest is only counted. Some games have hundreds of hacks. */
const SOME = 12;
const pageHints: Hint[] = [["A", ""], ["B", "Back"], ["X", "Emulator"], ["Y", "Achievements"]];

export function GamePage(props: { game: Game | null; panel: Panel; onPanel: (p: Panel) => void; onBack: () => void }) {
  const { state, flow, info } = useApp();
  const { game: g, panel, onBack } = props;
  // On a handheld the original is there already, so start on what can be made.
  const [picked, setPicked] = useState<string | null | undefined>();
  const mine = g && info.get(g.id);
  const heals = g && mine && cure(g, mine);
  const better = mine?.left.find((o) => o.kind === "improvement");
  const usual = (heals ?? better ?? (device ? (mine?.left[0] ?? mine?.offers[0]) : null))?.file ?? null;
  if (flow.now?.shown) return <FlowPage flow={flow.now} />;
  if (!g)
    return (
      <Page top={<h1 className="s">Nothing to show</h1>}>
        <p className="tip">Your games are still here. Clear the search to see them.</p>
      </Page>
    );
  if (panel === "ach") return <AllAchievements game={g} onBack={onBack} />;
  if (panel === "emu") return <EmulatorsFor system={state.systems.find((s) => s.id === g.system)!} onBack={onBack} />;
  if (panel === "hand") return <ChooseHand onBack={onBack} />;
  if (panel === "remove") return <Remove game={g} onBack={onBack} />;
  return <Main game={g} onPanel={props.onPanel} picked={picked === undefined ? usual : picked} setPicked={setPicked} />;
}

/** The next achievements to earn, or the last ones earned. */
export function Next({ all, title, n, finished }: { all: Achievement[] | null; title?: string; n: number; finished?: boolean }) {
  if (!all?.length) return null;
  const some = finished
    ? [...all].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, n)
    : all.filter((a) => !a.date).slice(0, n);
  if (!some.length) return null;
  return (
    <>
      <h2>{title ?? (finished ? "Last ones you earned" : "Next to earn")}</h2>
      {some.map((a) => (
        <Achieve key={a.id} of={a} on={!!finished} />
      ))}
    </>
  );
}
export const Achieve = ({ of: a, on, side, sub }: { of: Achievement; on: boolean; side?: string; sub?: string }) => (
  <div className="al">
    <Badge of={a} on={on} />
    <span>
      <b>{a.title}</b>
      <small>{sub ?? a.description}</small>
    </span>
    <small className="pt">{side ?? count(a.points, "point")}</small>
  </div>
);
/** A row of badges that opens the whole list. */
export function Strip({ all, total, earned, n, onOpen }: { all: Achievement[] | null; total: number; earned: number; n: number; onOpen?: () => void }) {
  if (all && !all.length) return null;
  const got = all ? [...all.filter((a) => a.date), ...all.filter((a) => !a.date)] : null;
  // Keep a few that are still to be earned in sight.
  const from = Math.max(0, Math.min(earned - (n - Math.min(2, total - earned)), total - n));
  const places = Array.from({ length: Math.min(n, total) }, (_, i) => i + (earned ? from : 0));
  const row = places.map((i) => <Badge key={i} of={got?.[i] ?? null} on={!!got?.[i]?.date} />);
  return onOpen ? (
    <button className="strip" onClick={onOpen}>
      {row}
      <span className="all">
        <span>All</span>
        <I n="next" />
      </span>
    </button>
  ) : (
    <div className="strip">{row}</div>
  );
}

export function ScoreBlock({ score: s, all }: { score: Score; all: Achievement[] | null }) {
  const points = (l: Achievement[]) => l.reduce((n, a) => n + a.points, 0);
  const got = all?.length ? points(all.filter((a) => a.date)) : 0;
  const total = all?.length ? points(all) : 0;
  return (
    <>
      <div className="score">
        {s.done && <Cup done={s.done} big />}
        <b className="n">{s.earned || s.total}</b>
        <span>
          {s.done ? "all earned" : s.earned ? `of ${count(s.total, "achievement")}` : "achievements to earn"}
          <small>
            {s.done === "hard"
              ? "Mastered, in hardcore"
              : s.done
                ? "Completed"
                : total
                  ? s.earned
                    ? `${got.toLocaleString()} of ${count(total, "point")}`
                    : count(total, "point")
                  : ""}
          </small>
        </span>
      </div>
      {s.earned > 0 && <Bar part={s.earned / s.total} />}
    </>
  );
}

function Note({ k, title, children }: { k: "no" | "unk"; title: string; children: ReactNode }) {
  return (
    <div className="note mk3">
      <Sq k={k} />
      <span>
        <b>{title}</b>
        {children}
      </span>
    </div>
  );
}

const gives = (g: Game, o: Offer) =>
  o.kind === "hack"
    ? count(o.achievements, "new achievement")
    : o.kind === "subset"
      ? count(o.achievements, "extra achievement")
      : o.kind === "improvement"
        ? g.status !== "other_version" && o.game_id === g.game_id
          ? "Nicer to play, same achievements."
          : `Nicer to play, ${count(o.achievements, "achievement")}`
      : g.status === "other_version"
        ? count(o.achievements, "achievement")
        : `${o.game_id === g.game_id && o.achievements === g.achievements ? "Same " : ""}${count(o.achievements, "achievement")}`;

function Main(props: { game: Game; onPanel: (p: Panel) => void; picked: string | null; setPicked: (file: string | null) => void }) {
  const { game: g, onPanel, picked, setPicked } = props;
  const app = useApp();
  const { state, scores, hand, flow, isOn } = app;
  const look = useLook();
  const info = app.info.get(g.id)!;
  const { offers } = info;
  const score = scoreOf(g, scores);
  const heals = cure(g, info);
  const all = useAchievements(g.made_from || g.game_id ? g.game_id : null, score?.earned ?? 0);
  const copy = !!g.made_from;
  const original = copy ? state.games.find((o) => o.id === g.original) : undefined;
  const kind = g.offer && app.offers?.find((o) => o.file === g.offer)?.kind;
  const [every, setEvery] = useState(false);
  const pick = offers.find((o) => o.file === picked) ?? null;
  const made = pick && info.copies.find((c) => c.offer === pick.file);
  const sends = !device;
  const wideNow = !look.solo && !!device;
  const tight = wideNow && offers.length > 0 && !!score;

  const start = (offer: Offer | null) =>
    flow.start({ offer, game: g, ids: offer ? [] : [g.id], title: offer && offer.title !== g.title ? offer.title : g.title, icon: offer?.icon ?? g.icon, system: g.system });

  const card = app.card;
  const where = (
    <>
      {sends &&
        (hand ? (
          <Line className="" onClick={() => onPanel("hand")}>
            <span>{isOn(g) && !pick ? "On" : "Send to"}</span>
            <b>{hand.name}</b>
            <small>{card ? (card.free !== null ? `${size(card.free)} free` : "Connected") : "SD card not in"}</small>
            <Held name={hand.name} />
            <I n="next" />
          </Line>
        ) : (
          <Line className="" onClick={() => app.goSetting("add")}>
            <span>Send to</span>
            <b>Add your handheld</b>
            <I n="next" />
          </Line>
        ))}
      <PlayRow system={g.system} onOpen={() => onPanel("emu")} />
    </>
  );
  const sendIt = sends && hand && (
    <Go look={isOn(g) ? "quiet" : "ink"} onClick={() => start(null)}>
      {isOn(g) ? "Send again" : `Send to ${hand.name}`}
    </Go>
  );

  const meta = copy ? (
    <>
      <p className="kw">
        {kind && <Sq k="did" kind={kind} />}
        <span>{kind ? kinds[kind] : "Patched copy"}</span>
      </p>
      <span className="mk did">
        <Sq k="did" />
        <span>Patched</span>
      </span>
    </>
  ) : (
    <p>
      <span className="sy1">
        <Console of={g.system} />
        {[systemName(g, wideNow), region(g.tags)].filter(Boolean).join(", ")}
      </span>
    </p>
  );
  const top = (
    <>
      <Head icon={g.icon} title={g.title} star={score?.done === "hard"}>
        {meta}
        {tight && (
          <p className="sc">
            {score.done && <Cup done={score.done} />}
            {score.earned ? (
              <>
                <b>
                  {score.earned} of {score.total}
                </b>{" "}
                achievements
              </>
            ) : (
              <>
                <b>{score.total}</b> achievements to earn
              </>
            )}
          </p>
        )}
      </Head>
      {tight ? (
        <Bar part={score.earned / score.total} />
      ) : score ? (
        <>
          <ScoreBlock score={score} all={all} />
          <Strip all={all} total={score.total} earned={score.earned} n={look.wide ? (device ? 10 : 24) : device || look.name.includes("nar") ? 7 : 8} onOpen={() => onPanel("ach")} />
        </>
      ) : g.error ? (
        <div className="note">
          <b>This file couldn't be read</b>
          {sentence(g.error)}
        </div>
      ) : g.status === "not_checked" ? (
        <div className="note">
          <b>{state.has_key ? "Not checked yet" : "Not connected yet"}</b>
          {state.has_key ? "Tassei checks as soon as it can." : "Connect RetroAchievements to see what this game has to offer."}
        </div>
      ) : g.status === "not_recognised" ? (
        <div className="note">
          <b>Not recognised</b>This file isn't in any list Tassei knows. You can still play it.
        </div>
      ) : g.status === "other_version" ? (
        heals ? (
          <div className="score">
            <b className="n">{heals.achievements}</b>
            <span>
              achievements to earn
              <small>Your copy can't earn them. The {kinds[heals.kind].toLowerCase()} can.</small>
            </span>
          </div>
        ) : (
          <div className="note">
            <b>Another version earns achievements</b>RetroAchievements has this game, but doesn't accept this version.
          </div>
        )
      ) : (
        <div className="note">
          <b>No achievements</b>RetroAchievements has none for this game. You can still play it.
        </div>
      )}
    </>
  );

  let body: ReactNode;
  let foot: ReactNode;
  if (copy) {
    body = (
      <>
        {original && (
          <button className="made" onClick={() => app.showGame(original.id)}>
            <Icon path={original.icon} />
            <span>
              <small>Copy made from</small>
              <b>{original.title}</b>
              <small>Your original, not changed</small>
            </span>
            <I n="next" />
          </button>
        )}
        {!original && <p className="tip">Made from {g.made_from}.</p>}
        {g.patch && <p className="tip">Patch: {g.patch}</p>}
        <Next all={all} n={look.wide ? 8 : 4} finished={!!score?.done} />
        <FileFacts game={g} />
      </>
    );
    foot = (
      <>
        {where}
        <Line onClick={() => onPanel("remove")}>Remove this copy</Line>
        {sendIt}
      </>
    );
  } else if (offers.length) {
    // The chosen one stays in sight, however long the list is.
    const some = every ? offers : offers.filter((o, i) => !offers[i - SOME] || offers[i - SOME].kind !== o.kind || o === pick);
    body = (
      <>
        <h2>
          Choose a version <span>{count(offers.length, "patch", "patches")}</span>
        </h2>
        {state.games.every((x) => !x.made_from) && (
          <p className="tip">A patch turns a copy of your game into something new: a nicer version, a hack, a translation or extra goals.</p>
        )}
        {sends ? (
          <Opt
            on={!pick}
            title="Your original"
            sub={score ? (score.earned ? `${score.earned} of ${count(score.total, "achievement")} earned` : `${count(score.total, "achievement")} to earn`) : "Can't earn achievements"}
            side={isOn(g) && `On ${hand!.name}`}
            onChoose={() => setPicked(null)}
          />
        ) : (
          <div className="opt own">
            <I n="check" />
            <span>
              <b>Your original</b>
              <small>{score ? `${score.earned} of ${count(score.total, "achievement")}` : "Can't earn achievements"}</small>
            </span>
          </div>
        )}
        {some.map((o) => {
          const there = info.copies.find((c) => c.offer === o.file);
          return (
            <Opt
              key={o.file}
              on={o === pick}
              go={!!device}
              title={
                <>
                  {o.kind === "improvement" && !there && <Recommended />}
                  <Sq k={there ? "did" : "can"} kind={o.kind} />
                  <em>{kinds[o.kind]}</em> {o.name}
                </>
              }
              sub={gives(g, o)}
              side={there && (<><I n="check" /><span>{isOn(there) ? `On ${hand!.name}` : "Made"}</span></>)}
              onChoose={() => setPicked(o.file)}
            />
          );
        })}
        {some.length < offers.length && <Line onClick={() => setEvery(true)}>Show all {offers.length.toLocaleString()}</Line>}
        {!pick && <FileFacts game={g} />}
      </>
    );
    foot = made ? (
      <>
        {where}
        <Go look="ink" onClick={() => app.showGame(made.id)}>
          Show the patched copy
        </Go>
      </>
    ) : pick ? (
      <>
        <div className="cp">
          <Icon path={pick.icon}>
            <Sq k="can" />
          </Icon>
          <span>
            <b>{kindShort[pick.kind]}</b>
            <small>New copy, your original stays as it is.</small>
          </span>
        </div>
        {where}
        <Go onClick={() => start(pick)}>{sends && hand && card ? "Patch a copy and send" : "Patch a copy"}</Go>
      </>
    ) : (
      <>
        {where}
        {sendIt}
      </>
    );
  } else {
    body = (
      <>
        {!state.has_key ? null : g.status === "not_recognised" ? (
          <Note k="unk" title="Can't check for patches">
            Tassei finds patches only for games it recognises.
          </Note>
        ) : info.group === "unk" ? (
          <Note k="unk" title="Not checked for patches yet">
            Tassei checks as soon as you're back online.
          </Note>
        ) : (
          <Note k="no" title="No patch for this game">
            {score ? "It already earns achievements as it is." : "It plays as it is."}
          </Note>
        )}
        <Next all={score ? all : []} n={look.wide ? 8 : 4} finished={!!score?.done} />
        <FileFacts game={g} />
      </>
    );
    foot = !state.has_key ? (
      <Go look="ink" onClick={() => app.goSetting("account")}>
        Connect RetroAchievements
      </Go>
    ) : (
      <>
        {where}
        {sendIt || (device && <p className="tip">This game is already on this handheld.</p>)}
      </>
    );
  }
  return (
    <Page className={tight ? "tight" : ""} label={g.title} top={top} foot={foot} hints={g.game_id ? pageHints : pageHints.slice(0, 3)} onBack={() => app.setOpen(false)}>
      {body}
    </Page>
  );
}

function FileFacts({ game: g }: { game: Game }) {
  if (device) return null;
  return (
    <details>
      <summary>File details</summary>
      <Kv k="File">{g.file}</Kv>
      <Kv k="Folder">{g.path.slice(0, Math.max(g.path.lastIndexOf("\\"), g.path.lastIndexOf("/")))}</Kv>
      <Kv k="Size">{size(g.size)}</Kv>
      {g.game_id && <Line onClick={() => openUrl(`https://retroachievements.org/game/${g.game_id}`)}>Open on RetroAchievements</Line>}
    </details>
  );
}

function AllAchievements({ game: g, onBack }: { game: Game; onBack: () => void }) {
  const { scores } = useApp();
  const score = scoreOf(g, scores);
  const all = useAchievements(g.game_id, score?.earned ?? 0);
  const to = all?.filter((a) => !a.date) ?? [];
  const got = [...(all?.filter((a) => a.date) ?? [])].sort((a, b) => b.date!.localeCompare(a.date!));
  return (
    <Page
      className="one"
      back
      onBack={onBack}
      top={
        <>
          <h1 className="s">{g.title}</h1>
          <p>{score ? `${score.earned} of ${count(score.total, "achievement")}` : `${count(to.length, "achievement")}, with the patch`}</p>
        </>
      }
    >
      {!all && <p className="tip">Looking…</p>}
      {all && !all.length && <p className="tip">The list couldn't be opened. Try again when you're online.</p>}
      {to.length > 0 && (
        <h2>
          To earn <span>{to.length}</span>
        </h2>
      )}
      {to.map((a) => (
        <Achieve key={a.id} of={a} on={false} />
      ))}
      {got.length > 0 && (
        <h2>
          Earned <span>{got.length}</span>
        </h2>
      )}
      {got.map((a) => (
        <Achieve key={a.id} of={a} on side={day(a.date!)} />
      ))}
    </Page>
  );
}

export function ChooseHand({ onBack }: { onBack: () => void }) {
  const { state, hand, cards, chooseHand, goSetting } = useApp();
  return (
    <Page className="one" back onBack={onBack} top={<h1 className="s">Send to</h1>} foot={<Line onClick={() => goSetting("add")}>Add a handheld</Line>}>
      {state.settings.handhelds.map((h, i) => (
        <Opt key={h.name} on={h === hand} title={h.name} sub={cardSays(cards[i])} side={<Held name={h.name} />} onChoose={() => (chooseHand(h.name), onBack())} />
      ))}
    </Page>
  );
}
export const cardSays = (c: { free: number | null } | null | undefined) =>
  c ? (c.free !== null ? `SD card in, ${size(c.free)} free` : "Connected") : "SD card not in the reader";

function Remove({ game: g, onBack }: { game: Game; onBack: () => void }) {
  const { hand, card, isOn, change, scores, select, setOpen } = useApp();
  const there = !device && isOn(g);
  const [both, setBoth] = useState(there && !!card);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const earned = scoreOf(g, scores)?.earned ?? 0;
  const remove = async () => {
    setBusy(true);
    try {
      const next = await api.removeCopy(g.id, both && card ? hand!.name : null, both && card ? card.path : null);
      if (g.original) select(g.original);
      setOpen(false);
      change({ games: next.games, sent: next.sent });
      onBack();
    } catch (e) {
      setProblem(String(e));
      setBusy(false);
    }
  };
  return (
    <Page
      className="flow"
      back
      onBack={onBack}
      top={
        <>
          <h1 className="s">Remove this copy?</h1>
          <p className="tip big">
            Tassei deletes the patched file{device ? "" : " from this computer"}. {there && !both && `The one on ${hand!.name} stays there. `}Your original stays,
            and you can patch it again.
          </p>
        </>
      }
      foot={
        <>
          {problem && <p role="alert">{sentence(problem)}</p>}
          <Go look="ink" onClick={onBack}>
            Keep it
          </Go>
          <Line className="lone ctr" disabled={busy} onClick={remove}>
            Remove the copy
          </Line>
        </>
      }
    >
      <div className="tree">
        <div>
          <Icon path={g.icon} />
          <span>
            <b>{g.title}</b>
            <small>{g.file}</small>
          </span>
        </div>
      </div>
      {there && (
        <Tick on={both} disabled={!card} onChange={setBoth} sub={card ? undefined : "Its SD card is not in the reader"}>
          Also remove it from {hand!.name}
        </Tick>
      )}
      {earned > 0 && <p className="tip">Your {count(earned, "earned achievement")} stay{earned === 1 ? "s" : ""} in your account.</p>}
    </Page>
  );
}
const Tick = (props: { on: boolean; disabled?: boolean; onChange: (yes: boolean) => void; children: ReactNode; sub?: string }) => (
  <button className="cl" role="checkbox" aria-checked={props.on} disabled={props.disabled} onClick={() => props.onChange(!props.on)}>
    <i className={props.on ? "ck on" : "ck"}>{props.on && <I n="check" />}</i>
    <span>
      <b>{props.children}</b>
      {props.sub && <small>{props.sub}</small>}
    </span>
  </button>
);

/** Several games at once: what would happen, before it does. */
export function PickPage({ picked, onBack, onDone, onAll }: { picked: Set<string>; onBack: () => void; onDone: () => void; onAll: () => void }) {
  const { hand, card, flow, goSetting } = useApp();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const ids = [...picked];
  const asked = useRef(0);
  useEffect(() => {
    setProblem(null);
    if (!ids.length || !hand || !card) return setPlan(null);
    const mine = ++asked.current;
    const timer = setTimeout(
      () =>
        api.preview(ids, hand.name, card.path).then(
          (p) => mine === asked.current && setPlan(p),
          (e) => mine === asked.current && (setPlan(null), setProblem(String(e))),
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [ids.join(), hand?.name, card?.path]);
  if (flow.now?.shown) return <FlowPage flow={flow.now} />;
  if (choosing) return <ChooseHand onBack={() => (setChoosing(false), refocus())} />;

  const by = (s: string) => plan?.items.filter((i) => i.state === s) ?? [];
  const going = [...by("new"), ...(replace ? by("different") : [])];
  const bytes = going.reduce((n, i) => n + i.size, 0);
  const full = !!plan && plan.free !== null && bytes > plan.free;
  const n = ids.length;
  return (
    <Page
      onBack={onBack}
      top={
        <>
          <h1>{n ? `${count(n, "game")} selected` : "Select games"}</h1>
          <p>
            {!n
              ? "Tick the games you want to send together."
              : plan
                ? `${size(bytes)}${plan.free !== null ? `, with ${size(plan.free)} free on ${hand!.name}` : ""}`
                : card
                  ? "Checking what's on the card…"
                  : ""}
          </p>
        </>
      }
      foot={
        <>
          {hand && (
            <Line className="" onClick={() => setChoosing(true)}>
              <span>Send to</span>
              <b>{hand.name}</b>
              <small>{cardSays(card)}</small>
              <I n="next" />
            </Line>
          )}
          {hand ? (
            <Go
              look="ink"
              disabled={!n || full || (!!plan && !going.length)}
              onClick={() => (flow.start({ offer: null, game: null, ids, title: count(n, "game"), icon: null, system: null, replace }), onDone())}
            >
              {n ? `Send ${count(plan ? going.length : n, "game")}` : "Send"}
            </Go>
          ) : (
            <Go look="ink" onClick={() => goSetting("add")}>
              Add your handheld
            </Go>
          )}
        </>
      }
    >
      <Line onClick={onAll}>Select everything in the list</Line>
      {problem && <p role="alert">{sentence(problem)}</p>}
      {plan && (
        <>
          <h2>What happens</h2>
          <Kv k="New on the card">{by("new").length}</Kv>
          <Kv k="Already there, skipped">{by("same").length}</Kv>
          {by("too_big").length > 0 && <Kv k="Too big for this card">{by("too_big").length}</Kv>}
          {by("missing").length > 0 && <Kv k="File is gone">{by("missing").length}</Kv>}
          {by("no_folder").length > 0 && <Kv k={`No folder for them on ${hand!.name}`}>{by("no_folder").length}</Kv>}
          {by("different").length > 0 && (
            <Tick on={replace} onChange={setReplace} sub="They have the same name but are different.">
              Replace {count(by("different").length, "file")} on the card
            </Tick>
          )}
          {full && <p role="alert">There isn't enough space. Select fewer games.</p>}
        </>
      )}
      {n > 0 && <p className="tip">These go as they are. To send a patched copy, make it first, then tick it here.</p>}
    </Page>
  );
}
