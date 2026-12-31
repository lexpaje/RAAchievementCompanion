import { openUrl } from "@tauri-apps/plugin-opener";
import { useState, type ReactNode } from "react";
import { device, Hints, useBack } from "./device";
import { count, type Game, type Handheld, type Progress, type Settings } from "./api";
import { Blocks } from "./Blocks";
import { Castle } from "./Castle";
import emulators from "./emulators.json";
import { Icon } from "./Icon";
import { KeyForm } from "./KeyForm";
import { Handheld as Picture, Key } from "./Pixels";

const site = "https://retroachievements.org";
const STEPS = 4;

/** A game that works as it is, nothing earned yet, and neither tiny nor endless. */
function firstGame(games: Game[], played: Set<number>): Game | null {
  const far = (g: Game) => Math.abs(g.achievements - 40);
  return (
    games
      .filter((g) => g.status === "achievements" && !g.by_name && !g.made_from && !played.has(g.game_id!))
      .sort((a, b) => far(a) - far(b))[0] ?? null
  );
}

/** Three things to know and one folder to choose, then a first game. Every step can be skipped. */
export function Intro(props: {
  games: Game[];
  played: Set<number>;
  settings: Settings;
  hasKey: boolean;
  handheld: Handheld | null;
  scanning: boolean;
  progress: Progress | null;
  /** Asks for a folder; false when the user changed their mind. */
  onFolder: () => Promise<boolean>;
  onConnected: (s: Settings) => void;
  onDone: (first: string | null) => void;
}) {
  const { hasKey, settings } = props;
  const [step, setStep] = useState(1);
  const next = () => setStep(step + 1);
  useBack(step > 1, () => setStep(step - 1));
  const first = firstGame(props.games, props.played);
  const skip = (
    <button type="button" className="link" onClick={next}>
      Skip
    </button>
  );

  let picture: ReactNode = null;
  let title: string;
  let body: ReactNode;
  if (step === 1) {
    title = "Old games, new goals";
    body = (
      <>
        <p>
          RetroAchievements adds goals to old games you already own, such as beating a boss without a hit. Each one you
          reach lights a window. It's free.
        </p>
        <footer className="start">
          <button className="main" onClick={next}>
            Next
          </button>
          <button className="link" onClick={() => props.onDone(null)}>
            Skip
          </button>
        </footer>
      </>
    );
  } else if (step === 2) {
    picture = (
      <span className="cart huge">
        <Icon path={null} />
      </span>
    );
    title = "Choose your ROM folder";
    const has = settings.rom_folders.length > 0;
    body = (
      <>
        <p>
          {has
            ? `The app looks for games in ${settings.rom_folders.join(" and ")}.`
            : "This is where you keep your own games."}{" "}
          Your files are only read, never moved, changed or deleted.
        </p>
        <footer className="start">
          <button className="main" onClick={has ? next : async () => (await props.onFolder()) && next()}>
            {has ? "Next" : "Choose folder"}
          </button>
          {has ? (
            <button className="link" onClick={props.onFolder}>
              Add another folder
            </button>
          ) : (
            skip
          )}
        </footer>
      </>
    );
  } else if (step === 3) {
    picture = <Key />;
    title = "Connect your account";
    body = hasKey ? (
      <>
        <p>You are signed in to RetroAchievements as {settings.account?.name}.</p>
        <footer className="start">
          <button className="main" onClick={next}>
            Next
          </button>
        </footer>
      </>
    ) : (
      <>
        <p>
          The key lets this app read your points. It's in{" "}
          <button className="link inline" onClick={() => openUrl(`${site}/settings`)}>
            your settings on retroachievements.org
          </button>
          , and it stays on this {device ? "handheld" : "computer"}.
        </p>
        <KeyForm
          button="Next"
          onSaved={(s) => {
            props.onConnected(s);
            next();
          }}
        >
          {skip}
          <button type="button" className="link" onClick={() => openUrl(`${site}/`)}>
            Make an account
          </button>
        </KeyForm>
      </>
    );
  } else if (step === 4) {
    picture = <Picture px={12} />;
    title = "Sign in where you play";
    body = (
      <>
        <p>
          Achievements are counted by the emulator, not by this app. For {device ? "this handheld" : `your ${props.handheld?.name ?? "games"}`} we
          suggest RetroArch. Open its settings, find Achievements, and sign in with the same account.
        </p>
        <footer className="start">
          <button
            className="main"
            onClick={() => (settings.rom_folders.length && (first || props.scanning) ? next() : props.onDone(null))}
          >
            Done
          </button>
          <button className="link" onClick={() => openUrl(emulators.emulators.RetroArch.url)}>
            Open RetroArch's official site
          </button>
        </footer>
      </>
    );
  } else if (props.scanning) {
    title = "Reading your games";
    const p = props.progress?.task === "scan" ? props.progress : null;
    body = (
      <>
        <Blocks label={title} done={p?.done} total={p?.total} />
        <p>{p?.total ? `${p.done.toLocaleString()} of ${p.total.toLocaleString()}. ` : ""}The first time can take a few minutes.</p>
        <footer className="start">
          <button className="link" onClick={() => props.onDone(null)}>
            Go to my games
          </button>
        </footer>
      </>
    );
  } else {
    picture = first && (
      <span className="cart huge">
        <Icon path={first.icon} />
      </span>
    );
    title = first ? `Try ${first.title} first` : "You're ready";
    body = (
      <>
        <p>
          {first
            ? `It's in your folder and needs no patch. There ${first.achievements === 1 ? "is" : "are"} ${count(first.achievements, "achievement")} to earn.`
            : "Your games are ready."}
        </p>
        <footer className="start">
          {first && (
            <button className="main" onClick={() => props.onDone(first.id)}>
              Open the game
            </button>
          )}
          <button className={first ? "link" : "main"} onClick={() => props.onDone(null)}>
            Show all my games
          </button>
        </footer>
      </>
    );
  }

  return (
    <div className="intro">
      <header className="scene">
        <Castle castles={picture ? [] : [{ earned: 18, total: 40 }]} place="middle" />
        {picture && <div className="middle">{picture}</div>}
      </header>
      <section className="frame stack" key={step} aria-label={title}>
        <div className="line">
          <h2 className="grow">{title}</h2>
          {step <= STEPS && (
            <small>
              {step} of {STEPS}
            </small>
          )}
        </div>
        {body}
      </section>
      <Hints a="Choose" b={step > 1 ? "Back" : undefined} />
    </div>
  );
}
