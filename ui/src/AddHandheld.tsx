import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, count, size, type Drive } from "./api";
import { useApp } from "./context";
import { useKeys } from "./device";
import { sentence } from "./flow";
import { Go, Line, Opt, Page } from "./kit";

/** Stands for "Something else", since an empty choice means nothing was chosen yet. */
const OWN = "own";

/** First what the handheld runs, then its SD card and a name for it. */
export function AddHandheld({ onBack }: { onBack: () => void }) {
  const { layouts } = useApp().state;
  const [kind, setKind] = useState(layouts[0]?.id ?? OWN);
  const [next, setNext] = useState(false);
  if (next) return <CardPage kind={kind} onBack={() => setNext(false)} />;
  return (
    <Page
      className="one slim"
      onBack={onBack}
      top={
        <>
          <h1>What does your handheld run?</h1>
          <p>This decides which folders games are copied to.</p>
        </>
      }
      foot={
        <Go look="ink" onClick={() => setNext(true)}>
          Next
        </Go>
      }
    >
      {layouts.map((l) => (
        <Opt key={l.id} on={kind === l.id} title={l.name} sub={l.runs === "android" && "Tassei can run on it too"} onChoose={() => setKind(l.id)} />
      ))}
      <Opt on={kind === OWN} title="Something else" sub="You choose the folder names" onChoose={() => setKind(OWN)} />
    </Page>
  );
}

function CardPage({ kind, onBack }: { kind: string; onBack: () => void }) {
  const { change, chooseHand, goSetting } = useApp();
  const [drives, setDrives] = useState<Drive[]>([]);
  const [path, setPath] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [blocked, setBlocked] = useState<string[]>([]);
  const [found, setFound] = useState<{ systems: number; preset: string } | null | undefined>();
  const [root, setRoot] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useKeys({ b: onBack });

  useEffect(() => {
    const look = () => {
      api.drives().then((d) => setDrives(d.filter((x) => x.removable)), () => {});
      api.unreadableCards().then(setBlocked, () => {});
    };
    look();
    const timer = setInterval(look, 2000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setFound(undefined);
    if (!path) return;
    let live = true;
    api.cardLayout(path).then((f) => live && setFound(f), () => live && setFound(null));
    return () => void (live = false);
  }, [path]);

  const folder = path && !drives.some((d) => d.path === path) ? path : null;
  const own = kind === OWN;
  const add = async () => {
    try {
      const layout = { preset: own ? (found?.preset ?? "") : kind, root: (own && !found && root.trim()) || null, folders: {} };
      change({ settings: await api.addHandheld(name.trim(), path!, layout) });
      chooseHand(name.trim());
      goSetting(`hand:${name.trim()}`);
    } catch (e) {
      setProblem(String(e));
    }
  };
  return (
    <Page
      className="one"
      back
      onBack={onBack}
      top={
        <>
          <h1>Put in its SD card</h1>
          <p>Use your computer's card reader, then choose the card.</p>
        </>
      }
      foot={
        <>
          {problem && <p role="alert">{sentence(problem)}</p>}
          <Go look="ink" disabled={!path || !name.trim() || found === undefined} onClick={add}>
            Add handheld
          </Go>
        </>
      }
    >
      {drives.map((d) => (
        <Opt key={d.path} on={path === d.path} title={d.name || "SD card"} sub={`${d.path} ${size(d.free)} free of ${size(d.total)}`} onChoose={() => setPath(d.path)} />
      ))}
      {folder && <Opt on title="Folder" sub={folder} onChoose={() => {}} />}
      {!drives.length && !folder && <p className="tip">No card found yet. It appears here when you put it in.</p>}
      {blocked.length > 0 && (
        <p role="alert">
          Windows can't read the card in {blocked.join(", ")}. Some handhelds use a card format that only Linux can read. If Windows
          offers to format the card, choose Cancel, because formatting erases everything on it. If your handheld takes a second card
          for games, use that one here.
        </p>
      )}
      <Line
        onClick={async () => {
          const chosen = await open({ directory: true, title: "Choose the card or folder" });
          if (chosen) setPath(chosen);
        }}
      >
        Choose a folder instead
      </Line>
      <label className="fieldset">
        <h2>Name</h2>
        <input className="field" value={name} maxLength={40} placeholder="My handheld" onChange={(e) => setName(e.target.value)} />
      </label>
      {found && <p className="tip">This card already has folders for {count(found.systems, "system")}. Tassei will use them.</p>}
      {found === null && own && (
        <label className="fieldset">
          <h2>Games folder on the card</h2>
          <input className="field" value={root} placeholder="Roms" onChange={(e) => setRoot(e.target.value)} />
          <p className="tip">Each system gets its own folder in it, such as snes. You can change those names in Settings.</p>
        </label>
      )}
    </Page>
  );
}
