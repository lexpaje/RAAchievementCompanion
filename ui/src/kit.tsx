import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { picture, type Achievement, type Kind } from "./api";
import { badges, covers, icons, star } from "./drawings";
import { gear } from "./gear";
import { device, Hints, plainButtons, swapped, useFocus, useLook, usePageLook, type Hint } from "./device";
import { kinds, kindSays, ownKinds, type Group, type Score } from "./model";
import { onSecond, second } from "./second";

/** What stands in columns inside a button. Old browser parts need a box around it, with the button's own columns. */
export const Cells = ({ children }: { children: ReactNode }) => (plainButtons ? <span className="cells">{children}</span> : <>{children}</>);

/* ---- drawings ---- */

export const I = ({ n }: { n: keyof typeof icons }) => (
  <svg className="i" viewBox="0 0 16 16" aria-hidden dangerouslySetInnerHTML={{ __html: icons[n] }} />
);
export const Drawn = ({ of, className = "art" }: { of: string; className?: string }) => (
  <svg className={className} viewBox="0 0 96 96" aria-hidden dangerouslySetInnerHTML={{ __html: of }} />
);
export const drawnBadges = badges;
export const drawnCovers = covers;
export const Gear = ({ n, c }: { n: string; c: string }) => {
  const [box, inside] = gear[n] ?? gear["handheld-wide"];
  return (
    <span className={`gr ${c}`}>
      <svg viewBox={box} fill="currentColor" fillRule="evenodd" aria-hidden dangerouslySetInnerHTML={{ __html: inside }} />
    </span>
  );
};
const consoles: Record<string, string> = { nds: "ds" };
/** The console a game is from, for the systems that have a drawing. */
export function Console({ of }: { of: string }) {
  const n = `${consoles[of] ?? of}-small`;
  return gear[n] ? <Gear n={n} c="con" /> : null;
}
/** The handheld's own drawing, where its name tells which one it is. */
export const Held = ({ name, big }: { name: string; big?: boolean }) => {
  const n = /pocket\s*duo|rp\s*duo/i.test(name) ? "pocket-duo" : /pocket\s*6|rp\s*6/i.test(name) ? "pocket-6" : "handheld-wide";
  return <Gear n={n + (big ? "" : "-small")} c={big ? "hbig" : "hsm"} />;
};

/** The game's RetroAchievements icon, or a blank cartridge when there is none. */
export function Icon({ path, children }: { path: string | null; children?: ReactNode }) {
  return (
    <span className="ic">
      <Cover path={path} />
      {children}
    </span>
  );
}
export function Cover({ path }: { path: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  return path && path !== failed ? (
    <img className="art" src={picture(path)} alt="" onError={() => setFailed(path)} />
  ) : (
    <Drawn of={blank} />
  );
}
const blank =
  '<rect width="96" height="96" fill="var(--blank)"/><path d="M26 20h38l8 8v48h-46zM36 32h22v18h-22z" fill="none" stroke="#8C8072" stroke-width="4"/>';

export const Badge = ({ of: a, on }: { of: Pick<Achievement, "badge"> | null; on: boolean }) => (
  <span className={on ? "bd" : "bd off"}>{a && <img src={picture(`/Badge/${a.badge}.png`)} alt="" loading="lazy" />}</span>
);

/** The window that something is drawn in, as the page can be on a second screen. */
const viewOf = (e: Element) => e.ownerDocument.defaultView as Window & typeof globalThis;

const LOOP = 1600;
/** The pixel star of a mastered game. It twinkles only while it can be seen. */
export function Star({ nth = 0 }: { nth?: number }) {
  const box = useRef<HTMLElement>(null);
  /** Where in its loop the star starts, or null while it stands still. */
  const [from, setFrom] = useState<number | null>(null);
  useEffect(() => {
    let inView = false;
    const look = () => setFrom((f) => (inView && !document.hidden ? (f ?? (performance.now() - nth * 350) % LOOP) : null));
    const watch = new (viewOf(box.current!).IntersectionObserver)((e) => ((inView = e[e.length - 1].isIntersecting), look()));
    watch.observe(box.current!);
    document.addEventListener("visibilitychange", look);
    return () => (watch.disconnect(), document.removeEventListener("visibilitychange", look));
  }, []);
  return (
    <i className={from === null ? "star8" : "star8 go8"} ref={box} aria-hidden>
      <svg
        viewBox="0 0 75 15"
        shapeRendering="crispEdges"
        style={from === null ? undefined : { animationDelay: `${Math.round(-from - LOOP)}ms` }}
        dangerouslySetInnerHTML={{ __html: star }}
      />
    </i>
  );
}

/* ---- marks ---- */

export type SqKind = "can" | "did" | "no" | "unk" | "fnd" | "bad" | "na";
const glyph = { can: "plus", did: "check", no: "dash", unk: "ask", fnd: "check", bad: "x", na: "dash" } as const;
const drawn = { improvement: "improve", hack: "hack", translation: "translate", subset: "subset", other: "plus" } as const;
export const KindIcon = ({ of }: { of: Kind }) => <I n={drawn[of]} />;
/** A mark in a box. With a kind it shows which kind of patch it is about. */
export const Sq = ({ k, kind }: { k: SqKind; kind?: Kind }) => (
  <i className={`sq ${k}`}>
    <I n={kind ? drawn[kind] : glyph[k]} />
  </i>
);
export const Recommended = () => <em className="rec">Recommended</em>;
export const groupMark: Record<Group, SqKind> = { can: "can", copy: "did", did: "did", no: "no", unk: "unk" };

export const Cup = ({ done, big }: { done: "hard" | "soft"; big?: boolean }) => (
  <i className={`cup ${done}${big ? " xl" : ""}`} title={done === "hard" ? "Mastered: every achievement in hardcore" : "Completed: every achievement"}>
    <I n="cup" />
    <span className="vh">{done === "hard" ? "Mastered" : "Completed"}</span>
  </i>
);
export const Bar = ({ part }: { part: number }) => (
  <span className="bar">
    <i style={{ width: `${Math.min(100, Math.max(0, part * 100))}%` }} />
  </span>
);
export const Points = ({ score: s }: { score: Score }) => (
  <b className="num">
    {s.done && <Cup done={s.done} />}
    <span>
      {s.earned}/{s.total}
    </span>
  </b>
);

/** The A button drawn on the thing that A does. Only handhelds show it. */
const A = () => (device ? <i className="fb">{swapped() ? "B" : "A"}</i> : null);

/** The sign of a button, beside what it does. */
export const Fb = ({ of }: { of: "B" | "X" }) => (device ? <i className="fb">{of === "B" && swapped() ? "A" : of}</i> : null);

/** The one big button of a page. */
export function Go(props: { children: string; look?: "ink" | "quiet" | "lt"; onClick?: () => void; disabled?: boolean }) {
  return (
    <button className={`go ${props.look ?? ""}`} data-says={props.children} disabled={props.disabled} onClick={props.onClick}>
      <A />
      <span>{props.children}</span>
    </button>
  );
}
export const Line = (props: { children: ReactNode; onClick: () => void; className?: string; disabled?: boolean }) => (
  <button type="button" className={`tr ${props.className ?? "lone"}`} disabled={props.disabled} onClick={props.onClick}>
    {props.children}
  </button>
);
export function Opt(props: {
  on: boolean;
  title: ReactNode;
  sub?: ReactNode;
  side?: ReactNode;
  onChoose: () => void;
  /** A goes straight to the page's big button. */
  go?: boolean;
}) {
  const box = useRef<HTMLButtonElement>(null);
  // The chosen one stays in sight when the foot of the page grows.
  useEffect(() => {
    if (props.on) setTimeout(() => box.current?.scrollIntoView({ block: "nearest" }), 60);
  }, [props.on]);
  return (
    <button
      ref={box}
      type="button"
      role="radio"
      aria-checked={props.on}
      className={props.on ? "opt on" : "opt"}
      data-go={props.go ? "" : undefined}
      onClick={props.onChoose}
      onFocus={() => props.go && document.documentElement.classList.contains("pad") && props.onChoose()}
    >
      <Cells>
        <u />
        <span>
          <b>{props.title}</b>
          {props.sub && <small>{props.sub}</small>}
        </span>
        {props.side && <small className="sd">{props.side}</small>}
      </Cells>
    </button>
  );
}
/** A heading that opens and closes what is under it. */
export function Fold(props: { open: boolean; onToggle: () => void; mark: ReactNode; title: string; tag?: ReactNode; sub?: ReactNode; side: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const toggle = () => {
    props.onToggle();
    if (props.open) return;
    // Show what just opened, but never push its heading out of sight.
    setTimeout(() => {
      const e = box.current;
      const room = e?.closest(".pb")?.clientHeight ?? 0;
      e?.scrollIntoView({ block: e.offsetHeight > room ? "start" : "nearest" });
    }, 60);
  };
  return (
    <div className="fold" ref={box}>
      <button type="button" className="fh" aria-expanded={props.open} onClick={toggle}>
        <Cells>
          <I n={props.open ? "down" : "next"} />
          <span>
            <b>
              {props.mark}
              {props.title}
              {props.tag}
            </b>
            {props.sub && <small>{props.sub}</small>}
          </span>
          <small className="sd">{props.side}</small>
        </Cells>
      </button>
      {props.open && props.children}
    </div>
  );
}
export const Kv = ({ k, children }: { k: ReactNode; children?: ReactNode }) => (
  <div className="kv">
    <span>{k}</span>
    <b>{children}</b>
  </div>
);
export const Head = (props: { icon: string | null; title: string; children: ReactNode; star?: boolean }) => (
  <div className="top">
    <span className="big">
      <Cover path={props.icon} />
      {props.star && <Star />}
    </span>
    <div>
      <h1 className={props.title.length > 34 ? "xs" : props.title.length > 20 ? "s" : ""}>{props.title}</h1>
      {props.children}
    </div>
  </div>
);

/* ---- the two halves ---- */

const Pages = createContext<{ hints: Hint[]; setHints: (h: Hint[]) => void; className: string }>({ hints: [], setHints() {}, className: "" });

/** The list on the left, the page on the right; small screens show one of them, and two screens one each. */
export function Halves(props: { open: boolean; children: ReactNode; className?: string }) {
  const look = useLook();
  const [hints, setHints] = useState<Hint[]>([]);
  return (
    <Pages.Provider value={{ hints, setHints, className: props.className ?? "" }}>
      <div className={`scr ${look.name}${look.solo ? " solo" : ""}${props.open ? " open" : ""} ${props.className ?? ""}`}>{props.children}</div>
    </Pages.Provider>
  );
}
/** The bar under the list. Next to a page it says what the buttons do there. */
export function ListHints({ of }: { of: Hint[] }) {
  const { zone } = useFocus();
  const { solo } = useLook();
  const { hints } = useContext(Pages);
  return <Hints of={zone === "page" && !solo ? hints : of} />;
}

export function Page(props: {
  top: ReactNode;
  children?: ReactNode;
  foot?: ReactNode;
  className?: string;
  hints?: Hint[];
  /** Goes back, where the page covers the list or another page. */
  onBack?: () => void;
  back?: boolean;
  label?: string;
  /** One column, also where there is room for two. */
  tall?: boolean;
}) {
  const look = usePageLook();
  const other = useSyncExternalStore(onSecond, second);
  // On a screen of its own the page covers nothing, and the buttons are explained under the list.
  const solo = look.solo && !other;
  const wide = look.wide && !props.tall;
  const { setHints, className } = useContext(Pages);
  const hints: Hint[] = props.hints ?? [["A", ""], ["B", "Back"]];
  const said = JSON.stringify(hints);
  useLayoutEffect(() => setHints(JSON.parse(said)), [said]);
  const body = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [past, setPast] = useState(false);
  /** Nothing here can be chosen, so the text itself takes the focus and the D-pad scrolls it. */
  const [bare, setBare] = useState(false);
  useEffect(() => {
    const e = body.current;
    if (!e) return;
    const look = () => {
      setMore(e.scrollHeight - e.scrollTop - e.clientHeight > 4);
      setPast(e.scrollTop > 4);
      setBare(![...e.parentElement!.querySelectorAll("button, input, select, summary")].some((b) => !b.matches(".hints *, .bk")));
    };
    look();
    e.addEventListener("scroll", look);
    // The foot can grow later. What was chosen stays in sight.
    const size = new (viewOf(e).ResizeObserver ?? ResizeObserver)(() => e.querySelector(".opt.on")?.scrollIntoView({ block: "nearest" }));
    size.observe(e);
    const timer = setInterval(look, 500);
    return () => (e.removeEventListener("scroll", look), size.disconnect(), clearInterval(timer));
  }, [other]);
  const page = (
    <aside className={`page ${wide ? "wide" : "tall"} ${props.className ?? ""}`} aria-label={props.label}>
      <div className="pa">
        {props.onBack && (props.back || solo) && (
          <button className="bk" onClick={props.onBack}>
            <I n="back" />
            <span>Back</span>
          </button>
        )}
        {props.top}
      </div>
      <div className={`pb${more ? " more" : ""}${past ? " past" : ""}`} ref={body} tabIndex={-1} data-reach={bare ? "" : undefined}>
        {props.children}
      </div>
      {props.foot && <div className="pc">{props.foot}</div>}
      {solo && <Hints of={hints} />}
    </aside>
  );
  return other ? createPortal(<div className={`scr and sm duo2 ${className}`}>{page}</div>, other.root) : page;
}

export const KindsPage = ({ onBack }: { onBack: () => void }) => (
  <Page
    className="one"
    back
    onBack={onBack}
    top={
      <>
        <h1 className="s">Kinds of patches</h1>
        <p>One game can have several.</p>
      </>
    }
  >
    {ownKinds.map((k) => (
      <div className="lg" key={k}>
        <Sq k="can" kind={k} />
        <span>
          <b>{kinds[k]}</b>
          {kindSays[k]}
        </span>
      </div>
    ))}
    <p className="tip">Gold means you can still make it. An outlined symbol means you already have that copy.</p>
  </Page>
);
