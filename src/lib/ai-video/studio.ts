// AI Video Creation (Tool Library) is the Open-Higgsfield studio (https://github.com/TechBeme/open-higgsfield, MIT), run as its own app next to this one:
//   - it keeps its own provider connections, models, gallery and media (Magnific, Google AI Studio, Vertex AI, Vercel AI Gateway, ToAPIs, Runware);
//   - it has no login and one shared workspace, and it refuses to be shown inside another page (frame-ancestors 'none'), so Cluvex does not frame it.
// Cluvex runs it as a sidecar (lib/ai-video/supervisor.ts) and shows it under /ai-video/studio through a same-domain forwarder, so there is nothing to connect or open.
// Where it runs is OPEN_HIGGSFIELD_URL (an origin, nothing else); that address is only ever used by the server.
// Server-side helpers: the address is read from the environment, never from a request.

// "localhost", not 127.0.0.1: the studio is started as "localhost" (its Next dev server names itself that way in page rewrites; 127.0.0.1 made it proxy to itself and fail).
export const DEFAULT_STUDIO_URL = "http://localhost:3010";
export const STUDIO_PORT = 3010;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type StudioOrigin = { ok: true; origin: string; local: boolean } | { ok: false; error: string };

/** The studio's address from OPEN_HIGGSFIELD_URL: an origin ("https://studio.example.com"), http only on this computer, no sign-in details and no path. */
export function studioOrigin(env: NodeJS.ProcessEnv = process.env): StudioOrigin {
  const raw = (env.OPEN_HIGGSFIELD_URL ?? "").trim() || DEFAULT_STUDIO_URL;
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, error: "OPEN_HIGGSFIELD_URL is not a web address." }; }
  const local = LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return { ok: false, error: "OPEN_HIGGSFIELD_URL must be https (http is allowed only for localhost)." };
  if (url.username || url.password) return { ok: false, error: "OPEN_HIGGSFIELD_URL must not contain a user name or password." };
  if ((url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return { ok: false, error: "OPEN_HIGGSFIELD_URL must be just the address, for example https://studio.example.com." };
  return { ok: true, origin: url.origin, local };
}

export interface StudioStatus {
  configured: boolean;
  /** The studio's address, when it is a valid one. */
  url: string;
  /** True when the studio answered its health check. */
  up: boolean;
  /** Why it could not be reached, in plain words. */
  reason: string;
  /** The studio runs on this computer: Cluvex can tell how to start it. */
  local: boolean;
}

/** Asks the studio's health check (GET /ai-video/studio/api/health -> {"status":"alive"}). Never throws. */
export async function checkStudio(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, timeoutMs = 3000): Promise<StudioStatus> {
  const o = studioOrigin(env);
  if (!o.ok) return { configured: false, url: "", up: false, reason: o.error, local: false };
  const base = { configured: true, url: o.origin, local: o.local };
  try {
    const res = await fetchImpl(`${o.origin}${STUDIO_BASE}/api/health`, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ...base, up: false, reason: `The studio answered ${res.status}.` };
    const j = (await res.json().catch(() => null)) as { status?: unknown } | null;
    return j?.status === "alive" ? { ...base, up: true, reason: "" } : { ...base, up: false, reason: "That address answered, but it is not the Open-Higgsfield studio." };
  } catch {
    return { ...base, up: false, reason: o.local ? "The studio is not running on this computer yet." : "The studio did not answer. Check that it is running and that its address is right." };
  }
}

/** Where the studio is shown: under Cluvex's own address. The browser never sees the studio's own origin; app/(console)/ai-video/studio forwards to it. */
export const STUDIO_BASE = "/ai-video/studio";

/** The studio's pages, on Cluvex's own domain. */
export const studioLinks = (): { studio: string; providers: string } => ({ studio: `${STUDIO_BASE}/en`, providers: `${STUDIO_BASE}/en/settings` });
