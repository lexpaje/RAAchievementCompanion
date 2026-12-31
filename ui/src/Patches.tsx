import { Search } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, count, type Game, type Hack, type Patch, type Progress, type System } from "./api";
import { Details } from "./Details";
import { Icon } from "./Icon";
import { List } from "./List";
import type { Runs } from "./PlayWith";

export function Patches(props: {
  games: Game[];
  systems: System[];
  hasKey: boolean;
  checking: Progress | null;
  picker: ReactNode;
  on: Runs;
  onSend: (ids: string[], patch: Patch | null, title: string) => void;
  onSettings: () => void;
}) {
  const { games, checking } = props;
  const [tab, setTab] = useState<"yours" | "hacks">("yours");
  const [text, setText] = useState("");
  const [system, setSystem] = useState("");
  const [hacks, setHacks] = useState<Hack[]>([]);
  const [game, setGame] = useState<string | null>(null);
  const [hack, setHack] = useState<Hack | null>(null);
  const search = useDeferredValue(text.trim().toLowerCase());

  const present = useMemo(() => {
    const owned = new Set(games.map((g) => g.system));
    return props.systems.filter((s) => s.patchable && owned.has(s.id));
  }, [games, props.systems]);
  const yours = games.filter(
    (g) =>
      (g.patches ?? 0) > 0 &&
      (!system || g.system === system) &&
      (!search || g.title.toLowerCase().includes(search)),
  );
  const chosen = games.find((g) => g.id === game);

  useEffect(() => {
    if (tab !== "hacks") return;
    let current = true;
    api.searchHacks(search, system || null).then((h) => current && setHacks(h), () => {});
    return () => void (current = false);
  }, [tab, search, system]);

  if (!props.hasKey) {
    return (
      <div className="center">
        <h1>Connect RetroAchievements</h1>
        <p className="quiet">Patches come from RetroAchievements, which needs your personal key.</p>
        <button className="main" onClick={props.onSettings}>
          Add your key
        </button>
      </div>
    );
  }

  const open = tab === "yours" ? chosen : hack;
  return (
    <div className={open ? "split open" : "split"}>
      <section className="browse">
        <header>
          <label className="search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              placeholder={tab === "yours" ? "Search your games" : "Search hacks by name"}
              aria-label={tab === "yours" ? "Search your games" : "Search hacks by name"}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <select aria-label="System" value={system} onChange={(e) => setSystem(e.target.value)}>
            <option value="">All systems</option>
            {present.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </header>
        <div className="tabs" role="group" aria-label="Show">
          <button aria-pressed={tab === "yours"} onClick={() => setTab("yours")}>
            For your games
          </button>
          <button aria-pressed={tab === "hacks"} onClick={() => setTab("hacks")}>
            Hacks
          </button>
        </div>
        {tab === "yours" && checking && (
          <div className="working small">
            <progress value={checking.done} max={checking.total || 1} aria-label="Checking for patches" />
            <span className="quiet">
              Checked {checking.done.toLocaleString()} of {checking.total.toLocaleString()}
            </span>
          </div>
        )}
        {tab === "yours" ? (
          yours.length ? (
            <List items={yours} label="Games with patches" id={(g) => g.id} selected={game} onOpen={(g) => setGame(g.id)}>
              {(g) => (
                <>
                  <Icon path={g.icon} title={g.title} />
                  <span className="what">
                    <b>{g.title}</b>
                    <small>{g.system_name}</small>
                  </span>
                  <span className="quiet">{count(g.patches!, "version")}</span>
                </>
              )}
            </List>
          ) : (
            <p className="empty quiet">
              {checking
                ? "Games with translations, fixes and bonus sets will appear here."
                : search || system
                  ? "Nothing matches."
                  : "No patched versions were found for your games. Try Hacks instead."}
            </p>
          )
        ) : hacks.length ? (
          <List items={hacks} label="Hacks" id={(h) => h.game_id} selected={hack?.game_id ?? null} onOpen={setHack}>
            {(h) => (
              <>
                <Icon path={h.icon} title={h.title} />
                <span className="what">
                  <b>{h.title}</b>
                  <small>{h.system_name}</small>
                </span>
                <span className="quiet">{count(h.achievements, "achievement")}</span>
              </>
            )}
          </List>
        ) : (
          <p className="empty quiet">
            {search || system ? "Nothing matches." : "Search by name, or choose a system."}
          </p>
        )}
      </section>
      {open && (
        <Details
          key={tab === "yours" ? chosen!.id : hack!.game_id}
          game={tab === "yours" ? chosen : undefined}
          hack={tab === "hacks" ? hack! : undefined}
          hasKey
          picker={props.picker}
          on={props.on}
          onSend={props.onSend}
          onSettings={props.onSettings}
          onClose={() => (tab === "yours" ? setGame(null) : setHack(null))}
        />
      )}
    </div>
  );
}
