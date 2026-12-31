import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState, type ReactNode } from "react";
import type { Sending } from "./App";
import { Icon } from "./Icon";
import { Arrow } from "./Pixels";
import { Taste } from "./Discover";
import { PlayWith, type Runs } from "./PlayWith";
import { api, count, patchTitle, size, type Game, type Hack, type Patch } from "./api";

/** What there is to say about this file beyond its number of achievements. */
function explain(g: Game, here: boolean): string | null {
  if (g.error) return `This file couldn't be read: ${g.error}.`;
  if (g.made_from) return `Made by this app from ${g.made_from}.${g.patch ? ` Patch: ${g.patch}.` : ""}`;
  switch (g.status) {
    case "achievements":
      return null;
    case "other_version":
      return "RetroAchievements has this game, but doesn't accept this version.";
    case "unverified":
      return "This file is too large to check, so it was matched by name.";
    case "no_achievements":
      return here ? "You can still play it." : "You can still send it to your handheld.";
    case "not_recognised":
      return `This file isn't in any list the app knows.${here ? "" : " You can still send it to your handheld."}`;
    case "not_checked":
      return "Add your RetroAchievements key in Settings to check for achievements.";
  }
}

/** One game, the versions of it you can send, and the button that sends it. */
export function Details(props: {
  game?: Game;
  hack?: Hack;
  hasKey: boolean;
  /** Running on the handheld itself: patch in place instead of sending. */
  here: boolean;
  target: ReactNode;
  handheld: string | null;
  on: Runs;
  onSend: (s: Sending) => void;
  onClose: () => void;
}) {
  const { game, hack } = props;
  const [patches, setPatches] = useState<Patch[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [choice, setChoice] = useState(hack ? "" : "original");
  const system = game?.system ?? hack!.system;
  const gameId = game ? (game.patchable ? game.game_id : null) : hack!.game_id;
  const title = game?.title ?? hack!.title;

  useEffect(() => {
    if (!gameId || !props.hasKey) return setPatches([]);
    let current = true;
    // Running through the list with the arrow keys shouldn't ask about every game on the way.
    const timer = setTimeout(
      () =>
        api
          .patches(system, gameId)
          .then((found) => {
            if (!current) return;
            setPatches(found);
            if (hack && found.length) setChoice(found[0].md5);
          })
          .catch((e) => current && (setPatches([]), setProblem(String(e)))),
      500,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [system, gameId, hack, props.hasKey]);

  const patch = patches?.find((p) => p.md5 === choice) ?? null;
  const note = game && explain(game, props.here);

  return (
    <aside aria-label={title}>
      <header>
        <button className="link" onClick={props.onClose}>
          Back
        </button>
        {hack && (
          <div className="line">
            <Icon path={hack.icon} />
            <span className="what">
              <h2>{title}</h2>
              <small>{hack.system_name}</small>
            </span>
          </div>
        )}
      </header>
      <div className="body">
        {hack && <Taste game={hack.game_id} />}
        {problem && <p role="alert">{problem}.</p>}
        {hack && patches && !patches.length && !problem && (
          <p>RetroAchievements doesn't offer a patch for this one, so the app can't make it.</p>
        )}
        <fieldset hidden={!!hack && patches?.length === 1}>
          <legend>Version</legend>
          {game && (
            <Option
              checked={choice === "original"}
              onChoose={() => setChoice("original")}
              title={game.made_from ? "Patched game" : "Your original"}
              side={game.status === "achievements" ? count(game.achievements, "achievement") : "none"}
            />
          )}
          {patches?.map((p) => (
            <Option
              key={p.md5}
              checked={choice === p.md5}
              onChoose={() => setChoice(p.md5)}
              title={hack ? p.name : patchTitle(p)}
              sub={hack ? undefined : p.name}
              side={
                p.made ? "already made" : p.game_id === gameId ? count((game ?? hack!).achievements, "achievement") : ""
              }
            />
          ))}
          {gameId && !patches && <p>Looking for patched versions…</p>}
        </fieldset>
        {note && <p>{note}</p>}
        <div>
          <PlayWith system={system} on={props.on} title={title} />
          {game && (
            <details>
              <summary>File details</summary>
              <dl>
                <dt>File</dt>
                <dd>{game.file}</dd>
                <dt>Location</dt>
                <dd>{game.path}</dd>
                <dt>Size</dt>
                <dd>{size(game.size)}</dd>
              </dl>
              {game.game_id && (
                <button className="link" onClick={() => openUrl(`https://retroachievements.org/game/${game.game_id}`)}>
                  Open on RetroAchievements
                </button>
              )}
            </details>
          )}
        </div>
      </div>
      <footer>
        {props.here ? (
          <p>
            {patch
              ? "Your original file stays as it is. The patched copy is saved beside it."
              : game && "This one is on your handheld already. Nothing to patch."}
          </p>
        ) : (
          props.target
        )}
        <button
          className="main"
          hidden={props.here && !patch && !!game}
          disabled={!game && !patch}
          onClick={() =>
            props.onSend({
              ids: game ? [game.id] : [],
              patch,
              title: patch && game ? `${title} (${patchTitle(patch)})` : title,
              icon: (game ?? hack!).icon,
              system,
            })
          }
        >
          <span>{props.here ? "Patch and save" : `Send to ${props.handheld ?? "handheld"}`}</span>
        </button>
      </footer>
    </aside>
  );
}

function Option(props: { checked: boolean; onChoose: () => void; title: string; sub?: string; side: string }) {
  return (
    <label className="version">
      <input className="sr" type="radio" name="version" checked={props.checked} onChange={props.onChoose} />
      <Arrow />
      <span className="grow">
        {props.title}
        {props.sub && <small>{props.sub}</small>}
      </span>
      <small>{props.side}</small>
    </label>
  );
}
