import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, count, size, type Drive, type Preset, type Settings } from "./api";
import { Arrow, Handheld } from "./Pixels";

/** Stands for "Something else", since an empty choice means nothing was chosen yet. */
const OWN = "own";

/** First what the handheld runs, then its SD card and a name for it. */
export function AddHandheld(props: {
  layouts: Preset[];
  onAdded: (settings: Settings, name: string) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState(props.layouts[0]?.id ?? OWN);
  const [next, setNext] = useState(false);
  if (next) {
    return <Card kind={kind} onAdded={props.onAdded} onBack={() => setNext(false)} />;
  }
  const kinds = [
    ...props.layouts.map((l) => ({
      id: l.id,
      name: l.name,
      what: l.runs === "android" ? "The app can run on it too" : "Folders are set for you",
    })),
    { id: OWN, name: "Something else", what: "Choose the folder names yourself" },
  ];
  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault();
        setNext(true);
      }}
    >
      <h1>What does your handheld run?</h1>
      <div className="two">
        <fieldset className="choices">
          <legend className="sr">System</legend>
          {kinds.map((k) => (
            <label key={k.id} className={kind === k.id ? "choice on" : "choice"}>
              <input className="sr" type="radio" name="kind" checked={kind === k.id} onChange={() => setKind(k.id)} />
              <Arrow />
              <b className="grow">{k.name}</b>
              <small>{k.what}</small>
            </label>
          ))}
        </fieldset>
        <div className="stack">
          <Handheld px={8} />
          <p>We only need to know where its games go on the SD card.</p>
          <footer className="start">
            <button className="main">Next</button>
            <button type="button" className="link" onClick={props.onCancel}>
              Cancel
            </button>
          </footer>
        </div>
      </div>
    </form>
  );
}

function Card(props: { kind: string; onAdded: (settings: Settings, name: string) => void; onBack: () => void }) {
  const { kind } = props;
  const [drives, setDrives] = useState<Drive[]>([]);
  const [path, setPath] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [blocked, setBlocked] = useState<string[]>([]);
  const [found, setFound] = useState<{ systems: number; preset: string } | null | undefined>();
  const [root, setRoot] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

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
      props.onAdded(await api.addHandheld(name.trim(), path!, layout), name.trim());
    } catch (e) {
      setProblem(String(e));
    }
  };

  return (
    <form
      className="add narrow"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <h1>Put in its SD card</h1>
      <p>Use your computer's card reader, then choose the card here.</p>
      <fieldset className="choices">
        <legend className="sr">SD card</legend>
        {drives.map((d) => (
          <label className={path === d.path ? "choice on" : "choice"} key={d.path}>
            <input className="sr" type="radio" name="card" checked={path === d.path} onChange={() => setPath(d.path)} />
            <Arrow />
            <b className="grow">{d.name || "SD card"}</b>
            <small>
              {d.path} {size(d.free)} free of {size(d.total)}
            </small>
          </label>
        ))}
        {folder && (
          <label className="choice on">
            <input className="sr" type="radio" name="card" checked readOnly />
            <Arrow />
            <b className="grow">Folder</b>
            <small>{folder}</small>
          </label>
        )}
        {!drives.length && !folder && <p>No card found yet. It appears here when you put it in.</p>}
      </fieldset>
      {blocked.length > 0 && (
        <p role="alert">
          Windows can't read the card in {blocked.join(", ")}. Some handhelds use a card format that only Linux can read.
          If Windows offers to format the card, choose Cancel, because formatting erases everything on it. If your
          handheld takes a second card for games, use that one here.
        </p>
      )}
      <button
        type="button"
        className="link"
        onClick={async () => {
          const chosen = await open({ directory: true, title: "Choose the card or folder" });
          if (chosen) setPath(chosen);
        }}
      >
        Choose a folder instead
      </button>
      <label className="field">
        Name
        <input value={name} maxLength={40} placeholder="My handheld" onChange={(e) => setName(e.target.value)} />
      </label>
      {found && <p>This card already has folders for {count(found.systems, "system")}. The app will use them.</p>}
      {found === null && own && (
        <label className="field">
          Games folder on the card
          <input value={root} placeholder="Roms" onChange={(e) => setRoot(e.target.value)} />
          <span>Each system gets its own folder in it, such as snes. You can change those names in Settings.</span>
        </label>
      )}
      {problem && <p role="alert">{problem}.</p>}
      <footer className="start">
        <button className="main" disabled={!path || !name.trim() || found === undefined}>
          Add handheld
        </button>
        <button type="button" className="link" onClick={props.onBack}>
          Back
        </button>
      </footer>
    </form>
  );
}
