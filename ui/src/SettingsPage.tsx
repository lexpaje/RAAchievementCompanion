import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState, type ReactNode } from "react";
import { About } from "./About";
import { AddHandheld } from "./AddHandheld";
import { api, count, size, type Drive, type Handheld, type Settings, type Snapshot } from "./api";
import { device, Hints, swapButtons, swapped, useBack } from "./device";
import { Castle } from "./Castle";
import { KeyForm } from "./KeyForm";
import { Arrow } from "./Pixels";
import { emulatorFor, Emulators, type Runs } from "./PlayWith";

type Page = "all" | "folders" | "add" | "account" | "emulators" | "about" | { handheld: string };

/** One row for each thing that can be changed; each opens a page of its own. */
export function SettingsPage(props: {
  state: Snapshot;
  scanning: boolean;
  on: Runs;
  /** Start on "add a handheld". */
  adding: boolean;
  onSave: (s: Settings) => Promise<void>;
  onChange: (s: Snapshot) => void;
  onScan: (fresh?: boolean) => void;
  onFolder: () => Promise<boolean>;
  onIntro: () => void;
  onChoose: (handheld: string) => void;
}) {
  const { state } = props;
  const { settings } = state;
  const [page, setPage] = useState<Page>(props.adding ? "add" : "all");
  const [problem, setProblem] = useState<string | null>(null);
  const [cards, setCards] = useState<(string | null)[]>([]);
  const [drives, setDrives] = useState<Drive[]>([]);
  useEffect(() => {
    const look = () => {
      api.connected().then(setCards, () => {});
      api.drives().then(setDrives, () => {});
    };
    look();
    const timer = setInterval(look, 5000);
    return () => clearInterval(timer);
  }, [settings.handhelds]);

  const save = (s: Settings, rescan = false) => {
    setProblem(null);
    return props.onSave(s).then(
      () => rescan && props.onScan(),
      (e) => setProblem(String(e)),
    );
  };
  const back = () => setPage("all");
  useBack(page !== "all", back);
  const [, redraw] = useState(0);

  if (page === "add") {
    return (
      <Shell>
        <AddHandheld
          layouts={state.layouts}
          onAdded={(s, name) => {
            props.onChange({ ...state, settings: s });
            props.onChoose(name);
            back();
          }}
          onCancel={back}
        />
      </Shell>
    );
  }
  if (page === "about") {
    return (
      <Shell>
        <About onBack={back} />
      </Shell>
    );
  }
  if (page !== "all") {
    const handheld = typeof page === "object" ? settings.handhelds.find((h) => h.name === page.handheld) : null;
    const names = { folders: "ROM folder", account: "Account", emulators: "Emulators" };
    return (
      <Shell>
        <div className="page">
          <h1>{typeof page === "object" ? page.handheld : names[page]}</h1>
          {problem && <p role="alert">{problem}.</p>}
          {page === "folders" && (
            <Folders state={state} scanning={props.scanning} save={save} onFolder={props.onFolder} onScan={props.onScan} />
          )}
          {page === "account" &&
            (state.has_key ? (
              <div className="line">
                <span className="grow">Signed in to RetroAchievements as {settings.account?.name}</span>
                <button
                  className="link"
                  onClick={() =>
                    api.disconnect().then(
                      (s) => props.onChange({ ...state, settings: s, has_key: false }),
                      (e) => setProblem(String(e)),
                    )
                  }
                >
                  Sign out
                </button>
              </div>
            ) : (
              <>
                <p>
                  The key lets this app read your points. It's in{" "}
                  <button className="link inline" onClick={() => openUrl("https://retroachievements.org/settings")}>
                    your settings on retroachievements.org
                  </button>
                  , and it stays on this {device ? "handheld" : "computer"}.
                </p>
                <KeyForm
                  button="Connect"
                  onSaved={(s) => {
                    props.onChange({ ...state, settings: s, has_key: true });
                    props.onScan();
                  }}
                />
              </>
            ))}
          {page === "emulators" && <EmulatorRows state={state} on={props.on} />}
          {handheld && (
            <Layout
              handheld={handheld}
              state={state}
              onSave={(layout) =>
                save({ ...settings, handhelds: settings.handhelds.map((x) => (x === handheld ? { ...x, layout } : x)) })
              }
              onRemove={() => {
                save({ ...settings, handhelds: settings.handhelds.filter((x) => x !== handheld) });
                back();
              }}
            />
          )}
          <button className="link" onClick={back}>
            Back to Settings
          </button>
        </div>
      </Shell>
    );
  }

  const [folder, ...more] = settings.rom_folders;
  const cardState = (i: number) => {
    if (!cards[i]) return "SD card not in the reader";
    const drive = drives.filter((d) => cards[i]!.startsWith(d.path)).sort((a, b) => b.path.length - a.path.length)[0];
    return drive ? `SD card in, ${size(drive.free)} free` : "Connected";
  };
  return (
    <Shell>
      <h1 className="sr">Settings</h1>
      <div className="rows">
        <Row
          name={more.length ? "ROM folders" : "ROM folder"}
          what={
            folder
              ? `${folder}${more.length ? ` and ${more.length} more` : ""}, ${count(state.games.length, "game")}`
              : "Not chosen yet"
          }
          action="Change"
          onClick={() => setPage("folders")}
        />
        {!state.here && settings.handhelds.map((h, i) => (
          <Row key={h.name} name={h.name} what={cardState(i)} action="Edit" onClick={() => setPage({ handheld: h.name })} />
        ))}
        {!state.here && (
          <Row name="New handheld" what="Any handheld, or only an SD card" action="Add" onClick={() => setPage("add")} />
        )}
        <Row
          name="Account"
          what={state.has_key ? `Signed in to RetroAchievements as ${settings.account?.name}` : "Not connected yet"}
          action={state.has_key ? "Change" : "Connect"}
          onClick={() => setPage("account")}
        />
        <Row name="Emulators" what="Which one to use for each system" action="Change" onClick={() => setPage("emulators")} />
        {device && (
          <Row
            name="Buttons"
            what={swapped() ? "B opens, A goes back" : "A opens, B goes back"}
            action="Swap"
            onClick={() => {
              swapButtons();
              redraw((n) => n + 1);
            }}
          />
        )}
        <Row name="Introduction" what="Shown the first time you open the app" action="Show again" onClick={props.onIntro} />
        <Row name="About" what="Version 0.1, credits and licences" action="Open" onClick={() => setPage("about")} />
      </div>
    </Shell>
  );
}

/** The row of castles stands at the bottom of every settings page. */
const Shell = ({ children }: { children: ReactNode }) => (
  <div className="settings">
    <div className="inside">{children}</div>
    <div className="town">
      <Castle
        place="across"
        castles={[
          { earned: 25, total: 25 },
          { earned: 18, total: 30 },
          { earned: 40, total: 40 },
          { earned: 36, total: 64 },
        ]}
      />
    </div>
    <Hints a="Choose" b="Back" />
  </div>
);

function Row(props: { name: string; what: string; action: string; onClick: () => void }) {
  return (
    <button className="setting" onClick={props.onClick}>
      <Arrow />
      <b>{props.name}</b>
      <span className="grow">{props.what}</span>
      <u>{props.action}</u>
    </button>
  );
}

function Folders(props: {
  state: Snapshot;
  scanning: boolean;
  save: (s: Settings, rescan?: boolean) => void;
  onFolder: () => Promise<boolean>;
  onScan: (fresh?: boolean) => void;
}) {
  const { settings } = props.state;
  return (
    <>
      <div className="stack">
        {settings.rom_folders.map((f) => (
          <div className="line" key={f}>
            <span className="path">{f}</span>
            <button
              className="link"
              aria-label={`Remove ${f}`}
              onClick={() => props.save({ ...settings, rom_folders: settings.rom_folders.filter((x) => x !== f) }, true)}
            >
              Remove
            </button>
          </div>
        ))}
        <footer className="start">
          <button className="main" disabled={props.scanning} onClick={props.onFolder}>
            {settings.rom_folders.length ? "Add another folder" : "Choose folder"}
          </button>
          <button className="link" disabled={props.scanning} onClick={() => props.onScan()}>
            {props.scanning ? "Looking…" : "Look for new games"}
          </button>
        </footer>
      </div>
      <div hidden={props.state.here}>
        <p className="label">Patched games are kept in</p>
        <div className="line">
          <span className="path">{settings.output_folder}</span>
          <button
            className="link"
            onClick={async () => {
              const path = await open({ directory: true, title: "Choose where to keep patched games" });
              if (path) props.save({ ...settings, output_folder: path });
            }}
          >
            Change<span className="sr"> where patched games are kept</span>
          </button>
        </div>
      </div>
      <div>
        <p className="label">Lists from RetroAchievements</p>
        <div className="line">
          <span className="grow">Kept for 30 days. Refresh them, at most once a day, if a new game is missing.</span>
          <button className="link" disabled={props.scanning} onClick={() => props.onScan(true)}>
            Refresh
          </button>
        </div>
      </div>
    </>
  );
}

function EmulatorRows({ state, on }: { state: Snapshot; on: Runs }) {
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  const owned = new Set(state.games.map((g) => g.system));
  const rows = state.systems.filter((s) => owned.has(s.id) && emulatorFor(s.id, on));
  return (
    <>
      <p>These all earn RetroAchievements. Sign in with your account in the emulator you use.</p>
      <div className="rows">
        {rows.map((s) => (
          <Row key={s.id} name={s.name} what={emulatorFor(s.id, on)!.label} action="Change" onClick={() => setOpen(s)} />
        ))}
      </div>
      {!rows.length && <p>Your systems appear here once the app has read your games.</p>}
      {open && <Emulators system={open.id} on={on} title={`${open.name} games`} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The folder names on one handheld's card. Blank means the app chooses. */
function Layout(props: { handheld: Handheld; state: Snapshot; onSave: (l: Handheld["layout"]) => void; onRemove: () => void }) {
  const { state, onSave } = props;
  const { layout, path } = props.handheld;
  const preset = state.layouts.find((l) => l.id === layout.preset);
  const owned = new Set(state.games.map((g) => g.system));
  return (
    <>
      <div className="line">
        <span className="path">Its card or folder was {path}</span>
        <button className="link" onClick={props.onRemove}>
          Remove this handheld
        </button>
      </div>
      <div className="stack">
        <p>Folders already on the card are used first. Fill in a name only to change it.</p>
        <label className="folder">
          <span>Runs</span>
          <select value={layout.preset} onChange={(e) => onSave({ ...layout, preset: e.target.value })}>
            {state.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value="">Something else</option>
          </select>
        </label>
        <Folder
          label="Games folder"
          value={layout.root ?? ""}
          usual={preset ? preset.root || "None" : "Roms"}
          path
          onSave={(v) => onSave({ ...layout, root: v || null })}
        />
        {state.systems
          .filter((s) => owned.has(s.id))
          .map((s) => (
            <Folder
              key={s.id}
              label={s.name}
              value={layout.folders[s.id] ?? ""}
              usual={preset ? (preset.folders[s.id] ?? "No folder") : s.id}
              onSave={(v) => {
                const { [s.id]: _, ...rest } = layout.folders;
                onSave({ ...layout, folders: v ? { ...rest, [s.id]: v } : rest });
              }}
            />
          ))}
      </div>
    </>
  );
}

function Folder(props: { label: string; value: string; usual: string; path?: boolean; onSave: (v: string) => void }) {
  const [value, setValue] = useState(props.value);
  const banned = props.path ? /[<>:"|?*]/g : /[<>:"/\\|?*]/g;
  return (
    <label className="folder">
      <span>{props.label}</span>
      <input
        value={value}
        placeholder={props.usual}
        onChange={(e) => setValue(e.target.value.replace(banned, ""))}
        onBlur={() => {
          const v = value.trim();
          setValue(v);
          if (v !== props.value) props.onSave(v);
        }}
      />
    </label>
  );
}
