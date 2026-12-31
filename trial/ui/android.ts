/** The Android-only half, in android/Trial.kt. Missing when the trial runs on a computer. */
export type Display = {
  id: number; name: string; width: number; height: number; dpi: number; hz: number;
  on: boolean; flags: string; raw: number; kind: string;
};
export type Volume = { name: string; path: string; removable: boolean; state: string };
export type AppEvent =
  | { type: "state"; text: string }
  | { type: "second"; ok: boolean; text: string }
  | { type: "tap"; count: number }
  | { type: "button"; name: string; scan: number; device: string; screen: string }
  | { type: "move"; to: Move };
export type Move = "up" | "down" | "left" | "right" | "ok" | "previous" | "next";

type Bridge = {
  device(): string; displays(): string; volumes(): string;
  show(method: number, display: number): void; close(): void; tell(text: string): void;
  hasFileAccess(): boolean; askFileAccess(): void; swap(on: boolean): void; share(text: string): void;
};

declare global {
  interface Window {
    AndroidTrial?: Bridge;
    __trial?: (e: AppEvent) => void;
  }
}

export const android = window.AndroidTrial;
export const read = <T,>(json: string | undefined, otherwise: T): T => (json ? JSON.parse(json) : otherwise);
