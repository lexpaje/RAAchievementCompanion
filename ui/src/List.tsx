import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { enterPage, put, useLook } from "./device";
import { Cells } from "./kit";

/** A long list of rows with headings between them. Arrow keys (and a D-pad) move between the rows. */
export function List<T>(props: {
  items: T[];
  label: string;
  id: (item: T) => string;
  isHeading: (item: T) => boolean;
  selected: string | null;
  className?: string;
  rowClass?: (item: T) => string;
  /** The focus or the mouse chose a row. */
  onSelect: (item: T) => void;
  /** And this one should open, where the list covers its page. */
  onOpen: (item: T) => void;
  heading: (item: T) => ReactNode;
  children: (item: T) => ReactNode;
  lead?: ReactNode;
}) {
  const { items, selected } = props;
  const { name } = useLook();
  const height = name.startsWith("win") ? 60 : name === "and p6" ? 64 : 68;
  const box = useRef<HTMLDivElement>(null);
  const lead = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => box.current,
    estimateSize: (i) => (props.isHeading(items[i]) ? 36 : height),
    getItemKey: (i) => props.id(items[i]),
    scrollMargin: lead.current?.offsetHeight ?? 0,
    paddingEnd: 8,
    overscan: 10,
  });
  useEffect(() => rows.measure(), [height, items]);

  // Show the selected row, wherever it is and whoever chose it.
  const at = items.findIndex((i) => props.id(i) === selected);
  const opened = useRef(false);
  useEffect(() => {
    if (at < 0) return;
    // A heading right above the row is worth seeing too.
    if (at > 1 && props.isHeading(items[at - 1]) && opened.current) rows.scrollToIndex(at - 1);
    rows.scrollToIndex(at, { align: opened.current || at < 4 ? "auto" : "center" });
    opened.current = true;
  }, [selected, height]);

  const move = (e: KeyboardEvent, from: number) => {
    if (e.key === "ArrowRight") return e.preventDefault(), enterPage();
    const page = Math.max(1, Math.floor((box.current?.clientHeight ?? 600) / height) - 1);
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -items.length, End: items.length }[e.key];
    if (step === undefined) return;
    let to = Math.min(items.length - 1, Math.max(0, from + step));
    const way = Math.sign(step);
    while (items[to] && props.isHeading(items[to])) to += way;
    if (!items[to]) to -= way;
    while (items[to] && props.isHeading(items[to])) to -= way;
    // At the top, let the focus leave the list.
    if (to === from || !items[to]) return;
    e.preventDefault();
    rows.scrollToIndex(to);
    const focus = (tries: number) => {
      const row = box.current?.querySelector<HTMLElement>(`[data-row="${to}"]`);
      if (row) put(row, { preventScroll: true });
      else if (tries) requestAnimationFrame(() => focus(tries - 1));
    };
    focus(10);
  };

  const all = rows.getTotalSize();
  const seen = rows.scrollRect?.height ?? 0;
  const thumb = Math.max(24, (seen * seen) / all);
  return (
    <div className="lw">
      <div className={`rows ${props.className ?? ""}`} ref={box} role="list" aria-label={props.label}>
        <div className="lead" ref={lead}>
          {props.lead}
        </div>
        <div style={{ height: all }}>
          {rows.getVirtualItems().map((v) => {
            const item = items[v.index];
            const id = props.id(item);
            const slot = { transform: `translateY(${v.start - rows.options.scrollMargin}px)` };
            if (props.isHeading(item))
              return (
                <div key={id} className="slot gh" style={slot}>
                  {props.heading(item)}
                </div>
              );
            return (
              <div key={id} role="listitem" className="slot" style={slot}>
                <button
                  data-row={v.index}
                  className={`row ${id === selected ? "on" : ""} ${props.rowClass?.(item) ?? ""}`}
                  aria-pressed={id === selected}
                  onClick={() => props.onOpen(item)}
                  onFocus={() => props.onSelect(item)}
                  onKeyDown={(e) => move(e, v.index)}
                >
                  <Cells>
                    {props.children(item)}
                  </Cells>
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {all > seen + 2 && seen > 0 && (
        <i className="sb">
          <i style={{ height: thumb, transform: `translateY(${((rows.scrollOffset ?? 0) / (all - seen)) * (seen - thumb - 8)}px)` }} />
        </i>
      )}
    </div>
  );
}
