// AI Voice Assistant (Tool Library) is the Dograh voice-agent platform (e:\Adoll\dograh-voice-agent), run as its own app next to Cluvex:
//   - the UI (Next.js, default http://localhost:3011) is shown in a frame on /ai-voice-assistant;
//   - the API (FastAPI, default http://localhost:8000) is what the UI talks to; it is checked and started with it.
// Addresses come from the server's environment (DOGRAH_UI_URL, DOGRAH_API_URL), never from a request.

export const DEFAULT_UI_URL = "http://localhost:3011";
export const DEFAULT_API_URL = "http://localhost:8000";
export const UI_PORT = 3011;
export const API_PORT = 8000;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type Origin = { ok: true; origin: string; local: boolean } | { ok: false; error: string };

/** An origin from an env value: https, or http on this computer only; no sign-in details, no path. */
export function parseOrigin(raw: string, name: string): Origin {
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, error: `${name} is not a web address.` }; }
  const local = LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return { ok: false, error: `${name} must be https (http is allowed only for localhost).` };
  if (url.username || url.password) return { ok: false, error: `${name} must not contain a user name or password.` };
  if ((url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return { ok: false, error: `${name} must be just the address, for example https://voice.example.com.` };
  return { ok: true, origin: url.origin, local };
}

export const dograhUi = (env: NodeJS.ProcessEnv = process.env): Origin => parseOrigin((env.DOGRAH_UI_URL ?? "").trim() || DEFAULT_UI_URL, "DOGRAH_UI_URL");
export const dograhApi = (env: NodeJS.ProcessEnv = process.env): Origin => parseOrigin((env.DOGRAH_API_URL ?? "").trim() || DEFAULT_API_URL, "DOGRAH_API_URL");

export interface DograhStatus {
  configured: boolean;
  /** The UI's address, when valid. The browser frames this one. */
  url: string;
  uiUp: boolean;
  apiUp: boolean;
  up: boolean;
  reason: string;
  local: boolean;
}

async function ping(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<boolean> {
  try {
    const res = await fetchImpl(url, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    // A redirect (to sign-in) still means the app is answering.
    return res.ok || (res.status >= 300 && res.status < 400);
  } catch { return false; }
}

/** Is Dograh answering: its API health check and its UI? Never throws. */
export async function checkDograh(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, timeoutMs = 3000): Promise<DograhStatus> {
  const ui = dograhUi(env);
  const api = dograhApi(env);
  if (!ui.ok) return { configured: false, url: "", uiUp: false, apiUp: false, up: false, reason: ui.error, local: false };
  if (!api.ok) return { configured: false, url: "", uiUp: false, apiUp: false, up: false, reason: api.error, local: false };
  const [uiUp, apiUp] = await Promise.all([ping(ui.origin, fetchImpl, timeoutMs), ping(`${api.origin}/api/v1/health`, fetchImpl, timeoutMs)]);
  const local = ui.local && api.local;
  const up = uiUp && apiUp;
  const reason = up ? "" : !apiUp && !uiUp ? "The voice assistant is not running yet." : !apiUp ? "The voice assistant's server is not running yet." : "The voice assistant's screen is not running yet.";
  return { configured: true, url: ui.origin, uiUp, apiUp, up, reason, local };
}

const warmed = new Set<string>();
const WARM_PAGES = ["/after-sign-in", "/workflow", "/telephony-configurations"];

/** Dograh's dev server compiles each page the first time it is asked for it (minutes, the first time). Ask once, in the background, so the person's first open is quick. */
export function warmDograh(origin: string, cookie: string): void {
  for (const p of WARM_PAGES) {
    if (warmed.has(origin + p)) continue;
    warmed.add(origin + p);
    fetch(origin + p, { headers: { cookie }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(300_000) }).then((r) => r.arrayBuffer()).catch(() => warmed.delete(origin + p));
  }
}
