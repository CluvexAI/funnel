// Pure Link-in-Bio definitions shared by the server store and the editor page (no Node imports here).

export type ThemeKey = "midnight" | "light" | "ocean" | "sunset";

export interface BioLink { id: string; title: string; url: string; enabled: boolean; clicks: number }
export interface BioPage {
  id: string;
  slug: string;
  name: string;
  bio: string;
  avatarUrl: string;
  theme: ThemeKey;
  published: boolean;
  links: BioLink[];
  views: number;
  createdAt: number;
  updatedAt: number;
}

export const THEMES: Record<ThemeKey, { label: string; bg: string; card: string; text: string; accent: string }> = {
  midnight: { label: "Midnight", bg: "#0b0b12", card: "#171722", text: "#f5f5fa", accent: "#ec4899" },
  light: { label: "Light", bg: "#f6f6f9", card: "#ffffff", text: "#15151f", accent: "#7c3aed" },
  ocean: { label: "Ocean", bg: "#06202e", card: "#0d3248", text: "#eaf6fb", accent: "#22d3ee" },
  sunset: { label: "Sunset", bg: "#2a0f1a", card: "#43192a", text: "#fff1ea", accent: "#fb923c" },
};

/** Only links a visitor can safely follow: web, mail, phone, WhatsApp. Never javascript:, data:, file:… */
export function safeLinkUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v || v.length > 2000) return null;
  if (/^(mailto:[^\s@]+@[^\s@]+|tel:\+?[\d\s()-]{5,20})$/i.test(v)) return v;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    if ((u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") && !u.username && !u.password) return u.toString();
  } catch { /* invalid */ }
  return null;
}

/** Avatars: an https image URL or one of our own uploads. */
export function safeAvatarUrl(raw: string): string {
  const v = raw.trim();
  if (/^\/api\/uploads\/[\w.-]+$/.test(v)) return v;
  try { const u = new URL(v); return u.protocol === "https:" && !u.username ? u.toString() : ""; } catch { return ""; }
}

export function slugify(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

