import { useEffect, useRef, useState } from "react";

const ink = "#1b1512", cream = "#f7f1e1", gold = "#f5b82e", red = "#c4302b";
/** One drawn pixel is this many on the screen. */
const PX = 4;

export interface Score {
  earned: number;
  total: number;
}

interface Plan {
  /** Step from window to window, and the window itself. */
  cell: [number, number, number, number];
  towerCols: number;
  keepCols: number;
  keepRows: number;
  /** Wall above and below the windows. */
  extra: number;
  flag: number;
  width: number;
}

/** The biggest castle with a window for every achievement that still fits. */
export function plan(total: number, w: number, h: number): Plan {
  const cells: Plan["cell"][] = [[8, 9, 4, 5], [6, 5, 3, 3], [5, 5, 3, 3], [4, 4, 2, 2], [2, 3, 1, 2], [2, 2, 1, 1]];
  let last: Plan | null = null;
  for (const cell of cells) {
    const [cw, ch] = cell;
    const extra = cw === 8 ? 9 : 7;
    const flag = cw === 8 ? 12 : 8;
    let best: Plan | null = null;
    let least = Infinity;
    for (let towerCols = 1; towerCols <= 14; towerCols++)
      for (let keepCols = 3; keepCols <= 40; keepCols++)
        for (let keepRows = 1; keepRows <= 20; keepRows++) {
          const windows = 2 * towerCols * (keepRows + 1) + keepCols * keepRows;
          const width = 2 * (towerCols * cw + 4) + keepCols * cw + 3;
          const tower = (keepRows + 1) * ch + extra + 3;
          if (width > w || Math.max(tower, keepRows * ch + extra + 2 + flag) > h) continue;
          const plan = { cell, towerCols, keepCols, keepRows, extra, flag, width };
          if (windows < total) {
            last = plan;
            continue;
          }
          const bad = (windows - total) + 3 * Math.abs(keepCols - 2.5 * towerCols) + 25 * Math.abs(width / tower - 1.45);
          if (bad < least) [best, least] = [plan, bad];
        }
    if (best) return best;
  }
  return last ?? { cell: [2, 2, 1, 1], towerCols: 1, keepCols: 3, keepRows: 1, extra: 7, flag: 0, width: 21 };
}

/** Where the castles stand: right of the words, a row of them there, one in the middle, or all the way across. */
export type Place = "side" | "row" | "middle" | "across";

function draw(g: CanvasRenderingContext2D, w: number, h: number, castles: Score[], place: Place) {
  const box = (x: number, y: number, a: number, b: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x, y, a, b);
  };
  const ground = h - 8;
  box(0, 0, w, h, ink);
  let seed = 5;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  // The words stand on the left, so no stars there.
  const clear = place === "middle" || place === "across" ? 0 : Math.floor(w * 0.42);
  for (let i = 0; i < (w - clear) / 5; i++)
    box(clear + random(w - clear), 12 + random(Math.max(1, ground - 24)), 1, 1, i % 3 ? cream : red);
  for (let x = 0; x < w; x++) {
    const hill = Math.floor(((Math.sin(x / 17 + 5) + Math.sin(x / 29 + 10) + 2) * 10) / 8) * 2 + 3;
    for (let y = 0; y < hill; y++) if ((x + y) % 2 === 0) box(x, ground - 1 - y, 1, 1, red);
  }

  const moon = (mx: number, my: number) => {
    [[3, 8], [1, 10], [0, 11], [0, 11], [0, 11], [0, 11], [0, 11], [0, 11], [1, 10], [3, 8]].forEach(([a, b], y) =>
      box(mx + a, my + y, b - a, 1, cream),
    );
    box(mx + 3, my + 3, 2, 2, red);
    box(mx + 7, my + 6, 1, 1, red);
    box(mx + 6, my + 1, 2, 1, red);
  };
  const many = place === "row" || place === "across";
  const room = Math.floor(w * { side: 0.42, row: 0.56, middle: 0.42, across: 0.86 }[place]);
  const plans = castles.map((c) => plan(c.total, many ? Math.floor(room / castles.length) - 5 : room, ground - 11));
  const edge = Math.max(4, Math.floor(w * (place === "row" ? 0.03 : 0.06)));
  let x = w - edge - plans.reduce((sum, p) => sum + p.width + 5, -5);
  if (place === "middle" || place === "across") x = Math.floor((w - plans.reduce((sum, p) => sum + p.width + 5, -5)) / 2);
  if (w > 200 && place !== "across") moon(place === "middle" ? Math.floor(w * 0.22) : x - 34, 16);
  plans.forEach((p, i) => {
    castle(box, p, x, ground, castles[i]);
    x += p.width + 5;
  });
  box(0, ground, w, 8, red);
  for (let r = 0; r < 8; r += 4) {
    box(0, ground + r + 3, w, 1, ink);
    for (let x = ((r / 4) % 2) * 4; x < w; x += 8) box(x, ground + r, 1, 3, ink);
  }
  box(0, ground, w, 1, cream);
}

type Box = (x: number, y: number, w: number, h: number, colour: string) => void;

function castle(box: Box, p: Plan, left: number, ground: number, { earned, total }: Score) {
  const [cw, ch, ww, wh] = p.cell;
  const windows: [number, number][] = [];
  const block = (x: number, cols: number, rows: number, width: number) => {
    const height = rows * ch + p.extra;
    const top = ground - height;
    box(x, top, width, height, red);
    for (let i = 0; i < width; i += 4) box(x + i, top - 2, 2, 2, red);
    box(x - 1, top, width + 2, 1, cream);
    for (let y = 0; y < height - 1; y++)
      for (let i = 0; i < 3; i++) if ((i + y) % 2 === 0) box(x + width - 3 + i, top + 1 + y, 1, 1, ink);
    const first = x + Math.floor((width - (cols * cw - (cw - ww))) / 2);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) windows.push([first + c * cw, top + 4 + r * ch]);
    return top;
  };
  const tower = p.towerCols * cw + 4;
  const keep = p.keepCols * cw + 3;
  const top = block(left + tower, p.keepCols, p.keepRows, keep);
  block(left, p.towerCols, p.keepRows + 1, tower);
  block(left + tower + keep, p.towerCols, p.keepRows + 1, tower);
  // Light starts at the bottom left and climbs.
  windows.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const shown = Math.min(total, windows.length);
  const lit = total > shown ? Math.floor((earned * shown) / total) : earned;
  windows.slice(0, shown).forEach(([x, y], i) => box(x, y, ww, wh, i < lit ? gold : ink));
  const middle = left + tower + Math.floor(keep / 2);
  if (p.extra > 6) {
    const door = Math.min(6, p.extra - 5);
    box(middle - 3, ground - door, 7, door, ink);
    box(middle - 2, ground - door - 1, 5, 1, ink);
  }
  if (p.flag) {
    box(middle, top - 2 - p.flag, 1, p.flag, cream);
    box(middle + 1, top - p.flag, 7, 4, cream);
  }
}

/** Castles at night with one window for each achievement, lit once it is earned. */
export function Castle({ castles, place = "side" }: { castles: Score[]; place?: Place }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState([0, 0]);
  useEffect(() => {
    const box = canvas.current!.parentElement!;
    const watch = new ResizeObserver(() =>
      setSize([Math.ceil(box.clientWidth / PX), Math.floor(box.clientHeight / PX)]),
    );
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  const [w, h] = size;
  useEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (g && w && h) draw(g, w, h, castles, place);
    // The list is new each time, so go by what is in it.
  }, [w, h, place, castles.map((c) => `${c.earned}/${c.total}`).join()]);
  return <canvas ref={canvas} width={w} height={h} style={{ width: w * PX, height: h * PX }} aria-hidden />;
}
