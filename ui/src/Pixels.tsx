/** Small pictures drawn as rows of pixels. */
export function Pixels({ rows, px = 2, colours, className }: { rows: string[]; px?: number; colours: Record<string, string>; className?: string }) {
  const w = rows[0].length;
  return (
    <svg className={className} width={w * px} height={rows.length * px} viewBox={`0 0 ${w} ${rows.length}`} shapeRendering="crispEdges" aria-hidden>
      {rows.flatMap((row, y) =>
        [...row].map((c, x) => colours[c] && <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={colours[c]} />),
      )}
    </svg>
  );
}
const colours = { g: "var(--gold)", r: "var(--red)", c: "var(--cream)", k: "var(--ink)" };

export const Arrow = ({ plain }: { plain?: boolean }) => (
  <Pixels className={plain ? "" : "arrow"} colours={plain ? { g: "var(--cream)" } : colours} rows={["gg......", "gggg....", "gggggg..", "gggggggg", "gggggg..", "gggg....", "gg......"]} />
);
export const Star = () => (
  <Pixels className="star" colours={colours}
    rows={["....g....", "...ggg...", "...ggg...", "ggggggggg", ".ggggggg.", "..ggggg..", "..ggggg..", ".ggg.ggg.", ".g.....g."]}
  />
);
/** Stands in for a game without an icon. */
export const Cartridge = ({ px = 3 }: { px?: number }) => (
  <Pixels px={px} colours={colours}
    rows={["..cccccccc..", ".cccccccccc.", "cccccccccccc", "cckkkkkkkkcc", "cckcccckkkcc", "cckkkkkkkkcc", "cckcckkkkkcc", "cckkkkkkkkcc", "cckkkkkkkkcc", "cccccccccccc", "cccccccccccc", "cccccccccccc", "rrrrrrrrrrrr"]}
  />
);
export const Handheld = ({ px = 4 }: { px?: number }) => (
  <Pixels px={px} colours={colours} rows={handheld} />
);
const handheld = [
  "cccccccccccccccccccccccc",
  "crrrrccccccccccccccrrrrc",
  "crcrrckkkkkkkkkkkkcrrgrc",
  "ccccrckkkkkkkkkkkkcrgrgc",
  "crcrrckkkkkkkkkkkkcrrgrc",
  "crrrrckkkkkkkkkkkkcrrrrc",
  "crkkrckkkkkkkkkkkkcrkkrc",
  "crkkrckkkkkkkkkkkkcrkkrc",
  "crrrrccccccccccccccrrrrc",
  "cccccccccccccccccccccccc",
];
export const Key = () => (
  <Pixels px={16} colours={colours}
    rows={[".gggg......", "gg..gg.....", "g....g.....", "g....gggggg", "g....gggggg", "gg..gg..g.g", ".gggg...g.g"]}
  />
);
export const Glass = () => (
  <Pixels colours={colours}
    rows={["..ccc....", ".c...c...", "c.....c..", "c.....c..", "c.....c..", ".c...c...", "..cccc...", "......cc.", ".......cc"]}
  />
);
export const Tick = () => <Pixels colours={colours} rows={[".......g", "......gg", "g....gg.", "gg..gg..", ".gggg...", "..gg...."]} />;
export const Alert = () => <Pixels colours={colours} rows={["...gg...", "...gg...", "...gg...", "...gg...", "........", "...gg..."]} />;
