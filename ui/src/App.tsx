import { listen } from "@tauri-apps/api/event";
import { open as askComputer } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, count, type Achievements, type Game, type Patch, type Progress, type Settings, type Snapshot } from "./api";
import { device, KeyCap } from "./device";
import { Discover } from "./Discover";
import { Games } from "./Games";
import { Intro } from "./Intro";
import { Mine } from "./Mine";
import { Arrow } from "./Pixels";
import { PatchHere } from "./PatchHere";
import { PickFolder } from "./PickFolder";
import { Send } from "./Send";
import { SettingsPage } from "./SettingsPage";
import { Target } from "./Target";

type View = "games" | "discover" | "mine" | "settings";
export interface Sending {
  ids: string[];
  patch: Patch | null;
  title: string;
  icon: string | null;
  /** The system, when it is one game. */
  system: string | null;
}

const views = [
  { id: "games", name: "Games" },
  { id: "discover", name: "Discover" },
  { id: "mine", name: "My achievements" },
  { id: "settings", name: "Settings" },
] as const;

export function App() {
  const [state, setState] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>("games");
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [handheld, setHandheld] = useState(() => localStorage.getItem("handheld"));
  const [mine, setMine] = useState<Achievements | null>(null);
  const [mineProblem, setMineProblem] = useState<string | null>(null);
  /** The introduction, opened again from Settings. */
  const [intro, setIntro] = useState(false);
  const [adding, setAdding] = useState(false);
  const [first, setFirst] = useState<string | null>(null);
  /** On a handheld the app has its own folder chooser; this is who waits for its answer. */
  const [answer, setAnswer] = useState<{ give: (path: string | null) => void } | null>(null);
  const scanNow = useRef(false);
  const scanAgain = useRef(false);

  // The app keeps this for a while, so asking each time the window comes back is cheap.
  const hasKey = !!state?.has_key;
  useEffect(() => {
    if (!hasKey) return setMine(null);
    const look = () => void api.achievements(false).then(
        (m) => (setMine(m), setMineProblem(null)),
        (e) => setMineProblem(String(e)),
      );
    look();
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, [hasKey]);
  const scores = useMemo(() => new Map(mine?.games.map((g) => [g.game_id, g])), [mine]);

  const setGames = (games: Game[]) => setState((s) => s && { ...s, games });

  const scan = useCallback(async (fresh = false) => {
    // Something changed during a scan, such as the account, so look once more after it.
    if (scanNow.current) return void (scanAgain.current = true);
    scanNow.current = true;
    setScanning(true);
    setProgress(null);
    setProblem(null);
    try {
      const next = await api.scan(fresh);
      setState(next);
      setProblem(next.problems[0] ?? null);
    } catch (e) {
      if (e !== "Stopped") setProblem(String(e));
    } finally {
      scanNow.current = false;
      setScanning(false);
      if (scanAgain.current) {
        scanAgain.current = false;
        scan();
      }
    }
  }, []);

  useEffect(() => {
    const off = listen<Progress>("progress", ({ payload }) => {
      if (payload.task === "scan" || payload.task === "lists") setProgress(payload);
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

  if (!state) return <p className="center">{problem ?? "Opening…"}</p>;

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
  const { here } = state;
  const on = here ? "android" : current ? (state.layouts.find((l) => l.id === current.layout.preset)?.runs ?? "linux") : "windows";

  const chooseFolder = async () => {
    const path = here
      ? await new Promise<string | null>((give) => setAnswer({ give }))
      : await askComputer({ directory: true, title: "Choose a ROM folder" });
    setAnswer(null);
    if (!path) return false;
    if (!state.settings.rom_folders.includes(path)) {
      try {
        await save({ ...state.settings, rom_folders: [...state.settings.rom_folders, path] });
      } catch (e) {
        setProblem(String(e));
        return false;
      }
    }
    scan();
    return true;
  };

  const picker = answer && <PickFolder onPick={answer.give} />;

  if (!state.settings.setup_done || intro) {
    return (
      <>
      {picker}
      <Intro
        games={state.games}
        played={new Set(mine?.games.filter((g) => g.earned).map((g) => g.game_id))}
        settings={state.settings}
        hasKey={state.has_key}
        handheld={current}
        scanning={scanning}
        progress={progress}
        onFolder={chooseFolder}
        onConnected={(settings) => {
          setState((s) => s && { ...s, settings, has_key: true });
          if (settings.rom_folders.length) scan();
        }}
        onDone={(game) => {
          setIntro(false);
          setFirst(game);
          setView("games");
          if (!state.settings.setup_done) save({ ...state.settings, setup_done: true }).catch((e) => setProblem(String(e)));
        }}
      />
      </>
    );
  }

  const go = (to: View, add = false) => {
    setAdding(add);
    setView(to);
  };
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

  const target = (
    <Target handhelds={handhelds} current={current} onChoose={chooseHandheld} onAdd={() => go("settings", true)} />
  );

  return (
    <div className="app">
      <nav aria-label="Main">
        {device && <KeyCap name="L1" />}
        {views.map((v) => (
          <button
            key={v.id}
            aria-current={view === v.id ? "page" : undefined}
            onClick={() => go(v.id)}
          >
            <Arrow />
            {v.name}
          </button>
        ))}
        {device && <KeyCap name="R1" />}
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
            scores={scores}
            hasKey={state.has_key}
            scanning={scanning}
            progress={progress}
            picker={handheldPicker}
            target={target}
            here={here}
            handheld={current?.name ?? null}
            on={on}
            onSend={setSending}
            onFolder={chooseFolder}
            first={first}
          />
        )}
        {view === "discover" && (
          <Discover
            games={state.games}
            systems={state.systems}
            hasKey={state.has_key}
            scanning={scanning}
            target={target}
            here={here}
            handheld={current?.name ?? null}
            on={on}
            onSend={setSending}
            onSettings={() => go("settings")}
          />
        )}
        {view === "mine" && (
          <Mine
            mine={mine}
            problem={mineProblem}
            hasKey={state.has_key}
            onGames={() => go("games")}
            onSettings={() => go("settings")}
          />
        )}
        {view === "settings" && (
          <SettingsPage
            key={String(adding)}
            state={state}
            scanning={scanning}
            on={on}
            adding={adding}
            onSave={save}
            onChange={setState}
            onScan={scan}
            onFolder={chooseFolder}
            onIntro={() => setIntro(true)}
            onChoose={chooseHandheld}
          />
        )}
        <p className="sr" aria-live="polite">
          {scanning ? "Reading your games" : count(state.games.length, "game")}
        </p>
      </main>
      {picker}
      {sending?.patch && here && (
        <PatchHere
          key={sending.patch.md5}
          sending={{ ...sending, patch: sending.patch }}
          onGames={setGames}
          onScan={scan}
          onClose={() => setSending(null)}
        />
      )}
      {sending && !here && (
        <Send
          key={sending.ids.join() + (sending.patch?.md5 ?? "")}
          sending={sending}
          handhelds={handhelds}
          layouts={state.layouts}
          current={current}
          on={on}
          onScan={scan}
          onChoose={chooseHandheld}
          onSettings={(settings) => setState((s) => s && { ...s, settings })}
          onGames={setGames}
          onClose={() => setSending(null)}
        />
      )}
    </div>
  );
}
