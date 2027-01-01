import { useEffect, useState, type ReactNode } from "react";
import { count, type Game, type Kind, type Progress } from "./api";
import { useApp } from "./context";
import { device, refocus, useKeys, usePageLook, type Hint } from "./device";
import { Bar, Cover, Drawn, Fb, Gear, Go, Halves, Line, Page, Sq, drawnBadges, drawnCovers } from "./kit";
import { useKeyForm } from "./KeyForm";
import { kinds, type Scores } from "./model";
import { second } from "./second";

const STEPS = 5;

/** A game that works as it is, nothing earned yet, and neither tiny nor endless. */
function firstGame(games: Game[], scores: Scores): Game | null {
  const far = (g: Game) => Math.abs(g.achievements - 40);
  return (
    games
      .filter((g) => g.status === "achievements" && !g.by_name && !g.made_from && !scores.get(g.game_id!)?.earned)
      .sort((a, b) => far(a) - far(b))[0] ?? null
  );
}

/** What achievements and patches are, one folder to choose, an account, then a first game. Every step can be skipped. */
export function Intro({ progress, onDone }: { progress: Progress | null; onDone: (game: string | null) => void }) {
  const { state, scores, scanning, scan, change, chooseFolder } = useApp();
  const { settings, has_key } = state;
  const look = usePageLook();
  const [step, setStep] = useState(1);
  const next = () => setStep((s) => s + 1);
  const form = useKeyForm((s) => {
    change({ settings: s, has_key: true });
    if (s.rom_folders.length) scan();
    next();
  });
  const end = () => onDone(null);
  const has = settings.rom_folders.length > 0;
  const first = firstGame(state.games, scores);
  const skip = step === 1 ? end : step > STEPS ? end : step === STEPS ? () => finish() : next;
  const finish = () => (has && (first || scanning) ? next() : end());
  useKeys({ x: skip });
  useKeys({ b: () => setStep(step - 1) }, step > 1);
  useEffect(() => refocus(), [step, scanning]);

  const p = progress?.task === "scan" && progress.total ? progress : null;
  const pages: { title: string; text: ReactNode; go: ReactNode; skip: string; body?: ReactNode }[] = [
    {
      title: "What RetroAchievements is",
      text: "A free website that adds achievements to older games, for example for beating a boss without taking damage.",
      go: <Go look="ink" onClick={next}>Next</Go>,
      skip: "Skip introduction",
    },
    {
      title: "Choose your ROM folder",
      text: has
        ? `Tassei looks for your games in ${settings.rom_folders.join(" and ")}. Your files are never changed, moved or deleted.`
        : "Tassei reads your games and shows which ones can be patched. Your files are never changed, moved or deleted.",
      go: has ? <Go look="ink" onClick={next}>Next</Go> : <Go look="ink" onClick={async () => (await chooseFolder()) && next()}>Choose folder</Go>,
      skip: "Skip",
      body: has && <Line onClick={chooseFolder}>Add another folder</Line>,
    },
    {
      title: "How patching works",
      text: "Tassei downloads the patch and applies it to a copy of your game. The original file is not changed.",
      go: <Go look="ink" onClick={next}>Next</Go>,
      skip: "Skip",
    },
    {
      title: "Connect your account",
      text: has_key ? `You are signed in to RetroAchievements as ${settings.account?.name}.` : "You find both in your settings on retroachievements.org.",
      go: has_key ? <Go look="ink" onClick={next}>Next</Go> : form.button,
      skip: "Do this later",
      body: !has_key && form.fields,
    },
    {
      title: "Sign in to your emulator",
      text: "Achievements are recorded by the emulator, not by Tassei. Sign in there with the same account. Settings has a checklist for each emulator.",
      go: <Go look="ink" onClick={finish}>Done</Go>,
      skip: "Skip",
    },
    scanning && !first
      ? {
          title: "Reading your games",
          text: `${p ? `${p.done.toLocaleString()} of ${p.total.toLocaleString()}. ` : ""}The first time can take a few minutes.`,
          go: <Go look="ink" onClick={end}>Go to my games</Go>,
          skip: "",
          body: <Bar part={p ? p.done / p.total : 0} />,
        }
      : {
          title: first ? `Start with ${first.title}` : "Setup is finished",
          text: first ? `This game is in your folder and has ${count(first.achievements, "achievement")} to earn. It needs no patch.` : `${count(state.games.length, "game")} found.`,
          go: first ? <Go look="ink" onClick={() => onDone(first.id)}>{`Show ${first.title}`}</Go> : <Go look="ink" onClick={end}>Show my games</Go>,
          skip: first ? "Show all my games" : "",
        },
  ];
  const now = pages[step - 1];
  const hints: Hint[] = [["A", ""], ...(step > 1 ? [["B", "Back"] as Hint] : []), ...(now.skip ? [["X", now.skip] as Hint] : [])];
  return (
    <Halves open={false} className={`it i${step}`}>
      <div className="il" aria-hidden>
        <Art step={step} game={first} />
      </div>
      <Page
        className="ip"
        tall={!!device && look.solo && step !== 4}
        key={step}
        label={now.title}
        hints={hints}
        top={
          <>
            {step <= STEPS && (
              <p className="stp" aria-label={`Step ${step} of ${STEPS}`}>
                {Array.from({ length: STEPS }, (_, i) => (
                  <i key={i} className={i < step ? "on" : ""} />
                ))}
              </p>
            )}
            <h1>{now.title}</h1>
            <p>{now.text}</p>
          </>
        }
        foot={
          <>
            {now.go}
            {!(device && look.solo && !second()) && (
              <div className="two">
                {step > 1 ? <Line onClick={() => setStep(step - 1)}>
                    <Fb of="B" />
                    <span>Back</span>
                  </Line> : <span />}
                {now.skip && <Line onClick={skip}>
                    <Fb of="X" />
                    <span>{now.skip}</span>
                  </Line>}
              </div>
            )}
          </>
        }
      >
        {now.body}
      </Page>
    </Halves>
  );
}

const Example = (props: { cover: keyof typeof drawnCovers; title: string; sub: string; mark?: ReactNode; kid?: boolean }) => (
  <div className={props.kid ? "row kid" : "row"}>
    <span className="ic">
      <Drawn of={drawnCovers[props.cover]} />
    </span>
    <span className="nm">
      <b>{props.title}</b>
      <small>
        <span>{props.sub}</span>
      </small>
    </span>
    {props.mark ?? <i />}
  </div>
);

function Art({ step, game }: { step: number; game: Game | null }) {
  const can = (...of: Kind[]) => (
    <span className={of.length > 1 ? "mk can ks" : "mk can"}>
      {of.map((k) => (
        <Sq key={k} k="can" kind={k} />
      ))}
      {of.length === 1 && <span>{kinds[of[0]]}</span>}
    </span>
  );
  const no = (
    <span className="mk no">
      <Sq k="no" />
    </span>
  );
  if (step === 1)
    return (
      <div className="wall">
        {Object.values(drawnBadges).map((b, i) => (
          <span key={i} className={[0, 1, 2, 4, 5, 7, 9].includes(i) ? "bd" : "bd off"}>
            <Drawn of={b} />
          </span>
        ))}
      </div>
    );
  if (step === 2)
    return (
      <div className="demo">
        <Example cover="keep" title="Lantern Keep" sub="Super Nintendo, USA" mark={can("improvement", "hack", "translation")} />
        <Example cover="samurai" title="Paper Samurai" sub="Nintendo DS, Japan" mark={can("translation")} />
        <Example cover="orchard" title="Star Orchard" sub="Game Boy, World" mark={no} />
        <Example cover="tide" title="Tidewalker" sub="Game Boy Color, USA" mark={no} />
      </div>
    );
  if (step === 3)
    return (
      <div className="demo">
        <Example cover="keep" title="Lantern Keep" sub="Original" />
        <Example
          kid
          cover="midnight"
          title="Lantern Keep: Midnight"
          sub="New copy, 62 achievements"
          mark={
            <span className="mk did">
              <Sq k="did" />
              <span>Patched</span>
            </span>
          }
        />
      </div>
    );
  if (step === 4)
    return (
      <div className="wall few">
        {(["star", "crown", "cup"] as const).map((k) => (
          <span key={k} className="bd">
            <Drawn of={drawnBadges[k]} />
          </span>
        ))}
      </div>
    );
  if (step === 5)
    return (
      <div className="dev">
        <div className="ds">
          <b>RetroAchievements</b>
          <span />
          <span />
          <i>
            Sign in
          </i>
        </div>
        <Gear n="pocket-6" c="hdev" />
      </div>
    );
  return (
    <div className="one1">
      <Cover path={game?.icon ?? null} />
    </div>
  );
}
