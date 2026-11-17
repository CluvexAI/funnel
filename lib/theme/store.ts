// The published dashboard theme (Admin Settings → Branding): one document, edited as a draft and published on purpose, with the last 20
// published versions kept for rollback. Admin-only to change; the published CSS is readable by every signed-in console (see /api/theme).
import { docIO } from "@/lib/insforge/doc-store";
import { checksum, themeCss, type Aurora } from "./engine";
import { ACCENT_PRESETS, DEFAULT_ACCENT, DEFAULT_DARK_SCHEME_ID, DEFAULT_LIGHT_SCHEME_ID, DEFAULT_SCHEME_ID, SCHEMES, schemeById } from "./schemes";
import { safeHex } from "./engine";

export interface ThemeConfig {
  mode: "fixed" | "system";
  scheme: string; dark: string; light: string;
  accent: string;
  aurora: Aurora;
}
export interface ThemeVersion { id: string; at: string; by: string; note: string; config: ThemeConfig }
export interface ThemeState { published: ThemeConfig | null; draft: ThemeConfig | null; versions: ThemeVersion[]; updatedAt: string }

/** Midnight + pink: what the console has always looked like. */
export const DEFAULT_CONFIG: ThemeConfig = { mode: "fixed", scheme: DEFAULT_SCHEME_ID, dark: DEFAULT_DARK_SCHEME_ID, light: DEFAULT_LIGHT_SCHEME_ID, accent: DEFAULT_ACCENT, aurora: "off" };
export const MAX_VERSIONS = 20;

const io = docIO("dashboard-theme", "DASHBOARD_THEME_STORE_PATH", "dashboard-theme-store.json");

/** Clean any input into a valid config: unknown ids and colours fall back to the defaults. */
export function sanitizeConfig(raw: unknown): ThemeConfig {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const id = (v: unknown, mode: "dark" | "light" | null, fb: string) => { const sc = schemeById(v); return sc && (!mode || sc.mode === mode) ? sc.id : fb; };
  return {
    mode: s.mode === "system" ? "system" : "fixed",
    scheme: id(s.scheme, null, DEFAULT_SCHEME_ID),
    dark: id(s.dark, "dark", DEFAULT_DARK_SCHEME_ID),
    light: id(s.light, "light", DEFAULT_LIGHT_SCHEME_ID),
    accent: safeHex(s.accent) || DEFAULT_ACCENT,
    aurora: s.aurora === "subtle" || s.aurora === "normal" ? s.aurora : "off",
  };
}

function load(): ThemeState {
  let raw: unknown = null;
  try { raw = io.read(); } catch { /* fall through to the default */ }
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<ThemeState>;
  return {
    published: s.published ? sanitizeConfig(s.published) : null,
    draft: s.draft ? sanitizeConfig(s.draft) : null,
    versions: Array.isArray(s.versions) ? s.versions.slice(0, MAX_VERSIONS).map((v) => ({ id: String(v.id), at: String(v.at), by: String(v.by), note: String(v.note ?? ""), config: sanitizeConfig(v.config) })) : [],
    updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : "",
  };
}
const save = (s: ThemeState): ThemeState => { s.updatedAt = new Date().toISOString(); io.write(s); return s; };

export const getThemeState = (): ThemeState => load();
export const activeConfig = (s: ThemeState = load()): ThemeConfig => s.published ?? DEFAULT_CONFIG;

export function saveDraft(config: unknown): ThemeState { const s = load(); s.draft = sanitizeConfig(config); return save(s); }
export function discardDraft(): ThemeState { const s = load(); s.draft = null; return save(s); }

function pushVersion(s: ThemeState, config: ThemeConfig, by: string, note: string): void {
  s.versions = [{ id: `tv_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), by, note, config }, ...s.versions].slice(0, MAX_VERSIONS);
}
/** Publishes the draft (or the given config) and keeps it in the history. */
export function publish(by: string, note: string, config?: unknown): ThemeState {
  const s = load();
  const next = config ? sanitizeConfig(config) : s.draft;
  if (!next) return s;
  s.published = next; s.draft = null;
  pushVersion(s, next, by, note || "Published");
  return save(s);
}
export function rollback(versionId: string, by: string): ThemeState | null {
  const s = load();
  const v = s.versions.find((x) => x.id === versionId);
  if (!v) return null;
  s.published = v.config; s.draft = null;
  pushVersion(s, v.config, by, `Rolled back to ${v.at.slice(0, 10)}`);
  return save(s);
}
export function resetToDefault(by: string): ThemeState {
  const s = load();
  s.published = { ...DEFAULT_CONFIG }; s.draft = null;
  pushVersion(s, s.published, by, "Reset to default (Midnight + pink)");
  return save(s);
}

/** The CSS for a config (ids resolved to schemes). */
export function cssFor(config: ThemeConfig): { css: string; etag: string } {
  const pick = (id: string, fb: string) => schemeById(id) ?? schemeById(fb) ?? SCHEMES[0];
  const { css } = themeCss({ mode: config.mode, scheme: pick(config.scheme, DEFAULT_SCHEME_ID), dark: pick(config.dark, DEFAULT_DARK_SCHEME_ID), light: pick(config.light, DEFAULT_LIGHT_SCHEME_ID), accent: config.accent, aurora: config.aurora });
  return { css, etag: checksum(css + (config.scheme ? "" : "")) };
}
export { ACCENT_PRESETS };
