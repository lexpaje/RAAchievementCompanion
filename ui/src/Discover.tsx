import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { count, type Game, type Kind, type Offer } from "./api";
import { Nav } from "./App";
import { useAchievements, useApp } from "./context";
import { device, enterPage, leavePage, useFocus, useKeys, useLook, usePageLook, usingButtons } from "./device";
import { EmulatorsFor, PlayRow } from "./Emulators";
import { FlowPage } from "./flow";
import { ChooseHand, Next, Strip } from "./GamePage";
import { Pop, type Panel } from "./Games";
import { Console, Go, Head, Held, I, Icon, Kv, Line, ListHints, Opt, Page, Recommended, Sq } from "./kit";
import { List } from "./List";
import { byPlayers, byTitle, fullName, kindOrder, kinds, kindSays, kindsMany, needless, ownKinds, plain, systemName } from "./model";

/** Whether it can be made now. */
type State = "rec" | "can" | "did" | "no";
interface Hack {
  offer: Offer;
  state: State;
  from: Game | null;
  copy: Game | null;
}
type Row = Hack | { head: State };
const isHead = (r: Row): r is { head: State } => "head" in r;
const idOf = (r: Row) => (isHead(r) ? r.head : r.offer.file);
const states: State[] = ["rec", "can", "did", "no"];
const mark = { rec: "can", can: "can", did: "did", no: "unk" } as const;
const heads: Record<State, string> = { rec: "Recommended for your games", can: "Ready to patch", did: "Already patched", no: "You don't have the original" };

/** Every patch there is, those for the user's own games first. */
export function Discover({ band }: { band: ReactNode }) {
  const app = useApp();
  const { offers, state, info, flow, open, setOpen } = app;
  const look = useLook();
  const { zone } = useFocus();
  const [text, setText] = useState("");
  const [searching, setSearching] = useState(false);
  const [system, setSystem] = useState("");
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const search = useDeferredValue(plain(text.trim()));

  const hacks = useMemo(() => {
    const originals = new Map<number, Game>();
    // With several versions of a game, the one that earns achievements is likeliest to fit.
    for (const g of state.games)
      if (!g.made_from && g.patchable && g.game_id !== null && originals.get(g.game_id)?.status !== "achievements") originals.set(g.game_id, g);
    const copies = new Map(state.games.filter((g) => g.offer).map((g) => [g.offer, g]));
    return (offers ?? [])
      .map((offer): Hack => {
        const from = (offer.original !== null && originals.get(offer.original)) || null;
        const copy = copies.get(offer.file) ?? null;
        return { offer, from, copy, state: copy ? "did" : !from ? "no" : offer.kind === "improvement" ? "rec" : "can" };
      })
      .filter((h) => h.copy || !needless(h.offer, h.from))
      .sort((a, b) => kindOrder.indexOf(a.offer.kind) - kindOrder.indexOf(b.offer.kind) || byPlayers(a.offer, b.offer) || byTitle(fullName(a.offer), fullName(b.offer)));
  }, [offers, state.games, info]);
  const rows = useMemo(() => {
    const fits = hacks.filter(
      ({ offer: o }) =>
        (filter === "all" || o.kind === filter) && (!system || o.system === system) && (!search || plain(`${fullName(o)} ${o.from}`).includes(search)),
    );
    return states.flatMap((k): Row[] => {
      const some = fits.filter((h) => h.state === k);
      return some.length ? [{ head: k }, ...some] : [];
    });
  }, [hacks, filter, system, search]);
  const shown = rows.filter((r): r is Hack => !isHead(r));
  const at = shown.find((h) => h.offer.file === selected) ?? shown[0];
  const filters: [Kind | "all", string, number][] = [
    ["all", "All", hacks.length],
    ...ownKinds.map((k): [Kind, string, number] => [k, kindsMany[k], hacks.filter((h) => h.offer.kind === k).length]),
  ];
  const systems = state.systems.filter((s) => hacks.some((h) => h.offer.system === s.id));

  useEffect(() => setPanel((p) => (p === "view" ? p : null)), [selected]);
  const select = (h: Hack) => {
    if (h !== at) flow.show(false);
    // Also when it is the first one already, as the order changes when player counts come in.
    setSelected(h.offer.file);
  };
  // What is being made stays the chosen one when it moves to another group.
  const making = flow.now?.offer?.file;
  useEffect(() => void (making && setSelected(making)), [making]);
  const openPanel = (p: Panel) => (setPanel(p), setOpen(true), enterPage());
  const closePanel = () => {
    const was = panel;
    setPanel(null);
    if (was === "view") return setOpen(false), leavePage();
    enterPage();
  };
  const clear = () => (setText(""), setSystem(""), setSearching(false));
  const inPage = zone === "page" || (look.solo && open);
  useKeys({
    x: () => {
      if (inPage) return at && !panel && !flow.now?.shown && openPanel("emu");
      setSearching(true);
      setTimeout(() => document.querySelector<HTMLInputElement>(".seek input")?.focus(), 50);
    },
    y: () => !inPage && openPanel("view"),
  });
  useKeys({ b: clear }, (searching || !!text) && !inPage);
  useKeys({ b: closePanel }, !!panel && !flow.now?.shown);

  const seek = (
    <label className="seek">
      <I n="search" />
      <input
        placeholder={device ? "Search patches" : "Search"}
        aria-label="Search patches"
        value={text}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => !text && setSearching(false)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === "ArrowDown") && (e.preventDefault(), e.currentTarget.blur(), document.documentElement.classList.add("pad"), leavePage())}
      />
    </label>
  );
  const counted = hacks.some((h) => h.offer.kind === "hack" && h.offer.players !== undefined);
  const what = (
    <p className="say">
      {filter === "all" ? "Patches made by fans, from RetroAchievements' collection." : kindSays[filter]}
    </p>
  );
  return (
    <>
      <div className="left">
        <Nav>
          {seek}
          <Pop
            className="sys"
            label={systems.find((s) => s.id === system)?.name ?? "All systems"}
            options={[["", "All systems"], ...systems.map((s): [string, string] => [s.id, s.name])]}
            value={system}
            onChoose={setSystem}
            picture={(id) => id && <Console of={id} />}
          />
        </Nav>
        {searching && device ? (
          <div className="chips find">
            {seek}
            <span>{count(shown.length, "patch", "patches")}</span>
          </div>
        ) : (
          <div className="chips">
            {filters.map(([k, name, n]) => (
              <button key={k} className={filter === k ? "on" : ""} aria-pressed={filter === k} aria-label={`${name} ${n}`} title={name} onClick={() => setFilter(k)}>
                {k !== "all" && <Sq k="can" kind={k} />}
                <span className="word">{look.brief && k !== "all" ? kinds[k] : name}</span> {(!look.brief || k === "all") && <b>{n.toLocaleString()}</b>}
              </button>
            ))}
          </div>
        )}
        {band}
        {at ? (
          <List
            items={rows}
            label="Patches"
            className="disc"
            id={idOf}
            isHeading={isHead}
            selected={idOf(at)}
            onSelect={(r) => !isHead(r) && usingButtons() && select(r)}
            onOpen={(r) => {
              if (isHead(r)) return;
              select(r);
              setOpen(true);
              if (usingButtons()) enterPage();
            }}
            heading={(r) => (isHead(r) ? `${heads[r.head]}${filter === "hack" && counted ? ", most players first" : ""}` : null)}
            lead={what}
          >
            {(r) =>
              isHead(r) ? null : (
                <>
                  <span className="pair">
                    <Icon path={r.from?.icon ?? null} />
                    <I n="arrow" />
                    <Icon path={r.offer.icon} />
                  </span>
                  <span className="nm">
                    <b>{fullName(r.offer)}</b>
                    <small>
                      <span>
                        {kinds[r.offer.kind]} of {r.from ? "your " : ""}
                        {r.from?.title ?? r.offer.from}, {systemName({ system: r.offer.system, system_name: r.offer.system }, true)}
                      </span>
                    </small>
                  </span>
                  <span className={`mk ${mark[r.state]}`} title={`${kinds[r.offer.kind]}, ${heads[r.state].toLowerCase()}`}>
                    <Sq k={mark[r.state]} kind={r.offer.kind} />
                    <span className="vh">{heads[r.state]}</span>
                  </span>
                  <span className="ach dn">
                    <b>{r.offer.achievements}</b> {look.brief ? "to earn" : "achievements"}
                    {r.offer.players !== undefined && <small>{count(r.offer.players, "player")}</small>}
                  </span>
                </>
              )
            }
          </List>
        ) : (
          <div className="mt">
            {!offers ? (
              <>
                <h1>No patches yet</h1>
                {state.has_key ? (
                  <p>{app.scanning ? "Looking for patches…" : "The list of patches isn't here yet. Tassei tries again when you're online."}</p>
                ) : (
                  <>
                    <p>Connect your account to load the list of patches.</p>
                    <Go look="lt" onClick={() => app.goSetting("account")}>
                      Connect RetroAchievements
                    </Go>
                  </>
                )}
              </>
            ) : text ? (
              <>
                <h1>Nothing matches “{text}”</h1>
                <p>Check the spelling, or look in all patches.</p>
                <Go look="lt" onClick={() => (clear(), setFilter("all"))}>
                  Show all patches
                </Go>
              </>
            ) : (
              <>
                <h1>No patches here</h1>
                <p>This system has none of this kind.</p>
                <Go look="lt" onClick={() => (clear(), setFilter("all"))}>
                  Show all patches
                </Go>
              </>
            )}
          </div>
        )}
        <ListHints of={[["A", ""], ["X", "Search"], ["Y", filter === "all" ? "Show" : filters.find(([k]) => k === filter)![1]]]} />
      </div>
      {flow.now?.shown ? (
        <FlowPage flow={flow.now} />
      ) : panel === "view" ? (
        <Page className="one slim" back onBack={closePanel} top={<h1 className="s">Show</h1>}>
          {filters.map(([k, name, n]) => (
            <Opt key={k} on={filter === k} title={name} side={n.toLocaleString()} onChoose={() => setFilter(k)} />
          ))}
          <h2>System</h2>
          <Opt on={!system} title="All systems" onChoose={() => setSystem("")} />
          {systems.map((s) => (
            <Opt key={s.id} on={system === s.id} title={s.name} onChoose={() => setSystem(s.id)} />
          ))}
        </Page>
      ) : panel === "emu" && at ? (
        <EmulatorsFor system={state.systems.find((s) => s.id === at.offer.system)!} onBack={closePanel} />
      ) : panel === "hand" ? (
        <ChooseHand onBack={closePanel} />
      ) : at ? (
        <HackPage key={at.offer.file} hack={at} onPanel={openPanel} />
      ) : (
        <Page top={<h1 className="s">What a patch is</h1>}>
          <p className="tip big">
            A patch changes a game. It can fix bugs, translate the text or turn it into a different game. Tassei applies it to a
            copy, not to your original file.
          </p>
        </Page>
      )}
    </>
  );
}

function HackPage({ hack: { offer: o, from, copy, state }, onPanel }: { hack: Hack; onPanel: (p: Panel) => void }) {
  const { hand, card, flow, showGame, goSetting, scan, scanning, setOpen } = useApp();
  const look = usePageLook();
  const all = useAchievements(o.game_id, 0);
  const rows = (
    <>
      {!device && (
        <Line className="" onClick={() => (hand ? onPanel("hand") : goSetting("add"))}>
          <span>Send to</span>
          <b>{hand?.name ?? "Add your handheld"}</b>
          {hand && <small>{card ? "SD card in" : "SD card not in"}</small>}
          {hand && <Held name={hand.name} />}
          <I n="next" />
        </Line>
      )}
      <PlayRow system={o.system} onOpen={() => onPanel("emu")} />
    </>
  );
  return (
    <Page
      label={o.title}
      onBack={() => setOpen(false)}
      hints={[["A", ""], ["B", "Back"], ["X", "Emulator"]]}
      top={
        <>
          <Head icon={o.icon} title={fullName(o)}>
            <p className="kw">
              <Sq k={state === "did" ? "did" : "can"} kind={o.kind} />
              <span>{kinds[o.kind]}</span>
            </p>
            {state === "rec" && <Recommended />}
          </Head>
          <div className="score">
            <b className="n">{o.achievements}</b>
            <span>
              {o.kind === "hack" ? "new achievements" : o.kind === "subset" ? "extra achievements" : "achievements"}
              <small>{count(o.points, "point")}</small>
            </span>
          </div>
          {look.wide && !look.name.includes("sm") && <Strip all={all} total={o.achievements} earned={0} n={device ? 10 : 24} />}
        </>
      }
      foot={
        state === "did" ? (
          <>
            {rows}
            <Go look="ink" onClick={() => showGame(copy!.id)}>
              Show the patched copy
            </Go>
          </>
        ) : state !== "no" ? (
          <>
            {rows}
            <Go onClick={() => flow.start({ offer: o, game: from, ids: [], title: fullName(o), icon: o.icon, system: o.system })}>
              {!device && hand ? "Patch a copy and send" : "Patch a copy"}
            </Go>
          </>
        ) : (
          <Line disabled={scanning} onClick={() => scan()}>
            Check my folders again
          </Line>
        )
      }
    >
      {o.players !== undefined && <Kv k="Players so far">{o.players.toLocaleString()}</Kv>}
      {from ? (
        <div className="made">
          <Icon path={from.icon} />
          <span>
            <small>Made from</small>
            <b>{from.title}</b>
            <small>In your folder</small>
          </span>
        </div>
      ) : (
        <div className="note mk3">
          <Sq k="no" />
          <span>
            <b>{o.from} isn't in your folder</b>This {kinds[o.kind].toLowerCase()} is made from it, so there is nothing to patch.
          </span>
        </div>
      )}
      <Next all={all} title="Some of what you can earn" n={look.wide && !device ? 9 : 5} />
    </Page>
  );
}
