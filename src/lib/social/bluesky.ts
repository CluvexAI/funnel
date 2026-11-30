// Social Media app: Bluesky (AT Protocol). No app registration or review: the account is connected with its handle and an App Password (never the main password).
// Only the tokens are kept (encrypted): the app password itself is used once and thrown away. Calls go to the account's home server (bsky.social).

const PDS = "https://bsky.social";

export class BlueskyError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}

type Fetcher = typeof fetch;

export interface BlueskySession { did: string; handle: string; accessJwt: string; refreshJwt: string }

/** "@Alice.bsky.social" -> "alice.bsky.social". Returns "" when it cannot be a handle. */
export function cleanHandle(input: string): string {
  const h = input.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h) && h.length <= 253 ? h : "";
}

/** An app password looks like xxxx-xxxx-xxxx-xxxx. */
export const looksLikeAppPassword = (p: string): boolean => /^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/i.test(p.trim());

async function xrpc<T>(path: string, init: { method?: string; token?: string; body?: unknown; query?: Record<string, string | string[]> } = {}, fetcher: Fetcher = fetch): Promise<T> {
  const url = new URL(`${PDS}/xrpc/${path}`);
  for (const [k, v] of Object.entries(init.query ?? {})) for (const x of Array.isArray(v) ? v : [v]) url.searchParams.append(k, x);
  let res: Response;
  try {
    res = await fetcher(url, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { ...(init.body === undefined ? {} : { "Content-Type": "application/json" }), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch { throw new BlueskyError("Could not reach Bluesky. Try again in a moment."); }
  const j = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) {
    if (j.error === "AuthenticationRequired" || res.status === 401) throw new BlueskyError("Bluesky did not accept this handle and app password.", 401);
    if (j.error === "ExpiredToken" || j.error === "InvalidToken") throw new BlueskyError("The Bluesky session ended. Reconnect the account.", 401);
    throw new BlueskyError(j.message ? `Bluesky: ${j.message}`.slice(0, 160) : `Bluesky answered HTTP ${res.status}.`, res.status);
  }
  return j;
}

export const createSession = (handle: string, appPassword: string, fetcher?: Fetcher) =>
  xrpc<BlueskySession>("com.atproto.server.createSession", { body: { identifier: handle, password: appPassword.trim() } }, fetcher);

export const refreshSession = (refreshJwt: string, fetcher?: Fetcher) =>
  xrpc<BlueskySession>("com.atproto.server.refreshSession", { method: "POST", token: refreshJwt }, fetcher);

/** A post: the text, with the link (if any) added at the end. Bluesky allows 300 characters. */
export function postText(caption: string, link: string): string {
  return [caption.trim(), link.trim()].filter(Boolean).join("\n\n").slice(0, 300);
}

/** The link in the text becomes a clickable link (facets use byte offsets in UTF-8). */
function facets(text: string): { index: { byteStart: number; byteEnd: number }; features: { $type: string; uri: string }[] }[] {
  const out: ReturnType<typeof facets> = [];
  const enc = new TextEncoder();
  for (const m of text.matchAll(/https?:\/\/[^\s]+/g)) {
    const start = enc.encode(text.slice(0, m.index)).length;
    out.push({ index: { byteStart: start, byteEnd: start + enc.encode(m[0]).length }, features: [{ $type: "app.bsky.richtext.facet#link", uri: m[0] }] });
  }
  return out;
}

export async function publishPost(session: Pick<BlueskySession, "did" | "handle" | "accessJwt">, caption: string, link: string, fetcher?: Fetcher): Promise<{ externalId: string; permalink: string; cid: string }> {
  const text = postText(caption, link);
  if (!text) throw new BlueskyError("A Bluesky post needs some text.");
  const f = facets(text);
  const r = await xrpc<{ uri: string; cid: string }>("com.atproto.repo.createRecord", {
    token: session.accessJwt,
    body: { repo: session.did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text, createdAt: new Date().toISOString(), ...(f.length ? { facets: f } : {}) } },
  }, fetcher);
  return { externalId: r.uri, permalink: `https://bsky.app/profile/${session.handle}/post/${r.uri.split("/").pop()}`, cid: r.cid };
}

/** A reply under one of our posts (used for the first comment). */
export async function replyTo(session: Pick<BlueskySession, "did" | "accessJwt">, parent: { uri: string; cid: string }, text: string, fetcher?: Fetcher): Promise<void> {
  const body = text.trim().slice(0, 300);
  if (!body) return;
  await xrpc("com.atproto.repo.createRecord", {
    token: session.accessJwt,
    body: { repo: session.did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text: body, createdAt: new Date().toISOString(), reply: { root: parent, parent } } },
  }, fetcher);
}

export interface BlueskyCounts { likes: number; replies: number; reposts: number }

/** Likes, replies and reposts of up to 25 posts (by at:// uri). */
export async function postCounts(accessJwt: string, uris: string[], fetcher?: Fetcher): Promise<Map<string, BlueskyCounts>> {
  const out = new Map<string, BlueskyCounts>();
  for (let i = 0; i < uris.length; i += 25) {
    const r = await xrpc<{ posts?: { uri: string; likeCount?: number; replyCount?: number; repostCount?: number }[] }>("app.bsky.feed.getPosts", { token: accessJwt, query: { uris: uris.slice(i, i + 25) } }, fetcher);
    for (const p of r.posts ?? []) out.set(p.uri, { likes: p.likeCount ?? 0, replies: p.replyCount ?? 0, reposts: p.repostCount ?? 0 });
  }
  return out;
}

export interface BlueskyReply { uri: string; author: string; text: string; createdAt: number }

/** The replies to one of our posts. */
export async function postReplies(accessJwt: string, uri: string, fetcher?: Fetcher): Promise<BlueskyReply[]> {
  type Node = { post?: { uri: string; author?: { handle?: string; displayName?: string }; record?: { text?: string; createdAt?: string } }; replies?: Node[] };
  const r = await xrpc<{ thread?: Node }>("app.bsky.feed.getPostThread", { token: accessJwt, query: { uri, depth: "1" } }, fetcher);
  return (r.thread?.replies ?? []).flatMap((n) => (n.post?.record?.text
    ? [{ uri: n.post.uri, author: n.post.author?.displayName || n.post.author?.handle || "Someone", text: n.post.record.text.slice(0, 2000), createdAt: Date.parse(n.post.record.createdAt ?? "") || Date.now() }]
    : []));
}

export async function getFollowers(accessJwt: string, did: string, fetcher?: Fetcher): Promise<number> {
  const r = await xrpc<{ followersCount?: number }>("app.bsky.actor.getProfile", { token: accessJwt, query: { actor: did } }, fetcher);
  return r.followersCount ?? 0;
}
