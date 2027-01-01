import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, useState } from "react";
import { api, size, type Progress, type Update } from "./api";
import { useApp } from "./context";
import { device } from "./device";
import { sentence } from "./flow";
import { Go, Kv, Line, Page } from "./kit";

/** "0.1.0" as people say it. */
export const short = (version: string) => version.replace(/\.0$/, "");

const LATER = "later-update";

export interface Updates {
  /** null when there is nothing newer, undefined while that isn't known. */
  found: Update | null | undefined;
  /** The user hasn't put this version off. */
  fresh: boolean;
  later: () => void;
  checking: boolean;
  /** How much is downloaded, or null when nothing is being downloaded. */
  part: number | null;
  problem: string | null;
  check: () => void;
  install: () => void;
}

const cannot = {
  damaged: "Android can't read the download. Try again.",
  signature:
    "Android can't install this version over yours, because it was signed with another key. Uninstall Tassei, then install the new version from its page. Your games and patched copies stay, but you set up Tassei again.",
};

export function useUpdates(): Updates {
  const [found, setFound] = useState<Update | null>();
  const [later, setLater] = useState(() => localStorage.getItem(LATER));
  const [checking, setChecking] = useState(false);
  const [part, setPart] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    // The app asks GitHub once a day, so this is cheap. Without a connection it says nothing.
    const see = () => void (busy.current || api.findUpdate(false).then((u) => setFound(u), () => {}));
    see();
    addEventListener("focus", see);
    const off = listen<Progress>("progress", ({ payload: p }) => {
      if (p.task === "update" && busy.current) setPart(p.total ? p.done / p.total : 0);
    });
    return () => {
      removeEventListener("focus", see);
      off.then((f) => f());
    };
  }, []);

  const check = () => {
    // The button stays pressable, because a handheld's focus would leave a disabled one.
    if (checking) return;
    setChecking(true);
    setProblem(null);
    api
      .findUpdate(true)
      .then(setFound, (e) => setProblem(String(e)))
      .finally(() => setChecking(false));
  };
  const install = async () => {
    if (busy.current) return;
    busy.current = true;
    setProblem(null);
    setPart(0);
    try {
      const file = await api.getUpdate();
      // On Windows the new version opens now, and this one closes.
      const says = device?.install(file);
      if (says) setProblem(cannot[says]);
    } catch (e) {
      if (e !== "Stopped") setProblem(String(e));
    } finally {
      busy.current = false;
      setPart(null);
    }
  };
  return {
    found, checking, part, problem, check, install,
    fresh: !!found && found.version !== later,
    later: () => found && (localStorage.setItem(LATER, found.version), setLater(found.version)),
  };
}

export function UpdatesPage({ onBack }: { onBack: () => void }) {
  const { state, updates } = useApp();
  const { found, checking, part, problem } = updates;
  const getting = part !== null;
  return (
    <Page
      className="one"
      onBack={onBack}
      top={
        <>
          <h1>Updates</h1>
          <p>You have Tassei {short(state.version)}</p>
        </>
      }
      foot={
        getting ? (
          <Go look="quiet" onClick={() => api.stop("update")}>
            Stop
          </Go>
        ) : found ? (
          <Go look="ink" onClick={updates.install}>{`Update to ${short(found.version)}`}</Go>
        ) : undefined
      }
    >
      {problem && <p role="alert">{sentence(problem)}</p>}
      {found && (
        <>
          <Kv k="New version">{short(found.version)}</Kv>
          <Kv k="Download">{getting && `${Math.round(part * 100)}% of `}{size(found.size)}</Kv>
          <Line disabled={getting} onClick={() => openUrl(found.page)}>
            See what changed
          </Line>
          <p className="tip">{device ? "Android asks you before it installs the new version." : "Tassei closes and opens again. Your settings and games stay as they are."}</p>
        </>
      )}
      {found === null && !problem && <Kv k="There is no newer version" />}
      {!found && (
        <Line onClick={updates.check}>
          {checking ? "Checking…" : "Check for updates"}
        </Line>
      )}
    </Page>
  );
}
