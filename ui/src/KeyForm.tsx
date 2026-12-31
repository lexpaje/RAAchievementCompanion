import { openUrl } from "@tauri-apps/plugin-opener";
import { useState, type ReactNode } from "react";
import { api, type Settings } from "./api";
import { Go, I, Line } from "./kit";
import { sentence } from "./flow";

const site = "https://retroachievements.org";

/** Checks the key with RetroAchievements before saving it. Gives the fields and the button apart,
    because a page keeps its button at the bottom. */
export function useKeyForm(onSaved: (s: Settings) => void): { fields: ReactNode; button: ReactNode } {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = !!name.trim() && !!key.trim() && !busy;
  const save = async () => {
    if (!ready) return;
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await api.connect(name, key));
    } catch (e) {
      setProblem(String(e));
    }
    setBusy(false);
  };
  const enter = (e: React.KeyboardEvent) => e.key === "Enter" && save();
  return {
    fields: (
      <>
        <label className="fieldset">
          <h2>Username</h2>
          <input className="field" autoComplete="off" spellCheck={false} autoCapitalize="none" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={enter} />
        </label>
        <label className="fieldset">
          <h2>
            Web API key <span>stays on this device</span>
          </h2>
          <input className="field" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={enter} />
        </label>
        {problem && <p role="alert">{sentence(problem)}</p>}
        <Line className="" onClick={() => openUrl(`${site}/settings`)}>
          <span>Where is my key?</span>
          <b>Open my settings</b>
          <I n="next" />
        </Line>
        <Line className="" onClick={() => openUrl(`${site}/createaccount.php`)}>
          <span>No account yet?</span>
          <b>Make a free one</b>
          <I n="next" />
        </Line>
      </>
    ),
    button: (
      <Go look="ink" disabled={!ready} onClick={save}>
        {busy ? "Checking…" : "Connect"}
      </Go>
    ),
  };
}
