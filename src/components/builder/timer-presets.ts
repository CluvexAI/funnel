/**
 * Countdown timer presets (Countdown Timers library) — visual variants for the
 * countdown / minute / day timer widgets.
 */
import type { CSSProperties } from "react";
import { createElementNode, type ElementNode } from "./model";

export type TimerVariant = "boxes" | "solid" | "outline" | "minimal";

export const TIMER_STYLES: Array<{ key: TimerVariant; name: string }> = [
  { key: "boxes", name: "Boxes" },
  { key: "solid", name: "Solid" },
  { key: "outline", name: "Outline" },
  { key: "minimal", name: "Minimal" },
];

/** Per-variant chrome for one timer unit box (values inherit its colour). */
export function timerBoxStyle(variant: TimerVariant): CSSProperties {
  switch (variant) {
    case "solid":
      return {
        borderRadius: 12,
        background: "var(--accent)",
        border: "none",
        color: "var(--btn-text)",
        boxShadow: "0 10px 24px color-mix(in srgb, var(--accent) 35%, transparent)",
      };
    case "outline":
      return {
        borderRadius: 12,
        background: "transparent",
        border: "1px solid var(--accent)",
        color: "var(--text)",
      };
    case "minimal":
      return {
        borderRadius: 0,
        background: "transparent",
        border: "none",
        color: "var(--text)",
      };
    case "boxes":
    default:
      return {
        borderRadius: 12,
        background: "linear-gradient(160deg, color-mix(in srgb, var(--accent) 22%, transparent), rgba(255,255,255,0.05))",
        border: "1px solid rgba(255,255,255,0.12)",
        color: "var(--text)",
      };
  }
}

export interface TimerPreset {
  key: string;
  name: string;
  kind: "countdown" | "minute" | "day";
  variant: TimerVariant;
}

export const TIMER_PRESETS: TimerPreset[] = [
  { key: "boxes", name: "Countdown · Boxes", kind: "countdown", variant: "boxes" },
  { key: "solid", name: "Countdown · Solid", kind: "countdown", variant: "solid" },
  { key: "outline", name: "Countdown · Outline", kind: "countdown", variant: "outline" },
  { key: "minimal", name: "Countdown · Minimal", kind: "countdown", variant: "minimal" },
  { key: "minute", name: "Minute Timer", kind: "minute", variant: "boxes" },
  { key: "day", name: "Day Timer", kind: "day", variant: "boxes" },
];

/** Build a styled timer element from a preset key (null when unknown). */
export function buildTimerPreset(key: string): ElementNode | null {
  const preset = TIMER_PRESETS.find((p) => p.key === key);
  if (!preset) return null;
  const node = createElementNode(
    preset.kind === "minute" ? "minuteTimer" : preset.kind === "day" ? "dayTimer" : "countdown",
    preset.kind === "minute"
      ? { title: "This deal disappears in", minutes: 5, expiredMessage: "Time's up — this deal is gone", variant: preset.variant }
      : preset.kind === "day"
        ? { title: "Launch pricing ends in", days: 2, expiredMessage: "Launch pricing has ended", variant: preset.variant }
        : {
            title: "Offer ends soon — don't miss out",
            targetDate: "",
            expiredMessage: "This offer has expired",
            variant: preset.variant,
          },
  );
  node.name = preset.name;
  return node;
}
