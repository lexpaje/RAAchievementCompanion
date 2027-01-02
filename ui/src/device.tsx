import { useEffect, useRef, useSyncExternalStore } from "react";
import { isScribe, onSecond, second, typing } from "./second";

/** The Android half of the app, in src-tauri/android/Device.kt. Missing on a computer. */
interface Device {
  canReadFiles(): boolean;
  askForFiles(): void;
  drives(): string;
  installed(packages: string): string;
  askForCores(app: string): void;
  cores(app: string): string;
  /** Has Android install a new version. Says why when that can't work. */
  install(path: string): "" | "damaged" | "signature";
  /** Whether there is another screen to use, now. */
  hasSecond?(): boolean;
  /** Asks for the other screen. The answer is window.__second.open, once it is there. */
  second?(on: boolean): void;
  /** A text field on the second screen needs the keyboard. */
  typing?(on: boolean): void;
}
declare global {
  interface Window {
    AndroidDevice?: Device;
    /** Called for each button; says whether it did something. */
    __pad?: (button: Button) => boolean;
  }
}
type Direction = "up" | "down" | "left" | "right";
type Key = "b" | "x" | "y" | "l2" | "r2";
type Button = Direction | Key | "a" | "l1" | "r1" | "back";
export type Hint = [button: string, does: string];

export const device = window.AndroidDevice;
const { classList } = document.documentElement;
/** Every page there is: this one, and the one on a second screen. */
const docs = () => (second() ? [document, second()!.doc] : [document]);
const usesButtons = (yes: boolean) => docs().forEach((d) => d.documentElement.classList.toggle("pad", yes));
export const usingButtons = () => classList.contains("pad");

const SWAP = "swap-a-b";
/** Some handhelds have A and B the other way round. */
export const swapped = () => localStorage.getItem(SWAP) !== null;
export const swapButtons = (yes: boolean) => (yes ? localStorage.setItem(SWAP, "yes") : localStorage.removeItem(SWAP));

/* ---- how the screen is divided ---- */

export interface Look {
  /** One half at a time: the list, or the page. */
  solo: boolean;
  /** The page has its picture beside its text. */
  wide: boolean;
  /** Shorter words, for handhelds. */
  brief: boolean;
  name: string;
  /** Room for the bars in the list. */
  bars: boolean;
}
const measure = (): Look => {
  const [w, h] = [innerWidth, innerHeight];
  if (device) {
    // The whole screen is for the list; the page is on the other one.
    if (second()) return { solo: false, wide: false, brief: true, name: w < 800 ? "and sm duo1" : "and duo1", bars: w >= 800 };
    // Side by side, the menu and the filters need this much.
    const solo = w < 940;
    return { solo, wide: solo && w > h * 1.2, brief: true, name: solo ? "and sm" : "and p6", bars: false };
  }
  const solo = w < 940;
  const size = w >= 1500 ? " fhd" : w < 1200 ? " nar" : "";
  return { solo, wide: solo ? w > h * 1.2 : w >= 1500, brief: false, name: `win${size}`, bars: true };
};
let now = measure();
const remeasure = () => {
  const next = measure();
  if (next.name !== now.name || next.solo !== now.solo || next.wide !== now.wide) now = next;
};
const onResize = (f: () => void) => {
  // Android gives the page its real width a moment after the start.
  remeasure();
  const look = () => {
    remeasure();
    f();
  };
  addEventListener("resize", look);
  const off = onSecond(look);
  return () => (removeEventListener("resize", look), off());
};
export const useLook = () => useSyncExternalStore(onResize, () => now);
/** The same for the page, which can have a screen of its own. */
export function usePageLook(): Look {
  const look = useLook();
  const other = useSyncExternalStore(onSecond, second);
  return other ? { solo: true, wide: other.wide, brief: true, name: "and sm", bars: false } : look;
}

/* ---- where the focus is ---- */

export interface Focus {
  zone: "list" | "page";
  /** What A does here. */
  a: string;
}
let focus: Focus = { zone: "list", a: "Open" };
const watchers = new Set<() => void>();
const setFocus = (next: Focus) => {
  if (next.zone === focus.zone && next.a === focus.a) return;
  focus = next;
  watchers.forEach((f) => f());
};
export const useFocus = () =>
  useSyncExternalStore(
    (f) => (watchers.add(f), () => void watchers.delete(f)),
    () => focus,
  );

/** With two screens each has a focus of its own, and Android gives only one of them the real one. So mark ours. */
function mark(e: HTMLElement | null) {
  for (const d of docs()) {
    d.querySelectorAll("[data-at]").forEach((x) => x !== e && x.removeAttribute("data-at"));
    if (second() && e && d !== e.ownerDocument && d.activeElement && !isScribe(d.activeElement)) (d.activeElement as HTMLElement).blur();
  }
  if (second()) e?.setAttribute("data-at", "");
}
/** Gives a control the focus, also on a screen that Android isn't looking at. */
export function put(e: HTMLElement | null | undefined, options?: FocusOptions) {
  if (!e) return;
  e.focus(options);
  if (second() && !e.ownerDocument.hasFocus()) e.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
}
/** What the buttons act on. */
const active = () => (second() && !dialog() && focus.zone === "page" ? second()!.doc : document).activeElement as HTMLElement | null;

const setGo = (yes: boolean) =>
  docs().forEach(({ documentElement: { dataset } }) => {
    if (yes) dataset.go = "";
    else delete dataset.go;
  });
function noticeFocus(event: Event) {
  const e = event.target as HTMLElement | null;
  if (!e || !e.closest || e === e.ownerDocument.body || isScribe(e)) return;
  mark(e);
  if (!e.matches("input")) typing(null);
  const page = e.closest(".page");
  if (!page) {
    setGo(false);
    return setFocus({ zone: "list", a: e.dataset.says ?? "Open" });
  }
  // On a version, A already does what the big button does.
  const go = e.matches(".go, .opt[data-go]") && page.querySelector<HTMLElement>(".go");
  setGo(!!go);
  setFocus({
    zone: "page",
    a: go ? (go.dataset.says ?? "Choose") : e.matches(".opt") ? "Choose" : e.matches(".strip") ? "See all" : e.matches("[aria-expanded]") ? "Show or hide" : e.matches("[data-reach]") ? "" : "Open",
  });
}

/* ---- starting ---- */

export function startDevice() {
  // The focus shows only to people who use keys or buttons.
  listen(window);
  onSecond(() => {
    const other = second();
    if (!other) return refocus();
    // What was in the page is on the other screen now, so the focus has to follow it.
    listen(other.win);
    usesButtons(usingButtons());
    refocus();
  });
  if (!device) return;
  if (!hasGap()) classList.add("nogap");
  fit();
  addEventListener("orientationchange", fit);
  window.__pad = (button) => {
    usesButtons(true);
    const used = press(button);
    // Something always has the focus, so the next button does something.
    setTimeout(settle, 80);
    return used;
  };
  // Handhelds are held by their buttons, so show where they are from the start and after every change.
  usesButtons(true);
  if (usesSecond()) device.second?.(true);
  setInterval(() => usingButtons() && settle(), 400);
}

const ONE = "one-screen";
/** Some people keep the other screen for something else. */
export const usesSecond = () => localStorage.getItem(ONE) === null;
export function chooseSecond(yes: boolean) {
  if (yes) localStorage.removeItem(ONE);
  else localStorage.setItem(ONE, "yes");
  device?.second?.(yes);
}

function listen(win: Window) {
  win.addEventListener("keydown", (e) => (e.key === "Tab" || e.key.startsWith("Arrow")) && usesButtons(true), true);
  win.addEventListener(
    "pointerdown",
    (e) => {
      usesButtons(false);
      if (win === window) return;
      // A touch there means the buttons go on from there.
      const on = e.target as HTMLElement;
      const at = on.closest<HTMLElement>("button, input, select, summary") ?? on.closest("label")?.querySelector("input");
      if (at) put(at);
      typing(at?.matches("input") ? (at as HTMLInputElement) : null);
    },
    true,
  );
  win.addEventListener("focusin", noticeFocus);
  win.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector("dialog[open]") && run("b")) e.preventDefault();
  });
}

/** Handhelds with an old Android have a browser part that ignores gaps between boxes in a line. */
function hasGap(): boolean {
  const line = document.createElement("div");
  line.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute";
  line.append(document.createElement("i"), document.createElement("i"));
  document.body.append(line);
  const works = line.scrollHeight === 1;
  line.remove();
  return works;
}

/** Browser parts before 2020 don't lay out a button's own content in columns (see Cells in kit.tsx). */
export const plainButtons = (() => {
  const b = document.createElement("button");
  b.className = "probe";
  b.style.cssText = "display:grid;grid-template-columns:9px 9px";
  b.append(document.createElement("i"), document.createElement("i"));
  document.documentElement.append(b);
  const [one, two] = [...b.children].map((e) => e.getBoundingClientRect().left);
  b.remove();
  return one === two;
})();

/** Handhelds report very different densities. Lay out for about 480 to 720 rows, so text stays readable. */
function fit() {
  const w = screen.width * devicePixelRatio;
  const h = screen.height * devicePixelRatio;
  const zoom = Math.max(1, Math.floor(2 * Math.min(h / 480, w / 640)) / 2);
  document.querySelector<HTMLMetaElement>("meta[name=viewport]")!.content =
    `width=${Math.round(w / zoom)}, user-scalable=no, viewport-fit=cover`;
}

/* ---- what buttons do ---- */

type Keys = Partial<Record<Key, () => void>>;
const layers: { current: Keys }[] = [];

/** Says what buttons do while a part of the screen is there. The newest part goes first, a `last` one after all others. */
export function useKeys(keys: Keys, on = true, last = false) {
  const mine = useRef(keys);
  mine.current = keys;
  useEffect(() => {
    if (!on) return;
    if (last) layers.unshift(mine);
    else layers.push(mine);
    return () => void layers.splice(layers.indexOf(mine), 1);
  }, [on]);
}
function run(key: Key): boolean {
  for (let i = layers.length - 1; i >= 0; i--) {
    const does = layers[i].current[key];
    if (does) return does(), true;
  }
  return false;
}

/** The part of the page that buttons can reach: the newest open dialog, or everything. */
const dialog = () => [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].pop();
const reachable = (inside?: string) =>
  (dialog() ? [dialog()!] : docs()).flatMap((d) => [...d.querySelectorAll<HTMLElement>("button, input, select, summary, [data-reach]")]).filter(
    (e) => e.offsetParent && !e.matches(":disabled, .hints *, .bk, nav *") && (!inside || dialog() || e.closest(inside)),
  );

export function press(button: Button): boolean {
  if (swapped()) button = button === "a" ? "b" : button === "b" ? "a" : button;
  const at = active();
  switch (button) {
    case "a": {
      if (!at || at.tagName === "BODY") return start();
      const go = at.matches(".opt[data-go]") && at.closest(".page")?.querySelector<HTMLButtonElement>(".go:not(:disabled)");
      if (go) go.click();
      else if (at.tagName === "SELECT") {
        const list = at as HTMLSelectElement;
        "showPicker" in list && !second() ? list.showPicker() : next(list);
      } else {
        at.click();
        if (at.matches("input") && at.ownerDocument !== document) typing(at as HTMLInputElement);
      }
      return true;
    }
    case "b":
    case "back": {
      const open = dialog();
      if (open) return open.dispatchEvent(new Event("cancel", { cancelable: true })) && open.close(), true;
      if (run("b")) return setTimeout(settle), true;
      return focus.zone === "page" && focusList();
    }
    case "l1":
    case "r1":
      return !dialog() && turn(button === "l1" ? -1 : 1);
    case "x":
    case "y":
    case "l2":
    case "r2":
      return !dialog() && run(button);
    default:
      return move(button);
  }
}

/** Picks the next option in a list. React listens for the browser's own setter. */
function next(select: HTMLSelectElement) {
  const { value } = select.options[(select.selectedIndex + 1) % select.options.length];
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

const settle = () => void (reachable().includes(active()!) || start());

export function focusPage(): boolean {
  const items = reachable(".page");
  const first =
    items.find((e) => e.matches(".opt.on")) ??
    items.find((e) => e.matches("form input") && !device) ??
    items.find((e) => e.matches(".go")) ??
    // A text field would bring up the keyboard.
    items.find((e) => !e.matches("input")) ??
    items[0];
  put(first);
  return !!first;
}
export function focusList(): boolean {
  const items = reachable(".left");
  const first = items.find((e) => e.matches(".row.on, .pg.on, .bds .on, .shelf .on")) ?? items.find((e) => e.matches(".go, .row")) ?? items[0];
  put(first);
  return !!first;
}
function start(): boolean {
  if (dialog()) return focusPage();
  return focus.zone === "page" ? focusPage() || focusList() : focusList() || focusPage();
}

/** L1 and R1 go through the menu. */
function turn(by: number): boolean {
  const menu = [...document.querySelectorAll<HTMLElement>("nav button[data-view]")];
  const at = menu.findIndex((b) => b.hasAttribute("aria-current"));
  if (at < 0) return false;
  active()?.blur();
  setFocus({ zone: "list", a: "Open" });
  menu[(at + by + menu.length) % menu.length].click();
  return true;
}

/** Moves to the nearest control in a direction, as a D-pad user expects. */
function move(to: Direction): boolean {
  const at = active();
  if (!at || !reachable().includes(at)) return start();
  // The game list draws only the rows in view, so it moves by itself.
  const key = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" }[to];
  const row = at.closest(".row");
  if (row && !at.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))) return true;
  const upright = to === "up" || to === "down";
  const inPage = !!at.closest(".page");
  const a = at.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const item of reachable(inPage ? ".page" : ".left")) {
    if (item === at || (row && item.closest(".row"))) continue;
    const b = item.getBoundingClientRect();
    const gap = { up: a.top - b.bottom, down: b.top - a.bottom, left: a.left - b.right, right: b.left - a.right }[to];
    if (gap < -4) continue;
    const aside = upright ? Math.max(0, b.left - a.right, a.left - b.right) : Math.max(0, b.top - a.bottom, a.top - b.bottom);
    // Sideways stays on the line.
    if (!upright && aside > 0) continue;
    if (gap + aside * 3 < least) [least, best] = [gap + aside * 3, item];
  }
  // Text that doesn't fit is read by moving on, also where nothing can be chosen.
  const body = at.closest("dialog, .page")?.querySelector(".pb");
  if (upright && body && !(best && body.contains(best))) {
    const before = body.scrollTop;
    const more = to === "down" ? body.scrollHeight - body.clientHeight - before > 4 : before > 4;
    if (more && (to === "down" || body.contains(at))) {
      body.scrollTop += (to === "down" ? 0.6 : -0.6) * body.clientHeight;
      return true;
    }
  }
  if (!best) {
    if (second() && to === "down" && !inPage) return focusPage();
    if (second() && to === "up" && inPage) return focusList();
    if (to === "right" && !inPage) return focusPage();
    if (to === "left" && inPage) return !now.solo && focusList();
    return false;
  }
  // Coming back to the list lands on the chosen game.
  const chosen = best.closest(".rows")?.querySelector<HTMLElement>(".row.on");
  if (chosen) best = chosen;
  put(best);
  best.scrollIntoView({ block: "nearest" });
  return true;
}

/** Puts the focus where it belongs again after the page changes what it shows. */
export const refocus = () => void (usingButtons() && setTimeout(() => (focus.zone === "page" ? focusPage() : settle()), 30));

/** Goes from the list to the page, for people who use buttons. */
export function enterPage() {
  if (!usingButtons()) return;
  setFocus({ zone: "page", a: "Open" });
  setTimeout(focusPage, 30);
}
/** And back. */
export function leavePage() {
  setFocus({ zone: "list", a: "Open" });
  if (usingButtons()) setTimeout(focusList, 30);
}

export const Cap = ({ name }: { name: "L1" | "R1" }) => (
  <button className="k" tabIndex={-1} aria-label={name === "L1" ? "Previous screen" : "Next screen"} onClick={() => turn(name === "L1" ? -1 : 1)}>
    {name}
  </button>
);

/** What the buttons do here. They can be touched too. Only on handhelds. */
export function Hints({ of }: { of: Hint[] }) {
  const { a } = useFocus();
  if (!device) return null;
  const swap: Record<string, string> = swapped() ? { A: "B", B: "A" } : {};
  return (
    <div className="hints">
      {of.filter(([, does]) => does || a).map(([key, does]) => (
        <button key={key} tabIndex={-1} onClick={() => press((swap[key] ?? key).toLowerCase().slice(-2) as Button)}>
          {key.length > 1 ? <span className="k">{key}</span> : <i className="fb">{swap[key] ?? key}</i>}
          <span>{does || a}</span>
        </button>
      ))}
    </div>
  );
}
