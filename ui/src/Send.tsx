import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  count,
  size,
  type Game,
  type Handheld,
  type Plan,
  type Preset,
  type Progress,
  type Report,
  type Settings,
} from "./api";
import type { Sending } from "./App";
import { AddHandheld } from "./AddHandheld";
import { Blocks } from "./Blocks";
import { Icon } from "./Icon";
import { Alert, Arrow, Tick } from "./Pixels";
import { emulatorFor, Emulators, type Runs } from "./PlayWith";

/** The original a patch needs, when the reason it failed is that the user doesn't have it. */
export const missingFrom = (problem: string | null) =>
  (problem && /needs “(.+)”, which isn't/.exec(problem)?.[1]) || null;

/** Patches, checks and copies. A single game starts at once; several are previewed first. */
export function Send(props: {
  sending: Sending;
  handhelds: Handheld[];
  layouts: Preset[];
  current: Handheld | null;
  on: Runs;
  onChoose: (name: string) => void;
  onSettings: (s: Settings) => void;
  onGames: (g: Game[]) => void;
  onScan: () => void;
  onClose: () => void;
}) {
  const { sending, handhelds, current } = props;
  const single = !!sending.patch || sending.ids.length === 1;
  const box = useRef<HTMLDialogElement>(null);
  const [cards, setCards] = useState<(string | null)[] | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The card was taken out while the app was working. */
  const [cardOut, setCardOut] = useState(false);
  const [credit, setCredit] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const started = useRef(false);

  const card = (current && cards?.[handhelds.indexOf(current)]) || null;
  const name = current?.name ?? "";
  const finished = report !== null || problem !== null;

  useEffect(() => {
    box.current?.showModal();
    const off = listen<Progress>("progress", ({ payload }) => {
      if (payload.task === "patch" || payload.task === "copy") setProgress(payload);
    });
    return () => void off.then((f) => f());
  }, []);

  // Notice a card as soon as it is put in.
  useEffect(() => {
    if (busy || finished) return;
    let current = true;
    const look = () => api.connected().then((c) => current && setCards(c), () => {});
    look();
    const timer = setInterval(look, 2000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [busy, finished, handhelds]);

  const go = useCallback(
    async (overwrite: boolean) => {
      if (!card || !current) return;
      setBusy(true);
      setReport(null);
      setProblem(null);
      setCardOut(false);
      setProgress(null);
      const look = async () => {
        const now = await api.connected().catch(() => null);
        setCardOut(!!now && !now[handhelds.indexOf(current)]);
      };
      try {
        const sent = await api.send(sending.ids, sending.patch, current.name, card, overwrite);
        if (sent.report.failed.length) await look();
        const made = sending.patch && `made-${sending.patch.system}-${sending.patch.md5}`;
        setCredit(sent.games.find((g) => g.id === made)?.patch ?? null);
        setReport(sent.report);
        props.onGames(sent.games);
      } catch (e) {
        await look();
        setProblem(String(e));
      } finally {
        setBusy(false);
      }
    },
    [card, current, handhelds, sending],
  );

  useEffect(() => {
    if (!card || !name || started.current) return;
    if (single) {
      started.current = true;
      go(false);
      return;
    }
    let live = true;
    setPlan(null);
    api.preview(sending.ids, name, card).then(
      (p) => live && setPlan(p),
      (e) => live && setProblem(String(e)),
    );
    return () => void (live = false);
  }, [card, name, single, go, sending]);

  const close = () => {
    if (busy) api.stop("send");
    else props.onClose();
  };
  const kept = single && report?.kept.length === 1;
  const failed = problem === "Stopped" ? null : (problem ?? (single ? report?.failed[0]?.[1] : null));
  const stopped = problem === "Stopped" || report?.stopped;
  /** The original this patch needs, when the user doesn't have it. */
  const missing = missingFrom(failed || null);
  const steps = <Steps patched={!!sending.patch} progress={progress} failed={!!failed} />;

  let body;
  if (!current) {
    body = (
      <AddHandheld
        layouts={props.layouts}
        onAdded={(settings, added) => {
          props.onSettings(settings);
          props.onChoose(added);
        }}
        onCancel={props.onClose}
      />
    );
  } else if (busy || (single && card && !finished)) {
    const copying = progress?.task === "copy";
    body = (
      <>
        <Title sending={sending} sub={`To ${name}`}>
          Sending {sending.title}
        </Title>
        {steps}
        <div className="stack tight">
          <Blocks label="Sending" done={copying ? progress.done : undefined} total={copying ? progress.total : undefined} />
          <div className="line">
            <span className="grow">Keep the card in the reader.</span>
            <button className="link" onClick={close}>
              Cancel
            </button>
          </div>
        </div>
      </>
    );
  } else if (stopped) {
    body = (
      <>
        <h2>Stopped</h2>
        <p>{report?.copied ? `${count(report.copied, "game")} had already been copied.` : "Nothing was copied."}</p>
        <footer className="start">
          <button className="main" onClick={props.onClose} autoFocus>
            OK
          </button>
        </footer>
      </>
    );
  } else if (missing) {
    body = (
      <>
        <Missing title={sending.title} original={missing} onScan={props.onScan} onClose={props.onClose} />
      </>
    );
  } else if (failed) {
    body = (
      <>
        <h2>{cardOut ? "The card came out" : `${sending.title} wasn't sent`}</h2>
        {single && steps}
        <p>
          {cardOut
            ? `${sending.title} ${single ? "is not on the card" : "were not all copied"}. Your other games are fine. Put the card back in and try again.`
            : sentence(failed)}
        </p>
        <footer className="start">
          <button className="main" onClick={() => go(false)}>
            Try again
          </button>
          <button className="link" onClick={props.onClose}>
            Close
          </button>
        </footer>
      </>
    );
  } else if (kept) {
    body = (
      <>
        <h2>A different file is already there</h2>
        <p>{name} has another file with the same name. Replace it with this one?</p>
        <footer className="start">
          <button className="main" onClick={() => go(true)}>
            Replace it
          </button>
          <button className="link" onClick={props.onClose} autoFocus>
            Keep the old file
          </button>
        </footer>
      </>
    );
  } else if (finished) {
    const emulator = sending.system ? emulatorFor(sending.system, props.on) : null;
    body = (
      <>
        {single ? (
          <Title sending={sending} sub={report!.folder && `In the folder ${report!.folder}`}>
            {sending.title} {report!.copied ? "is" : "was already"} on the card
          </Title>
        ) : (
          <h2>{count(report!.copied, "game")} sent</h2>
        )}
        <p>
          You can take the card out now.
          {emulator && ` Play it with ${emulator.label}, signed in to RetroAchievements.`}
        </p>
        {credit && <small>Patch: {credit}</small>}
        {!single && <NotSent report={report!} />}
        <footer className="start">
          <button className="main" onClick={props.onClose} autoFocus>
            OK
          </button>
          {emulator && (
            <button className="link" onClick={() => setChoosing(true)}>
              Which emulator?
            </button>
          )}
        </footer>
        {choosing && (
          <Emulators system={sending.system!} on={props.on} title={sending.title} onClose={() => setChoosing(false)} />
        )}
      </>
    );
  } else if (!card) {
    body = (
      <>
        <h2>{cards ? `Connect ${name}` : "Looking for the card…"}</h2>
        {cards && <p>Put its SD card in your computer's card reader. Sending starts by itself.</p>}
        <footer className="start">
          <button className="link" onClick={props.onClose}>
            Cancel
          </button>
          <span className="grow" />
          {handhelds.length > 1 && (
            <select aria-label="Handheld" value={current.name} onChange={(e) => props.onChoose(e.target.value)}>
              {handhelds.map((h) => (
                <option key={h.name}>{h.name}</option>
              ))}
            </select>
          )}
        </footer>
      </>
    );
  } else {
    body = (
      <Preview plan={plan} name={name} replace={replace} onReplace={setReplace} onCancel={props.onClose} onGo={() => go(replace)} />
    );
  }

  return (
    <dialog
      ref={box}
      aria-label="Send to handheld"
      onCancel={(e) => {
        // The emulator chooser opens inside this one and closes on its own.
        if (e.target !== box.current) return;
        e.preventDefault();
        close();
      }}
    >
      <div className="stack">{body}</div>
    </dialog>
  );
}

export const sentence = (s: string) => {
  const t = s[0].toUpperCase() + s.slice(1);
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

export function Title({ sending, sub, children }: { sending: Sending; sub?: string | false; children: React.ReactNode }) {
  return (
    <div className="line title">
      <span className="cart">
        <Icon path={sending.icon} />
      </span>
      <div>
        <h2>{children}</h2>
        {sub && <p>{sub}</p>}
      </div>
    </div>
  );
}

export function Missing(props: { title: string; original: string; onScan: () => void; onClose: () => void }) {
  return (
    <>
      <h2>{props.original} is missing</h2>
      <p>
        {props.title} is made from {props.original}. It isn't in your ROM folder, so there is nothing to patch.
      </p>
      <footer className="start">
        <button className="main" onClick={props.onClose} autoFocus>
          OK
        </button>
        <button
          className="link"
          onClick={() => {
            props.onScan();
            props.onClose();
          }}
        >
          Scan again
        </button>
      </footer>
    </>
  );
}

export function Steps(props: { patched: boolean; progress: Progress | null; failed: boolean; last?: string }) {
  const { patched, progress: p, failed, last = "Copy to the SD card" } = props;
  const steps = [...(patched ? ["Download the patch", "Patch a copy", "Check the copy"] : []), last];
  // Each patched copy is checked as it is made, so both are done once copying starts.
  const now = p?.task === "copy" ? steps.length - 1 : p?.total ? 1 : 0;
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={s} aria-current={i === now ? "step" : undefined}>
          <i>{i < now ? <Tick /> : i > now ? null : failed ? <Alert /> : <Arrow />}</i>
          {s}
          <span className="sr">{i < now ? ", done" : i === now && failed ? ", failed" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

function Preview(props: {
  plan: Plan | null;
  name: string;
  replace: boolean;
  onReplace: (r: boolean) => void;
  onCancel: () => void;
  onGo: () => void;
}) {
  const { plan, replace } = props;
  if (!plan) return <h2>Checking what's on the card…</h2>;
  const by = (s: string) => plan.items.filter((i) => i.state === s);
  const different = by("different");
  const going = [...by("new"), ...(replace ? different : [])];
  const bytes = going.reduce((n, i) => n + i.size, 0);
  const full = plan.free !== null && bytes > plan.free;
  const skipped = [...by("too_big"), ...by("missing")];
  const homeless = by("no_folder");
  return (
    <>
      <h2>
        {going.length ? `Send ${count(going.length, "game")} to ${props.name}` : `Nothing new for ${props.name}`}
      </h2>
      <p>
        {going.length > 0 && `${size(bytes)}`}
        {going.length > 0 && plan.free !== null && `, with ${size(plan.free)} free on the card`}
        {going.length > 0 && ". "}
        {by("same").length > 0 && `${count(by("same").length, "game is", "games are")} already there.`}
      </p>
      {full && <p role="alert">There isn't enough space. Select fewer games.</p>}
      {skipped.length > 0 && (
        <p>
          {count(skipped.length, "game")} can't be copied, because the file is over 4 GB on a FAT32 card or has gone.
        </p>
      )}
      {homeless.length > 0 && (
        <p>
          {count(homeless.length, "game")} won't be copied, because {props.name} has no folder for that system. You can
          give it one in Settings.
        </p>
      )}
      {different.length > 0 && (
        <label className="check">
          <input type="checkbox" checked={replace} onChange={(e) => props.onReplace(e.target.checked)} />
          Replace {count(different.length, "file")} on the card that {different.length === 1 ? "has" : "have"} the same
          name but {different.length === 1 ? "is" : "are"} different
        </label>
      )}
      {going.length > 0 && (
        <details>
          <summary>See the games</summary>
          <ul className="names">
            {going.map((i) => (
              <li key={i.id}>
                {i.title} <small>{i.folder}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      <footer className="start">
        <button className="main" disabled={!going.length || full} onClick={props.onGo}>
          Send
        </button>
        <button className="link" onClick={props.onCancel}>
          Cancel
        </button>
      </footer>
    </>
  );
}

function NotSent({ report: r }: { report: Report }) {
  if (!r.kept.length && !r.failed.length) return null;
  return (
    <details open={r.failed.length > 0}>
      <summary>{count(r.kept.length + r.failed.length, "game")} not sent</summary>
      <ul className="names">
        {r.failed.map(([t, why], i) => (
          <li key={`f${i}`}>
            {t} <small>{sentence(why)}</small>
          </li>
        ))}
        {r.kept.map((t, i) => (
          <li key={`k${i}`}>
            {t} <small>A different file with this name was kept.</small>
          </li>
        ))}
      </ul>
    </details>
  );
}
