"use client";

import { useMemo } from "react";
import { qrMatrix } from "@/lib/auth/qr";

/** Renders `value` as a QR code (black on white, with the required quiet zone) as inline SVG. */
export function QrCode({ value, size = 192, label }: { value: string; size?: number; label: string }) {
  const model = useMemo(() => {
    try {
      const m = qrMatrix(value);
      const quiet = 4;
      let d = "";
      m.forEach((row, r) => {
        let c = 0;
        while (c < row.length) {
          if (!row[c]) { c++; continue; }
          let end = c;
          while (end < row.length && row[end]) end++;
          d += `M${c + quiet} ${r + quiet}h${end - c}v1h-${end - c}z`;
          c = end;
        }
      });
      return { d, span: m.length + quiet * 2 };
    } catch {
      return null;
    }
  }, [value]);
  if (!model) return null;
  return (
    <svg viewBox={`0 0 ${model.span} ${model.span}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges" style={{ background: "#fff", borderRadius: 8, maxWidth: "100%", height: "auto" }}>
      <path d={model.d} fill="#000" />
    </svg>
  );
}
