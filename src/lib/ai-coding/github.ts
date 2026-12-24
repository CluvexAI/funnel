// GitHub for the AI Coding Agent, with EACH RESELLER'S OWN authorisation, through a GitHub APP (not a classic OAuth app).
// A GitHub App has no all-repositories permission: it can only touch the repositories the reseller chooses when they
// install it, and only "Contents" (read and write). The platform never holds a GitHub token of its own. Each reseller's
// token is kept encrypted, per workspace. Pushing uses GitHub's web API (blobs, tree, commit), so the runner needs no git
// and no shell. Nothing here runs code. A GitHub App cannot create repositories: the reseller makes an empty one on GitHub
// and installs the app on it.
//   AI_CODING_GITHUB_CLIENT_ID, AI_CODING_GITHUB_CLIENT_SECRET   the GitHub App's client id and a client secret
//   AI_CODING_GITHUB_REDIRECT                                    the app's callback URL (/api/ai-coding/github/callback)
//   AI_CODING_GITHUB_APP_SLUG                                    optional: the app's URL name, for the "add repositories" link

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { makeCipher } from "@/lib/security/secrets";
import { ambientDoc } from "@/lib/workspace-context";
import { runnerConfig } from "./config";

const cipher = makeCipher("cluvex-ai-coding-github-v1", ["AI_CODING_KEY_SECRET", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);
const io = ambientDoc("ai-coding-github", "AI_CODING_GITHUB_STORE_PATH", "ai-coding-github.json");
const API = "https://api.github.com";
const HEADERS = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "cluvex-ai-coding" };

export const LIMITS = { files: 200, fileBytes: 5_000_000, totalBytes: 20_000_000, repos: 100 } as const;
export type Fetcher = typeof fetch;

export interface GithubConfig { clientId: string; clientSecret: string; redirect: string; slug: string | null }
export function githubConfig(env: NodeJS.ProcessEnv = process.env): GithubConfig | null {
  const clientId = (env.AI_CODING_GITHUB_CLIENT_ID ?? "").trim();
  const clientSecret = (env.AI_CODING_GITHUB_CLIENT_SECRET ?? "").trim();
  const redirect = (env.AI_CODING_GITHUB_REDIRECT ?? "").trim();
  const slug = (env.AI_CODING_GITHUB_APP_SLUG ?? "").trim();
  try { if (!clientId || !clientSecret || !/^https?:$/.test(new URL(redirect).protocol)) return null; } catch { return null; }
  return { clientId, clientSecret, redirect, slug: /^[A-Za-z0-9-]{1,60}$/.test(slug) ? slug : null };
}
/** Where a reseller adds or removes the repositories the app may touch. */
export const installUrl = (): string | null => { const s = githubConfig()?.slug; return s ? `https://github.com/apps/${s}/installations/new` : null; };

// ── The connection (per workspace) ───────────────────────────────────────────────────────────────────────────────────
interface Stored { login: string; token: string; refresh?: string; expiresAt?: number; connectedAt: number; pushed?: Record<string, string[]> }
const read = (): Stored | null => {
  const raw = io.read() as Partial<Stored> | null;
  return raw && typeof raw.login === "string" && typeof raw.token === "string"
    ? { login: raw.login, token: raw.token, refresh: raw.refresh, expiresAt: raw.expiresAt, connectedAt: Number(raw.connectedAt) || 0, pushed: raw.pushed && typeof raw.pushed === "object" ? raw.pushed : {} }
    : null;
};
export const status = (): { connected: boolean; login?: string } => { const s = read(); return s ? { connected: true, login: s.login } : { connected: false }; };
export const disconnect = (): void => io.write({});

/** GitHub's reply to a sign-in or a refresh, as what we keep. Tokens that expire come with a refresh token. */
function sealTokens(reply: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown }, now: number): Pick<Stored, "token" | "refresh" | "expiresAt"> | null {
  if (typeof reply.access_token !== "string" || !reply.access_token) return null;
  return {
    token: cipher.encrypt(reply.access_token),
    refresh: typeof reply.refresh_token === "string" && reply.refresh_token ? cipher.encrypt(reply.refresh_token) : undefined,
    expiresAt: typeof reply.expires_in === "number" && reply.expires_in > 0 ? now + reply.expires_in * 1000 : undefined,
  };
}

/** A token that works now: refreshes it first when it has (nearly) expired. Null when there is none to use. */
async function liveToken(fetcher: Fetcher, now = Date.now()): Promise<string | null> {
  const s = read();
  if (!s) return null;
  try {
    if (!s.expiresAt || s.expiresAt - 60_000 > now) return cipher.decrypt(s.token);
    const cfg = githubConfig();
    if (!cfg || !s.refresh) { disconnect(); return null; }
    const res = await fetcher("https://github.com/login/oauth/access_token", {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json", "user-agent": HEADERS["user-agent"] },
      body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: "refresh_token", refresh_token: cipher.decrypt(s.refresh) }), signal: AbortSignal.timeout(15_000),
    });
    const sealed = sealTokens((await res.json().catch(() => ({}))) as Record<string, unknown>, now);
    if (!sealed) { disconnect(); return null; } // the refresh was refused: the reseller must connect again
    io.write({ ...s, ...sealed });
    return cipher.decrypt(sealed.token);
  } catch { return null; }
}

// ── Signing in ───────────────────────────────────────────────────────────────────────────────────────────────────────
const STATE_TTL_MS = 10 * 60_000;
const stateMac = (body: string): string => {
  const secret = runnerConfig()?.secret ?? "";
  return createHmac("sha256", createHmac("sha256", secret).update("ai-coding-github-state").digest()).update(body).digest("base64url");
};
export interface Who { ws: string | null; userId: string | null }

/** No "scope": a GitHub App's access is set by its own permissions and by the repositories it is installed on. */
export function authorizeUrl(who: Who, now = Date.now()): string | null {
  const cfg = githubConfig();
  if (!cfg || !runnerConfig()) return null;
  const body = Buffer.from(JSON.stringify({ ws: who.ws ?? "agency", u: who.userId ?? "owner", exp: now + STATE_TTL_MS, n: randomBytes(8).toString("hex") })).toString("base64url");
  const q = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: cfg.redirect, state: `${body}.${stateMac(body)}`, allow_signup: "false" });
  return `https://github.com/login/oauth/authorize?${q}`;
}

/** The state must be one we issued, still fresh, for THIS signed-in workspace and user. */
export function stateMatches(state: string | null, who: Who, now = Date.now()): boolean {
  if (!state || state.length > 600) return false;
  const [body, sig, extra] = state.split(".");
  if (!body || !sig || extra !== undefined) return false;
  const want = Buffer.from(stateMac(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { ws?: string; u?: string; exp?: number };
    return c.exp !== undefined && c.exp >= now && c.ws === (who.ws ?? "agency") && c.u === (who.userId ?? "owner");
  } catch { return false; }
}

export type Done<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number };
const fail = (error: string, status = 502): { ok: false; error: string; status: number } => ({ ok: false, error, status });

export async function connectWithCode(code: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<Done<{ login: string }>> {
  const cfg = githubConfig();
  if (!cfg) return fail("GitHub is not set up.", 503);
  if (!code || code.length > 200) return fail("GitHub did not send a sign-in code.", 400);
  try {
    const t = await fetcher("https://github.com/login/oauth/access_token", {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json", "user-agent": HEADERS["user-agent"] },
      body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: cfg.redirect }), signal: AbortSignal.timeout(15_000),
    });
    const reply = (await t.json().catch(() => ({}))) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
    const sealed = sealTokens(reply, now);
    if (!sealed) return fail("GitHub did not accept the sign-in. Try connecting again.", 400);
    const u = await fetcher(`${API}/user`, { headers: { ...HEADERS, authorization: `Bearer ${reply.access_token as string}` }, signal: AbortSignal.timeout(15_000) });
    const login = ((await u.json().catch(() => ({}))) as { login?: unknown }).login;
    if (!u.ok || typeof login !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(login)) return fail("Could not read your GitHub account.", 502);
    io.write({ login, ...sealed, connectedAt: now, pushed: read()?.pushed ?? {} } satisfies Stored);
    return { ok: true, login };
  } catch { return fail("Could not reach GitHub.", 503); }
}

// ── Which repositories the reseller allowed ──────────────────────────────────────────────────────────────────────────
export const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
export interface Repo { name: string; private: boolean; push: boolean }

async function api<T>(token: string, method: string, path: string, fetcher: Fetcher, body?: object): Promise<{ status: number; data: T }> {
  const res = await fetcher(`${API}${path}`, { method, headers: { ...HEADERS, authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
}

/** The repositories the GitHub App is installed on for this reseller (the only ones a push can reach). */
export async function listRepos(fetcher: Fetcher = fetch): Promise<Done<{ repos: Repo[] }>> {
  const token = await liveToken(fetcher);
  if (!token) return fail("Connect GitHub first.", 409);
  try {
    const inst = await api<{ installations?: { id?: number }[]; message?: string }>(token, "GET", "/user/installations?per_page=30", fetcher);
    if (inst.status === 401) { disconnect(); return fail("GitHub no longer accepts the connection. Connect again.", 401); }
    if (inst.status !== 200) return fail("GitHub did not list your installations. The app must be a GitHub App, not an OAuth app.", 502);
    const repos: Repo[] = [];
    for (const i of inst.data.installations ?? []) {
      if (typeof i.id !== "number" || repos.length >= LIMITS.repos) continue;
      const r = await api<{ repositories?: { full_name?: string; private?: boolean; permissions?: { push?: boolean } }[] }>(token, "GET", `/user/installations/${i.id}/repositories?per_page=100`, fetcher);
      if (r.status !== 200) continue;
      for (const x of r.data.repositories ?? []) {
        if (typeof x.full_name === "string" && REPO.test(x.full_name) && repos.length < LIMITS.repos) repos.push({ name: x.full_name, private: x.private === true, push: x.permissions?.push !== false });
      }
    }
    return { ok: true, repos: repos.sort((a, b) => a.name.localeCompare(b.name)) };
  } catch { return fail("Could not reach GitHub.", 503); }
}

// ── Pushing ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Which project files may go to GitHub: plain relative paths, no hidden folders or files (except .gitignore). */
export function pushable(path: string): boolean {
  if (!path || path.length > 300 || path.includes("\0") || path.includes("\\") || path.startsWith("/")) return false;
  return path.split("/").every((p) => p !== "" && p !== "." && p !== ".." && (!p.startsWith(".") || p === ".gitignore"));
}

export interface PushFile { path: string; /** base64 of the file's exact bytes */ base64: string; bytes: number }
export interface PushInput { projectId: string; repo: string; message: string; files: PushFile[] }
const MAX_MANIFEST = 2000;

export async function pushFiles(input: PushInput, fetcher: Fetcher = fetch): Promise<Done<{ url: string; count: number; deleted: number }>> {
  const me = read();
  if (!me) return fail("Connect GitHub first.", 409);
  if (!REPO.test(input.repo)) return fail("Choose one of your repositories.", 400);
  const files = input.files.filter((f) => pushable(f.path));
  if (!files.length) return fail("There are no files to push.", 400);
  if (files.length > LIMITS.files) return fail(`A push can carry up to ${LIMITS.files} files.`, 413);
  let total = 0;
  for (const f of files) {
    if (f.bytes > LIMITS.fileBytes) return fail(`${f.path} is larger than ${LIMITS.fileBytes / 1_000_000} MB.`, 413);
    total += f.bytes;
  }
  if (total > LIMITS.totalBytes) return fail(`A push can carry up to ${LIMITS.totalBytes / 1_000_000} MB.`, 413);
  const message = input.message.trim().slice(0, 200) || "Update from AI Coding Agent";

  // Only a repository the reseller let the app into, with write access, can be the target
  const allowed = await listRepos(fetcher);
  if (!allowed.ok) return allowed;
  const target = allowed.repos.find((r) => r.name.toLowerCase() === input.repo.toLowerCase());
  if (!target) return fail("The GitHub app is not installed on that repository. Add it with “Add repositories”.", 403);
  if (!target.push) return fail("The GitHub app can only read that repository. Give it write access to Contents.", 403);
  const repo = target.name;

  const token = await liveToken(fetcher);
  if (!token) return fail("GitHub no longer accepts the connection. Connect again.", 401);
  try {
    const info = await api<{ default_branch?: string }>(token, "GET", `/repos/${repo}`, fetcher);
    if (info.status === 401) { disconnect(); return fail("GitHub no longer accepts the connection. Connect again.", 401); }
    if (info.status !== 200) return fail("GitHub could not open that repository.", 502);
    const branch = info.data.default_branch || "main";

    const ref = await api<{ object?: { sha?: string } }>(token, "GET", `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, fetcher);
    const baseSha = ref.data.object?.sha;
    if (ref.status !== 200 || !baseSha) return fail("That repository is empty. Add a first commit on GitHub (for example a README), then push.", 409);
    const base = await api<{ tree?: { sha?: string } }>(token, "GET", `/repos/${repo}/git/commits/${baseSha}`, fetcher);
    const baseTree = base.data.tree?.sha;
    if (base.status !== 200 || !baseTree) return fail("GitHub could not read the repository.", 502);

    const entries: { path: string; mode: "100644"; type: "blob"; sha: string | null }[] = [];
    for (let i = 0; i < files.length; i += 4) {
      const batch = await Promise.all(files.slice(i, i + 4).map(async (f) => {
        const b = await api<{ sha?: string }>(token, "POST", `/repos/${repo}/git/blobs`, fetcher, { content: f.base64, encoding: "base64" });
        return b.status === 201 && b.data.sha ? { path: f.path, mode: "100644" as const, type: "blob" as const, sha: b.data.sha } : null;
      }));
      if (batch.some((x) => !x)) return fail("GitHub did not accept one of the files.", 502);
      entries.push(...(batch as typeof entries));
    }

    // Files this project pushed here before and has since removed are removed from the repository too. Only those: a file
    // someone added on GitHub, or the README, is never touched.
    const key = `${input.projectId}|${repo.toLowerCase()}`;
    const now = new Set(files.map((f) => f.path));
    const earlier = (me.pushed?.[key] ?? []).filter((p) => !now.has(p));
    let deleted = 0;
    if (earlier.length) {
      const existing = await api<{ tree?: { path?: string; type?: string }[]; truncated?: boolean }>(token, "GET", `/repos/${repo}/git/trees/${baseTree}?recursive=1`, fetcher);
      if (existing.status === 200 && existing.data.truncated !== true) {
        const there = new Set((existing.data.tree ?? []).filter((t) => t.type === "blob").map((t) => t.path));
        for (const path of earlier) if (there.has(path)) { entries.push({ path, mode: "100644", type: "blob", sha: null }); deleted += 1; }
      }
    }

    const t = await api<{ sha?: string }>(token, "POST", `/repos/${repo}/git/trees`, fetcher, { base_tree: baseTree, tree: entries });
    if (t.status !== 201 || !t.data.sha) return fail("GitHub could not build the commit.", 502);
    const c = await api<{ sha?: string }>(token, "POST", `/repos/${repo}/git/commits`, fetcher, { message, tree: t.data.sha, parents: [baseSha] });
    if (c.status !== 201 || !c.data.sha) return fail("GitHub could not create the commit.", 502);
    const u = await api(token, "PATCH", `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, fetcher, { sha: c.data.sha, force: false });
    if (u.status !== 200) return fail("GitHub could not update the branch (someone may have pushed meanwhile). Try again.", 409);

    const fresh = read();
    if (fresh) {
      const pushed = { ...(fresh.pushed ?? {}), [key]: files.map((f) => f.path).slice(0, MAX_MANIFEST) };
      const keys = Object.keys(pushed);
      for (const old of keys.slice(0, Math.max(0, keys.length - 50))) delete pushed[old]; // keep the most recent 50 projects
      io.write({ ...fresh, pushed });
    }
    return { ok: true, url: `https://github.com/${repo}`, count: files.length, deleted };
  } catch {
    return fail("Could not reach GitHub.", 503);
  }
}
