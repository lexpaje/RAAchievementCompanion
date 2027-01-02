import { listen } from "@tauri-apps/api/event";
import { open as askComputer } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, count, type Achievements, type Offer, type Progress, type Settings, type Snapshot } from "./api";
import { AppProvider, useApp, type App as Shared, type Setting, type View } from "./context";
import { Cap, device, enterPage, leavePage, useKeys, useLook } from "./device";
import { Discover } from "./Discover";
import { useEmulators } from "./Emulators";
import { useFlow, type Card } from "./flow";
import { Games } from "./Games";
import { Intro } from "./Intro";
import { Bar, Halves } from "./kit";
import { Mine } from "./Mine";
import { look } from "./model";
import { Popular } from "./Popular";
import { PickFolder } from "./PickFolder";
import { SettingsPage } from "./SettingsPage";
import { short, useUpdates } from "./updates";

const views: [View, string][] = [["games", "Games"], ["discover", "Discover"], ["popular", "Popular"], ["mine", "My achievements"], ["settings", "Settings"]];

export function App() {
  const [state, setState] = useState<Snapshot | null>(null);
  const [offered, setOffers] = useState<Offer[] | null>(null);
  /** How many people have played each hack, by its RetroAchievements game. */
  const [players, setPlayers] = useState<Record<number, number>>({});
  const [view, setView] = useState<View>("games");
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  /** A game that must be seen in the list, whatever it is narrowed to. New each time, so asking twice works. */
  const [sought, setSought] = useState<{ id: string } | null>(null);
  const [setting, setSetting] = useState<Setting>("folder");
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [handheld, setHandheld] = useState(() => localStorage.getItem("handheld"));
  const [cards, setCards] = useState<(Card | null)[]>([]);
  const [mine, setMine] = useState<Achievements | null>(null);
  const [mineProblem, setMineProblem] = useState<string | null>(null);
  /** The introduction, opened again from Settings. */
  const [intro, setIntro] = useState(false);
  /** On a handheld the app has its own folder chooser; this is who waits for its answer. */
  const [answer, setAnswer] = useState<{ give: (path: string | null) => void } | null>(null);
  const scanNow = useRef(false);
  const scanAgain = useRef(false);
  const emus = useEmulators();
  const updates = useUpdates();

  const change = useCallback((part: Partial<Snapshot>) => setState((s) => s && { ...s, ...part }), []);
  const readOffers = () => api.offers().then((o) => setOffers(o?.length ? o : null), () => {}); // none at all means that it couldn't look;

  // The app keeps this for a while, so asking each time the window comes back is cheap.
  const hasKey = !!state?.has_key;
  const see = () =>
    void api.achievements(false).then(
      (m) => (setMine(m), setMineProblem(null)),
      (e) => setMineProblem(String(e)),
    );
  useEffect(() => {
    if (!hasKey) return setMine(null);
    see();
    addEventListener("focus", see);
    return () => removeEventListener("focus", see);
  }, [hasKey]);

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
      await readOffers();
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
        readOffers();
        if (s.settings.setup_done && s.settings.rom_folders.length) scan();
      })
      .catch((e) => setProblem(String(e)));
    return () => void off.then((f) => f());
  }, [scan]);

  // Notice a card as soon as it is put in.
  const handhelds = state?.settings.handhelds;
  useEffect(() => {
    if (device || !handhelds?.length) return setCards([]);
    let live = true;
    const see = async () => {
      const [paths, drives] = await Promise.all([api.connected(), api.drives()]);
      const next = paths.map((path) => {
        if (!path) return null;
        const drive = drives.filter((d) => path.startsWith(d.path)).sort((a, b) => b.path.length - a.path.length)[0];
        return { path, free: drive?.free ?? null };
      });
      if (live) setCards((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    const go = () => void see().catch(() => {});
    go();
    const timer = setInterval(go, 2500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [handhelds]);

  const hand = handhelds?.find((h) => h.name === handheld) ?? handhelds?.[0] ?? null;
  const card = (hand && cards[handhelds!.indexOf(hand)]) || null;
  const flow = useFlow({ hand, card, onChange: change, onSelect: setSelected });
  const games = state?.games ?? [];
  const offers = useMemo(
    () => offered?.map((o) => (o.kind === "hack" && players[o.game_id] !== undefined ? { ...o, players: players[o.game_id] } : o)) ?? null,
    [offered, players],
  );
  const info = useMemo(() => look(games, offers), [games, offers]);
  const scores = useMemo(() => new Map(mine?.games.map((g) => [g.game_id, g])), [mine]);
  const owned = useMemo(() => {
    const there = new Set(games.map((g) => g.system));
    return (state?.systems ?? []).filter((s) => there.has(s.id));
  }, [games, state?.systems]);
  // The first time this takes a while, so it goes one system at a time, those with the user's games first.
  useEffect(() => {
    if (!offered || !hasKey || scanning) return;
    let live = true;
    (async () => {
      const hacks = offered.filter((o) => o.kind === "hack");
      let ask = true;
      for (const s of new Set([...owned.map((s) => s.id), ...hacks.map((o) => o.system)])) {
        const ids = [...new Set(hacks.filter((o) => o.system === s).map((o) => o.game_id))];
        if (!ids.length) continue;
        const now = await api.players(s, ids, ask);
        if (!live) return;
        // After a failure, show what is known and don't ask for more.
        ask &&= now.next === null;
        setPlayers((old) => ({ ...old, ...now.players }));
      }
    })().catch(() => {});
    return () => void (live = false);
  }, [offered, hasKey, scanning]);
  const onHand = useMemo(() => new Set(hand ? state?.sent[hand.name] : []), [state?.sent, hand?.name]);
  useKeys({ b: () => (setOpen(false), leavePage()) }, open, true);

  if (!state) return <p className="opening">{problem ?? "Opening…"}</p>;

  const save = async (settings: Settings) => {
    await api.saveSettings(settings);
    change({ settings });
  };
  const chooseFolder = async () => {
    const path = device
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
  const go = (to: View) => {
    setOpen(false);
    flow.show(false);
    setView(to);
  };

  const app: Shared = {
    state, change, save, offers, info, mine, mineProblem, scores, owned, scanning, scan, chooseFolder,
    hand, card, cards, emus, flow, updates, view, open, setOpen, go, setting, selected,
    chooseHand: (name) => (localStorage.setItem("handheld", name), setHandheld(name)),
    isOn: (g) => onHand.has(g.id),
    select: setSelected,
    sought,
    goSetting: (s) => {
      flow.show(false);
      setSetting(s);
      setView("settings");
      setOpen(true);
      enterPage();
    },
    showGame: (id) => {
      flow.show(false);
      setView("games");
      setSelected(id);
      setSought({ id });
      setOpen(true);
      enterPage();
    },
    startIntro: () => setIntro(true),
  };

  const inIntro = !state.settings.setup_done || intro;
  return (
    <AppProvider value={app}>
      {answer && <PickFolder onPick={answer.give} />}
      {inIntro ? (
        <Intro
          progress={progress}
          onDone={(game) => {
            setIntro(false);
            setView("games");
            setOpen(false);
            leavePage();
            if (game) setSelected(game);
            if (!state.settings.setup_done) save({ ...state.settings, setup_done: true }).catch((e) => setProblem(String(e)));
          }}
        />
      ) : (
        <Halves open={open || !!flow.now?.shown}>
          {view === "games" && <Games band={<Band progress={progress} problem={problem} onDismiss={() => setProblem(null)} />} />}
          {view === "discover" && <Discover band={<Band progress={progress} problem={problem} onDismiss={() => setProblem(null)} />} />}
          {view === "popular" && <Popular band={<Band progress={progress} problem={problem} onDismiss={() => setProblem(null)} />} />}
          {view === "mine" && <Mine />}
          {view === "settings" && <SettingsPage onSelect={setSetting} />}
        </Halves>
      )}
      <p className="vh" aria-live="polite">
        {scanning ? "Reading your games" : count(games.length, "game")}
      </p>
    </AppProvider>
  );
}

/** The menu, and what goes beside it on a computer. */
export function Nav({ children }: { children?: ReactNode }) {
  const { view, go } = useApp();
  // In a narrow window the tools don't fit beside the tabs, so they get a line of their own.
  const under = useLook().name.includes("nar");
  return (
    <>
    <nav aria-label="Main">
      {device && <Cap name="L1" />}
      {views.map(([id, name]) => (
        <button key={id} data-view={id} className={view === id ? "on" : ""} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}>
          {name}
        </button>
      ))}
      {device ? <Cap name="R1" /> : children && !under && <span className="tools">{children}</span>}
    </nav>
    {!device && children && under && <div className="tools under">{children}</div>}
    </>
  );
}

/** One line above the list for what is going on, or what needs doing. */
function Band(props: { progress: Progress | null; problem: string | null; onDismiss: () => void }) {
  const { flow, updates, scanning, state, goSetting, scan } = useApp();
  const p = props.progress;
  const f = flow.now;
  const bar = (text: string, part: number | null, end: ReactNode) => (
    <div className="band">
      <span>{text}</span>
      {part !== null && <Bar part={part} />}
      {end}
    </div>
  );
  if (f && !f.shown)
    return bar(
      f.is === "busy" ? `${f.offer ? "Patching" : "Sending"} ${f.offer || f.ids.length === 1 ? f.title : count(f.ids.length, "game")}`
        : `${f.title}: ${f.is === "done" ? "ready" : "needs attention"}`,
      f.is === "busy" ? f.part : null,
      <button className="lk" onClick={() => flow.show(true)}>
        Show
      </button>,
    );
  if (scanning) {
    const naming = p?.task === "lists";
    return bar(
      naming ? "Naming your games" : p?.total ? `Reading your games, ${p.done.toLocaleString()} of ${p.total.toLocaleString()}` : "Reading your games",
      p?.total ? p.done / p.total : 0,
      <button className="lk" onClick={() => api.stop("scan")}>
        Stop
      </button>,
    );
  }
  if (props.problem)
    return (
      <div className="band" role="alert">
        <span>{props.problem.replace(/\.?$/, ".")}</span>
        <button className="lk" onClick={() => scan()}>
          Try again
        </button>
        <button className="lk" onClick={props.onDismiss}>
          Hide
        </button>
      </div>
    );
  if (updates.fresh)
    return bar(
      `Tassei ${short(updates.found!.version)} is available.`,
      null,
      <>
        <button className="lk" onClick={() => goSetting("updates")}>
          Show
        </button>
        <button className="lk" onClick={updates.later}>
          Later
        </button>
      </>,
    );
  if (!state.has_key)
    return bar(
      "Connect RetroAchievements to see patches and achievements.",
      null,
      <button className="lk" onClick={() => goSetting("account")}>
        Connect
      </button>,
    );
  return null;
}
