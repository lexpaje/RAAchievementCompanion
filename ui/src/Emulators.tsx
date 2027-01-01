import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useState } from "react";
import { api, type System } from "./api";
import { useApp } from "./context";
import { device, useKeys } from "./device";
import list from "./emulators.json";
import { Cells, Console, I, Line, Page, Sq } from "./kit";
import { systemName } from "./model";

/** What the games are played on. */
export type Runs = "windows" | "android" | "linux";
interface Emulator {
  url: string;
  runs: string[];
  /** Its names among Android's apps. */
  android?: string[];
  /** null: RetroAchievements lists it for softcore only. */
  hardcore: boolean | null;
  note?: string;
}
const emulators: Record<string, Emulator> = list.emulators;
const played: Record<string, { core: string | null; others: string[] }> = list.systems;

/** An emulator that is here. null means that the app can't see it. */
interface Found {
  at: string;
  achievements: boolean | null;
  signed_in: boolean | null;
  hardcore: boolean | null;
  /** The systems RetroArch has a core for. */
  cores: string[] | null;
}
export type Emus = Record<string, Found>;

/* ---- looking ---- */

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `first` gets what is known before RetroArch has answered, which can take two seconds. */
async function onAndroid(first: (found: Emus) => void): Promise<Emus> {
  const versions: Record<string, string> = JSON.parse(
    device!.installed(JSON.stringify(Object.values(emulators).flatMap((e) => e.android ?? []))),
  );
  const out: Emus = {};
  for (const [name, e] of Object.entries(emulators)) {
    const app = e.android?.find((a) => a in versions);
    if (!app) continue;
    out[name] = { at: versions[app] && `Version ${versions[app]}`, achievements: null, signed_in: null, hardcore: null, cores: null };
    if (name !== "RetroArch") continue;
    // Until Android 10, RetroArch keeps its settings where other apps may read them.
    const storage = (JSON.parse(device!.drives()) as { path: string }[])[0]?.path;
    const set = storage && (await api.androidRetroArch(storage, app).catch(() => null));
    if (set) Object.assign(out[name], { achievements: set.achievements, signed_in: set.signed_in, hardcore: set.hardcore });
    first({ ...out });
    device!.askForCores(app);
    for (let i = 0; i < 10; i++) {
      await pause(200);
      const answer = device!.cores(app);
      if (!answer) continue;
      out[name].cores = await api.androidCores(JSON.parse(answer));
      break;
    }
  }
  return out;
}
const onWindows = (all: Awaited<ReturnType<typeof api.findEmulators>>): Emus =>
  Object.fromEntries([...all].reverse().map((e) => [e.name, { ...e, at: e.folder, cores: e.systems }]));

export interface EmuState {
  /** null while the app hasn't looked yet. */
  all: Emus | null;
  again: () => void;
  /** Lets the user show where an emulator is; gives what went wrong. */
  point: () => Promise<string | null>;
}
export function useEmulators(): EmuState {
  const [all, setAll] = useState<Emus | null>(null);
  const again = useCallback(
    () => void (device ? onAndroid((found) => setAll((old) => old ?? found)) : api.findEmulators().then(onWindows)).then(setAll, () => setAll((old) => old ?? {})),
    [],
  );
  useEffect(() => {
    again();
    // They may have been changed in the meantime.
    addEventListener("focus", again);
    return () => removeEventListener("focus", again);
  }, [again]);
  const point = async () => {
    const folder = await open({ directory: true, title: "Choose the emulator's folder" });
    if (!folder) return null;
    try {
      setAll(onWindows(await api.addEmulator(folder)));
      return null;
    } catch (e) {
      return String(e);
    }
  };
  return { all, again, point };
}

/* ---- judging ---- */

const here: Runs = device ? "android" : "windows";
const HERE = device ? "this handheld" : "this computer";

const coreOf = (system: string) => played[system]?.core ?? null;
/** The emulators that earn achievements for a system. */
export const emusFor = (system: string, on: Runs = here) => [
  ...(coreOf(system) ? ["RetroArch"] : []),
  ...(played[system]?.others ?? []).filter((n) => emulators[n].runs.includes(on)),
];
const systemsOf = (name: string, systems: System[]) => systems.filter((s) => emusFor(s.id).includes(name));

type State = "yes" | "no" | "gray";
interface Check {
  state: State;
  text: string;
  sub: string;
  /** The status beside the name, when this is the only thing wrong. */
  says?: string;
}
const menu = (name: string) => (name === "RetroArch" ? "In RetroArch: Settings, Achievements" : `In ${name}'s settings: RetroAchievements`);
const CORES = "In RetroArch: Online Updater, Core Downloader";
const OLD = "Emulator not updated";
const HIDDEN = device ? "No permission" : "Not available";

const check = (v: boolean | null, yes: string, no: string, name: string, where: string, why: string, says: string): Check =>
  v === null ? { state: "gray", text: name, sub: why } : v ? { state: "yes", text: yes, sub: "" } : { state: "no", text: no, sub: where, says };

function coreCheck(f: Found, system: string): Check {
  const core = coreOf(system);
  return check(f.cores && f.cores.includes(system), `${core} core is there`, `${core} core is missing`, `${core} core`, CORES, device ? OLD : HIDDEN, "Core missing");
}
function checks(name: string, f: Found, system: string | null): Check[] {
  const all: Check[] = [{ state: "yes", text: "Installed", sub: f.at }];
  if (name === "RetroArch" && system) all.push(coreCheck(f, system));
  if (name === "RetroArch" || f.achievements !== null)
    all.push(check(f.achievements, "Achievements are on", "Achievements are off", "Achievements", menu(name), HIDDEN, "Achievements off"));
  all.push(check(f.signed_in, "A sign-in is saved", "Not signed in", "Sign-in", menu(name), HIDDEN, "Not signed in"));
  return all;
}
/** `owned` are the systems the user has games for; only their cores can be missing. */
function status(name: string, f: Found | undefined, system: string | null, owned: string[]): { state: State | "none"; text: string } {
  if (!f) return { state: "none", text: "Not available" };
  const all = checks(name, f, system);
  const bad = all.filter((c) => c.state === "no");
  const gone = name === "RetroArch" && !system && f.cores ? owned.filter((s) => coreOf(s) && !f.cores!.includes(s)).length : 0;
  if (bad.length === 1 && !gone) return { state: "no", text: bad[0].says! };
  if (bad.length) return { state: "no", text: `${bad.length + gone} things missing` };
  if (gone) return { state: "no", text: gone === 1 ? "1 core missing" : `${gone} cores missing` };
  const unseen = all.some((c) => c.state === "gray") || (name === "RetroArch" && !f.cores);
  return { state: "yes", text: unseen ? "Installed" : "Set up" };
}
const marks = { yes: "fnd", no: "bad", gray: "na", none: "na" } as const;
const tone = { yes: "ok", no: "bad", none: "none" } as Record<string, string>;

function Status({ name, system }: { name: string; system: string | null }) {
  const { emus, owned } = useApp();
  const s = status(name, emus.all?.[name], system, owned.filter((o) => o.patchable).map((o) => o.id));
  return (
    <span className={`mk es ${tone[s.state]}`}>
      <Sq k={marks[s.state]} />
      <span>{s.text}</span>
    </span>
  );
}

/** The emulator that is ready for a system, or the nearest to it. */
export function bestEmulator(all: Emus | null, system: string): string | null {
  const rank = (n: string) => ["yes", "no"].indexOf(status(n, all?.[n], system, []).state);
  return emusFor(system).filter((n) => all?.[n]).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/* ---- showing ---- */

/** One line on a game's page. */
export function PlayRow({ system, onOpen }: { system: string; onOpen: () => void }) {
  const { emus } = useApp();
  if (!emus.all || !emusFor(system).length) return null;
  const name = bestEmulator(emus.all, system);
  return (
    <Line className="pl" onClick={onOpen}>
      <span>{device ? "Play in" : "On this computer"}</span>
      <b>{name ?? "No emulator"}</b>
      <Status name={name ?? ""} system={system} />
      <I n="next" />
    </Line>
  );
}

const modes = (name: string) => (emulators[name].hardcore ? "Hardcore and softcore" : "Softcore only");

function Row({ name, system, onOpen }: { name: string; system: string | null; onOpen: () => void }) {
  const { emus, state } = useApp();
  const found = emus.all?.[name];
  const plays = systemsOf(name, state.systems);
  return (
    <button className={found ? "er" : "er gray"} onClick={onOpen}>
      <Cells>
        <span className="en">
          <b>{name}</b>
          {!system && <small>{plays.length > 6 ? "Most systems" : plays.map((s) => systemName({ system: s.id, system_name: s.name }, true)).join(", ")}</small>}
          <small>{modes(name)}</small>
        </span>
        {found ? <Status name={name} system={system} /> : <i />}
        <I n="next" />
      </Cells>
    </button>
  );
}
const CheckLine = ({ of: c }: { of: Check }) => (
  <div className={c.state === "gray" ? "cl gray" : "cl"}>
    <Sq k={marks[c.state]} />
    <span>
      <b>{c.text}</b>
      {c.sub && <small>{c.sub}</small>}
    </span>
  </div>
);

/** The checklist of one emulator, for one system or for everything it plays. */
function One(props: { name: string; system: System | null; more?: (name: string) => void; onBack: () => void }) {
  const { emus, state, owned } = useApp();
  const [problem, setProblem] = useState<string | null>(null);
  const { name, system } = props;
  const e = emulators[name];
  const found = emus.all?.[name];
  const plays = system ? [system] : systemsOf(name, state.systems);
  const others = system && props.more ? emusFor(system.id).filter((n) => n !== name) : [];
  const now = (hardcore: boolean) => found?.hardcore === hardcore && <small className="now">On now</small>;
  const cores =
    found?.cores && !system
      ? owned
          .filter((s) => s.patchable && coreOf(s.id))
          .map((s) => ({ s, there: found.cores!.includes(s.id) }))
          .sort((a, b) => Number(a.there) - Number(b.there))
      : [];
  const unseen = found && device && checks(name, found, null).some((c) => c.state === "gray");
  const point = () => emus.point().then(setProblem);
  return (
    <Page
      className="one ep"
      back
      onBack={props.onBack}
      top={
        <>
          <h1 className="s">{name}</h1>
          <p>
            Plays{" "}
            {system
              ? `${system.name} games`
              : plays.length > 6
                ? "games of most systems"
                : plays.map((s) => s.name).join(", ").replace(/, ([^,]*)$/, " and $1")}
          </p>
          <Status name={name} system={system?.id ?? null} />
        </>
      }
      foot={
        <>
          {problem && <p role="alert">{problem}.</p>}
          {!device && found && (
            <div className="tw">
              <button onClick={emus.again}>Check again</button>
              <button onClick={point}>Choose another folder</button>
            </div>
          )}
          {!device && !found && <Line onClick={point}>I have it, show Tassei where</Line>}
          {!found && <Line onClick={() => openUrl(e.url)}>Open its official site</Line>}
        </>
      }
    >
      {found ? (
        <>
          {checks(name, found, system?.id ?? null).map((c) => (
            <CheckLine key={c.text} of={c} />
          ))}
          {name === "RetroArch" && !system && !found.cores && (
            <CheckLine of={{ state: "gray", text: "Cores", sub: device ? OLD : HIDDEN }} />
          )}
          {unseen && (
            <p className="tip">
              Tassei can't see the grey ones.{" "}
              {name === "RetroArch"
                ? "Achievements and sign-in are in RetroArch under Settings, Achievements."
                : `You find them in ${name}'s settings.`}
            </p>
          )}
        </>
      ) : (
        !device && <p className="tip big">Tassei looked in your installed programs, the usual folders and next to your ROM folder.</p>
      )}
      {cores.length > 0 && (
        <>
          <h2>Core for each system</h2>
          <p className="tip">
            A core is the part of RetroArch that runs one system.
            {!cores[0].there && " Get them in RetroArch: Online Updater, Core Downloader."}
          </p>
          {cores.map(({ s, there }) => (
            <div className="co" key={s.id}>
              <i className="cc">
                <Console of={s.id} />
              </i>
              <span>
                <b>{s.name}</b>
                <small>{coreOf(s.id)}</small>
              </span>
              <small className="w">{there ? "" : "Missing"}</small>
              <Sq k={there ? "fnd" : "bad"} />
            </div>
          ))}
        </>
      )}
      {e.note && <p className="tip">{e.note}</p>}
      <h2>Ways to earn achievements</h2>
      <div className="cl md">
        <I n={e.hardcore ? "check" : "dash"} />
        <span>
          <b>Hardcore</b>
          <small>{e.hardcore ? "No cheats, rewind or loading save states" : "Not on RetroAchievements' approved list"}</small>
        </span>
        {now(true)}
      </div>
      <div className="cl md">
        <I n="check" />
        <span>
          <b>Softcore</b>
          <small>Allows them. Now also called casual.</small>
        </span>
        {now(false)}
      </div>
      {others.length > 0 && (
        <>
          <h2>Also plays {system!.name}</h2>
          {others.map((n) => (
            <Row key={n} name={n} system={system!.id} onOpen={() => props.more!(n)} />
          ))}
        </>
      )}
    </Page>
  );
}

/** What a game of this system can be played in, opened from its page. */
export function EmulatorsFor({ system, onBack }: { system: System; onBack: () => void }) {
  const { emus } = useApp();
  const [name, setName] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const best = bestEmulator(emus.all, system.id);
  useKeys({ b: () => (name ? setName(null) : onBack()) });
  if (name) return <One key={name} name={name} system={system} onBack={() => setName(null)} />;
  if (best) return <One name={best} system={system} more={setName} onBack={onBack} />;
  return (
    <Page
      className="one ep"
      back
      onBack={onBack}
      top={
        <>
          <h1 className="s">Play {system.name} games</h1>
          <p>Tassei found no emulator for them on {HERE}. RetroArch covers most systems.</p>
        </>
      }
      foot={
        !device && (
          <>
            {problem && <p role="alert">{problem}.</p>}
            <Line onClick={() => emus.point().then(setProblem)}>I have one, show Tassei where</Line>
          </>
        )
      }
    >
      {emusFor(system.id).map((n) => (
        <Row key={n} name={n} system={system.id} onOpen={() => setName(n)} />
      ))}
    </Page>
  );
}

/** Emulators that use a second screen. They are not on RetroAchievements' list, so they are only links. */
function TwoScreens({ systems }: { systems: System[] }) {
  const some = Object.entries(list.two_screens)
    .map(([name, e]) => ({ name, ...e, plays: systems.filter((s) => e.systems.includes(s.id)) }))
    .filter((e) => e.plays.length);
  if (!some.length) return null;
  return (
    <>
      <h2>For two screens</h2>
      <p className="tip">
        These emulators show extras, such as a map, on a second screen. They are not on RetroAchievements' emulator list, and Tassei doesn't check them.
      </p>
      {some.map((e) => (
        <button key={e.name} className="er" onClick={() => openUrl(e.url)}>
          <Cells>
            <span className="en">
              <b>{e.name}</b>
              <small>{e.plays.map((s) => systemName({ system: s.id, system_name: s.name }, true)).join(", ")}</small>
              <small>{e.about}</small>
            </span>
            <span className="mk es none">
              <span>Official site</span>
            </span>
            <I n="next" />
          </Cells>
        </button>
      ))}
    </>
  );
}

/** Every emulator, in Settings. */
export function EmulatorsPage({ onBack }: { onBack: () => void }) {
  const { emus, state, owned } = useApp();
  const [name, setName] = useState<string | null>(null);
  useKeys({ b: () => setName(null) }, !!name);
  if (name) return <One key={name} name={name} system={null} onBack={() => setName(null)} />;
  const wanted = owned.length ? owned : state.systems.filter((s) => s.patchable);
  const all = [...new Set(wanted.flatMap((s) => emusFor(s.id)))];
  const there = all.filter((n) => emus.all?.[n]);
  const not = all.filter((n) => !emus.all?.[n]);
  const rows = (names: string[]) => names.map((n) => <Row key={n} name={n} system={null} onOpen={() => setName(n)} />);
  const checked = new Date(`${list.checked}T00:00`).toLocaleDateString(undefined, { dateStyle: "long" });
  return (
    <Page
      className="one ep"
      onBack={onBack}
      top={
        <>
          <h1>Emulators</h1>
          <p>Tassei checks these emulators for RetroAchievements support. It doesn't change their settings.</p>
        </>
      }
    >
      {!emus.all && <p className="tip">Looking…</p>}
      {there.length > 0 && <h2>On {HERE}</h2>}
      {rows(there)}
      {emus.all && not.length > 0 && <h2>Not available</h2>}
      {emus.all && rows(not)}
      <p className="tip">
        {!device && "To check the emulators on a handheld, open Tassei there. "}From RetroAchievements' emulator list, checked {checked}.
      </p>
      <Line onClick={() => openUrl(list.source)}>See the list</Line>
      <TwoScreens systems={wanted} />
    </Page>
  );
}
