// AI Video Creation: the studio is shown in Cluvex's own colours. The studio paints its buttons and highlights with --primary (a lime green); the page sets
// that variable inside the frame from Cluvex's accent, so a theme or accent change in Cluvex shows in the studio too. Pure functions, no DOM.

export interface StudioTheme { "--primary": string; "--primary-rgb": string; "--primary-foreground": string }

function parse(color: string): [number, number, number] | null {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split("").map((x) => x + x).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i.exec(c);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])].map((n) => Math.min(255, n)) as [number, number, number];
  return null;
}

/** The studio's colour variables for a Cluvex accent (a #hex or rgb() colour), or null when the accent is not a colour we can read. */
export function studioTheme(accent: string): StudioTheme | null {
  const rgb = parse(accent);
  if (!rgb) return null;
  const [r, g, b] = rgb;
  const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6; // dark text on a light accent, white on a dark one
  return { "--primary": `rgb(${r}, ${g}, ${b})`, "--primary-rgb": `${r} ${g} ${b}`, "--primary-foreground": light ? "#0b1118" : "#ffffff" };
}
