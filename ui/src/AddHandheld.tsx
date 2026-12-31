import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, count, size, type Drive, type Preset, type Settings } from "./api";

/** Stands for "Something else", since an empty choice means nothing was chosen yet. */
const OWN = "own";

export function AddHandheld(props: {
  layouts: Preset[];
  onAdded: (settings: Settings, name: string) => void;
  onCancel?: () => void;
}) {
  const [drives, setDrives] = useState<Drive[]>([]);
  const [path, setPath] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [blocked, setBlocked] = useState<string[]>([]);
  const [found, setFound] = useState<{ systems: number; preset: string } | null | undefined>();
  const [kind, setKind] = useState("");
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
  const add = async () => {
    try {
      const layout = found
        ? { preset: found.preset, root: null, folders: {} }
        : { preset: kind === OWN ? "" : kind, root: (kind === OWN && root.trim()) || null, folders: {} };
      props.onAdded(await api.addHandheld(name.trim(), path!, layout), name.trim());
    } catch (e) {
      setProblem(String(e));
    }
  };

  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <h2>Add a handheld</h2>
      <p>Put its SD card in your computer's card reader and choose it here.</p>
      <fieldset>
        <legend className="sr">SD card</legend>
        {drives.map((d) => (
          <label className="option" key={d.path}>
            <input type="radio" name="card" checked={path === d.path} onChange={() => setPath(d.path)} />
            <span className="what">
              <b>{d.name || "SD card"}</b>
              <small>
                {d.path} · {size(d.free)} free of {size(d.total)}
              </small>
            </span>
          </label>
        ))}
        {folder && (
          <label className="option">
            <input type="radio" name="card" checked readOnly />
            <span className="what">
              <b>Folder</b>
              <small>{folder}</small>
            </span>
          </label>
        )}
        {!drives.length && !folder && <p className="empty quiet">No card found yet. It appears here when you insert it.</p>}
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
      {found && (
        <p className="quiet">
          This card already has folders for {count(found.systems, "system")}. The app will use them.
        </p>
      )}
      {found === null && (
        <label className="field">
          What does it run?
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="" disabled>
              Choose, so games land in the right folders
            </option>
            {props.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value={OWN}>Something else</option>
          </select>
        </label>
      )}
      {found === null && kind === OWN && (
        <label className="field">
          Games folder on the card
          <input value={root} placeholder="Roms" onChange={(e) => setRoot(e.target.value)} />
          <span>Each system gets its own folder in it, such as snes. You can change those names in Settings.</span>
        </label>
      )}
      {problem && <p role="alert">{problem}.</p>}
      <footer>
        {props.onCancel && (
          <button type="button" className="plain" onClick={props.onCancel}>
            Cancel
          </button>
        )}
        <button className="main" disabled={!path || !name.trim() || (!found && !kind)}>
          Add handheld
        </button>
      </footer>
    </form>
  );
}
