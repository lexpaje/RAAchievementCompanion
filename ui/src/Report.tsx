import { openUrl } from "@tauri-apps/plugin-opener";
import { useApp } from "./context";
import { device } from "./device";
import { Go, Page } from "./kit";

/** The form is .github/ISSUE_TEMPLATE/problem.yml. Reports are public, so add nothing about the user or their files. */
const form = (version: string) =>
  `https://github.com/lexpaje/Tassei/issues/new?${new URLSearchParams({ template: "problem.yml", version, system: device ? "Android" : "Windows" })}`;

export function Report({ onBack }: { onBack: () => void }) {
  const { state } = useApp();
  return (
    <Page
      className="one"
      onBack={onBack}
      top={
        <>
          <h1>Report a problem</h1>
          <p>Opens a short form on GitHub in your browser. You need a free GitHub account.</p>
        </>
      }
      foot={
        <Go look="ink" onClick={() => openUrl(form(state.version))}>
          Open the form
        </Go>
      }
    >
      <p className="tip big">Anyone can read your report. Leave out your web API key, your username and your game files.</p>
      <p className="tip big">Tassei fills in its version and that you use {device ? "Android" : "Windows"}. Nothing else.</p>
    </Page>
  );
}
