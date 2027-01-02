import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { count, type Game, type Kind, type Offer } from "./api";
import { Nav } from "./App";
import { useApp } from "./context";
import { device, enterPage, leavePage, useFocus, useKeys, useLook, usingButtons } from "./device";
import { Filling } from "./flow";
import { GamePage, PickPage } from "./GamePage";
import { Bar, Cells, Console, Gear, Go, I, Icon, KindIcon, KindsPage, ListHints, Opt, Page, Points, Sq, groupMark } from "./kit";
import { List } from "./List";
import {
  byTitle,
  cure,
  groups,
  kinds,
  kindSays,
  kindsIn,
  kindsMany,
  madeWith,
  ownKinds,
  plain,
  region,
  scoreOf,
  systemName,
  type Group,
  type Info,
} from "./model";

export type Panel = "ach" | "emu" | "hand" | "remove" | "view" | "kinds" | null;
type Filter = "all" | "can" | "did" | "no" | "unk";
type Sort = "patch" | "name" | "near";
const sorts: Record<Sort, string> = { patch: "Patches first", name: "By name", near: "Nearly finished" };

type Row = { head: string } | { ghost: Offer } | { game: Game; kid: 0 | 1 | 2 };
const isHead = (r: Row): r is { head: string } => "head" in r;
const GHOST = "being made";
const idOf = (r: Row) => ("head" in r ? r.head : "ghost" in r ? GHOST : r.game.id);

export function Games({ band }: { band: ReactNode }) {
  const app = useApp();
  const { state, info, scores, flow, selected, setOpen } = app;
  const { games } = state;
  const look = useLook();
  const { zone } = useFocus();
  const [text, setText] = useState("");
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  /** Only one kind of patch, among those that can be patched or are. */
  const [kind, setKind] = useState<Kind | null>(null);
  const [system, setSystem] = useState("");
  const [sort, setSort] = useState<Sort>("patch");
  const [panel, setPanel] = useState<Panel>(null);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [letter, setLetter] = useState<string | null>(null);
  const search = useDeferredValue(plain(text.trim()));
  const list = useRef<HTMLDivElement>(null);

  const kindOf = useMemo(() => new Map(app.offers?.map((o) => [o.file, o.kind])), [app.offers]);
  const show = (f: Filter) => (setFilter(f), setKind(null));
  const making = flow.now?.is === "busy" && flow.now.offer ? flow.now : null;
  const rows = useMemo(() => {
    const hit = (g: Game) => !search || plain(`${g.title} ${g.file}`).includes(search);
    const fits = (g: Game) => !system || g.system === system;
    const group = (g: Game) => info.get(g.id)!.group;
    const ofKind = (copy: Game) => !kind || filter !== "did" || kindOf.get(copy.offer!) === kind;
    const inFilter = (g: Game) => {
      const { group, copies, left } = info.get(g.id)!;
      if (filter === "did") return group === "copy" ? ofKind(g) : copies.some(ofKind);
      return filter === "all" || (group === filter && (!kind || left.some((o) => o.kind === kind)));
    };
    const byName = [...games].sort((a, b) => byTitle(a.title, b.title));
    if (sort === "near") {
      const part = (g: Game) => {
        const s = scoreOf(g, scores);
        return s && s.earned < s.total ? s.earned / s.total : -1;
      };
      return byName
        .filter((g) => part(g) >= 0 && fits(g) && hit(g) && (filter === "did" ? group(g) === "copy" && ofKind(g) : inFilter(g)))
        .sort((a, b) => part(b) - part(a))
        .map((game): Row => ({ game, kid: 0 }));
    }
    const out: Row[] = [];
    const add = (g: Game) => {
      const copies = info.get(g.id)!.copies.filter(ofKind);
      if (!hit(g)) return void copies.filter(hit).forEach((game) => out.push({ game, kid: 0 }));
      out.push({ game: g, kid: 0 });
      copies.forEach((game, i) => out.push({ game, kid: i ? 2 : 1 }));
      if (making?.game?.id === g.id && !copies.some((c) => c.offer === making.offer!.file)) out.push({ ghost: making.offer! });
    };
    const tops = byName.filter((g) => !g.original && fits(g) && inFilter(g));
    if (sort === "patch" && !search && filter === "all")
      for (const k of ["can", "did", "no", "unk"] as const) {
        const some = tops.filter((g) => group(g) === k || (k === "did" && group(g) === "copy"));
        if (some.length) out.push({ head: groups[k] });
        some.forEach(add);
      }
    else tops.forEach(add);
    return out;
  }, [games, info, scores, search, system, sort, filter, kind, kindOf, making?.game?.id, making?.offer?.file]);

  const totals = useMemo(() => {
    const n: Record<Group, number> = { can: 0, did: 0, copy: 0, no: 0, unk: 0 };
    for (const i of info.values()) n[i.group]++;
    return n;
  }, [info]);
  const filters: [Filter, string, number][] = [
    ["all", "All", games.length],
    ["can", groups.can, totals.can],
    ["did", groups.did, totals.copy],
    ["no", groups.no, totals.no],
    ...(totals.unk ? [["unk", groups.unk, totals.unk] as [Filter, string, number]] : []),
  ];

  const ofKinds = useMemo(() => {
    const n = new Map<Kind, number>();
    const add = (k: Kind | undefined) => k && n.set(k, (n.get(k) ?? 0) + 1);
    for (const g of games)
      if (filter === "did") g.made_from && add(kindOf.get(g.offer!));
      else if (info.get(g.id)!.group === "can") kindsIn(info.get(g.id)!.left).forEach(add);
    return n;
  }, [games, info, filter, kindOf]);
  const chooseKind = (k: Kind | null) => {
    setKind(k === kind ? null : k);
    if (k && filter !== "did") setFilter("can");
  };

  const shown = rows.filter((r) => !isHead(r));
  const ghost = making && flow.now?.shown && rows.some((r) => "ghost" in r);
  const at = (ghost && rows.find((r) => "ghost" in r)) || shown.find((r) => idOf(r) === selected) || shown[0];
  const chosen = at && "game" in at ? at.game : null;

  // Another game means its own page again.
  useEffect(() => setPanel((p) => (p === "view" || p === "kinds" ? p : null)), [selected]);

  const select = (r: Row) => {
    if (isHead(r) || idOf(r) === (at && idOf(at))) return;
    if ("ghost" in r) return flow.show(true);
    flow.show(false);
    app.select(r.game.id);
  };
  const openPanel = (p: Panel) => {
    setLetter(null);
    setPanel(p);
    setOpen(true);
    enterPage();
  };
  const closePanel = () => {
    const back = panel;
    setPanel(null);
    if (back === "view" || back === "kinds") return (setOpen(false), leavePage());
    enterPage();
  };
  const clear = () => (setText(""), setSystem(""), show("all"), setSearching(false));
  // A filter or a search can hide the game that is asked for, such as a copy that was just made.
  useEffect(() => {
    if (!app.sought || shown.some((r) => idOf(r) === app.sought!.id)) return;
    clear();
    if (sort === "near") setSort("patch");
  }, [app.sought]);
  const jump = (by: 1 | -1) => {
    const all = shown.filter((r) => "game" in r) as { game: Game }[];
    let i = all.findIndex((r) => r.game.id === chosen?.id);
    const first = (n: number) => all[n]?.game.title[0]?.toUpperCase();
    const from = first(i);
    while (all[i] && first(i) === from) i += by;
    if (!all[i]) return;
    app.select(all[i].game.id);
    setLetter(first(i)!);
    // The row is drawn once the list has moved there.
    setTimeout(leavePage, 60);
  };
  useEffect(() => {
    if (!letter) return;
    const timer = setTimeout(() => setLetter(null), 700);
    return () => clearTimeout(timer);
  }, [letter, selected]);

  const inPage = zone === "page" || (look.solo && app.open);
  const plainPage = !panel && !flow.now?.shown;
  useKeys({
    x: () => {
      if (inPage) return chosen && plainPage && openPanel("emu");
      setSearching(true);
      setLetter(null);
      setTimeout(() => list.current?.querySelector<HTMLInputElement>(".seek input")?.focus(), 50);
    },
    y: () => (inPage ? chosen?.game_id && plainPage && openPanel("ach") : openPanel("view")),
    l2: () => !inPage && jump(-1),
    r2: () => !inPage && jump(1),
  });
  useKeys({ b: clear }, (searching || !!text) && !inPage);
  useKeys({ b: closePanel }, !!panel && !flow.now?.shown);
  useKeys({ b: () => setPicked(null) }, !!picked);

  if (!games.length)
    return (
      <>
        <div className="left">
          <Nav />
          {band}
          <div className="mt">
            {app.scanning ? (
              <>
                <h1>Reading your games</h1>
                <p>The first time can take a few minutes.</p>
              </>
            ) : (
              <>
                <h1>No games yet</h1>
                <p>Choose the folder where you keep your own games.</p>
                <Go look="lt" onClick={app.chooseFolder}>
                  Choose folder
                </Go>
              </>
            )}
          </div>
          <ListHints of={[["A", app.scanning ? "" : "Choose folder"]]} />
        </div>
        <Legend />
      </>
    );

  const sy = system && app.owned.find((s) => s.id === system);
  const showing = [
    kind ? kindsMany[kind] : filter !== "all" && groups[filter],
    sy && systemName({ system: sy.id, system_name: sy.name }, true),
  ]
    .filter(Boolean)
    .join(", ");
  const seek = (
    <label className="seek">
      <I n="search" />
      <input
        placeholder={device ? "Search your games" : "Search"}
        aria-label="Search your games"
        value={text}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => !text && setSearching(false)}
        onKeyDown={(e) =>
          (e.key === "Enter" || e.key === "ArrowDown") &&
          (e.preventDefault(), e.currentTarget.blur(), document.documentElement.classList.add("pad"), leavePage())
        }
      />
    </label>
  );
  const narrow = look.name.includes("nar");
  const order = (
    <>
      <Pop
        label={sorts[sort]}
        options={Object.entries(sorts) as [string, string][]}
        value={sort}
        onChoose={(v) => setSort(v as Sort)}
      />
      <button onClick={() => (setPicked(picked ? null : new Set()), setOpen(false))}>
        {picked ? "Cancel" : "Select"}
      </button>
    </>
  );
  return (
    <>
      <div className="left" ref={list}>
        <Nav>
          {seek}
          <Pop
            className="sys"
            label={sy ? sy.name : "All systems"}
            options={[["", "All systems"], ...app.owned.map((s): [string, string] => [s.id, s.name])]}
            value={system}
            onChoose={setSystem}
            picture={(id) => id && <Console of={id} />}
          />
          {narrow && order}
        </Nav>
        {searching && device ? (
          <div className="chips find">
            {seek}
            <span>{count(shown.length, "game")}</span>
          </div>
        ) : (
          <div className="chips">
            {filters.map(([k, name, n]) => (
              <button
                key={k}
                className={filter === k ? "on" : ""}
                aria-pressed={filter === k}
                aria-label={`${name} ${n}`}
                title={name}
                onClick={() => show(k)}
              >
                {k !== "all" && <Sq k={groupMark[k]} />}
                <span className={k === "unk" ? "word rare" : "word"}>{name}</span> <b>{n.toLocaleString()}</b>
              </button>
            ))}
            {!device && !narrow && <span className="tools">{order}</span>}
          </div>
        )}
        {(filter === "can" || filter === "did") && !searching && (
          <div className="chips kinds">
            {ownKinds.map((k) => (
              <button key={k} className={kind === k ? "on" : ""} aria-pressed={kind === k} onClick={() => chooseKind(k)}>
                <Sq k={filter} kind={k} />
                <span>{kinds[k]}</span> <b>{(ofKinds.get(k) ?? 0).toLocaleString()}</b>
              </button>
            ))}
          </div>
        )}
        {kind && !searching && <p className="say">{kindSays[kind]}</p>}
        {band}
        {at ? (
          <List
            items={rows}
            label="Games"
            className={picked ? "pick" : ""}
            id={idOf}
            isHeading={isHead}
            selected={picked ? null : idOf(at)}
            onSelect={(r) => !picked && usingButtons() && select(r)}
            onOpen={(r) => {
              if (isHead(r)) return;
              if (picked && "game" in r) {
                const next = new Set(picked);
                if (!next.delete(r.game.id)) next.add(r.game.id);
                return setPicked(next);
              }
              select(r);
              setOpen(true);
              if (usingButtons()) enterPage();
            }}
            rowClass={(r) => ("ghost" in r ? "kid" : "game" in r && r.kid ? (r.kid === 2 ? "kid next" : "kid") : "")}
            heading={(r) =>
              isHead(r) && (
                <>
                  <b>{r.head}</b>
                  {r.head === groups.can && (
                    <button className="kl" tabIndex={-1} title="What these mean" onClick={() => openPanel("kinds")}>
                      {ownKinds.map((k) => (
                        <span key={k}>
                          <KindIcon of={k} />
                          <span>{kinds[k]}</span>
                        </span>
                      ))}
                    </button>
                  )}
                </>
              )
            }
          >
            {(r) =>
              isHead(r) ? null : "ghost" in r ? (
                <Ghost offer={r.ghost} part={making?.part ?? 0} />
              ) : (
                <GameRow game={r.game} info={info.get(r.game.id)!} kid={!!r.kid} tick={picked && picked.has(r.game.id)} />
              )
            }
          </List>
        ) : (
          <div className="mt">
            <h1>{text ? `Nothing matches “${text}”` : "Nothing to show"}</h1>
            <p>{text ? "Check the spelling, or look in all systems." : "None of your games fit this choice."}</p>
            <Go look="lt" onClick={clear}>
              Show all games
            </Go>
          </div>
        )}
        {picked && look.solo && (
          <div className="picked">
            <Go look="lt" disabled={!picked.size} onClick={() => setOpen(true)}>
              {picked.size ? `${count(picked.size, "game")} selected, continue` : "Select games"}
            </Go>
          </div>
        )}
        {letter && <b className="letter">{letter}</b>}
        <ListHints
          of={[
            ["A", ""],
            ["X", "Search"],
            ["Y", showing || "Show and order"],
            ["L2 R2", "Next letter"],
          ]}
        />
      </div>
      {picked ? (
        <PickPage
          picked={picked}
          onBack={() => (look.solo ? setOpen(false) : setPicked(null))}
          onDone={() => setPicked(null)}
          onAll={() => setPicked(new Set(shown.flatMap((r) => ("game" in r ? [r.game.id] : []))))}
        />
      ) : panel === "kinds" ? (
        <KindsPage onBack={closePanel} />
      ) : panel === "view" ? (
        <Page
          className="one slim"
          back
          onBack={closePanel}
          top={<h1 className="s">Show</h1>}
          hints={[
            ["A", ""],
            ["B", "Back"],
          ]}
        >
          {filters.map(([k, name, n]) => (
            <Opt key={k} on={filter === k} title={name} side={n.toLocaleString()} onChoose={() => show(k)} />
          ))}
          <h2>Kind of patch</h2>
          <Opt on={!kind} title="Every kind" onChoose={() => setKind(null)} />
          {ownKinds.map((k) => (
            <Opt
              key={k}
              on={kind === k}
              title={kindsMany[k]}
              side={(ofKinds.get(k) ?? 0).toLocaleString()}
              onChoose={() => kind !== k && chooseKind(k)}
            />
          ))}
          <h2>Order</h2>
          {(Object.keys(sorts) as Sort[]).map((k) => (
            <Opt key={k} on={sort === k} title={sorts[k]} onChoose={() => setSort(k)} />
          ))}
          <h2>System</h2>
          <Opt on={!system} title="All systems" onChoose={() => setSystem("")} />
          {app.owned.map((s) => (
            <Opt key={s.id} on={system === s.id} title={s.name} onChoose={() => setSystem(s.id)} />
          ))}
        </Page>
      ) : (
        <GamePage key={chosen?.id ?? "none"} game={chosen} panel={panel} onPanel={openPanel} onBack={closePanel} />
      )}
    </>
  );
}

/** A small menu under a word. */
export function Pop(props: {
  label: string;
  options: [id: string, name: string][];
  value: string;
  onChoose: (id: string) => void;
  className?: string;
  picture?: (id: string) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useKeys({ b: () => setOpen(false) }, open);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("pointerdown", away);
    addEventListener("focusin", away);
    return () => (removeEventListener("pointerdown", away), removeEventListener("focusin", away));
  }, [open]);
  return (
    <span className="popper" ref={box}>
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="word">{props.label}</span>
        <I n="down" />
      </button>
      {open && (
        <div className={`pop ${props.className ?? ""}`} role="menu">
          {props.options.map(([id, name]) => (
            <button
              key={id}
              role="menuitemradio"
              aria-checked={id === props.value}
              onClick={() => (props.onChoose(id), setOpen(false))}
            >
              <Cells>
                <i>{id === props.value && <I n="check" />}</i>
                {props.picture && <i className="cc">{props.picture(id)}</i>}
                {name}
              </Cells>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

function Ghost({ offer, part }: { offer: Offer; part: number }) {
  return (
    <>
      <Filling path={offer.icon} part={part} />
      <span className="nm">
        <b>{offer.title}</b>
        <small>New copy, being made</small>
      </span>
      <span className="mk can">
        <Sq k="can" />
        <span>{Math.round(part * 100)}%</span>
      </span>
      <span className="ach">
        <Bar part={part} />
      </span>
    </>
  );
}

function GameRow({ game: g, info, kid, tick }: { game: Game; info: Info; kid: boolean; tick: boolean | null }) {
  const { offers, state, scores, isOn, hand, info: all } = useApp();
  const { brief, bars } = useLook();
  const score = scoreOf(g, scores);
  const from = g.offer ? offers?.find((o) => o.file === g.offer) : undefined;
  const kind = from?.kind;
  const left = kindsIn(info.left);
  const one = info.left.length === 1 ? kinds[left[0]] : `${info.left.length} ${kindsMany[left[0]]?.toLowerCase()}`;
  const heals = cure(g, info);
  return (
    <>
      {tick !== null && <i className={tick ? "ck on" : "ck"}>{tick && <I n="check" />}</i>}
      <Icon path={g.icon} />
      <span className="nm">
        <b>{g.title}</b>
        <small>
          {kid && kind && (
            <i className="kg">
              <KindIcon of={kind} />
            </i>
          )}
          <span>
            {g.made_from
              ? kid
                ? from
                  ? madeWith(from)
                  : "Patched copy"
                : `Copy of ${g.original ? (state.games.find((o) => o.id === g.original)?.title ?? g.made_from) : g.made_from}`
              : [systemName(g, brief), region(g.tags)].filter(Boolean).join(", ")}
          </span>
          {!brief && isOn(g) && (
            <i className="hmk" title={`On ${hand?.name}`}>
              <Gear n={/duo/i.test(hand?.name ?? "") ? "mark-duo" : "mark-wide"} c="" />
            </i>
          )}
        </small>
      </span>
      {info.group === "copy" ? (
        <span className="mk did">
          <Sq k="did" />
          <span>Patched</span>
        </span>
      ) : info.group === "can" ? (
        <span className={left.length > 1 ? "mk can ks" : "mk can"} title={left.map((k) => kinds[k]).join(", ")}>
          {left.map((k) => (
            <Sq key={k} k="can" kind={k} />
          ))}
          {left.length > 1 ? <span className="vh">{left.map((k) => kinds[k]).join(", ")}</span> : <span>{one}</span>}
        </span>
      ) : info.group === "did" ? (
        <span className="mk was">Original</span>
      ) : (
        <span className={`mk ${info.group}`} title={groups[info.group]}>
          <Sq k={groupMark[info.group]} />
          {info.group === "unk" && g.status !== "not_recognised" && !brief ? (
            "Not checked"
          ) : (
            <span className="vh">{groups[info.group]}</span>
          )}
        </span>
      )}
      {score ? (
        <span className="ach" title={g.by_name ? "Identified by file name only" : undefined}>
          {bars && <Bar part={score.earned / score.total} />}
          <Points score={score} />
        </span>
      ) : heals ? (
        <span className="ach pe">Patch to earn {heals.achievements}</span>
      ) : (
        <span className="ach q">
          {g.status === "not_checked"
            ? ""
            : g.status === "not_recognised"
              ? brief
                ? "Unknown"
                : "Not recognised"
              : g.status === "other_version"
                ? info.copies.some((c) => all.get(c.id) && c.game_id === g.game_id)
                  ? "Earn in the copy"
                  : "Other version"
                : brief
                  ? "None"
                  : "No achievements"}
        </span>
      )}
    </>
  );
}

/** What the marks mean, while there is no game to show. */
function Legend() {
  const says: [Exclude<Filter, "all">, string][] = [
    ["can", "The symbol shows the kind: hack, improvement, translation or subset."],
    ["did", "A copy Tassei made. It is listed under the original."],
    ["no", "There is no patch for this game."],
    ["unk", "Tassei couldn't look yet, or doesn't recognise the file."],
  ];
  return (
    <Page
      top={<h1 className="s">What the marks mean</h1>}
      foot={<p className="tip">Tassei looks for patches in RetroAchievements' own collection.</p>}
    >
      {says.map(([k, text]) => (
        <div className="lg" key={k}>
          <Sq k={groupMark[k]} />
          <span>
            <b>{groups[k]}</b>
            {text}
          </span>
        </div>
      ))}
    </Page>
  );
}
