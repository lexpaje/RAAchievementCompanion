import { useEffect, useRef, useState } from "react";
import { api, count } from "./api";
import { device, refocus } from "./device";
import { Arrow } from "./Pixels";

interface Drive {
  name: string;
  path: string;
}

/** Android has no folder chooser that gives a path, so the app has its own small one. */
export function PickFolder({ onPick }: { onPick: (path: string | null) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [allowed, setAllowed] = useState(() => device?.canReadFiles() ?? true);
  const [drives, setDrives] = useState<Drive[]>([]);
  const [found, setFound] = useState<{ root: string; systems: number }[] | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [inside, setInside] = useState<string[]>([]);

  useEffect(() => box.current?.showModal(), []);
  // The answer is given on Android's own screen, so look again on the way back.
  useEffect(() => {
    if (allowed) return;
    const timer = setInterval(() => device?.canReadFiles() && setAllowed(true), 500);
    return () => clearInterval(timer);
  }, [allowed]);
  useEffect(() => {
    if (!allowed) return;
    const all: Drive[] = JSON.parse(device?.drives() ?? "[]");
    setDrives(all);
    let live = true;
    // Right after permission is given, Android can still show the drives as empty.
    const look = (again: number) =>
      api.romFolders(all.map((d) => d.path)).then(
        (f) => {
          if (!live) return;
          if (f.length || !again) setFound(f);
          else setTimeout(look, 1000, again - 1);
        },
        () => live && setFound([]),
      );
    look(4);
    return () => void (live = false);
  }, [allowed]);
  useEffect(() => {
    let live = true;
    setInside([]);
    if (at) api.subfolders(at).then((s) => live && setInside(s), () => {});
    return () => void (live = false);
  }, [at]);

  useEffect(() => void refocus(), [found, inside]);

  /** "SD card, ROMs" instead of "/storage/1A2B-3C4D/ROMs". */
  const plain = (path: string) => {
    const drive = drives.find((d) => path === d.path || path.startsWith(`${d.path}/`));
    return drive ? [drive.name, ...path.slice(drive.path.length + 1).split("/")].filter(Boolean).join(", ") : path;
  };
  const up = () => {
    if (!at) return onPick(null);
    setAt(drives.some((d) => d.path === at) ? null : at.slice(0, at.lastIndexOf("/")));
  };
  const Place = ({ name, what, onClick }: { name: string; what?: string; onClick: () => void }) => (
    <button className="setting" onClick={onClick}>
      <Arrow />
      <span className="grow">{name}</span>
      {what && <small>{what}</small>}
    </button>
  );

  return (
    <dialog
      ref={box}
      aria-label="Choose your ROM folder"
      onCancel={(e) => {
        e.preventDefault();
        up();
      }}
    >
      <div className="stack">
        {!allowed ? (
          <>
            <h2>Let the app see your games</h2>
            <p>
              Android asks for your permission first. On the next screen, allow access to files, then come back here. Your
              games are only read, never moved, changed or deleted.
            </p>
            <footer className="start">
              <button className="main" onClick={() => device?.askForFiles()}>
                Open Android's settings
              </button>
              <button className="link" onClick={() => onPick(null)}>
                Not now
              </button>
            </footer>
          </>
        ) : (
          <>
            <h2>{at ? plain(at) : "Where are your games?"}</h2>
            <div className="places">
              {at
                ? inside.map((p) => <Place key={p} name={p.slice(at.length + 1)} onClick={() => setAt(p)} />)
                : [
                    ...(found ?? []).map((f) => (
                      <Place
                        key={f.root}
                        name={plain(f.root)}
                        what={`${count(f.systems, "system")} found`}
                        onClick={() => onPick(f.root)}
                      />
                    )),
                    ...drives.map((d) => (
                      <Place key={d.path} name={`Look in ${d.name}`} onClick={() => setAt(d.path)} />
                    )),
                  ]}
              {at && !inside.length && <p>There are no folders in here.</p>}
              {!at && !found && <p>Looking for your games…</p>}
            </div>
            <footer className="start">
              {at && (
                <button className="main" onClick={() => onPick(at)}>
                  Use this folder
                </button>
              )}
              <button className="link" onClick={up}>
                {at ? "Back" : "Cancel"}
              </button>
            </footer>
          </>
        )}
      </div>
    </dialog>
  );
}
