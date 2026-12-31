import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Game, type Patch, type Progress } from "./api";
import type { Sending } from "./App";
import { Blocks } from "./Blocks";
import { emulatorFor } from "./PlayWith";
import { Missing, missingFrom, sentence, Steps, Title } from "./Send";

/** On the handheld itself: patches a copy, checks it and keeps it beside the original. */
export function PatchHere(props: {
  sending: Sending & { patch: Patch };
  onGames: (g: Game[]) => void;
  onScan: () => void;
  onClose: () => void;
}) {
  const { sending } = props;
  const box = useRef<HTMLDialogElement>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const started = useRef(false);

  const go = useCallback(async () => {
    setProblem(null);
    setProgress(null);
    try {
      props.onGames(await api.patchHere(sending.patch));
      setDone(true);
    } catch (e) {
      setProblem(String(e));
    }
  }, [sending]);
  useEffect(() => {
    box.current?.showModal();
    const off = listen<Progress>("progress", ({ payload }) => payload.task === "patch" && setProgress(payload));
    if (!started.current) {
      started.current = true;
      go();
    }
    return () => void off.then((f) => f());
  }, [go]);

  const busy = !done && !problem;
  const close = () => (busy ? api.stop("send") : props.onClose());
  const missing = missingFrom(problem);
  const steps = <Steps patched progress={progress} failed={!!problem} last="Save beside your original" />;
  const emulator = emulatorFor(sending.patch.system, "android");
  const finish = (
    <button className="main" onClick={props.onClose} autoFocus>
      Back to my games
    </button>
  );
  return (
    <dialog
      ref={box}
      aria-label="Patch and save"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="stack">
        {done ? (
          <>
            <Title sending={sending} sub="Saved beside your original">
              Ready to play
            </Title>
            <p>{emulator && `Open it in ${emulator.label}, signed in to RetroAchievements.`}</p>
            <footer className="start">{finish}</footer>
          </>
        ) : missing ? (
          <Missing title={sending.title} original={missing} onScan={props.onScan} onClose={props.onClose} />
        ) : problem === "Stopped" ? (
          <>
            <h2>Stopped</h2>
            <p>Nothing was saved.</p>
            <footer className="start">{finish}</footer>
          </>
        ) : problem ? (
          <>
            <h2>{sending.title} wasn't patched</h2>
            {steps}
            <p>{sentence(problem)}</p>
            <footer className="start">
              <button className="main" onClick={go}>
                Try again
              </button>
              <button className="link" onClick={props.onClose}>
                Close
              </button>
            </footer>
          </>
        ) : (
          <>
            <Title sending={sending}>Patching {sending.title}</Title>
            {steps}
            <Blocks label="Patching" done={progress?.total ? progress.done : undefined} total={progress?.total} />
            <button className="link" onClick={close}>
              Cancel
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
