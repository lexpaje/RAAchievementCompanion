import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, size, type Drive, type Settings } from "./api";

export function AddHandheld(props: {
  onAdded: (settings: Settings, name: string) => void;
  onCancel?: () => void;
}) {
  const [drives, setDrives] = useState<Drive[]>([]);
  const [path, setPath] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const look = () =>
      api.drives().then(
        (d) => setDrives(d.filter((x) => x.removable)),
        () => {},
      );
    look();
    const timer = setInterval(look, 2000);
    return () => clearInterval(timer);
  }, []);

  const folder = path && !drives.some((d) => d.path === path) ? path : null;
  const add = async () => {
    try {
      props.onAdded(await api.addHandheld(name.trim(), path!), name.trim());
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
        <input value={name} maxLength={40} placeholder="Pocket 6" onChange={(e) => setName(e.target.value)} />
      </label>
      {problem && <p role="alert">{problem}.</p>}
      <footer>
        {props.onCancel && (
          <button type="button" className="plain" onClick={props.onCancel}>
            Cancel
          </button>
        )}
        <button className="main" disabled={!path || !name.trim()}>
          Add handheld
        </button>
      </footer>
    </form>
  );
}
