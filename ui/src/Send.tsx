import { listen } from "@tauri-apps/api/event";
import { Check, CircleAlert } from "lucide-react";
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

/** Patches, checks and copies. A single game starts at once; several are previewed first. */
export function Send(props: {
  sending: Sending;
  handhelds: Handheld[];
  layouts: Preset[];
  current: Handheld | null;
  onChoose: (name: string) => void;
  onSettings: (s: Settings) => void;
  onGames: (g: Game[]) => void;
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
      setProgress(null);
      try {
        const sent = await api.send(sending.ids, sending.patch, current.name, card, overwrite);
        setReport(sent.report);
        props.onGames(sent.games);
      } catch (e) {
        setProblem(String(e));
      } finally {
        setBusy(false);
      }
    },
    [card, current, sending],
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
        <h2>{sending.title}</h2>
        <ol className="steps">
          {sending.patch && <li className={copying ? "done" : "now"}>Make and check the patched game</li>}
          <li className={copying || !sending.patch ? "now" : ""}>Copy to {name} and check the copy</li>
        </ol>
        <progress
          aria-label="Sending"
          value={copying ? progress.done : undefined}
          max={copying ? progress.total || 1 : undefined}
        />
        <footer>
          <button className="plain" onClick={close}>
            Stop
          </button>
        </footer>
      </>
    );
  } else if (finished) {
    body = (
      <>
        {stopped ? (
          <>
            <h2>Stopped</h2>
            <p>{report?.copied ? `${count(report.copied, "game")} had already been copied.` : "Nothing was copied."}</p>
          </>
        ) : failed ? (
          <>
            <CircleAlert className="big warn" aria-hidden />
            <h2>{sending.title} wasn't sent</h2>
            <p>{sentence(failed)}</p>
          </>
        ) : kept ? (
          <>
            <CircleAlert className="big warn" aria-hidden />
            <h2>Already a different file there</h2>
            <p>{name} has another file with the same name. Replace it with this one?</p>
          </>
        ) : (
          <Done report={report!} single={single} title={sending.title} name={name} />
        )}
        <footer>
          <button className={kept || failed ? "plain" : "main"} onClick={props.onClose} autoFocus={!kept}>
            {kept ? "Keep the old file" : failed ? "Close" : "Done"}
          </button>
          {kept && (
            <button className="main" onClick={() => go(true)}>
              Replace it
            </button>
          )}
          {failed && (
            <button className="main" onClick={() => go(false)}>
              Try again
            </button>
          )}
        </footer>
      </>
    );
  } else if (!card) {
    body = (
      <>
        <h2>{cards ? `Connect ${name}` : "Looking for the card…"}</h2>
        {cards && <p>Put its SD card in your computer's card reader. Sending starts by itself.</p>}
        <footer>
          {handhelds.length > 1 && (
            <select aria-label="Handheld" value={current.name} onChange={(e) => props.onChoose(e.target.value)}>
              {handhelds.map((h) => (
                <option key={h.name}>{h.name}</option>
              ))}
            </select>
          )}
          <span className="grow" />
          <button className="plain" onClick={props.onClose}>
            Cancel
          </button>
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
        e.preventDefault();
        close();
      }}
    >
      <div className="stack">{body}</div>
    </dialog>
  );
}

const sentence = (s: string) => {
  const t = s[0].toUpperCase() + s.slice(1);
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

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
        {going.length > 0 && plan.free !== null && `, with ${size(plan.free)} free on the card. `}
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
      <footer>
        <button className="plain" onClick={props.onCancel}>
          Cancel
        </button>
        <button className="main" disabled={!going.length || full} onClick={props.onGo}>
          Send
        </button>
      </footer>
    </>
  );
}

function Done({ report: r, single, title, name }: { report: Report; single: boolean; title: string; name: string }) {
  return (
    <>
      <Check className="big good" aria-hidden />
      {single ? (
        <h2>{r.copied ? `${title} is on ${name}` : `${title} was already on ${name}`}</h2>
      ) : (
        <h2>{count(r.copied, "game")} sent</h2>
      )}
      <p>
        {r.copied > 0 && "Every copy was checked against the original. "}
        You can now eject the card.
      </p>
      {!single && (r.kept.length > 0 || r.failed.length > 0) && (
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
      )}
    </>
  );
}
