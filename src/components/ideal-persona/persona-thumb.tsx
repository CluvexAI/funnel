"use client";

// Ideal Customer Persona: the thumbnail graphic of one persona. Drawn as SVG from the persona's own details (see lib/ideal-persona/thumbnail.ts),
// so there is nothing to generate, wait for or pay for, and it always matches the persona. The big one can be saved as a PNG.

import { useId, useRef } from "react";
import type { Persona } from "@/lib/ideal-persona/persona";
import { THUMB_H, THUMB_W, thumbSpec } from "@/lib/ideal-persona/thumbnail";

export function PersonaThumb({ p, compact = false, title }: { p: Pick<Persona, "name" | "tagline" | "demographics">; compact?: boolean; title?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const s = thumbSpec(p);
  const W = THUMB_W, H = THUMB_H;
  const cx = W * 0.77, cy = H * 0.5;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title ?? `Thumbnail for ${p.name}`} style={{ width: "100%", height: "auto", display: "block", borderRadius: compact ? 10 : 14 }} data-thumb>
      <defs>
        <linearGradient id={`bg${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={s.colors[0]} /><stop offset="0.55" stopColor={s.colors[1]} /><stop offset="1" stopColor={s.colors[2]} /></linearGradient>
        <radialGradient id={`glow${id}`} cx="0.5" cy="0.4" r="0.6"><stop offset="0" stopColor="#fff" stopOpacity="0.55" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <linearGradient id={`fig${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.95" /><stop offset="1" stopColor="#fff" stopOpacity="0.55" /></linearGradient>
        <clipPath id={`clip${id}`}><rect width={W} height={H} /></clipPath>
      </defs>
      <g clipPath={`url(#clip${id})`}>
        <rect width={W} height={H} fill={`url(#bg${id})`} />
        {s.orbs.map((o, i) => <circle key={i} cx={o.x * W} cy={o.y * H} r={o.r * H} fill="#fff" opacity={o.o * 0.55} />)}
        {Array.from({ length: s.rings }, (_, i) => <circle key={i} cx={cx} cy={cy} r={70 + i * 42} fill="none" stroke="#fff" strokeOpacity={0.32 - i * 0.05} strokeWidth={1.5} strokeDasharray={i % 2 ? "3 9" : undefined} />)}
        <circle cx={cx} cy={cy} r={150} fill={`url(#glow${id})`} />
        {/* the person: head and shoulders */}
        <circle cx={cx} cy={cy - 28} r={42} fill={`url(#fig${id})`} />
        <path d={`M ${cx - 86} ${cy + 118} C ${cx - 86} ${cy + 36}, ${cx - 44} ${cy + 22}, ${cx} ${cy + 22} C ${cx + 44} ${cy + 22}, ${cx + 86} ${cy + 36}, ${cx + 86} ${cy + 118} Z`} fill={`url(#fig${id})`} />
        <circle cx={cx + 74} cy={cy - 74} r={20} fill={s.accent} />
        <text x={cx + 74} y={cy - 67} textAnchor="middle" fontSize="19" fontWeight="800" fill="#10131a" fontFamily="system-ui, sans-serif">{s.initials}</text>
        {/* the words */}
        <text x={36} y={64} fontSize="14" fontWeight="700" letterSpacing="3" fill={s.accent} fontFamily="system-ui, sans-serif">IDEAL CUSTOMER</text>
        <text x={36} y={140} fontSize={Math.min(64, Math.floor(880 / s.first.length))} fontWeight="800" fill="#fff" fontFamily="Georgia, 'Times New Roman', serif">{s.first}</text>
        {s.title && s.title !== s.first && <text x={36} y={176} fontSize="24" fontWeight="600" fill="#fff" fillOpacity="0.92" fontFamily="system-ui, sans-serif">{s.title}</text>}
        {s.sub && <text x={36} y={212} fontSize="18" fill="#fff" fillOpacity="0.8" fontFamily="system-ui, sans-serif">{s.sub}</text>}
        <rect x={36} y={236} width={54} height={4} rx={2} fill={s.accent} />
        {s.tagline.map((line, i) => <text key={i} x={36} y={276 + i * 28} fontSize="21" fontStyle="italic" fill="#fff" fillOpacity="0.95" fontFamily="Georgia, 'Times New Roman', serif">{i === 0 ? "“" : ""}{line}{i === s.tagline.length - 1 ? "”" : ""}</text>)}
      </g>
    </svg>
  );
}

/** The thumbnail with a button to save it as a PNG picture. */
export function PersonaThumbDownload({ p }: { p: Pick<Persona, "name" | "tagline" | "demographics"> }) {
  const box = useRef<HTMLDivElement>(null);
  const save = () => {
    const svg = box.current?.querySelector("svg");
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg).replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" width="${THUMB_W * 2}" height="${THUMB_H * 2}" `);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas"); canvas.width = THUMB_W * 2; canvas.height = THUMB_H * 2;
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
        a.download = `${p.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "persona"}-thumbnail.png`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }, "image/png");
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  };
  return (
    <div ref={box}>
      <PersonaThumb p={p} />
      <button type="button" onClick={save} style={{ marginTop: 8, padding: "6px 14px", borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)" }}>Save thumbnail as picture</button>
    </div>
  );
}
