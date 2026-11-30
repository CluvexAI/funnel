/**
 * Progress bar presets (Progress Bars library) — visual variants for the
 * progressBar widget.
 */
import type { CSSProperties } from "react";
import { createElementNode, type ElementNode } from "./model";

export type ProgressVariant = "pill" | "square" | "gradient" | "outline" | "striped" | "underline";

export const PROGRESS_STYLES: Array<{ key: ProgressVariant; name: string }> = [
  { key: "pill", name: "Pill" },
  { key: "square", name: "Square" },
  { key: "gradient", name: "Gradient" },
  { key: "outline", name: "Outline" },
  { key: "striped", name: "Striped" },
  { key: "underline", name: "Underline" },
];

export interface ProgressChrome {
  track: CSSProperties;
  fill: CSSProperties;
}

/** Per-variant chrome for the bar track and its fill. */
export function progressBarStyle(variant: ProgressVariant): ProgressChrome {
  switch (variant) {
    case "square":
      return {
        track: { borderRadius: 4, background: "rgba(255,255,255,0.12)" },
        fill: { borderRadius: 2, background: "var(--accent)" },
      };
    case "gradient":
      return {
        track: { borderRadius: 999, background: "rgba(255,255,255,0.1)" },
        fill: {
          borderRadius: 999,
          background: "linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 45%, #22D3EE))",
        },
      };
    case "outline":
      return {
        track: { borderRadius: 999, background: "transparent", border: "1px solid var(--accent)" },
        fill: { borderRadius: 999, background: "var(--accent)" },
      };
    case "striped":
      return {
        track: { borderRadius: 999, background: "rgba(255,255,255,0.12)" },
        fill: {
          borderRadius: 999,
          background:
            "repeating-linear-gradient(45deg, var(--accent), var(--accent) 9px, color-mix(in srgb, var(--accent) 60%, #fff) 9px, color-mix(in srgb, var(--accent) 60%, #fff) 18px)",
        },
      };
    case "underline":
      return {
        track: { borderRadius: 999, background: "rgba(255,255,255,0.15)" },
        fill: { borderRadius: 999, background: "var(--accent)" },
      };
    case "pill":
    default:
      return {
        track: { borderRadius: 999, background: "rgba(255,255,255,0.12)" },
        fill: {
          borderRadius: 999,
          background: "linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 65%, #fff))",
        },
      };
  }
}

export interface ProgressPreset {
  key: string;
  name: string;
  variant: ProgressVariant;
}

export const PROGRESS_PRESETS: ProgressPreset[] = PROGRESS_STYLES.map((style) => ({
  key: style.key,
  name: style.name,
  variant: style.key,
}));

/** Build a pre-styled progress bar (null when the key is unknown). */
export function buildProgressPreset(key: string): ElementNode | null {
  const preset = PROGRESS_PRESETS.find((p) => p.key === key);
  if (!preset) return null;
  const node = createElementNode("progressBar", {
    label: "Goal progress",
    value: 72,
    showPercent: true,
    height: preset.variant === "underline" ? 6 : 12,
    variant: preset.variant,
  });
  node.name = `Progress Bar · ${preset.name}`;
  return node;
}
