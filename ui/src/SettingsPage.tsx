import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { api, type Handheld, type Settings, type Snapshot } from "./api";
import { AddHandheld } from "./AddHandheld";
import { KeyForm } from "./KeyForm";

export function SettingsPage(props: {
  state: Snapshot;
  scanning: boolean;
  onSave: (s: Settings) => Promise<void>;
  onChange: (s: Snapshot) => void;
  onScan: (fresh?: boolean) => void;
}) {
  const { state } = props;
  const { settings } = state;
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = (s: Settings, rescan = false) =>
    props.onSave(s).then(
      () => rescan && props.onScan(),
      (e) => setProblem(String(e)),
    );
  const pick = (title: string) => open({ directory: true, title });

  return (
    <div className="settings">
      <h1>Settings</h1>
      {problem && <p role="alert">{problem}.</p>}

      <section>
        <h2>ROM folders</h2>
        {settings.rom_folders.map((f) => (
          <div className="line" key={f}>
            <span className="path">{f}</span>
            {settings.rom_folders.length > 1 && (
              <button
                className="link"
                aria-label={`Remove ${f}`}
                onClick={() => save({ ...settings, rom_folders: settings.rom_folders.filter((x) => x !== f) }, true)}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <div className="line">
          <button
            className="plain"
            disabled={props.scanning}
            onClick={async () => {
              const path = await pick("Choose a ROM folder");
              if (path && !settings.rom_folders.includes(path)) {
                save({ ...settings, rom_folders: [...settings.rom_folders, path] }, true);
              }
            }}
          >
            Add folder
          </button>
          <button className="plain" disabled={props.scanning} onClick={() => props.onScan()}>
            {props.scanning ? "Looking…" : "Look for new games"}
          </button>
        </div>
      </section>

      <section>
        <h2>RetroAchievements</h2>
        {state.has_key ? (
          <div className="line">
            <span className="grow">Connected as {settings.account?.name}</span>
            <button
              className="link"
              onClick={() =>
                api.disconnect().then(
                  (s) => props.onChange({ ...state, settings: s, has_key: false }),
                  (e) => setProblem(String(e)),
                )
              }
            >
              Disconnect
            </button>
          </div>
        ) : (
          <KeyForm
            onSaved={(s) => {
              props.onChange({ ...state, settings: s, has_key: true });
              props.onScan();
            }}
          />
        )}
      </section>

      <section>
        <h2>Handhelds</h2>
        {settings.handhelds.map((h) => (
          <div className="stack wide" key={h.name}>
            <div className="line">
              <span className="grow">
                {h.name} <small>{h.path}</small>
              </span>
              <button
                className="link"
                aria-label={`Remove ${h.name}`}
                onClick={() => save({ ...settings, handhelds: settings.handhelds.filter((x) => x !== h) })}
              >
                Remove
              </button>
            </div>
            <Folders
              handheld={h}
              state={state}
              onSave={(layout) =>
                save({ ...settings, handhelds: settings.handhelds.map((x) => (x === h ? { ...h, layout } : x)) })
              }
            />
          </div>
        ))}
        {adding ? (
          <div className="card">
            <AddHandheld
              layouts={state.layouts}
              onAdded={(s) => {
                props.onChange({ ...state, settings: s });
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          </div>
        ) : (
          <button className="plain" onClick={() => setAdding(true)}>
            Add handheld
          </button>
        )}
      </section>

      <details>
        <summary>More settings</summary>
        <section>
          <h2>Patched games</h2>
          <div className="line">
            <span className="path">{settings.output_folder}</span>
            <button
              className="plain"
              onClick={async () => {
                const path = await pick("Choose where to keep patched games");
                if (path) save({ ...settings, output_folder: path });
              }}
            >
              Change
            </button>
          </div>
        </section>
        <section>
          <h2>Game lists</h2>
          <p className="quiet">These are kept for 30 days. Refresh them if a new game is missing its achievements. That works once a day, to go easy on RetroAchievements.</p>
          <button className="plain" disabled={props.scanning} onClick={() => props.onScan(true)}>
            Refresh lists
          </button>
        </section>
      </details>

      <section>
        <h2>About</h2>
        <p>
          RAAchievementCompanion is not affiliated with or endorsed by RetroAchievements. This app never provides games
          or helps find them. Use only games you own.
        </p>
        <p className="quiet">
          Achievement data, icons and badges come from RetroAchievements. Patches come from its RAPatches collection and
          belong to their authors. Game names come from libretro-database, licensed under CC BY-SA 4.0.
        </p>
        <Licences />
      </section>
    </div>
  );
}

/** The folder names on one handheld's card. Blank means the app chooses. */
function Folders(props: { handheld: Handheld; state: Snapshot; onSave: (l: Handheld["layout"]) => void }) {
  const { state, onSave } = props;
  const { layout } = props.handheld;
  const preset = state.layouts.find((l) => l.id === layout.preset);
  const owned = new Set(state.games.map((g) => g.system));
  return (
    <details>
      <summary>Folders on the card</summary>
      <div className="stack">
        <p className="quiet">Folders already on the card are used first. Fill in a name only to change it.</p>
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
    </details>
  );
}

function Licences() {
  const [text, setText] = useState<string | null>(null);
  return (
    <details
      className="wide"
      onToggle={(e) => {
        if (!e.currentTarget.open || text) return;
        fetch("/licences.txt").then((r) => r.text()).then(setText, () => setText("The list couldn't be opened."));
      }}
    >
      <summary>Open source licences</summary>
      <pre tabIndex={0}>{text ?? "Opening…"}</pre>
    </details>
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
