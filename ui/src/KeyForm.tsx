import { useState, type ReactNode } from "react";
import { api, type Settings } from "./api";

/** Checks the key with RetroAchievements before saving it. */
export function KeyForm(props: { button: string; onSaved: (s: Settings) => void; children?: ReactNode }) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      props.onSaved(await api.connect(name, key));
    } catch (e) {
      setProblem(String(e));
    }
    setBusy(false);
  };
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="line keys">
        <input
          autoComplete="off"
          spellCheck={false}
          aria-label="RetroAchievements username"
          placeholder="Username"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          type="password"
          autoComplete="off"
          aria-label="Web API key"
          placeholder="Web API key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </div>
      {problem && <p role="alert">{problem}.</p>}
      <footer className="start">
        <button className="main" disabled={!name.trim() || !key.trim() || busy}>
          {busy ? "Checking…" : props.button}
        </button>
        {props.children}
      </footer>
    </form>
  );
}
