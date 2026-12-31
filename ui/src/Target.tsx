import { useEffect, useState } from "react";
import { api, size, type Handheld } from "./api";
import { Handheld as Picture } from "./Pixels";

/** Where games go: the chosen handheld, whether its card is in, and a way to change it. */
export function Target(props: {
  handhelds: Handheld[];
  current: Handheld | null;
  onChoose: (name: string) => void;
  onAdd: () => void;
}) {
  const { handhelds, current } = props;
  const [state, setState] = useState("");
  useEffect(() => {
    if (!current) return;
    let live = true;
    const look = async () => {
      const [cards, drives] = await Promise.all([api.connected(), api.drives()]);
      const card = cards[handhelds.indexOf(current)];
      const drive = drives
        .filter((d) => card?.startsWith(d.path))
        .sort((a, b) => b.path.length - a.path.length)[0];
      if (live) setState(card ? (drive ? `${size(drive.free)} free` : "Connected") : "Card not connected");
    };
    const go = () => void look().catch(() => {});
    go();
    const timer = setInterval(go, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [current, handhelds]);

  return (
    <div>
    <p className="label">Send to</p>
    <div className="target">
      <Picture />
      <span className="what">
        <b>{current?.name ?? "No handheld"}</b>
        {current && <small>{state}</small>}
      </span>
      {current ? (
        <label className="change">
          Change
          <select
            aria-label="Change handheld"
            value={current.name}
            onChange={(e) => (e.target.value ? props.onChoose(e.target.value) : props.onAdd())}
          >
            {handhelds.map((h) => (
              <option key={h.name}>{h.name}</option>
            ))}
            <option value="">Add a handheld…</option>
          </select>
        </label>
      ) : (
        <button className="link" onClick={props.onAdd}>
          Add
        </button>
      )}
    </div>
    </div>
  );
}
