import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { api, type Settings, type Snapshot } from "./api";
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
  const owned = new Set(state.games.map((g) => g.system));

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
          <div className="line" key={h.name}>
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
        ))}
        {adding ? (
          <div className="card">
            <AddHandheld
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
          <h2>Folders on the card</h2>
          <Folder
            label="Games folder"
            value={settings.card_folder}
            fallback="Roms"
            onSave={(v) => save({ ...settings, card_folder: v })}
          />
          {state.systems
            .filter((s) => owned.has(s.id))
            .map((s) => (
              <Folder
                key={s.id}
                label={s.name}
                value={settings.system_folders[s.id] ?? s.id}
                fallback={s.id}
                onSave={(v) => save({ ...settings, system_folders: { ...settings.system_folders, [s.id]: v } })}
              />
            ))}
        </section>
        <section>
          <h2>Game lists</h2>
          <p className="quiet">These are kept for 30 days. Refresh them if a new game is missing its achievements.</p>
          <button className="plain" disabled={props.scanning} onClick={() => props.onScan(true)}>
            Refresh lists
          </button>
        </section>
      </details>
    </div>
  );
}

function Folder(props: { label: string; value: string; fallback: string; onSave: (v: string) => void }) {
  const [value, setValue] = useState(props.value);
  return (
    <label className="folder">
      <span>{props.label}</span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/[<>:"/\\|?*]/g, ""))}
        onBlur={() => {
          const v = value.trim() || props.fallback;
          setValue(v);
          if (v !== props.value) props.onSave(v);
        }}
      />
    </label>
  );
}
