import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { api } from "./api";

/** Checks the key with RetroAchievements before saving it. */
export function KeyForm({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.setKey(key);
      setKey("");
      onSaved();
    } catch (e) {
      setProblem(String(e));
    } finally {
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
      <div className="line">
        <input
          type="password"
          autoComplete="off"
          aria-label="Web API key"
          placeholder="Paste your web API key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button className="plain" disabled={!key.trim() || busy}>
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
