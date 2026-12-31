const BLOCKS = 32;

/** Progress as filled and hollow blocks. Without a value it only shows that something is going on. */
export function Blocks({ done, total, label }: { done?: number; total?: number; label: string }) {
  const known = done !== undefined && !!total;
  const full = known ? Math.floor((done / total) * BLOCKS) : 0;
  return (
    <div
      className={known ? "blocks" : "blocks busy"}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round((done / total) * 100) : undefined}
    >
      {Array.from({ length: BLOCKS }, (_, i) => (
        <i key={i} className={i < full ? "full" : ""} />
      ))}
    </div>
  );
}
