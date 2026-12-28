"use client";

// AI Audit: the server reports progress in a few big steps (8, 20, 38, 55 …). This shows it as a steady climb instead:
// it catches up to the real figure quickly and keeps creeping up while the next step is still working,
// but never passes 99 and never gets more than a few points ahead of the real figure.
import { useEffect, useState } from "react";

const LEAD = 9; // most the shown figure may run ahead of the reported one

export function useSmoothPercent(real: number | undefined, running = true): number {
  const target = Math.max(0, Math.min(100, Math.round(real ?? 0)));
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (!running) { setShown(target); return; }
    const t = setInterval(() => setShown((cur) => {
      if (cur < target) return Math.min(target, cur + Math.max(1, Math.ceil((target - cur) / 5)));
      if (target >= 100) return 100;
      const ceiling = Math.min(99, target + LEAD);
      return cur < ceiling ? cur + 1 : cur;
    }), 1100);
    return () => clearInterval(t);
  }, [target, running]);
  return running ? Math.max(shown, 0) : target;
}

/** The percentage badge in the audit list. */
export function SmoothBadge({ percent }: { percent: number | undefined }) {
  const p = useSmoothPercent(percent);
  return <span className="badge badge-accent" style={{ minWidth: 56, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>{p}%</span>;
}
