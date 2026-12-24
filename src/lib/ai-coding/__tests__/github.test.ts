import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "ghu_SECRETTOKEN1234567890";
const REFRESHED = "ghu_REFRESHED0987654321";
let gh: typeof import("../github");
let file: string;

beforeEach(async () => {
  vi.resetModules();
  file = path.join(mkdtempSync(path.join(tmpdir(), "gh-")), "gh.json");
  vi.stubEnv("AI_CODING_GITHUB_STORE_PATH", file);
  vi.stubEnv("AI_CODING_GITHUB_CLIENT_ID", "cid"); vi.stubEnv("AI_CODING_GITHUB_CLIENT_SECRET", "csecret");
  vi.stubEnv("AI_CODING_GITHUB_REDIRECT", "https://app.example.com/api/ai-coding/github/callback"); vi.stubEnv("AI_CODING_GITHUB_APP_SLUG", "cluvex-coder");
  vi.stubEnv("CODING_RUNNER_URL", "http://127.0.0.1:3002"); vi.stubEnv("CODING_RUNNER_TOKEN", "t".repeat(20)); vi.stubEnv("CODING_RUNNER_SECRET", "s".repeat(40));
  gh = await import("../github");
});

type Call = { method: string; url: string; body?: Record<string, unknown>; auth?: string | null };
interface Opts {
  repos?: { full_name: string; private?: boolean; permissions?: { push?: boolean } }[];
  repoFiles?: string[]; truncated?: boolean; emptyRepo?: boolean; failBlob?: boolean; refStatus?: number;
  expiresIn?: number; installStatus?: number; refreshOk?: boolean;
}
/** A tiny GitHub: remembers calls and answers the endpoints a GitHub App push uses. */
function fakeGithub(o: Opts = {}) {
  const calls: Call[] = [];
  const repos = o.repos ?? [{ full_name: "octo/site", private: true, permissions: { push: true } }];
  const fetcher = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ method, url, body, auth });
    const json = (status: number, data: object) => new Response(JSON.stringify(data), { status });
    if (url === "https://github.com/login/oauth/access_token") {
      if (body?.grant_type === "refresh_token") return o.refreshOk === false ? json(200, { error: "bad_refresh_token" }) : json(200, { access_token: REFRESHED, refresh_token: "ghr_NEW", expires_in: 28800 });
      return body?.code === "good" ? json(200, { access_token: TOKEN, refresh_token: "ghr_OLD", expires_in: o.expiresIn ?? 28800 }) : json(200, { error: "bad_verification_code" });
    }
    if (url === "https://api.github.com/user") return json(200, { login: "octo" });
    if (url.startsWith("https://api.github.com/user/installations?")) return json(o.installStatus ?? 200, { installations: [{ id: 7 }] });
    if (url.startsWith("https://api.github.com/user/installations/7/repositories")) return json(200, { repositories: repos });
    if (url.endsWith("/repos/octo/site")) return json(200, { default_branch: "main" });
    if (url.includes("/git/ref/heads/")) return o.emptyRepo ? json(404, {}) : json(o.refStatus ?? 200, { object: { sha: "base1" } });
    if (url.includes("/git/commits/base1")) return json(200, { tree: { sha: "tree0" } });
    if (url.endsWith("/git/blobs")) return o.failBlob ? json(500, {}) : json(201, { sha: `blob-${calls.length}` });
    if (url.includes("/git/trees/tree0")) return json(200, { truncated: o.truncated === true, tree: (o.repoFiles ?? ["README.md"]).map((p) => ({ path: p, type: "blob" })) });
    if (url.endsWith("/git/trees")) return json(201, { sha: "tree1" });
    if (url.endsWith("/git/commits")) return json(201, { sha: "commit1" });
    if (url.includes("/git/refs/heads/")) return json(200, {});
    return json(404, {});
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const connect = async (g = fakeGithub()) => { expect(await gh.connectWithCode("good", g.fetcher)).toMatchObject({ ok: true, login: "octo" }); return g; };
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const file_ = (p: string, s: string | Buffer = "x") => ({ path: p, base64: b64(s), bytes: Buffer.byteLength(s) });
const files = [file_("index.html", "<h1>x</h1>"), file_("css/site.css", "a{}")];
const treeOf = (g: ReturnType<typeof fakeGithub>) => (g.calls.find((c) => c.url.endsWith("/git/trees") && c.method === "POST")!.body as { tree: { path: string; sha: string | null }[] }).tree;

describe("signing in", () => {
  it("asks for no scope at all (a GitHub App's reach comes from where it is installed)", () => {
    const url = gh.authorizeUrl({ ws: "rs-1", userId: "u1" })!;
    expect(url).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?/);
    expect(new URL(url).searchParams.has("scope")).toBe(false);
    expect(new URL(url).searchParams.get("client_id")).toBe("cid");
    expect(gh.installUrl()).toBe("https://github.com/apps/cluvex-coder/installations/new");
    vi.stubEnv("AI_CODING_GITHUB_CLIENT_ID", "");
    expect(gh.authorizeUrl({ ws: "rs-1", userId: "u1" })).toBeNull();
  });

  it("accepts the state only for the same workspace and user, once fresh, and unchanged", () => {
    const state = new URL(gh.authorizeUrl({ ws: "rs-1", userId: "u1" }, 1_000)!).searchParams.get("state");
    expect(gh.stateMatches(state, { ws: "rs-1", userId: "u1" }, 2_000)).toBe(true);
    expect(gh.stateMatches(state, { ws: "rs-2", userId: "u1" }, 2_000)).toBe(false);
    expect(gh.stateMatches(state, { ws: "rs-1", userId: "u2" }, 2_000)).toBe(false);
    expect(gh.stateMatches(state, { ws: "rs-1", userId: "u1" }, 1_000 + 11 * 60_000)).toBe(false);
    expect(gh.stateMatches(state + "x", { ws: "rs-1", userId: "u1" }, 2_000)).toBe(false);
    for (const junk of [null, "", "a.b.c", "x".repeat(700)]) expect(gh.stateMatches(junk, { ws: "rs-1", userId: "u1" })).toBe(false);
  });

  it("stores the token and the refresh token encrypted, never in plain text", async () => {
    await connect();
    expect(gh.status()).toEqual({ connected: true, login: "octo" });
    const raw = readFileSync(file, "utf8");
    for (const secret of [TOKEN, "ghr_OLD"]) expect(raw).not.toContain(secret);
  });

  it("refuses a code GitHub rejects, and forgets the connection when asked", async () => {
    expect(await gh.connectWithCode("bad", fakeGithub().fetcher)).toMatchObject({ ok: false, status: 400 });
    expect(gh.status()).toEqual({ connected: false });
    await connect();
    gh.disconnect();
    expect(gh.status()).toEqual({ connected: false });
  });
});

describe("which repositories", () => {
  it("lists only the repositories the app is installed on", async () => {
    const g = await connect(fakeGithub({ repos: [{ full_name: "octo/site", private: true }, { full_name: "octo/blog", permissions: { push: false } }] }));
    const out = await gh.listRepos(g.fetcher);
    expect(out).toEqual({ ok: true, repos: [{ name: "octo/blog", private: false, push: false }, { name: "octo/site", private: true, push: true }] });
    expect(g.calls.some((c) => c.url.includes("/user/repos") || c.url.endsWith("/orgs"))).toBe(false); // never lists everything the user owns
  });

  it("says to use a GitHub App when the credentials are for a classic OAuth app", async () => {
    const g = await connect(fakeGithub({ installStatus: 403 }));
    expect(await gh.listRepos(g.fetcher)).toMatchObject({ ok: false, error: expect.stringContaining("GitHub App") });
  });

  it("refreshes an expired token before using it, and forgets the connection if the refresh is refused", async () => {
    const g = await connect(fakeGithub({ expiresIn: 1 })); // expires almost at once
    await new Promise((r) => setTimeout(r, 5));
    await gh.listRepos(g.fetcher);
    expect(g.calls.some((c) => c.body?.grant_type === "refresh_token")).toBe(true);
    expect(g.calls.at(-1)!.auth).toBe(`Bearer ${REFRESHED}`);
    expect(readFileSync(file, "utf8")).not.toContain(REFRESHED);

    const dead = await connect(fakeGithub({ expiresIn: 1, refreshOk: false }));
    await new Promise((r) => setTimeout(r, 5));
    expect(await gh.listRepos(dead.fetcher)).toMatchObject({ ok: false, status: 409 });
    expect(gh.status().connected).toBe(false);
  });
});

describe("pushing", () => {
  it("pushes every file as its exact bytes (images included) in one commit, never forced", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 1]);
    const g = await connect();
    const out = await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "First push", files: [...files, file_("img/logo.png", png)] }, g.fetcher);
    expect(out).toEqual({ ok: true, url: "https://github.com/octo/site", count: 3, deleted: 0 });
    const blobs = g.calls.filter((c) => c.url.endsWith("/git/blobs")).map((c) => c.body);
    expect(blobs.every((b) => b?.encoding === "base64")).toBe(true);
    expect(blobs.map((b) => b?.content)).toContain(png.toString("base64"));
    expect(g.calls.find((c) => c.url.endsWith("/git/commits"))!.body).toMatchObject({ message: "First push", parents: ["base1"] });
    expect(g.calls.at(-1)).toMatchObject({ method: "PATCH", body: { sha: "commit1", force: false } });
  });

  it("only pushes to a repository the app was installed on, and never creates one", async () => {
    const g = await connect();
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/other", message: "", files }, g.fetcher)).toMatchObject({ ok: false, status: 403 });
    expect(await gh.pushFiles({ projectId: "p_1", repo: "evil/site", message: "", files }, g.fetcher)).toMatchObject({ ok: false, status: 403 });
    expect(g.calls.some((c) => c.url.includes("/git/") || c.url.endsWith("/user/repos"))).toBe(false);
    const ro = await connect(fakeGithub({ repos: [{ full_name: "octo/site", permissions: { push: false } }] }));
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files }, ro.fetcher)).toMatchObject({ ok: false, status: 403, error: expect.stringContaining("read") });
  });

  it("removes files the project pushed earlier and has since removed, and nothing else", async () => {
    const g = fakeGithub({ repoFiles: ["README.md", "index.html", "old.html", "css/site.css", "added-on-github.txt"] });
    await connect(g);
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files: [...files, file_("old.html"), file_("gone.js")] }, g.fetcher)).toMatchObject({ ok: true, deleted: 0 });
    g.calls.length = 0;
    const out = await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files }, g.fetcher); // old.html and gone.js are no longer in the project
    expect(out).toMatchObject({ ok: true, count: 2, deleted: 1 }); // gone.js is not in the repo, so only old.html goes
    const removed = treeOf(g).filter((t) => t.sha === null).map((t) => t.path);
    expect(removed).toEqual(["old.html"]);
    expect(removed).not.toContain("README.md");
    expect(removed).not.toContain("added-on-github.txt");
  });

  it("does not delete anything on a project's first push to a repository, or when GitHub cannot list the whole tree", async () => {
    const first = await connect(fakeGithub({ repoFiles: ["README.md", "keep.txt"] }));
    await gh.pushFiles({ projectId: "p_9", repo: "octo/site", message: "", files }, first.fetcher);
    expect(treeOf(first).some((t) => t.sha === null)).toBe(false);

    const g = fakeGithub({ truncated: true, repoFiles: ["old.html"] });
    await connect(g);
    await gh.pushFiles({ projectId: "p_2", repo: "octo/site", message: "", files: [...files, file_("old.html")] }, g.fetcher);
    g.calls.length = 0;
    expect(await gh.pushFiles({ projectId: "p_2", repo: "octo/site", message: "", files }, g.fetcher)).toMatchObject({ ok: true, deleted: 0 });
    expect(treeOf(g).some((t) => t.sha === null)).toBe(false);
  });

  it("keeps each project's list apart: another project's files are never removed", async () => {
    const g = fakeGithub({ repoFiles: ["a.html", "b.html"] });
    await connect(g);
    await gh.pushFiles({ projectId: "p_A", repo: "octo/site", message: "", files: [file_("a.html")] }, g.fetcher);
    await gh.pushFiles({ projectId: "p_B", repo: "octo/site", message: "", files: [file_("b.html")] }, g.fetcher);
    g.calls.length = 0;
    expect(await gh.pushFiles({ projectId: "p_B", repo: "octo/site", message: "", files: [file_("c.html")] }, g.fetcher)).toMatchObject({ ok: true, deleted: 1 });
    expect(treeOf(g).filter((t) => t.sha === null).map((t) => t.path)).toEqual(["b.html"]); // a.html belongs to project A
  });

  it("leaves out hidden files and unsafe paths", async () => {
    const g = await connect();
    const out = await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "m", files: [...files, file_(".env", "KEY=1"), file_(".git/config"), file_("../up.txt"), file_("a/.hidden/b.txt"), file_(".gitignore", "node_modules")] }, g.fetcher);
    expect(out).toMatchObject({ ok: true, count: 3 });
    expect(treeOf(g).map((t) => t.path).sort()).toEqual([".gitignore", "css/site.css", "index.html"]);
  });

  it("refuses bad names, too many or too large files, and an unconnected workspace, without calling GitHub", async () => {
    const none = fakeGithub();
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files }, none.fetcher)).toMatchObject({ ok: false, status: 409 });
    const g = await connect();
    g.calls.length = 0;
    for (const repo of ["site", "a/b/c", "..", "bad name/x", "x".repeat(101) + "/y", ""]) expect(await gh.pushFiles({ projectId: "p_1", repo, message: "", files }, g.fetcher)).toMatchObject({ ok: false, status: 400 });
    const many = Array.from({ length: gh.LIMITS.files + 1 }, (_, i) => file_(`f${i}.txt`));
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files: many }, g.fetcher)).toMatchObject({ ok: false, status: 413 });
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files: [{ path: "big.bin", base64: "AAAA", bytes: gh.LIMITS.fileBytes + 1 }] }, g.fetcher)).toMatchObject({ ok: false, status: 413 });
    const spread = Array.from({ length: 5 }, (_, i) => ({ path: `m${i}.bin`, base64: "AAAA", bytes: gh.LIMITS.fileBytes }));
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files: spread }, g.fetcher)).toMatchObject({ ok: false, status: 413 });
    expect(await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files: [] }, g.fetcher)).toMatchObject({ ok: false, status: 400 });
    expect(g.calls.length).toBe(0);
  });

  it("explains an empty repository, a failed upload and a moved branch, and never shows a token", async () => {
    const seen: string[] = [];
    for (const o of [{ emptyRepo: true }, { failBlob: true }, { refStatus: 500 }]) {
      const g = await connect(fakeGithub(o));
      const out = await gh.pushFiles({ projectId: "p_1", repo: "octo/site", message: "", files }, g.fetcher);
      expect(out.ok).toBe(false);
      seen.push(JSON.stringify(out));
    }
    expect(seen.join()).not.toContain(TOKEN);
  });
});
