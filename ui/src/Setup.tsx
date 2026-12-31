import { open } from "@tauri-apps/plugin-dialog";
import { Check } from "lucide-react";
import { useState } from "react";
import { api, type Snapshot } from "./api";
import { KeyForm } from "./KeyForm";

/** First start: the folder is needed, the key can wait. A handheld is added on the first send. */
export function Setup(props: {
  state: Snapshot;
  onChange: (s: Snapshot) => void;
  onDone: () => Promise<void>;
}) {
  const { state } = props;
  const folder = state.settings.rom_folders[0];
  const [problem, setProblem] = useState<string | null>(null);
  const choose = async () => {
    const path = await open({ directory: true, title: "Choose your ROM folder" });
    if (!path) return;
    const settings = { ...state.settings, rom_folders: [path] };
    try {
      await api.saveSettings(settings);
      props.onChange({ ...state, settings });
    } catch (e) {
      setProblem(String(e));
    }
  };
  return (
    <div className="setup">
      <h1>Your games, on your handheld</h1>
      <section>
        <h2>
          Where are your ROMs? {folder && <Check className="good" size={18} aria-label="Done" />}
        </h2>
        {folder ? (
          <div className="line">
            <span className="path">{folder}</span>
            <button className="plain" onClick={choose}>
              Change
            </button>
          </div>
        ) : (
          <button className="main" onClick={choose}>
            Choose folder
          </button>
        )}
        <p className="quiet">Your files are only read, never changed.</p>
      </section>
      <section>
        <h2>
          Connect RetroAchievements {state.has_key && <Check className="good" size={18} aria-label="Done" />}
        </h2>
        {state.has_key ? (
          <p className="quiet">Connected as {state.settings.account?.name}.</p>
        ) : (
          <>
            <p className="quiet">Shows which games have achievements and finds patches. You can do this later.</p>
            <KeyForm onSaved={(settings) => props.onChange({ ...state, settings, has_key: true })} />
          </>
        )}
      </section>
      {problem && <p role="alert">{problem}.</p>}
      {folder && (
        <button className="main" onClick={() => props.onDone().catch((e) => setProblem(String(e)))}>
          Show my games
        </button>
      )}
    </div>
  );
}
