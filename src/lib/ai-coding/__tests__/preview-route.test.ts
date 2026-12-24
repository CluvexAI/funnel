import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => undefined }));
const callRunner = vi.fn();
vi.mock("@/lib/ai-coding/runner", () => ({ callRunner: (...a: unknown[]) => callRunner(...a) }));
const getProject = vi.fn();
vi.mock("@/lib/ai-coding/store", () => ({ getProject: (...a: unknown[]) => getProject(...a) }));
const policy = { livePreview: true };
vi.mock("@/lib/ruflo/policy", () => ({ getPolicy: () => policy }));

const ID = "p_abc123abc123";
let token: string;
let GET: (r: NextRequest, c: { params: Promise<{ token: string; path?: string[] }> }) => Promise<Response>;

const req = (host: string, path = "") => new NextRequest(`http://${host}/ai-preview/x/${path}`, { headers: { host } });
const ask = (host: string, parts?: string[], tok = token) => GET(req(host, (parts ?? []).join("/")), { params: Promise.resolve({ token: tok, path: parts }) });

beforeEach(async () => {
  vi.resetModules(); callRunner.mockReset(); getProject.mockReset(); policy.livePreview = true;
  vi.stubEnv("AI_CODING_ENABLED", "1");
  vi.stubEnv("CODING_RUNNER_URL", "http://127.0.0.1:3002"); vi.stubEnv("CODING_RUNNER_TOKEN", "t".repeat(20)); vi.stubEnv("CODING_RUNNER_SECRET", "s".repeat(40));
  vi.stubEnv("AI_CODING_PREVIEW_ORIGIN", "https://preview.example.com");
  getProject.mockReturnValue({ id: ID });
  callRunner.mockResolvedValue(new Response(JSON.stringify({ content: "<h1>hi</h1>" }), { status: 200 }));
  token = (await import("@/lib/ai-coding/live-preview")).signPreview({ ws: "rs-1", projectId: ID })!;
  GET = (await import("@/app/ai-preview/[token]/[[...path]]/route")).GET as typeof GET;
});

describe("live preview route", () => {
  it("serves the project's page on the preview host with a strict policy and no cookies", async () => {
    const res = await ask("preview.example.com");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<h1>hi</h1>");
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
    expect(res.headers.get("content-security-policy")).toMatch(/frame-ancestors 'none'/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.has("set-cookie")).toBe(false);
    const [ctx, path] = callRunner.mock.calls[0] as [{ ws: string; projectId: string; mode: string }, string];
    expect(ctx).toMatchObject({ ws: "rs-1", projectId: ID, mode: "plan" });
    expect(path).toBe("/file?path=index.html");
  });

  it("refuses the console's own hostname, even with a valid link (it would share the console's origin)", async () => {
    expect((await ask("localhost:3000")).status).toBe(404);
    expect((await ask("app.example.com")).status).toBe(404);
    expect(callRunner).not.toHaveBeenCalled();
  });

  it("refuses when switched off, when the link is forged, or when the project no longer exists", async () => {
    policy.livePreview = false;
    expect((await ask("preview.example.com")).status).toBe(404);
    policy.livePreview = true;
    expect((await ask("preview.example.com", undefined, token.slice(0, -3) + "AAA")).status).toBe(404);
    getProject.mockReturnValue(null);
    expect((await ask("preview.example.com")).status).toBe(404);
    expect(callRunner).not.toHaveBeenCalled();
  });

  it("refuses hidden files, traversal and types it does not serve without asking the runner", async () => {
    for (const parts of [[".env"], ["..", "x.html"], ["setup.exe"], [".git", "config"]]) expect((await ask("preview.example.com", parts)).status).toBe(404);
    expect(callRunner).not.toHaveBeenCalled();
  });

  it("serves an image as its exact bytes, asking the runner for base64", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 7]);
    callRunner.mockResolvedValueOnce(new Response(JSON.stringify({ content: png.toString("base64"), encoding: "base64", size: 7 }), { status: 200 }));
    const res = await ask("preview.example.com", ["img", "logo.png"]);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(png);
    expect(callRunner.mock.calls[0][1]).toBe("/file?path=img%2Flogo.png&encoding=base64");
  });

  it("says 404 for a missing file and 503 when the runner is down", async () => {
    callRunner.mockResolvedValueOnce(new Response("{}", { status: 404 }));
    expect((await ask("preview.example.com", ["missing.html"])).status).toBe(404);
    callRunner.mockRejectedValueOnce(new Error("down"));
    expect((await ask("preview.example.com")).status).toBe(503);
  });
});
