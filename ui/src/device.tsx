import { useEffect, useRef } from "react";

/** The Android half of the app, in src-tauri/android/Device.kt. Missing on a computer. */
interface Device {
  canReadFiles(): boolean;
  askForFiles(): void;
  drives(): string;
  installed(packages: string): string;
}
declare global {
  interface Window {
    AndroidDevice?: Device;
    /** Called for each button; says whether it did something. */
    __pad?: (button: Button) => boolean;
  }
}
type Direction = "up" | "down" | "left" | "right";
type Button = Direction | "a" | "b" | "x" | "y" | "l1" | "r1" | "back";

export const device = window.AndroidDevice;

const SWAP = "swap-a-b";
/** Some handhelds have A and B the other way round. */
export const swapped = () => localStorage.getItem(SWAP) !== null;
export const swapButtons = () => (swapped() ? localStorage.removeItem(SWAP) : localStorage.setItem(SWAP, "yes"));

export function startDevice() {
  const { classList } = document.documentElement;
  // The focus shows only to people who use keys or buttons.
  addEventListener("keydown", (e) => (e.key === "Tab" || e.key.startsWith("Arrow")) && classList.add("pad"), true);
  addEventListener("pointerdown", () => classList.remove("pad"), true);
  if (!device) return;
  if (!hasGap()) classList.add("nogap");
  fit();
  addEventListener("orientationchange", fit);
  window.__pad = (button) => {
    classList.add("pad");
    const used = press(button);
    // Something always has the focus, so the next button does something.
    setTimeout(settle, 80);
    return used;
  };
  // Handhelds are held by their buttons, so show where they are from the start and after every change.
  classList.add("pad");
  setInterval(() => classList.contains("pad") && settle(), 400);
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

/** Handhelds report very different densities. Lay out for about 480 to 720 rows, so text stays
    readable and pixel art keeps even pixels. */
function fit() {
  const w = screen.width * devicePixelRatio;
  const h = screen.height * devicePixelRatio;
  const zoom = Math.max(1, Math.floor(2 * Math.min(h / 480, w / 640)) / 2);
  document.querySelector<HTMLMetaElement>("meta[name=viewport]")!.content =
    `width=${Math.round(w / zoom)}, user-scalable=no, viewport-fit=cover`;
}

/** The part of the page that buttons can reach: the newest open dialog, or everything. */
const dialog = () => [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].pop();
const top = (): ParentNode => dialog() ?? document;
const reachable = () =>
  [...top().querySelectorAll<HTMLElement>("button, input, select, summary")].filter(
    (e) => e.offsetParent && !e.matches(":disabled, .cap, nav *"),
  );
/** Radio buttons are drawn as the row around them. */
const place = (e: HTMLElement) => (e.closest("label") ?? e).getBoundingClientRect();

function press(button: Button): boolean {
  if (swapped()) button = button === "a" ? "b" : button === "b" ? "a" : button;
  const now = document.activeElement as HTMLElement | null;
  switch (button) {
    case "a":
      if (!now || now === document.body) return start();
      if (now instanceof HTMLSelectElement) now.showPicker ? now.showPicker() : next(now);
      else now.click();
      // A version is chosen, so go on to the button that uses it.
      if (now.matches("[type=radio]"))
        setTimeout(() => reachable().find((e) => e.matches(".main") && now.closest("aside, dialog")?.contains(e))?.focus(), 50);
      return true;
    case "b":
    case "back":
      return back();
    case "l1":
    case "r1":
      return !dialog() && turn(button === "l1" ? -1 : 1);
    case "x": {
      const search = document.querySelector<HTMLElement>(".search input");
      if (dialog() || !search?.offsetParent) return false;
      search.focus();
      return true;
    }
    case "y": {
      const systems = document.querySelector<HTMLSelectElement>("select[aria-label=System]");
      if (dialog() || !systems?.offsetParent) return false;
      next(systems);
      return true;
    }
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

function settle() {
  if (!reachable().includes(document.activeElement as HTMLElement)) start();
}

function start(): boolean {
  const items = reachable();
  const first = items.find((e) => e.matches(".row.on button, [type=radio]:checked, .places button")) ??
    items.find((e) => e.matches(".main")) ??
    // A text field would bring up the keyboard.
    items.find((e) => !e.matches("input:not([type=radio]):not([type=checkbox])")) ??
    items[0];
  first?.focus();
  return !!first;
}

function back(): boolean {
  const open = dialog();
  if (open) {
    if (open.dispatchEvent(new Event("cancel", { cancelable: true }))) open.close();
    return true;
  }
  return !dispatchEvent(new Event("goback", { cancelable: true }));
}

/** L1 and R1 go through the menu. */
function turn(by: number): boolean {
  const menu = [...document.querySelectorAll<HTMLElement>("nav button:not(.cap)")];
  const at = menu.findIndex((b) => b.hasAttribute("aria-current"));
  if (at < 0) return false;
  menu[(at + by + menu.length) % menu.length].click();
  (document.activeElement as HTMLElement | null)?.blur();
  return true;
}

/** Moves to the nearest control in a direction, as a D-pad user expects. */
function move(to: Direction): boolean {
  const now = document.activeElement as HTMLElement | null;
  const items = reachable();
  if (!now || !items.includes(now)) return start();
  // The game list draws only the rows in view, so it moves by itself.
  const key = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" }[to];
  if (now.closest(".row") && !now.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })))
    return true;
  const a = place(now);
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const item of items) {
    if (item === now || (now.closest(".row") && item.closest(".row"))) continue;
    const b = place(item);
    const upright = to === "up" || to === "down";
    const gap = { up: a.top - b.bottom, down: b.top - a.bottom, left: a.left - b.right, right: b.left - a.right }[to];
    if (gap < -4) continue;
    const aside = upright
      ? Math.max(0, b.left - a.right, a.left - b.right)
      : Math.max(0, b.top - a.bottom, a.top - b.bottom);
    if (gap + aside * 3 < least) [least, best] = [gap + aside * 3, item];
  }
  if (!best) return false;
  // Coming back to the list lands on the chosen game.
  const row = best.closest(".list")?.querySelector<HTMLElement>(".row.on button");
  if (row) best = row;
  best.focus();
  best.scrollIntoView({ block: "nearest" });
  return true;
}

/** Runs when the user goes back: Escape on a keyboard, B or Back on a handheld. */
export function useBack(on: boolean, go: () => void) {
  const now = useRef(go);
  now.current = go;
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) now.current();
    };
    const button = (e: Event) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      now.current();
      // What had the focus may be gone.
      setTimeout(start);
    };
    addEventListener("keydown", key);
    addEventListener("goback", button);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("goback", button);
    };
  }, [on]);
}

/** Puts the focus on the first control again after a dialog changes what it shows. */
export const refocus = () => document.documentElement.classList.contains("pad") && setTimeout(start);

export const KeyCap = ({ name }: { name: "L1" | "R1" }) => (
  <button className="cap" aria-label={name === "L1" ? "Previous screen" : "Next screen"} onClick={() => turn(name === "L1" ? -1 : 1)}>
    {name}
  </button>
);

/** What the buttons do here. Only on handhelds. */
export function Hints(props: { a: string; b?: string; x?: string; y?: string }) {
  if (!device) return null;
  const [a, b] = swapped() ? ["B", "A"] : ["A", "B"];
  const all = [[a, props.a], [b, props.b], ["X", props.x], ["Y", props.y]].filter(([, does]) => does);
  return (
    <div className="hints" aria-hidden>
      {all.map(([key, does]) => (
        <span key={key}>
          <i className="cap">{key}</i>
          {does}
        </span>
      ))}
    </div>
  );
}
