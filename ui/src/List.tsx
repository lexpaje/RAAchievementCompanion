import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

/** A long list of rows. Arrow keys (and a D-pad) move between them. */
export function List<T>(props: {
  items: T[];
  label: string;
  id: (item: T) => string | number;
  selected: string | number | null;
  onOpen: (item: T) => void;
  onFocus?: (item: T) => void;
  lead?: (item: T) => ReactNode;
  children: (item: T) => ReactNode;
}) {
  const { items } = props;
  const box = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => box.current,
    estimateSize: () => 56,
    overscan: 12,
  });

  // Open on the selected row, wherever it is.
  useEffect(() => {
    const at = items.findIndex((i) => props.id(i) === props.selected);
    if (at > 0) rows.scrollToIndex(at, { align: "center" });
  }, []);

  const move = (e: KeyboardEvent, from: number) => {
    const page = Math.max(1, Math.floor((box.current?.clientHeight ?? 600) / 56) - 1);
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -Infinity, End: Infinity }[e.key];
    if (step === undefined) return;
    const to = Math.min(items.length - 1, Math.max(0, from + step));
    // At the top, let the focus leave the list.
    if (to === from) return;
    e.preventDefault();
    rows.scrollToIndex(to);
    const focus = (tries: number) => {
      const row = box.current?.querySelector<HTMLElement>(`[data-row="${to}"]`);
      if (row) row.focus();
      else if (tries) requestAnimationFrame(() => focus(tries - 1));
    };
    focus(10);
  };

  return (
    <div className="list" ref={box} role="list" aria-label={props.label}>
      <div style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((v) => {
          const item = items[v.index];
          const id = props.id(item);
          return (
            <div
              key={id}
              role="listitem"
              className={id === props.selected ? "row on" : "row"}
              style={{ transform: `translateY(${v.start}px)` }}
            >
              {props.lead?.(item)}
              <button
                data-row={v.index}
                aria-pressed={id === props.selected}
                onClick={() => props.onOpen(item)}
                onFocus={() => props.onFocus?.(item)}
                onKeyDown={(e) => move(e, v.index)}
              >
                {props.children(item)}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
