import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { useKeys } from "./device";
import { Line, Page } from "./kit";

export function About({ onBack }: { onBack: () => void }) {
  const [version, setVersion] = useState("0.1");
  const [licences, setLicences] = useState<string | null>(null);
  useEffect(() => {
    getVersion().then((v) => v && setVersion(v.replace(/\.0$/, "")), () => {});
  }, []);
  useKeys({ b: () => setLicences(null) }, licences !== null);
  if (licences !== null)
    return (
      <Page className="one" back onBack={() => setLicences(null)} top={<h1 className="s">Open source licences</h1>}>
        <pre>{licences || "Opening…"}</pre>
      </Page>
    );
  const read = () => {
    setLicences("");
    fetch("/licences.txt").then((r) => r.text()).then(setLicences, () => setLicences("The list couldn't be opened."));
  };
  return (
    <Page
      className="one"
      onBack={onBack}
      top={
        <>
          <div className="abt">
            <img src="/logo.svg" alt="" />
            <h1>Tassei</h1>
          </div>
          <p>Version {version}</p>
        </>
      }
      foot={
        <>
          <Line onClick={read}>Open source licences</Line>
          <Line onClick={() => openUrl("https://retroachievements.org/")}>Visit RetroAchievements</Line>
        </>
      }
    >
      <p className="tip big">Not affiliated with or endorsed by RetroAchievements.</p>
      <p className="tip big">Tassei never provides games or helps find them. Use only games you own.</p>
      <h2>With thanks to</h2>
      <p className="tip">
        RetroAchievements, for the achievements, icons and badges
        <br />
        RAPatches and the authors of each patch
        <br />
        libretro-database, for recognising games (CC BY-SA 4.0)
      </p>
    </Page>
  );
}
