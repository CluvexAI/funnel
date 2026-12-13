// AI Meeting rooms: the relay servers browsers use when a direct call is blocked. Cloudflare's TURN service hands out short-lived logins
// (CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN); ROOM_TURN_URLS/USER/PASS is a fixed relay of your own. Free public STUN is always included.
// The API token never leaves the server: browsers only get the temporary login.

export interface IceServer { urls: string | string[]; username?: string; credential?: string }
type Env = Record<string, string | undefined>;
type F = typeof fetch;
const STUN: IceServer = { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] };
const TTL_S = 6 * 3600, REUSE_MS = 3 * 3600_000;
let cached: { at: number; key: string; servers: IceServer[] } | null = null;

function fixed(env: Env): IceServer[] {
  const urls = (env.ROOM_TURN_URLS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return urls.length ? [{ urls, username: env.ROOM_TURN_USER ?? "", credential: env.ROOM_TURN_PASS ?? "" }] : [];
}
/** Reads either answer shape Cloudflare uses ({iceServers:[…]} or {iceServers:{…}}); keeps only well-formed entries. */
export function readIceServers(body: unknown): IceServer[] {
  const raw = (body as { iceServers?: unknown } | null)?.iceServers;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: IceServer[] = [];
  for (const e of list as { urls?: unknown; username?: unknown; credential?: unknown }[]) {
    const urls = typeof e?.urls === "string" ? [e.urls] : Array.isArray(e?.urls) ? e.urls.filter((u): u is string => typeof u === "string") : [];
    if (!urls.length || !urls.every((u) => /^(stun|turn|turns):/i.test(u))) continue;
    out.push({ urls, ...(typeof e.username === "string" ? { username: e.username } : {}), ...(typeof e.credential === "string" ? { credential: e.credential } : {}) });
  }
  return out;
}

/** The servers for one browser to use. Never throws: when Cloudflare cannot be reached the room still works on STUN (and a fixed relay, if set). */
export async function iceServers(env: Env = process.env, f: F = fetch, now = Date.now()): Promise<IceServer[]> {
  const id = (env.CLOUDFLARE_TURN_KEY_ID ?? "").trim(), token = (env.CLOUDFLARE_TURN_API_TOKEN ?? "").trim();
  const base = [STUN, ...fixed(env)];
  if (!id || !token) return base;
  if (cached && cached.key === id && now - cached.at < REUSE_MS) return [...base, ...cached.servers];
  try {
    const r = await f(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ ttl: TTL_S }), signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return base;
    const servers = readIceServers(await r.json()).filter((s) => s.username); // the TURN entry; STUN is added above
    if (!servers.length) return base;
    cached = { at: now, key: id, servers };
    return [...base, ...servers];
  } catch { return base; }
}
export const turnConfigured = (env: Env = process.env): boolean => Boolean((env.CLOUDFLARE_TURN_KEY_ID ?? "").trim() && (env.CLOUDFLARE_TURN_API_TOKEN ?? "").trim()) || fixed(env).length > 0;
export const resetTurnCache = (): void => { cached = null; };
