"use client";

// Ideal Customer Persona: the round picture on a library card. The same graphic as the thumbnail (lib/ideal-persona/thumbnail.ts), cropped
// to the person, so a persona looks the same everywhere.

import { useId } from "react";
import { thumbSpec } from "@/lib/ideal-persona/thumbnail";

export function PersonaAvatar({ p, size = 56 }: { p: { name: string; tagline: string; demographics: { age: string; role: string } }; size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const s = thumbSpec({ ...p, demographics: { ...p.demographics, income: "", location: "", household: "" } });
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`Picture of ${p.name}`} style={{ borderRadius: "50%", flex: "none", display: "block" }} data-avatar>
      <defs>
        <linearGradient id={`a${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={s.colors[0]} /><stop offset="0.6" stopColor={s.colors[1]} /><stop offset="1" stopColor={s.colors[2]} /></linearGradient>
        <linearGradient id={`f${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.95" /><stop offset="1" stopColor="#fff" stopOpacity="0.55" /></linearGradient>
        <clipPath id={`c${id}`}><circle cx="50" cy="50" r="50" /></clipPath>
      </defs>
      <g clipPath={`url(#c${id})`}>
        <rect width="100" height="100" fill={`url(#a${id})`} />
        <circle cx="22" cy="20" r="26" fill="#fff" opacity="0.14" />
        <circle cx="50" cy="40" r="17" fill={`url(#f${id})`} />
        <path d="M 14 100 C 14 66, 30 58, 50 58 C 70 58, 86 66, 86 100 Z" fill={`url(#f${id})`} />
      </g>
    </svg>
  );
}
