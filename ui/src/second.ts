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

window.__second = {
  open(width, height) {
    const win = window.open("", "second");
    if (!win) return window.AndroidDevice?.second?.(false);
    const doc = win.document;
    // An empty window follows the rules of very old pages, unless it says otherwise.
    doc.open();
    doc.write(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="${viewport(width, height)}"><meta name="color-scheme" content="dark"><title>Tassei</title></head><body><div id="root"></div></body></html>`,
    );
    doc.close();
    const styles = [...document.querySelectorAll<HTMLElement>("link[rel=stylesheet], style")].map((from) => {
      const copy = doc.importNode(from, true);
      if (from instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = from.href;
      doc.head.append(copy);
      return from instanceof HTMLLinkElement ? new Promise((done) => (copy.onload = copy.onerror = done)) : null;
    });
    doc.documentElement.className = document.documentElement.className;
    const root = doc.getElementById("root")!;
    const wide = () => win.innerWidth >= 600 && win.innerWidth > win.innerHeight;
    // Without its styles the page would show as bare text for a moment.
    void Promise.race([Promise.all(styles), new Promise((done) => setTimeout(done, 1500))]).then(() => {
      if (win.closed) return;
      set({ win, doc, root, wide: wide() });
      win.addEventListener("resize", () => now?.win === win && now.wide !== wide() && set({ ...now, wide: wide() }));
    });
  },
  close() {
    const old = now;
    set(null);
    old?.win.close();
  },
};
