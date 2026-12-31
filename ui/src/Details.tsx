import { openUrl } from "@tauri-apps/plugin-opener";
import { X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { PlayWith, type Runs } from "./PlayWith";
import { api, labels, patchTitle, size, type Game, type Hack, type Patch } from "./api";

/** What the label means for this file, in one or two sentences. */
function explain(g: Game): string {
  if (g.error) return `This file couldn't be read: ${g.error}.`;
  if (g.made_from) return `Made by this app from ${g.made_from}. RetroAchievements accepts it.`;
  switch (g.status) {
    case "achievements":
      return "RetroAchievements accepts this exact file.";
    case "other_version":
      return "RetroAchievements has this game, but doesn't accept this version.";
    case "unverified":
      return "RetroAchievements has this game. The file is too large to check, so it was matched by name.";
    case "no_achievements":
      return "You can still send it to your handheld.";
    case "not_recognised":
      return "This file isn't in any list the app knows. You can still send it to your handheld.";
    case "not_checked":
      return "Add your RetroAchievements key in Settings to check for achievements.";
  }
}

/** One game, the versions of it you can send, and the button that sends it. */
export function Details(props: {
  game?: Game;
  hack?: Hack;
  hasKey: boolean;
  picker: ReactNode;
  on: Runs;
  onSend: (ids: string[], patch: Patch | null, title: string) => void;
  onSettings: () => void;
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
    api
      .patches(system, gameId)
      .then((found) => {
        if (!current) return;
        setPatches(found);
        if (hack && found.length) setChoice(found[0].md5);
      })
      .catch((e) => current && (setPatches([]), setProblem(String(e))));
    return () => void (current = false);
  }, [system, gameId, hack, props.hasKey]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) props.onClose();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const patch = patches?.find((p) => p.md5 === choice) ?? null;
  const several = !!patches?.length;

  return (
    <aside aria-label={title}>
      <header>
        <Icon path={(game ?? hack!).icon} title={title} />
        <div className="grow">
          <h2>{title}</h2>
          <p className="quiet">
            {game?.system_name ?? hack!.system_name}
            {game?.tags && ` · ${game.tags}`}
          </p>
        </div>
        <button className="icon" aria-label="Close" onClick={props.onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="body">
        {game && (
          <div className="about">
            <span className={`status ${game.status}`}>
              {labels[game.status]}
              {game.status === "achievements" && game.achievements > 0 && ` (${game.achievements})`}
            </span>
            <p>{explain(game)}</p>
          </div>
        )}
        {hack && <p className="quiet">A fan-made game. The app makes it from the original in your ROM folder.</p>}
        {gameId && !patches && <p className="quiet">Looking for patched versions…</p>}
        {problem && <p role="alert">{problem}.</p>}
        {hack && patches && !patches.length && !problem && (
          <p>RetroAchievements doesn't offer a patch for this one, so the app can't make it.</p>
        )}
        {several && (
          <fieldset>
            <legend>{hack ? "Version" : "Version to send"}</legend>
            {game && (
              <Option checked={choice === "original"} onChoose={() => setChoice("original")} title="Your file" sub={game.file} />
            )}
            {patches!.map((p) => (
              <Option
                key={p.md5}
                checked={choice === p.md5}
                onChoose={() => setChoice(p.md5)}
                title={hack ? p.name : patchTitle(p)}
                sub={[!hack && p.name, `Patch: ${p.file}`, p.made && "Already made"].filter(Boolean).join("\n")}
              />
            ))}
          </fieldset>
        )}
        <PlayWith system={system} on={props.on} />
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
      <footer>
        {props.picker}
        <button
          className="main grow"
          disabled={!game && !patch}
          onClick={() =>
            props.onSend(game ? [game.id] : [], patch, patch && game ? `${title} (${patchTitle(patch)})` : title)
          }
        >
          Send to handheld
        </button>
      </footer>
    </aside>
  );
}

function Option(props: { checked: boolean; onChoose: () => void; title: string; sub: string }) {
  return (
    <label className="option">
      <input type="radio" name="version" checked={props.checked} onChange={props.onChoose} />
      <span className="what">
        <b>{props.title}</b>
        {props.sub && <small>{props.sub}</small>}
      </span>
    </label>
  );
}
