import { openUrl } from "@tauri-apps/plugin-opener";
import list from "./emulators.json";

/** What the games will be played on. */
export type Runs = "windows" | "android" | "linux";

interface Emulator {
  url: string;
  runs: string[];
  note?: string;
}
const emulators: Record<string, Emulator> = list.emulators;
const systems: Record<string, { core: string | null; others: string[] }> = list.systems;

/** One quiet line naming an emulator that earns achievements, with the other choices inside. */
export function PlayWith({ system, on }: { system: string; on: Runs }) {
  const known = systems[system];
  if (!known) return null;
  const choices = [
    ...(known.core ? [{ name: "RetroArch", core: known.core }] : []),
    ...known.others.filter((n) => emulators[n].runs.includes(on)).map((name) => ({ name, core: null })),
  ];
  if (!choices.length) return null;
  const label = (c: (typeof choices)[number]) => (c.core ? `${c.name} (${c.core})` : c.name);
  const checked = new Date(`${list.checked}T00:00`).toLocaleDateString(undefined, { dateStyle: "long" });
  return (
    <details>
      <summary>Play with {label(choices[0])}</summary>
      <div className="stack">
        <ul className="names">
          {choices.map((c) => (
            <li key={c.name + c.core}>
              <button className="link" onClick={() => openUrl(emulators[c.name].url)}>
                {c.name}
              </button>
              {c.core && <small> Choose the core called {c.core}.</small>}
              {emulators[c.name].note && <small> {emulators[c.name].note}</small>}
            </li>
          ))}
        </ul>
        <p className="quiet">
          Hardcore mode turns off cheats, rewind and loading save states. Casual mode allows them and still earns
          achievements.
        </p>
        {on === "linux" && (
          <p className="quiet">Most Linux handhelds come with RetroArch. Whether hardcore counts depends on its version.</p>
        )}
        <p className="quiet">
          From RetroAchievements'{" "}
          <button className="link" onClick={() => openUrl(list.source)}>
            emulator list
          </button>
          , checked {checked}.
        </p>
      </div>
    </details>
  );
}
