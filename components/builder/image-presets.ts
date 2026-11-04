/**
 * Image size & shape presets — each inserts an Image element pre-sized and
 * pre-shaped (square / rounded / circle / banner). Shapes are driven by
 * --img-radius and --img-ratio custom properties on the node wrapper, which the
 * Image widget applies to its media and placeholder.
 */
import { createElementNode, type ElementNode, type NodeStyle } from "./model";

export interface ImagePreset {
  key: string;
  name: string;
  styles: NodeStyle;
}

export const IMAGE_PRESETS: ImagePreset[] = [
  {
    key: "square-small",
    name: "Square · Small",
    styles: { width: "160px", "--img-ratio": "1 / 1", "--img-radius": "0px" },
  },
  {
    key: "square-medium",
    name: "Square · Medium",
    styles: { width: "260px", "--img-ratio": "1 / 1", "--img-radius": "0px" },
  },
  {
    key: "rounded-small",
    name: "Rounded · Small",
    styles: { width: "160px", "--img-ratio": "1 / 1", "--img-radius": "18px" },
  },
  {
    key: "rounded-medium",
    name: "Rounded · Medium",
    styles: { width: "280px", "--img-ratio": "4 / 3", "--img-radius": "18px" },
  },
  {
    key: "rounded-large",
    name: "Rounded · Large",
    styles: { width: "420px", "--img-ratio": "16 / 9", "--img-radius": "20px" },
  },
  {
    key: "circle-small",
    name: "Circle · Small",
    styles: { width: "160px", "--img-ratio": "1 / 1", "--img-radius": "50%" },
  },
  {
    key: "circle-large",
    name: "Circle · Large",
    styles: { width: "260px", "--img-ratio": "1 / 1", "--img-radius": "50%" },
  },
  {
    key: "banner",
    name: "Full width · Banner",
    styles: { width: "100%", maxWidth: "100%", "--img-ratio": "21 / 9", "--img-radius": "14px" },
  },
];

/** Build a pre-sized, pre-shaped Image element (null when the key is unknown). */
export function buildImagePreset(key: string): ElementNode | null {
  const preset = IMAGE_PRESETS.find((p) => p.key === key);
  if (!preset) return null;
  const node = createElementNode("image", { url: "", alt: preset.name });
  node.name = preset.name;
  node.styles = { desktop: { ...preset.styles } };
  return node;
}
