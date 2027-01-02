import { listen } from "@tauri-apps/api/event";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, count, type Game, type Handheld, type Offer, type Progress, type Report, type Snapshot } from "./api";
import { device, enterPage, refocus, useKeys } from "./device";
import { useApp } from "./context";
import { Cover, Go, Held, I, Icon, Line, Page, Sq } from "./kit";
import { bestEmulator, emusFor } from "./Emulators";
import { fullName } from "./model";

/** What to patch, send, or both. */
export interface Job {
  offer: Offer | null;
  /** The game it is about; the original, when there is a patch. */
  game: Game | null;
  ids: string[];
  title: string;
  icon: string | null;
  system: string | null;
  replace?: boolean;
}
type Trouble = "out" | "full" | "wrong" | "net" | "other";
export interface Flow extends Job {
  is: "nocard" | "busy" | "done" | "kept" | "failed";
  /** A card is in, so the game goes there too. */
  sends: boolean;
  step: number;
  part: number;
  trouble: Trouble;
  problem: string;
  report: Report | null;
  made: string | null;
  /** The page shows it. */
  shown: boolean;
}
export interface FlowControl {
  now: Flow | null;
  start: (job: Job) => void;
  retry: (replace?: boolean) => void;
  stop: () => void;
  close: () => void;
  show: (yes: boolean) => void;
}
export interface Card {
  path: string;
  free: number | null;
}

const steps = (f: Flow) => [
  ...(f.offer ? ["Download the patch", "Patch a copy", "Check the copy"] : []),
  f.sends ? "Send it to the card" : "Save it beside your original",
];

export function useFlow(props: {
  hand: Handheld | null;
  card: Card | null;
  onChange: (s: Partial<Snapshot>) => void;
  onSelect: (id: string) => void;
}): FlowControl {
  const { hand, card } = props;
  const [now, setNow] = useState<Flow | null>(null);
  const change = (part: Partial<Flow>) => setNow((f) => f && { ...f, ...part });
  const latest = useRef(now);
  latest.current = now;

  useEffect(() => {
    const off = listen<Progress>("progress", ({ payload: p }) => {
      if (p.task !== "patch" && p.task !== "copy") return;
      setNow((f) => {
        if (f?.is !== "busy") return f;
        const done = p.total ? p.done / p.total : 0;
        const [step, part] =
          p.task === "copy"
            ? [f.offer ? 3 : 0, f.offer ? 0.7 + 0.3 * done : done]
            : p.total
              ? [1 + (p.done % 2), 0.15 + 0.5 * done]
              : [0, 0.05];
        // Another version of the patch may be tried; the bar never goes back.
        return { ...f, step: Math.max(step, f.step), part: Math.max(part, f.part) };
      });
    });
    return () => void off.then((f) => f());
  }, []);

  const run = useCallback(
    async (job: Job) => {
      const sends = !device && !!hand && !!card;
      setNow({ ...job, is: "busy", sends, step: 0, part: 0, trouble: "other", problem: "", report: null, made: null, shown: true });
      const done = (part: Partial<Flow>) => {
        change(part);
        if (latest.current?.shown) refocus();
      };
      try {
        if (!sends) {
          const [made, games] = await api.patchHere(job.offer!);
          props.onChange({ games });
          props.onSelect(made);
          return done({ is: "done", part: 1, made });
        }
        const { report, games, sent, made } = await api.send(job.ids, job.offer, hand.name, card.path, !!job.replace);
        props.onChange({ games, sent });
        if (made) props.onSelect(made);
        if (report.stopped) return setNow(null);
        const single = !!job.offer || job.ids.length === 1;
        if (single && report.kept.length) return done({ is: "kept", report, made });
        if (single && report.failed.length) throw report.failed[0][1];
        done({ is: "done", part: 1, report, made });
      } catch (e) {
        const problem = String(e);
        // The copy may have been made before the card failed.
        if (job.offer) await api.start().then((s) => props.onChange({ games: s.games }), () => {});
        if (job.game) props.onSelect(job.game.id);
        if (/^stopped$/i.test(problem)) return setNow(null);
        const gone = sends && !(await api.connected().catch(() => [card.path])).includes(card.path);
        const trouble = gone
          ? "out"
          : /free space/.test(problem)
            ? "full"
            : /ROM folders$|fit this patch/.test(problem)
              ? "wrong"
              : /connect|too long|interrupted|didn't respond|download the/.test(problem)
                ? "net"
                : "other";
        done({ is: "failed", trouble, problem });
      }
    },
    [hand, card],
  );

  const start = (job: Job) => {
    if (now?.is === "busy") return change({ shown: true });
    // A copy can be made without the card, and sent later.
    if (!device && hand && !card && !job.offer)
      setNow({ ...job, is: "nocard", sends: true, step: 0, part: 0, trouble: "other", problem: "", report: null, made: null, shown: true });
    else run(job);
    enterPage();
  };
  // Goes on by itself when the card is put in.
  useEffect(() => {
    if (now?.is === "nocard" && card) run(now);
  }, [now?.is, card]);

  return {
    now,
    start,
    retry: (replace) => now && start({ ...now, replace }),
    stop: () => void api.stop("send"),
    close: () => (setNow(null), refocus()),
    show: (yes) => (yes ? change({ shown: true }) : now && (now.is === "busy" ? change({ shown: false }) : setNow(null))),
  };
}

export const sentence = (s: string) => {
  const t = s[0].toUpperCase() + s.slice(1);
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

const Alarm = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <>
    <div className="alert">
      <i>
        <I n="alert" />
      </i>
      <h1 className="s">{title}</h1>
    </div>
    <p role="alert">{children}</p>
  </>
);

/** The copy's picture fills up as it is made. */
export const Filling = ({ path, part }: { path: string | null; part: number }) => (
  <span className="ic rev">
    <Cover path={path} />
    <span className="fillc" style={{ clipPath: `inset(${100 - part * 100}% 0 0 0)` }}>
      <Cover path={path} />
    </span>
  </span>
);

function Tree({ of: f, first, second }: { of: Flow; first: string; second: string }) {
  if (!f.offer && f.ids.length > 1) return null;
  const from = f.offer ? (f.game ?? { title: f.offer.from, icon: null }) : f;
  return (
    <div className="tree">
      <div>
        <Icon path={from.icon} />
        <span>
          <b>{from.title}</b>
          <small>{first}</small>
        </span>
      </div>
      {f.offer && second && (
        <div className="kid">
          <Filling path={f.offer.icon} part={f.part} />
          <span>
            <b>{fullName(f.offer)}</b>
            <small>{second}</small>
          </span>
        </div>
      )}
    </div>
  );
}

/** Patching and sending, from the first step to "ready" or what went wrong. */
export function FlowPage({ flow: f }: { flow: Flow }) {
  const { state, flow, hand, emus, showGame, scan } = useApp();
  const { sends } = f;
  const [noFolder, setNoFolder] = useState(false);
  const name = hand?.name ?? "";
  const single = !!f.offer || f.ids.length === 1;
  const what = single ? f.title : count(f.ids.length, "game");
  const busy = f.is === "busy";
  const finish = () => {
    flow.close();
    if (f.made) showGame(f.made);
  };
  useKeys({ b: busy ? flow.stop : f.is === "done" ? finish : flow.close });

  const all = steps(f);
  const Steps = () => (
    <ol className="steps">
      {all.map((s, i) => (
        <li key={s} className={i < f.step ? "ok" : i === f.step ? (busy ? "now" : "bad") : ""} aria-current={i === f.step ? "step" : undefined}>
          <i>{i < f.step ? <I n="check" /> : i === f.step && !busy ? <I n="alert" /> : null}</i>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
  const close = <Line onClick={flow.close}>Close</Line>;
  const page = (top: React.ReactNode, body: React.ReactNode, foot: React.ReactNode, hints?: [string, string][]) => (
    <Page className="flow" label={what} top={top} foot={foot} hints={hints}>
      {body}
    </Page>
  );
  const again = (
    <>
      <Go look="ink" onClick={() => flow.retry()}>
        Try again
      </Go>
      {close}
    </>
  );

  if (busy) {
    const percent = `${Math.round(f.part * 100)}%`;
    return page(
      <h1 className="s">{f.offer ? "Patching a new copy" : `Sending ${what}`}</h1>,
      <>
        <Tree of={f} first={f.offer ? "Original" : "Your game"} second="New copy" />
        <Steps />
      </>,
      <>
        <div className="prog" role="progressbar" aria-valuenow={Math.round(f.part * 100)} aria-label="Progress">
          <i style={{ width: percent }} />
          <b>{percent}</b>
        </div>
        <div className="kv">
          <span>{sends && "Keep the card in the reader."}</span>
          <button className="lk" onClick={flow.stop}>
            Stop
          </button>
        </div>
      </>,
      [["B", "Stop"]],
    );
  }
  if (f.is === "nocard")
    return page(
      <>
        <h1 className="s">Put in {name}'s SD card</h1>
        <p>Use the card reader on your computer. Sending starts by itself.</p>
      </>,
      <div className="cardp">
        <Held name={name} big />
      </div>,
      close,
    );
  if (f.is === "kept")
    return page(
      <>
        <h1 className="s">A different file is already there</h1>
        <p>
          {name} has another file with the same name as {f.title}. Replace it with this one?
        </p>
      </>,
      null,
      <>
        <Go look="ink" onClick={flow.close}>
          Keep the old file
        </Go>
        <Line className="lone ctr" onClick={() => flow.retry(true)}>
          Replace it
        </Line>
      </>,
    );
  if (f.is === "failed") {
    if (f.trouble === "out")
      return page(
        <Alarm title="The card came out">
          {what} {single ? "is" : "are"} not on the card yet. {f.offer && f.step === 3 ? "The new copy is on this computer." : "Nothing else was changed."}
        </Alarm>,
        <>
          <Steps />
          <p className="tip">Put the card back in the reader and try again.</p>
        </>,
        again,
      );
    if (f.trouble === "full")
      return page(
        <Alarm title={`${name} is full`}>There isn't enough free space on the card. Nothing was sent.</Alarm>,
        <>
          <Steps />
          <p className="tip">Make room on the card, or choose another handheld.{f.offer && " The new copy is on this computer."}</p>
        </>,
        again,
      );
    if (f.trouble === "net")
      return page(
        <Alarm title="The patch didn't download">
          {sentence(f.problem)} No copy was made.
        </Alarm>,
        <Steps />,
        again,
      );
    if (f.trouble === "wrong") {
      const needs = /needs “(.+)”/.exec(f.problem)?.[1];
      return page(
        <Alarm title={f.game ? "This patch needs another version" : "The original is missing"}>
          {needs ? `It was made for ${needs}, which isn't in your folder. ` : `${sentence(f.problem)} `}
          {f.game && `Your ${f.game.title}${f.game.tags && ` ${f.game.tags}`} can't be used. `}Nothing was changed.
        </Alarm>,
        <Tree of={f} first="Original" second="" />,
        <>
          <Go look="ink" onClick={flow.close}>
            Back to the game
          </Go>
          <Line onClick={() => (flow.close(), scan())}>Check my folders again</Line>
        </>,
      );
    }
    return page(
      <Alarm title={`${what} ${single ? "wasn't" : "weren't"} ${f.offer && f.step < 3 ? "patched" : "sent"}`}>{sentence(f.problem)}</Alarm>,
      <Steps />,
      again,
    );
  }

  const system = f.offer?.system ?? f.system;
  const emulator = system && (sends ? emusFor(system, "android")[0] : (bestEmulator(emus.all, system) ?? emusFor(system)[0]));
  const folder = f.report?.folder;
  const copy = f.made ? state.games.find((g) => g.id === f.made) : undefined;
  return page(
    <div className="okh">
      <Sq k="did" />
      <h1 className="s">{f.offer ? "Your copy is ready" : `${what} ${single ? "is" : "are"} on ${name}`}</h1>
    </div>,
    <>
      <Tree
        of={f}
        first={f.offer ? "Original" : folder ? `In ${folder} on ${name}` : `On ${name}`}
        second={sends ? `On ${name}${folder ? `, in ${folder}` : ""}` : "Saved beside your original"}
      />
      {!single && f.report && (
        <>
          <p className="tip big">
            {count(f.report.copied, "game was", "games were")} copied
            {f.report.already_there ? `, ${f.report.already_there.toLocaleString()} ${f.report.already_there === 1 ? "was" : "were"} already there` : ""}.
          </p>
          <NotSent report={f.report} />
        </>
      )}
      <p className="tip big">
        {sends && "You can take the card out now. "}
        {single && emulator && `Play it in ${emulator}${sends ? ` on ${name}` : ""}, signed in to RetroAchievements.`}
      </p>
      {copy && <p className="tip">{copy.file} is in the same folder as your original.</p>}
      {noFolder && <p className="tip" role="alert">Windows couldn't open the folder. Check that the copy is still there.</p>}
      {f.offer && !sends && !device && hand && <p className="tip">To play it on {name}, open your new copy and send it.</p>}
      {f.offer && (
        <div className="score">
          <b className="n">{f.offer.achievements}</b>
          <span>achievements to earn</span>
        </div>
      )}
    </>,
    <>
      <Go look="ink" onClick={finish}>
        {f.offer ? "Show my new copy" : "Back to my games"}
      </Go>
      {copy && !device && (
        <Line className="lone ctr" onClick={() => revealItemInDir(copy.path).then(() => setNoFolder(false), () => setNoFolder(true))}>
          Open its folder
        </Line>
      )}
    </>,
    [["A", ""], ["B", "Close"]],
  );
}

function NotSent({ report: r }: { report: Report }) {
  if (!r.kept.length && !r.failed.length) return null;
  return (
    <>
      <h2>Not sent</h2>
      {r.failed.map(([title, why], i) => (
        <div className="note" key={`f${i}`}>
          <b>{title}</b>
          {sentence(why)}
        </div>
      ))}
      {r.kept.map((title, i) => (
        <div className="note" key={`k${i}`}>
          <b>{title}</b>A different file with this name is on the card, and was kept.
        </div>
      ))}
    </>
  );
}
