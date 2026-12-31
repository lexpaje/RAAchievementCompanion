import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { api, type Settings } from "./api";

/** Checks the key with RetroAchievements before saving it. */
export function KeyForm({ onSaved }: { onSaved: (s: Settings) => void }) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await api.connect(name, key));
    } catch (e) {
      setProblem(String(e));
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input
        className="wide"
        autoComplete="off"
        spellCheck={false}
        aria-label="RetroAchievements username"
        placeholder="Username"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="line">
        <input
          type="password"
          autoComplete="off"
          aria-label="Web API key"
          placeholder="Paste your web API key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button className="plain" disabled={!name.trim() || !key.trim() || busy}>
          {busy ? "Checking…" : "Connect"}
        </button>
      </div>
      {problem && <p role="alert">{problem}.</p>}
      <button type="button" className="link" onClick={() => openUrl("https://retroachievements.org/settings")}>
        Find your key on RetroAchievements
      </button>
    </form>
  );
}
