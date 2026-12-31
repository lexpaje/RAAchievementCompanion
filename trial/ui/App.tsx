import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { android, read, type AppEvent, type Display, type Volume } from "./android";
import { moveFocus } from "./focus";

const TABS = ["Start", "Buttons", "Screens", "Folders", "Results"] as const;
type Check = { name: string; ok: boolean; detail: string };
type Listing = { folders: string[]; files: number };
type Scanned = {
  files: number; recognisable: number; unreadable: number; systems: Record<string, number>;
  seconds: number; first_error: string | null;
};
type Pressed = Extract<AppEvent, { type: "button" }>;

export function App() {
  const [tab, setTab] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [checks, setChecks] = useState<Check[]>([]);
  const [net, setNet] = useState("Checking");
  const [pressed, setPressed] = useState<Pressed[]>([]);
  const [swapped, setSwapped] = useState(false);
  const [second, setSecond] = useState("");
  const [taps, setTaps] = useState(0);
  const [displays, setDisplays] = useState<Display[]>([]);
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [access, setAccess] = useState(false);
  const [path, setPath] = useState("");
  const [listing, setListing] = useState<Listing>();
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const device = useRef(read<Record<string, string>>(android?.device(), { model: "Not Android" })).current;

  const record = useCallback((line: string) => setLog((l) => [...l, line]), []);

  const refresh = useCallback(() => {
    setDisplays(read(android?.displays(), []));
    setVolumes(read(android?.volumes(), []));
    setAccess(android?.hasFileAccess() ?? true);
  }, []);

  useEffect(() => {
    window.__trial = (e) => {
      if (e.type === "move") {
        if (e.to === "previous") setTab((t) => Math.max(0, t - 1));
        else if (e.to === "next") setTab((t) => Math.min(TABS.length - 1, t + 1));
        else moveFocus(e.to);
      } else if (e.type === "button") {
        setPressed((p) => [e, ...p.filter((x) => x.name !== e.name || x.screen !== e.screen)]);
      } else if (e.type === "second") {
        setSecond(e.text);
        record(`Second screen: ${e.text}`);
      } else if (e.type === "tap") {
        setTaps(e.count);
        if (e.count === 1) record("Second screen: a tap there reached the main screen");
      } else {
        record(`State: ${e.text}`);
        refresh();
      }
    };
    refresh();
    return () => void delete window.__trial;
  }, [record, refresh]);

  useEffect(() => {
    invoke<Check[]>("self_test").then(setChecks, (e) =>
      setChecks([{ name: "Self-check", ok: false, detail: String(e) }]),
    );
    invoke<number>("net_test").then(
      (n) => setNet(`Working, ${n} entries downloaded`),
      (e) => setNet(`Failed: ${e}`),
    );
    const off = listen<[number, number]>("scan", (e) =>
      setNote(`${e.payload[0]} of ${e.payload[1]} files read`),
    );
    return () => void off.then((f) => f());
  }, []);

  useEffect(() => android?.tell(`Main screen is on: ${TABS[tab]}`), [tab]);

  // The highlight must always be somewhere, or the D-pad has nothing to move.
  useEffect(() => {
    (document.querySelector<HTMLElement>("main button:not(:disabled)") ??
      document.querySelector<HTMLElement>("nav .on"))?.focus();
  }, [tab, path, access]);

  const open = async (to: string) => {
    setNote("");
    try {
      setListing(await invoke<Listing>("list_folder", { path: to }));
      setPath(to);
    } catch (e) {
      setNote(`Couldn't open it: ${e}`);
      record(`Open ${place(to)}: failed, ${e}`);
    }
  };

  // Reports say which drive was used, never the folder names on it.
  const place = (p: string) => {
    const v = volumes.find((v) => v.path && p.startsWith(v.path));
    return v ? `${v.name}${v.removable ? " (removable)" : ""}` : "unknown drive";
  };

  const run = async (name: string, command: string, tell: (r: any) => string) => {
    setBusy(name);
    setNote("");
    try {
      const text = tell(await invoke(command, { path }));
      setNote(text);
      record(`${name} on ${place(path)}: ${text}`);
    } catch (e) {
      setNote(`${name} failed: ${e}`);
      record(`${name} on ${place(path)}: failed, ${e}`);
    }
    setBusy("");
  };

  const report = [
    "RAAC trial 0.1",
    ...Object.entries(device).map(([k, v]) => `${k}: ${v}`),
    "",
    ...displays.map(
      (d) =>
        `Display ${d.id}: ${d.name}, ${d.width}x${d.height}, ${d.dpi} dpi, ${d.hz.toFixed(0)} Hz, ${d.kind}, ${d.on ? "on" : "off"}, flags ${d.flags || "none"} (${d.raw})`,
    ),
    ...volumes.map((v) => `Storage: ${v.name}, ${v.removable ? "removable" : "internal"}, ${v.state}, ${v.path ? "has a path" : "no path"}`),
    `File access: ${access ? "allowed" : "not allowed"}`,
    `Page size: ${innerWidth}x${innerHeight} at ${devicePixelRatio}`,
    "",
    ...checks.map((c) => `${c.name}: ${c.ok ? "ok" : `FAILED, ${c.detail}`}`),
    `Internet: ${net}`,
    "",
    "Buttons:",
    ...pressed.map((p) => `  ${p.name} (scan ${p.scan}, ${p.device}, ${p.screen} screen)`).reverse(),
    "",
    "What happened:",
    ...log.map((l) => `  ${l}`),
  ].join("\n");

  const others = displays.filter((d) => d.id !== 0 && d.on);
  const root = volumes.find((v) => v.path === path);

  return (
    <>
      <nav>
        {TABS.map((t, i) => (
          <button key={t} className={i === tab ? "on" : ""} onClick={() => setTab(i)}>
            {t}
          </button>
        ))}
      </nav>
      <main key={tab}>
        {tab === 0 && (
          <>
            <h1>It runs on your {device.model}</h1>
            <p>Go through each tab with the D-pad, A, L1 and R1, then send the results from the last one.</p>
            <ul>
              {checks.map((c) => (
                <Row key={c.name} ok={c.ok} name={c.name} detail={c.detail} />
              ))}
              <Row ok={net === "Checking" ? undefined : !net.startsWith("Failed")} name="Internet" detail={net} />
            </ul>
          </>
        )}
        {tab === 1 && (
          <>
            <h1>Press every button once</h1>
            <p>Each one should appear below. L1 and R1 also change tab, so press those last.</p>
            <div className="keys">
              {pressed.map((p) => (
                <span key={p.name + p.screen}>
                  {p.name}
                  {p.screen === "second" && " (second screen)"}
                </span>
              ))}
            </div>
            <div className="actions">
              <button
                onClick={() => {
                  android?.swap(!swapped);
                  setSwapped(!swapped);
                  record(`A and B ${swapped ? "set back to normal" : "swapped"}`);
                }}
              >
                {swapped ? "Use A to select" : "Use B to select instead of A"}
              </button>
            </div>
          </>
        )}
        {tab === 2 && (
          <>
            <h1>{others.length ? "Try the second screen" : "One screen found"}</h1>
            <ul>
              {displays.map((d) => (
                <Row key={d.id} name={`${d.id}: ${d.name}`} detail={`${d.width} x ${d.height}, ${d.kind}`} />
              ))}
            </ul>
            {others.map((d) => (
              <div className="actions" key={d.id}>
                <button onClick={() => android?.show(1, d.id)}>Method 1 on screen {d.id}</button>
                <button onClick={() => android?.show(2, d.id)}>Method 2 on screen {d.id}</button>
              </div>
            ))}
            {second && (
              <>
                <p>{second}</p>
                {taps > 0 && <p>Taps from the second screen: {taps}</p>}
                <div className="actions">
                  <button onClick={() => record("The user says the page IS visible on the other screen")}>I see it there</button>
                  <button onClick={() => record("The user says the page is NOT visible on the other screen")}>I don't see it</button>
                  <button onClick={() => android?.close()}>Close it</button>
                </div>
              </>
            )}
          </>
        )}
        {tab === 3 && !access && (
          <>
            <h1>Allow file access</h1>
            <p>Turn on “Allow access to manage all files”, then come back.</p>
            <div className="actions">
              <button onClick={() => android?.askFileAccess()}>Open the setting</button>
            </div>
          </>
        )}
        {tab === 3 && access && !path && (
          <>
            <h1>Choose a drive</h1>
            <div className="list">
              {volumes.map((v) => (
                <button key={v.name + v.path} disabled={!v.path} onClick={() => open(v.path)}>
                  {v.name}
                  <small>{v.path ? (v.removable ? "SD card or USB" : "Built in") : `Not available (${v.state})`}</small>
                </button>
              ))}
            </div>
            <p>{note}</p>
          </>
        )}
        {tab === 3 && access && path && (
          <>
            <h1 className="path">{path}</h1>
            <p>
              {busy
                ? `${busy} is running. ${note}`
                : note || `${listing?.folders.length} folders, ${listing?.files} files. The write test adds one made-up file and deletes it.`}
            </p>
            <div className="actions">
              <button onClick={() => (root ? setPath("") : open(path.slice(0, path.lastIndexOf("/"))))} disabled={!!busy}>
                Back
              </button>
              <button
                disabled={!!busy}
                onClick={() =>
                  run("Write test", "write_test", (r) => `worked, ${r.megabytes} MB copied and checked in ${r.seconds.toFixed(1)} s`)
                }
              >
                Write test
              </button>
              {busy === "Read test" ? (
                <button onClick={() => invoke("stop_scan")}>Stop</button>
              ) : (
                <button
                  disabled={!!busy}
                  onClick={() =>
                    run("Read test", "scan_folder", (r: Scanned) =>
                      `worked, ${r.files} games in ${r.seconds.toFixed(1)} s, ${r.recognisable} with checksums, ${r.unreadable} unreadable${r.first_error ? ` (${r.first_error})` : ""}. ${Object.entries(r.systems).map(([k, n]) => `${k} ${n}`).join(", ")}`,
                    )
                  }
                >
                  Read test
                </button>
              )}
            </div>
            <div className="list">
              {listing?.folders.map((f) => (
                <button key={f} disabled={!!busy} onClick={() => open(`${path}/${f}`)}>
                  {f}
                </button>
              ))}
            </div>
          </>
        )}
        {tab === 4 && (
          <>
            <h1>Send the results</h1>
            <p>They list the device, screens, buttons and test outcomes. Folder and game names are left out.</p>
            <div className="actions">
              <button onClick={() => android?.share(report)}>Share results</button>
            </div>
            <pre>{report}</pre>
          </>
        )}
      </main>
    </>
  );
}

function Row({ ok, name, detail }: { ok?: boolean; name: string; detail: string }) {
  return (
    <li className={ok === undefined ? "" : ok ? "ok" : "bad"}>
      <span>{name}</span>
      <small>{detail}</small>
    </li>
  );
}
