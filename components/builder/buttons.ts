/**
 * Button style presets for the "Buttons" library — each inserts a Button element
 * pre-styled like the gallery tile.
 */
import { createElementNode, type ElementNode, type NodeStyle } from "./model";

export interface ButtonPreset {
  key: string;
  name: string;
  styles: NodeStyle;
}

export const BUTTON_PRESETS: ButtonPreset[] = [
  {
    key: "solid-bar",
    name: "Solid bar",
    styles: { background: "#2563EB", color: "#ffffff", width: "100%", border: "none", borderRadius: "6px", padding: "14px 20px", fontWeight: "800" },
  },
  {
    key: "solid-dark",
    name: "Dark",
    styles: { background: "#0B0B0F", color: "#ffffff", border: "none", borderRadius: "8px", padding: "16px 28px", fontWeight: "900", fontSize: "1.1rem" },
  },
  {
    key: "solid-mint",
    name: "Mint",
    styles: { background: "#7BE0AD", color: "#0B0B0F", border: "none", borderRadius: "8px", padding: "16px 28px", fontWeight: "900", fontSize: "1.1rem" },
  },
  {
    key: "outline-light",
    name: "Outline light",
    styles: {
      background: "transparent",
      color: "var(--text)",
      border: "1px solid color-mix(in srgb, var(--text) 35%, transparent)",
      borderRadius: "8px",
      padding: "14px 26px",
      fontWeight: "800",
    },
  },
  {
    key: "outline-accent",
    name: "Outline accent",
    styles: { background: "#ffffff", color: "#2563EB", border: "1px solid #2563EB", borderRadius: "8px", padding: "14px 26px", fontWeight: "800" },
  },
  {
    key: "outline-dark",
    name: "Outline dark",
    styles: {
      background: "transparent",
      color: "var(--text)",
      border: "1px solid color-mix(in srgb, var(--text) 60%, transparent)",
      borderRadius: "8px",
      padding: "14px 26px",
      fontWeight: "800",
    },
  },
  {
    key: "gradient-accent",
    name: "Gradient accent",
    styles: {
      background: "var(--btn-bg)",
      color: "var(--btn-text)",
      border: "none",
      borderRadius: "999px",
      padding: "14px 30px",
      fontWeight: "800",
    },
  },
  {
    key: "pill",
    name: "Pill",
    styles: {
      background: "var(--accent)",
      color: "var(--btn-text)",
      border: "none",
      borderRadius: "999px",
      padding: "12px 26px",
      fontWeight: "800",
    },
  },
];

/** Build a pre-styled Button element from a preset key (null when unknown). */
export function buildButtonPreset(key: string): ElementNode | null {
  const preset = BUTTON_PRESETS.find((p) => p.key === key);
  if (!preset) return null;
  const node = createElementNode("button", { label: "Button", linkType: "url", url: "#", pageId: "" });
  node.name = "Button";
  node.styles = { desktop: { ...preset.styles } };
  return node;
}
