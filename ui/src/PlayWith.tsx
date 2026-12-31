import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, useState } from "react";
import list from "./emulators.json";
import { Arrow } from "./Pixels";

/** What the games will be played on. */
export type Runs = "windows" | "android" | "linux";

interface Emulator {
  url: string;
  runs: string[];
  note?: string;
}
const emulators: Record<string, Emulator> = list.emulators;
const systems: Record<string, { core: string | null; others: string[] }> = list.systems;
const names = { windows: "Windows", android: "Android", linux: "Linux" };

export interface Choice {
  id: string;
  name: string;
  label: string;
}

export function emulatorsFor(system: string, on: Runs): Choice[] {
  const known = systems[system];
  if (!known) return [];
  return [
    ...(known.core ? [{ id: "RetroArch core", name: "RetroArch", label: `RetroArch (${known.core})` }] : []),
    ...known.others.filter((n) => emulators[n].runs.includes(on)).map((name) => ({ id: name, name, label: name })),
  ];
}

const slot = (system: string, on: Runs) => `emulator-${on}-${system}`;

/** The emulator the user picked for a system, or the one that suits most people. */
export function emulatorFor(system: string, on: Runs): Choice | null {
  const choices = emulatorsFor(system, on);
  const picked = localStorage.getItem(slot(system, on));
  return choices.find((c) => c.id === picked) ?? choices[0] ?? null;
}

/** One quiet line naming an emulator that earns achievements, with the others behind it. */
export function PlayWith({ system, on, title }: { system: string; on: Runs; title: string }) {
  const [open, setOpen] = useState(false);
  const choice = emulatorFor(system, on);
  if (!choice) return null;
  return (
    <div>
      <p className="label">Play with</p>
      <div className="line">
        <span className="grow large">{choice.label}</span>
        <button className="link" onClick={() => setOpen(true)}>
          Change<span className="sr"> emulator</span>
        </button>
      </div>
      {open && <Emulators system={system} on={on} title={title} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function Emulators({ system, on, title, onClose }: { system: string; on: Runs; title: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const choices = emulatorsFor(system, on);
  const [id, setId] = useState(emulatorFor(system, on)?.id);
  const chosen = choices.find((c) => c.id === id) ?? choices[0];
  const checked = new Date(`${list.checked}T00:00`).toLocaleDateString(undefined, { dateStyle: "long" });
  useEffect(() => box.current?.showModal(), []);
  return (
    <dialog ref={box} className="wide-box" aria-label={`Play ${title} with`} onClose={onClose}>
      <div className="stack">
        <h2>Play {title} with</h2>
        <fieldset className="choices">
          {choices.map((c) => (
            <label key={c.id} className={c === chosen ? "choice on" : "choice"}>
              <input className="sr" type="radio" name="emulator" checked={c === chosen} onChange={() => setId(c.id)} />
              <Arrow />
              <span className="grow">{c.label}</span>
              <small>{emulators[c.name].runs.map((r) => names[r as Runs]).join(", ").replace(/, (?=[^,]*$)/, " and ")}</small>
            </label>
          ))}
        </fieldset>
        {emulators[chosen.name].note && <p>{emulators[chosen.name].note}</p>}
        <div>
          <p className="label">Two ways to play, chosen in the emulator</p>
          <p>
            <em>Hardcore</em> turns off cheats, rewind and loading save states.
          </p>
          <p>
            <em>Casual</em> allows them, and you still earn achievements.
          </p>
        </div>
        {on === "linux" && (
          <p>Most Linux handhelds come with RetroArch. Whether hardcore counts depends on its version.</p>
        )}
        <footer className="start">
          <button
            className="main"
            onClick={() => {
              localStorage.setItem(slot(system, on), chosen.id);
              onClose();
            }}
          >
            Use this one
          </button>
          <button className="link" onClick={() => openUrl(emulators[chosen.name].url)}>
            Open its official site
          </button>
        </footer>
        <small>
          From RetroAchievements'{" "}
          <button className="link" onClick={() => openUrl(list.source)}>
            emulator list
          </button>
          , checked {checked}.
        </small>
      </div>
    </dialog>
  );
}
