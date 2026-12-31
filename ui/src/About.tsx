import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";

export function About({ onBack }: { onBack: () => void }) {
  const [version, setVersion] = useState("0.1");
  useEffect(() => {
    getVersion().then((v) => v && setVersion(v.replace(/\.0$/, "")), () => {});
  }, []);
  return (
    <div className="two even">
      <div className="brand">
        <img src="/logo.svg" alt="" />
        <b>Tassei</b>
      </div>
      <div className="stack">
        <h1>About</h1>
        <p>Not affiliated with or endorsed by RetroAchievements.</p>
        <p>This app never provides games or helps find them. Use only games you own.</p>
        <div>
          <p className="label">With thanks to</p>
          <p>RetroAchievements, for the achievements, icons and badges</p>
          <p>RAPatches and the authors of each patch</p>
          <p>libretro-database, for recognising games (CC BY-SA 4.0)</p>
        </div>
        <Licences />
        <footer className="start">
          <button className="link" onClick={onBack}>
            Back to Settings
          </button>
          <button className="link" onClick={() => openUrl("https://retroachievements.org/")}>
            Visit RetroAchievements
          </button>
        </footer>
        <small>Version {version}</small>
      </div>
    </div>
  );
}

function Licences() {
  const [text, setText] = useState<string | null>(null);
  return (
    <details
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
