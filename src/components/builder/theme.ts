/** Site colour schemes, page fonts and the "which text colour can be read on this?" rule used by Global Styles. */
import type { GlobalStyles } from "./model";

/** The first hex colour in a CSS value (a gradient counts by its first stop), as #rrggbb. */
export function hexOf(value: string | undefined): string | null {
  const m = (value ?? "").match(/#([0-9a-f]{6}|[0-9a-f]{3})\b/i);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return `#${h.toUpperCase()}`;
}

export function isDark(value: string | undefined): boolean {
  const hex = hexOf(value);
  if (!hex) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.32;
}
export const readableOn = (background: string | undefined): string => (isDark(background) ? "#FFFFFF" : "#0F172A");

export const LIGHT_FOUNDATION = { pageBg: "#FFFFFF", text: "#0F172A", heading: "#0F172A", muted: "#475569", border: "#64748B", surface: "#F1F5F9" };
export const DARK_FOUNDATION = { pageBg: "#0B1020", text: "#F4F6FB", heading: "#FFFFFF", muted: "#A8B3C7", border: "#334155", surface: "#161D31" };

export interface ColorScheme { key: string; name: string; primary: string; secondary: string; accent: string }
export const COLOR_SCHEMES: ColorScheme[] = [
  { key: "default", name: "Default", primary: "#2563EB", secondary: "#7C3AED", accent: "#06B6D4" },
  { key: "emerald", name: "Emerald", primary: "#059669", secondary: "#0D9488", accent: "#84CC16" },
  { key: "sunset", name: "Sunset", primary: "#EA580C", secondary: "#DB2777", accent: "#F59E0B" },
  { key: "rose", name: "Rose", primary: "#E11D48", secondary: "#9333EA", accent: "#F472B6" },
  { key: "violet", name: "Violet", primary: "#7C3AED", secondary: "#4F46E5", accent: "#C026D3" },
  { key: "mono", name: "Charcoal", primary: "#111827", secondary: "#374151", accent: "#6B7280" },
];

export const schemePatch = (s: ColorScheme): Partial<GlobalStyles> => ({
  buttonBg: s.primary, buttonText: readableOn(s.primary), secondary: s.secondary, secondaryText: readableOn(s.secondary), accent: s.accent, accentText: readableOn(s.accent),
});

/** Fonts every visitor already has (plus Inter), so a published page never waits for a download. */
export const PAGE_FONTS: Array<{ name: string; stack: string }> = [
  { name: "Inter", stack: "'Inter', 'Segoe UI', system-ui, sans-serif" },
  { name: "System", stack: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
  { name: "Arial", stack: "Arial, Helvetica, sans-serif" },
  { name: "Verdana", stack: "Verdana, Geneva, sans-serif" },
  { name: "Trebuchet", stack: "'Trebuchet MS', 'Segoe UI', sans-serif" },
  { name: "Georgia", stack: "Georgia, 'Times New Roman', serif" },
  { name: "Palatino", stack: "'Palatino Linotype', 'Book Antiqua', Palatino, serif" },
  { name: "Courier", stack: "'Courier New', Courier, monospace" },
];
