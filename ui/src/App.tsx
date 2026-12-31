import { listen } from "@tauri-apps/api/event";
import { Gamepad2, Puzzle, Settings as Gear } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, count, type Game, type Patch, type Progress, type Settings, type Snapshot } from "./api";
import { Games } from "./Games";
import { Patches } from "./Patches";
import { Send } from "./Send";
import { SettingsPage } from "./SettingsPage";
import { Setup } from "./Setup";

type View = "games" | "patches" | "settings";
export interface Sending {
  ids: string[];
  patch: Patch | null;
  title: string;
}

const views = [
  { id: "games", name: "Games", icon: Gamepad2 },
  { id: "patches", name: "Patches", icon: Puzzle },
  { id: "settings", name: "Settings", icon: Gear },
] as const;

export function App() {
  const [state, setState] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>("games");
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [checking, setChecking] = useState<Progress | null>(null);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [handheld, setHandheld] = useState(() => localStorage.getItem("handheld"));
  const scanNow = useRef(false);

  const setGames = (games: Game[]) => setState((s) => s && { ...s, games });

  const scan = useCallback(async (fresh = false) => {
    if (scanNow.current) return;
    scanNow.current = true;
    setScanning(true);
    setProgress(null);
    setProblem(null);
    try {
      await api.stop("check");
      const next = await api.scan(fresh);
      setState(next);
      setProblem(next.problems[0] ?? null);
      setChecked(false);
    } catch (e) {
      if (e !== "Stopped") setProblem(String(e));
    } finally {
      scanNow.current = false;
      setScanning(false);
    }
  }, []);

  // RetroAchievements asks apps not to call more than they need, so only once someone looks.
  const wanted = view === "patches" && !!state?.has_key && !scanning && !checked;
  useEffect(() => {
    if (!wanted) return;
    setChecked(true);
    api
      .checkPatches()
      .then(setGames)
      // Stopping is not a problem, and the next time carries on where this left off.
      .catch((e) => e !== "Stopped" && setProblem(String(e)))
      .finally(() => setChecking(null));
  }, [wanted]);

  useEffect(() => {
    const off = listen<Progress>("progress", ({ payload }) => {
      if (payload.task === "check") setChecking(payload);
      else if (payload.task === "scan" || payload.task === "lists") setProgress(payload);
    });
    api
      .start()
      .then((s) => {
        setState(s);
        if (s.settings.setup_done && s.settings.rom_folders.length) scan();
      })
      .catch((e) => setProblem(String(e)));
    return () => void off.then((f) => f());
  }, [scan]);

  if (!state) return <p className="center quiet">{problem ?? "Opening…"}</p>;

  const save = async (settings: Settings) => {
    await api.saveSettings(settings);
    setState((s) => s && { ...s, settings });
  };
  const chooseHandheld = (name: string) => {
    localStorage.setItem("handheld", name);
    setHandheld(name);
  };
  const { handhelds } = state.settings;
  const current = handhelds.find((h) => h.name === handheld) ?? handhelds[0] ?? null;

  // A handheld with folder names of its own could be either, so assume the simplest list.
  const on = current ? (state.layouts.find((l) => l.id === current.layout.preset)?.runs ?? "linux") : "windows";

  if (!state.settings.setup_done) {
    return (
      <Setup
        state={state}
        onChange={setState}
        onDone={async () => {
          await save({ ...state.settings, setup_done: true });
          scan();
        }}
      />
    );
  }

  const send = (ids: string[], patch: Patch | null, title: string) => setSending({ ids, patch, title });
  const handheldPicker = handhelds.length > 1 && current && (
    <select
      aria-label="Handheld"
      value={current.name}
      onChange={(e) => chooseHandheld(e.target.value)}
    >
      {handhelds.map((h) => (
        <option key={h.name}>{h.name}</option>
      ))}
    </select>
  );

  return (
    <div className="app">
      <nav aria-label="Main">
        {views.map((v) => (
          <button
            key={v.id}
            aria-current={view === v.id ? "page" : undefined}
            onClick={() => setView(v.id)}
          >
            <v.icon size={20} strokeWidth={1.75} aria-hidden />
            {v.name}
          </button>
        ))}
      </nav>
      <main>
        {problem && (
          <div className="notice" role="alert">
            <span>{problem}</span>
            <button className="link" onClick={() => scan()}>
              Try again
            </button>
            <button className="link" onClick={() => setProblem(null)}>
              Dismiss
            </button>
          </div>
        )}
        {view === "games" && (
          <Games
            games={state.games}
            systems={state.systems}
            hasKey={state.has_key}
            scanning={scanning}
            progress={progress}
            picker={handheldPicker}
            on={on}
            onSend={send}
            onSettings={() => setView("settings")}
          />
        )}
        {view === "patches" && (
          <Patches
            games={state.games}
            systems={state.systems}
            hasKey={state.has_key}
            checking={checking}
            picker={handheldPicker}
            on={on}
            onSend={send}
            onSettings={() => setView("settings")}
          />
        )}
        {view === "settings" && (
          <SettingsPage state={state} scanning={scanning} onSave={save} onChange={setState} onScan={scan} />
        )}
        <p className="sr" aria-live="polite">
          {scanning ? "Reading your games" : count(state.games.length, "game")}
        </p>
      </main>
      {sending && (
        <Send
          key={sending.ids.join() + (sending.patch?.md5 ?? "")}
          sending={sending}
          handhelds={handhelds}
          layouts={state.layouts}
          current={current}
          onChoose={chooseHandheld}
          onSettings={(settings) => setState((s) => s && { ...s, settings })}
          onGames={setGames}
          onClose={() => setSending(null)}
        />
      )}
    </div>
  );
}
