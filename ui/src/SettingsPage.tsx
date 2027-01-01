import { useState, type ReactNode } from "react";
import { About } from "./About";
import { AddHandheld } from "./AddHandheld";
import { api, count, type Handheld, type Settings } from "./api";
import { Nav } from "./App";
import { useApp, type Setting } from "./context";
import { chooseSecond, device, enterPage, swapButtons, swapped, usesSecond, usingButtons } from "./device";
import { EmulatorsPage } from "./Emulators";
import { sentence } from "./flow";
import { cardSays } from "./GamePage";
import { Go, Held, I, Kv, Line, ListHints, Opt, Page } from "./kit";
import { useKeyForm } from "./KeyForm";
import { List } from "./List";
import { Report } from "./Report";
import { short, UpdatesPage } from "./updates";

interface Row {
  id: Setting;
  name: string;
  what: string;
  picture?: ReactNode;
}

/** One row for each thing that can be changed, with its own page beside it. */
export function SettingsPage({ onSelect }: { onSelect: (s: Setting) => void }) {
  const app = useApp();
  const { state, setting, setOpen, cards, emus, updates } = app;
  const { settings } = state;
  const [folder, ...more] = settings.rom_folders;
  const found = emus.all && Object.keys(emus.all).length;
  const rows: Row[] = [
    {
      id: "folder",
      name: more.length ? "ROM folders" : "ROM folder",
      what: folder ? `${folder}${more.length ? ` and ${more.length} more` : ""}, ${count(state.games.length, "game")}` : "Not chosen yet",
    },
    ...(device
      ? []
      : [
          ...settings.handhelds.map((h, i): Row => ({ id: `hand:${h.name}`, name: h.name, what: cardSays(cards[i]), picture: <Held name={h.name} /> })),
          { id: "add", name: "Add a handheld", what: "Any handheld, or only an SD card", picture: <Held name="" /> } as Row,
        ]),
    { id: "account", name: "RetroAchievements account", what: state.has_key ? `Signed in as ${settings.account?.name}` : "Not connected yet" },
    { id: "emus", name: "Emulators", what: found === null ? "Looking…" : `${found || "None"} on this ${device ? "handheld" : "computer"}` },
    ...(device ? [{ id: "buttons", name: "Buttons", what: swapped() ? "B opens, A goes back" : "A opens, B goes back" } as Row] : []),
    ...(device?.hasSecond?.() ? [{ id: "screens", name: "Second screen", what: usesSecond() ? "Shows the game you choose" : "Not used" } as Row] : []),
    { id: "intro", name: "Introduction", what: "Shown the first time you open Tassei" },
    {
      id: "updates",
      name: "Updates",
      what: updates.found ? `Tassei ${short(updates.found.version)} is available` : updates.found === null ? "There is no newer version" : "Not checked yet",
    },
    { id: "report", name: "Report a problem", what: "With a form on GitHub" },
    { id: "about", name: "About", what: `Version ${short(state.version)}, credits and licences` },
  ];
  const at = rows.find((r) => r.id === setting) ?? rows[0];
  return (
    <>
      <div className="left">
        <Nav />
        <List
          items={rows}
          label="Settings"
          className="sets"
          id={(r) => r.id}
          isHeading={() => false}
          selected={at.id}
          rowClass={() => "set"}
          heading={() => null}
          onSelect={(r) => usingButtons() && r.id !== at.id && onSelect(r.id)}
          onOpen={(r) => {
            onSelect(r.id);
            setOpen(true);
            if (usingButtons()) enterPage();
          }}
        >
          {(r) => (
            <>
              <span className="nm">
                <b>{r.name}</b>
                <small>
                  <span>{r.what}</span>
                </small>
              </span>
              {!device && <span className="hc">{r.picture}</span>}
              <I n="next" />
            </>
          )}
        </List>
        <ListHints of={[["A", ""]]} />
      </div>
      <One key={at.id} id={at.id} />
    </>
  );
}

function One({ id }: { id: Setting }) {
  const app = useApp();
  const { state, save, scan, change, setOpen } = app;
  const { settings } = state;
  const [problem, setProblem] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const back = () => setOpen(false);
  const keep = (s: Settings, rescan = false) => {
    setProblem(null);
    return save(s).then(
      () => rescan && scan(),
      (e) => setProblem(String(e)),
    );
  };
  const alert = problem && <p role="alert">{sentence(problem)}</p>;

  switch (id) {
    case "add":
      return <AddHandheld onBack={back} />;
    case "emus":
      return <EmulatorsPage onBack={back} />;
    case "updates":
      return <UpdatesPage onBack={back} />;
    case "report":
      return <Report onBack={back} />;
    case "about":
      return <About onBack={back} />;
    case "account":
      return state.has_key ? (
        <SignedIn onBack={back} />
      ) : (
        <Connect
          onBack={back}
          onSaved={(s) => {
            change({ settings: s, has_key: true });
            scan();
          }}
        />
      );
    case "buttons":
      return (
        <Page className="one" onBack={back} top={<><h1>Buttons</h1><p>Some handhelds have A and B the other way round.</p></>}>
          {[false, true].map((yes) => (
            <Opt
              key={String(yes)}
              on={swapped() === yes}
              title={yes ? "B opens, A goes back" : "A opens, B goes back"}
              onChoose={() => (swapButtons(yes), redraw((n) => n + 1), change({}))}
            />
          ))}
        </Page>
      );
    case "screens":
      return (
        <Page className="one" onBack={back} top={<><h1>Second screen</h1><p>The list stays on one screen, and what you choose opens on the other.</p></>}>
          {[true, false].map((yes) => (
            <Opt
              key={String(yes)}
              on={usesSecond() === yes}
              title={yes ? "Use both screens" : "Use one screen"}
              onChoose={() => (chooseSecond(yes), redraw((n) => n + 1), change({}))}
            />
          ))}
        </Page>
      );
    case "intro":
      return (
        <Page
          className="one"
          onBack={back}
          top={
            <>
              <h1>Introduction</h1>
              <p>Five short steps: what achievements are, your folder, patches, your account and your emulator.</p>
            </>
          }
          foot={
            <Go look="ink" onClick={app.startIntro}>
              Show it again
            </Go>
          }
        />
      );
    case "folder":
      return (
        <Page
          className="one"
          onBack={back}
          top={
            <>
              <h1>{settings.rom_folders.length > 1 ? "ROM folders" : "ROM folder"}</h1>
              <p>Tassei only reads your games. It never changes, moves or deletes them.</p>
            </>
          }
        >
          {alert}
          {settings.rom_folders.map((f) => (
            <Kv key={f} k={f}>
              <button className="lk" aria-label={`Remove ${f}`} onClick={() => keep({ ...settings, rom_folders: settings.rom_folders.filter((x) => x !== f) }, true)}>
                Remove
              </button>
            </Kv>
          ))}
          <Line disabled={app.scanning} onClick={app.chooseFolder}>
            {settings.rom_folders.length ? "Add another folder" : "Choose folder"}
          </Line>
          {settings.rom_folders.length > 0 && (
            <Line disabled={app.scanning} onClick={() => scan()}>
              {app.scanning ? "Looking…" : "Look for new games"}
            </Line>
          )}
          <h2>Patched copies are kept in</h2>
          <Kv k="The same folder as the original" />
          <h2>Lists</h2>
          <Kv k="Achievements, kept 30 days. Patches and popular games, kept a week.">
            <button className="lk" disabled={app.scanning} onClick={() => scan(true)}>
              Refresh
            </button>
          </Kv>
        </Page>
      );
    default: {
      const h = settings.handhelds.find((x) => `hand:${x.name}` === id);
      if (!h) return null;
      return (
        <OneHandheld
          handheld={h}
          alert={alert}
          onBack={back}
          onSave={(layout) => keep({ ...settings, handhelds: settings.handhelds.map((x) => (x === h ? { ...x, layout } : x)) })}
          onRemove={() => (keep({ ...settings, handhelds: settings.handhelds.filter((x) => x !== h) }), back())}
        />
      );
    }
  }
}

function SignedIn({ onBack }: { onBack: () => void }) {
  const { state, mine, change } = useApp();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Page
      className="one"
      onBack={onBack}
      top={
        <>
          <h1>Your account</h1>
          <p>Signed in to RetroAchievements as {state.settings.account?.name}</p>
        </>
      }
      foot={
        <Line onClick={() => api.disconnect().then((settings) => change({ settings, has_key: false }), (e) => setProblem(String(e)))}>Sign out</Line>
      }
    >
      {problem && <p role="alert">{sentence(problem)}</p>}
      {mine && <Kv k="Points">{(mine.points + mine.softcore_points).toLocaleString()}</Kv>}
      {mine && <Kv k="Achievements">{mine.games.reduce((n, g) => n + g.earned, 0).toLocaleString()}</Kv>}
      <p className="tip">Tassei only reads your account.</p>
    </Page>
  );
}
function Connect({ onBack, onSaved }: { onBack: () => void; onSaved: (s: Settings) => void }) {
  const form = useKeyForm(onSaved);
  return (
    <Page
      className="one"
      onBack={onBack}
      top={
        <>
          <h1>Connect your account</h1>
          <p>The key lets Tassei read your achievements. You find it in your settings on retroachievements.org.</p>
        </>
      }
      foot={form.button}
    >
      {form.fields}
    </Page>
  );
}

/** The folder names on one handheld's card. Blank means the app chooses. */
function OneHandheld(props: { handheld: Handheld; alert: ReactNode; onSave: (l: Handheld["layout"]) => void; onRemove: () => void; onBack: () => void }) {
  const { state, cards, owned } = useApp();
  const { onSave, handheld } = props;
  const { layout, path, name } = handheld;
  const preset = state.layouts.find((l) => l.id === layout.preset);
  return (
    <Page
      className="one kvs"
      onBack={props.onBack}
      top={
        <>
          <Held name={name} big />
          <h1>{name}</h1>
          <p>{cardSays(cards[state.settings.handhelds.indexOf(handheld)])}</p>
        </>
      }
      foot={<Line onClick={props.onRemove}>Remove this handheld</Line>}
    >
      {props.alert}
      <label className="kv">
        <span>Runs</span>
        <select value={layout.preset} onChange={(e) => onSave({ ...layout, preset: e.target.value })}>
          {state.layouts.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          <option value="">Something else</option>
        </select>
      </label>
      <Folder label="Games folder" value={layout.root ?? ""} usual={preset ? preset.root || "None" : "Roms"} path onSave={(v) => onSave({ ...layout, root: v || null })} />
      <h2>Folder for each system</h2>
      <p className="tip">Folders already on the card are used first. Fill in a name only to change it.</p>
      {owned.map((s) => (
        <Folder
          key={s.id}
          label={s.name}
          value={layout.folders[s.id] ?? ""}
          usual={preset ? (preset.folders[s.id] ?? "No folder") : s.id}
          onSave={(v) => {
            const { [s.id]: _, ...rest } = layout.folders;
            onSave({ ...layout, folders: v ? { ...rest, [s.id]: v } : rest });
          }}
        />
      ))}
      <p className="tip">Its card or folder was {path}</p>
    </Page>
  );
}

function Folder(props: { label: string; value: string; usual: string; path?: boolean; onSave: (v: string) => void }) {
  const [value, setValue] = useState(props.value);
  const banned = props.path ? /[<>:"|?*]/g : /[<>:"/\\|?*]/g;
  return (
    <label className="kv">
      <span>{props.label}</span>
      <input
        value={value}
        placeholder={props.usual}
        onChange={(e) => setValue(e.target.value.replace(banned, ""))}
        onBlur={() => {
          const v = value.trim();
          setValue(v);
          if (v !== props.value) props.onSave(v);
        }}
      />
    </label>
  );
}
