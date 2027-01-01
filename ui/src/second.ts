/**
 * The second screen of a handheld that has two. Android opens an empty window there (src-tauri/android/Second.kt),
 * and the app draws its page into that window. It stays one app: same data, same focus, same buttons.
 */
export interface Second {
  win: Window;
  doc: Document;
  root: HTMLElement;
  /** Room for the picture beside the text. */
  wide: boolean;
}
declare global {
  interface Window {
    /** Called from Android. The size is in the screen's own pixels. */
    __second?: { open: (width: number, height: number) => void; close: () => void };
  }
}

let now: Second | null = null;
const watchers = new Set<() => void>();
const set = (next: Second | null) => {
  now = next;
  watchers.forEach((f) => f());
};
export const second = () => now;
export const onSecond = (f: () => void) => (watchers.add(f), () => void watchers.delete(f));

/**
 * Typing into a field on the second screen. The keys and the keyboard stay with the first screen, because Android
 * doesn't always give them back: an unseen field there takes the text, and passes it on.
 */
let field: HTMLInputElement | null = null;
let scribe: HTMLInputElement | null = null;
export const isScribe = (e: Element) => e === scribe;

function makeScribe() {
  const e = document.createElement("input");
  e.className = "scribe";
  e.tabIndex = -1;
  e.setAttribute("aria-hidden", "true");
  e.addEventListener("input", () => {
    const to = field;
    if (!to?.isConnected) return typing(null);
    // React notices a change only when the field's own way of setting it is used.
    const own = to.ownerDocument.defaultView as (Window & typeof globalThis) | null;
    Object.getOwnPropertyDescriptor((own ?? window).HTMLInputElement.prototype, "value")!.set!.call(to, e.value);
    to.dispatchEvent(new Event("input", { bubbles: true }));
    // Some fields leave out letters that a name can't have.
    setTimeout(() => to === field && to.value !== e.value && (e.value = to.value));
  });
  e.addEventListener("keydown", (key) => {
    if (key.key !== "Enter") return;
    key.preventDefault();
    field?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  document.body.append(e);
  return e;
}

export function typing(into: HTMLInputElement | null) {
  if (!into && !field) return;
  // A field that never had the real focus doesn't say by itself that it was left.
  if (field && field !== into) field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  field = into;
  if (into) {
    scribe ??= makeScribe();
    scribe.type = into.type;
    if (into.maxLength < 0) scribe.removeAttribute("maxlength");
    else scribe.maxLength = into.maxLength;
    for (const name of ["autocomplete", "autocapitalize", "spellcheck"]) scribe.setAttribute(name, into.getAttribute(name) ?? "off");
    scribe.value = into.value;
    scribe.focus({ preventScroll: true });
    scribe.setSelectionRange(into.value.length, into.value.length);
  } else scribe?.blur();
  window.AndroidDevice?.typing?.(!!into);
}

/** Lay out for about 640 by 480, whatever the screen reports. */
function viewport(width: number, height: number) {
  const zoom = Math.max(1, Math.floor(4 * Math.min(height / 480, width / 640)) / 4);
  return `width=${Math.round(width / zoom)}, user-scalable=no`;
}

/** The window that is open, or still being filled. */
let current: Window | null = null;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A new window can't load the app's files for its first moments (seen on Android 11), so this tries again. */
async function sheet(win: Window, href: string) {
  for (let tries = 0; tries < 25 && !win.closed; tries++) {
    const link = win.document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    const came = await Promise.race([
      new Promise<boolean>((done) => {
        link.onload = () => done(true);
        link.onerror = () => done(false);
        win.document.head.append(link);
      }),
      wait(2000).then(() => false),
    ]);
    if (came) return;
    link.remove();
    await wait(100);
  }
  // Letters may be plainer then, but everything has its place.
  const style = win.document.createElement("style");
  style.textContent = await fetch(href).then((r) => r.text(), () => "");
  win.document.head.append(style);
}

window.__second = {
  open(width, height) {
    const win = window.open("", "second");
    if (!win) return window.AndroidDevice?.second?.(false);
    current = win;
    const doc = win.document;
    // An empty window follows the rules of very old pages, unless it says otherwise.
    doc.open();
    doc.write(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="${viewport(width, height)}"><meta name="color-scheme" content="dark"><title>Tassei</title></head><body><div id="root"></div></body></html>`,
    );
    doc.close();
    const styles = [...document.querySelectorAll<HTMLElement>("link[rel=stylesheet], style")].map((from) =>
      from instanceof HTMLLinkElement ? sheet(win, from.href) : void doc.head.append(doc.importNode(from, true)),
    );
    doc.documentElement.className = document.documentElement.className;
    const root = doc.getElementById("root")!;
    const wide = () => win.innerWidth >= 600 && win.innerWidth > win.innerHeight;
    // Without its styles the page would show as bare text.
    void Promise.all(styles).then(() => {
      if (win.closed || current !== win) return;
      set({ win, doc, root, wide: wide() });
      win.addEventListener("resize", () => now?.win === win && now.wide !== wide() && set({ ...now, wide: wide() }));
    });
  },
  close() {
    typing(null);
    set(null);
    current?.close();
    current = null;
  },
};
