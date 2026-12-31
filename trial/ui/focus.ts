import type { Move } from "./android";

const all = () =>
  [...document.querySelectorAll<HTMLElement>("button:not(:disabled)")].filter((e) => e.offsetParent);

/** Moves the highlight to the nearest button in a direction, as a D-pad user expects. */
export function moveFocus(to: Move) {
  const items = all();
  const now = document.activeElement as HTMLElement;
  if (to === "ok") return items.includes(now) ? now.click() : items[0]?.focus();
  if (!items.includes(now)) return items[0]?.focus();
  const a = now.getBoundingClientRect();
  let best: HTMLElement | undefined;
  let least = Infinity;
  for (const item of items) {
    if (item === now) continue;
    const b = item.getBoundingClientRect();
    const gap = { up: a.top - b.bottom, down: b.top - a.bottom, left: a.left - b.right, right: b.left - a.right }[
      to as "up"
    ];
    if (gap < -2) continue;
    const upright = to === "up" || to === "down";
    const aside = upright
      ? Math.max(0, b.left - a.right, a.left - b.right)
      : Math.max(0, b.top - a.bottom, a.top - b.bottom);
    const score = gap + aside * 3;
    if (score < least) [least, best] = [score, item];
  }
  best?.focus();
  best?.scrollIntoView({ block: "nearest" });
}
