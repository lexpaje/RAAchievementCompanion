import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type Game, type Popular as Lists, type PopularGame } from "./api";
import { Nav } from "./App";
import { useAchievements, useApp } from "./context";
import { device, enterPage, leavePage, useFocus, useKeys, useLook, usePageLook, usingButtons } from "./device";
import { Next } from "./GamePage";
import { Pop } from "./Games";
import { Console, Go, Head, Icon, Kv, ListHints, Opt, Page, Sq } from "./kit";
import { List } from "./List";
import { systemName } from "./model";

type By = "series" | "system";
interface Entry {
  /** A game can be in two series, so its id alone isn't enough. */
  id: string;
  group: string;
  game: PopularGame;
  own: Game | null;
}
type Row = Entry | { head: string; name: string };
const isHead = (r: Row): r is { head: string; name: string } => "head" in r;
const idOf = (r: Row) => (isHead(r) ? `head ${r.head}` : r.id);
/** How many of each group to show while all groups are in the list. */
const FEW = 10;

const ways: [By, string][] = [["series", "By series"], ["system", "By system"]];
const every: Record<By, string> = { series: "All series", system: "All systems" };

// Kept while the app is open, so coming back to the tab shows it at once.
let kept: Lists | null = null;

/** The games with the most players, in well-known series or on each system. */
export function Popular({ band }: { band: ReactNode }) {
  const app = useApp();
  const { state, scanning, open, setOpen } = app;
  const look = useLook();
  const { zone } = useFocus();
  const [lists, setLists] = useState(kept);
  const [failed, setFailed] = useState<string | null>(null);
  const [by, setBy] = useState<By>("series");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState(false);
  const [asked, ask] = useState(0);

  // A scan can bring a new system, and the list that shows the series without player counts.
  useEffect(() => {
    if (!state.has_key) return setLists((kept = null));
    if (scanning) return;
    let live = true;
    setFailed(null);
    api.popular().then(
      (l) => live && setLists((kept = l)),
      (e) => live && setFailed(String(e)),
    );
    return () => void (live = false);
  }, [state.has_key, scanning, asked]);

  const groups = useMemo((): [id: string, name: string][] => {
    if (!lists) return [];
    if (by === "series") return lists.series.map((s) => [s, s]);
    return state.systems.filter((s) => lists.games.some((g) => g.system === s.id && g.players !== null)).map((s) => [s.id, s.name]);
  }, [lists, by, state.systems]);
  const own = useMemo(() => {
    const all = new Map<number, Game>();
    // The original comes before a patched copy of it.
    for (const g of state.games) if (g.game_id !== null && (!all.has(g.game_id) || !g.made_from)) all.set(g.game_id, g);
    return all;
  }, [state.games]);
  const one = groups.some(([id]) => id === group) ? group : "";
  const rows = useMemo(
    () =>
      groups
        .filter(([id]) => !one || id === one)
        .flatMap(([id, name]): Row[] => {
          const all = lists!.games.filter((g) => (by === "series" ? g.series.includes(id) : g.system === id && g.players !== null));
          return [{ head: id, name }, ...(one ? all : all.slice(0, FEW)).map((game) => ({ id: `${id} ${game.id}`, group: id, game, own: own.get(game.id) ?? null }))];
        }),
    [groups, one, lists, by, own],
  );
  const shown = rows.filter((r): r is Entry => !isHead(r));
  const at = shown.find((r) => r.id === selected) ?? shown[0];

  const choose = (way: By, id = "") => (setBy(way), setGroup(id), setSelected(null));
  const openView = () => (setView(true), setOpen(true), enterPage());
  const closeView = () => (setView(false), setOpen(false), leavePage());
  const inPage = zone === "page" || (look.solo && open);
  useKeys({ y: () => !inPage && openView() });
  useKeys({ b: closeView }, view);

  return (
    <>
      <div className="left">
        <Nav>
          {groups.length > 0 && (
            <Pop
              className="sys"
              label={groups.find(([id]) => id === one)?.[1] ?? every[by]}
              options={[["", every[by]], ...groups]}
              value={one}
              onChoose={(id) => choose(by, id)}
              picture={by === "system" ? (id) => id && <Console of={id} /> : undefined}
            />
          )}
        </Nav>
        <div className="chips">
          {ways.map(([way, name]) => (
            <button key={way} className={by === way ? "on" : ""} aria-pressed={by === way} onClick={() => choose(way)}>
              <span>{name}</span>
            </button>
          ))}
        </div>
        {band}
        {at ? (
          <List
            key={by + one}
            items={rows}
            label="Popular games"
            className="popu"
            id={idOf}
            isHeading={isHead}
            selected={at.id}
            onSelect={(r) => !isHead(r) && usingButtons() && setSelected(r.id)}
            onOpen={(r) => {
              if (isHead(r)) return;
              setView(false);
              setSelected(r.id);
              setOpen(true);
              if (usingButtons()) enterPage();
            }}
            heading={(r) => (isHead(r) ? r.name : null)}
            lead={
              <p className="say">
                {lists?.problem
                  ? lists.games.some((g) => g.players !== null)
                    ? "Couldn't update the player counts. These may be old."
                    : "Player counts aren't available right now."
                  : "Sorted by number of RetroAchievements players."}
              </p>
            }
          >
            {(r) =>
              isHead(r) ? null : (
                <>
                  <Icon path={r.game.icon || null} />
                  <span className="nm">
                    <b>{r.game.title}</b>
                    <small>
                      <span>
                        {systemName({ system: r.game.system, system_name: state.systems.find((s) => s.id === r.game.system)?.name ?? r.game.system }, look.brief)}
                        {r.own && ", in your folder"}
                      </span>
                    </small>
                  </span>
                  <span className="ach dn">
                    {r.game.players !== null && (
                      <>
                        <b>{r.game.players.toLocaleString()}</b> players
                      </>
                    )}
                  </span>
                </>
              )
            }
          </List>
        ) : (
          <div className="mt">
            <h1>Popular games</h1>
            {!state.has_key ? (
              <>
                <p>The list comes from RetroAchievements. Connect your account to see it.</p>
                <Go look="lt" onClick={() => app.goSetting("account")}>
                  Connect RetroAchievements
                </Go>
              </>
            ) : failed || lists ? (
              <>
                <p>{by === "system" && lists?.series.length ? "Player counts aren't available right now." : "The list couldn't be loaded."}</p>
                <Go look="lt" onClick={() => ask(asked + 1)}>
                  Try again
                </Go>
              </>
            ) : (
              <p>Loading the list…</p>
            )}
          </div>
        )}
        <ListHints of={[["A", ""], ["Y", one ? groups.find(([id]) => id === one)![1] : "Show"]]} />
      </div>
      {view ? (
        <Page className="one slim" back onBack={closeView} top={<h1 className="s">Show</h1>}>
          {ways.map(([way, name]) => (
            <Opt key={way} on={by === way} title={name} onChoose={() => choose(way)} />
          ))}
          <h2>{by === "series" ? "Series" : "System"}</h2>
          <Opt on={!one} title={every[by]} onChoose={() => choose(by)} />
          {groups.map(([id, name]) => (
            <Opt key={id} on={one === id} title={name} onChoose={() => choose(by, id)} />
          ))}
        </Page>
      ) : at ? (
        <PopularPage key={at.id} entry={at} />
      ) : (
        <Page top={<h1 className="s">Popular games</h1>}>
          <p className="tip big">The most played games of each series and each system.</p>
        </Page>
      )}
    </>
  );
}

function PopularPage({ entry: { game: g, own } }: { entry: Entry }) {
  const { state, scores, showGame, scan, scanning, setOpen } = useApp();
  const look = usePageLook();
  const score = scores.get(g.id);
  const all = useAchievements(g.id, score?.earned ?? 0);
  return (
    <Page
      className="popp"
      label={g.title}
      onBack={() => setOpen(false)}
      top={
        <Head icon={g.icon || null} title={g.title}>
          <p>{state.systems.find((s) => s.id === g.system)?.name}</p>
        </Head>
      }
      foot={
        own ? (
          <Go look="ink" onClick={() => showGame(own.id)}>
            Show in Games
          </Go>
        ) : (
          <button type="button" className="tr lone" disabled={scanning} onClick={() => scan()}>
            Check my folders again
          </button>
        )
      }
    >
      {g.players !== null && <Kv k="Players so far">{g.players.toLocaleString()}</Kv>}
      <Kv k="Achievements">{score ? `${score.earned} of ${score.total} earned` : g.achievements}</Kv>
      <Kv k="Points">{g.points.toLocaleString()}</Kv>
      {!own && (
        <div className="note mk3">
          <Sq k="no" />
          <span>
            <b>Not in your folder</b>Tassei works only with games you own.
          </span>
        </div>
      )}
      <Next all={all} title="Some of what you can earn" n={look.wide && !device ? 9 : 5} />
    </Page>
  );
}
