// /ai-video/studio/*: what the forwarder sends to the studio and what it refuses. The studio, the sign-in and the supervisor are stand-ins; nothing starts, no network.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let isAdmin = true;
const ensure = vi.fn(async () => ({ state: "starting" as const, studio: {}, since: 0 }));
let token: string | null = "TOKEN-TOKEN-TOKEN-TOKEN-TOKEN-TOKEN-1";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/workspace-guard", () => ({ ownerRoute: <A extends unknown[]>(h: (r: NextRequest, ...a: A) => Promise<Response>) => h }));
vi.mock("@/lib/auth/session", () => ({ guard: () => ({ ok: isAdmin }) }));
vi.mock("@/lib/ai-video/supervisor", () => ({ ensureStudio: () => ensure(), studioToken: () => token }));

const calls: { url: string; init: RequestInit & { headers: Headers } }[] = [];
let answer: () => Response = () => new Response("studio page", { status: 200, headers: { "content-type": "text/html", "content-encoding": "gzip" } });

beforeEach(() => {
  isAdmin = true;
  token = "TOKEN-TOKEN-TOKEN-TOKEN-TOKEN-TOKEN-1";
  calls.length = 0;
  ensure.mockClear();
  answer = () => new Response("studio page", { status: 200, headers: { "content-type": "text/html", "content-encoding": "gzip" } });
  vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit & { headers: Headers }) => { calls.push({ url: String(url), init }); return answer(); }));
});

const req = (path: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) => new NextRequest(`http://localhost:3000${path}`, { ...init, headers: { host: "localhost:3000", cookie: "cluvex_session=SECRET", ...(init.headers as Record<string, string> | undefined) } });

async function route() { return await import("../../../app/(console)/ai-video/studio/[[...path]]/route"); }

describe("a page request", () => {
  it("goes to the studio's own address with the token, no Cluvex cookie, and the answer comes back", async () => {
    const { GET } = await route();
    const res = await GET(req("/ai-video/studio/en?x=1"));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("studio page");
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("http://localhost:3010/ai-video/studio/en?x=1");
    expect(calls[0].init.headers.get("x-cluvex-studio-token")).toBe("TOKEN-TOKEN-TOKEN-TOKEN-TOKEN-TOKEN-1");
    expect(calls[0].init.headers.get("cookie")).toBeNull();
    expect(calls[0].init.redirect).toBe("manual");
  });
});

describe("what is refused before it reaches the studio", () => {
  it("a change from another site", async () => {
    const { POST } = await route();
    const res = await POST(req("/ai-video/studio/api/generate", { method: "POST", body: "x", headers: { origin: "https://evil.example.com" } }));
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it("the studio's scheduler hooks, for everyone", async () => {
    const { GET } = await route();
    expect((await GET(req("/ai-video/studio/api/internal/process-tasks"))).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it("the provider settings and provider calls for a reseller; an admin gets through", async () => {
    const { GET, PATCH } = await route();
    isAdmin = false;
    for (const p of ["/ai-video/studio/en/settings", "/ai-video/studio/api/providers", "/ai-video/studio/api/providers/abc"]) {
      expect((await GET(req(p))).status, p).toBe(403);
    }
    expect((await PATCH(req("/ai-video/studio/api/catalog", { method: "PATCH", body: "{}", headers: { origin: "http://localhost:3000" } }))).status).toBe(403);
    expect(calls).toHaveLength(0);
    isAdmin = true;
    expect((await GET(req("/ai-video/studio/en/settings"))).status).toBe(200);
    expect(calls).toHaveLength(1);
  });
  it("a reseller can still make videos and read the gallery", async () => {
    const { GET, POST } = await route();
    isAdmin = false;
    expect((await GET(req("/ai-video/studio/api/tasks"))).status).toBe(200);
    expect((await POST(req("/ai-video/studio/api/generate", { method: "POST", body: "x", headers: { origin: "http://localhost:3000" } }))).status).toBe(200);
    expect(calls[1].init.headers.get("origin")).toBe("http://localhost:3010"); // the studio's own same-origin check sees its own origin
  });
});

describe("when the studio is not there", () => {
  it("starts it and answers 'starting' (503 with Retry-After) instead of failing", async () => {
    const { GET } = await route();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    const res = await GET(req("/ai-video/studio/en"));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("3");
    expect(ensure).toHaveBeenCalledTimes(1);
  });
  it("before it was ever started (no token yet) it starts it without calling anything", async () => {
    const { GET } = await route();
    token = null;
    const res = await GET(req("/ai-video/studio/en"));
    expect(res.status).toBe(503);
    expect(calls).toHaveLength(0);
    expect(ensure).toHaveBeenCalledTimes(1);
  });
});

describe("a redirect from the studio", () => {
  it("is handed to the browser with Cluvex's own address, not the studio's", async () => {
    const { GET } = await route();
    answer = () => new Response(null, { status: 307, headers: { location: "http://localhost:3010/ai-video/studio/en" } });
    const res = await GET(req("/ai-video/studio"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/ai-video/studio/en");
  });
});

describe("the provider links", () => {
  it("are hidden in a reseller's page and left in an admin's", async () => {
    const { GET } = await route();
    answer = () => new Response("<html><head></head><body><a href=\"/ai-video/studio/en/settings\">Connect a provider</a></body></html>", { headers: { "content-type": "text/html; charset=utf-8" } });
    isAdmin = false;
    expect(await (await GET(req("/ai-video/studio/en"))).text()).toContain("cluvex-hide-providers");
    isAdmin = true;
    expect(await (await GET(req("/ai-video/studio/en"))).text()).not.toContain("cluvex-hide-providers");
  });
});
