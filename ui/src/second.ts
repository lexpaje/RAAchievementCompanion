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

let writing = false;
/** Android shows the keyboard only for the screen that it is looking at. */
export const typing = (on: boolean) => {
  if (on || writing) window.AndroidDevice?.typing?.(on);
  writing = on;
};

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
    set(null);
    current?.close();
    current = null;
  },
};
