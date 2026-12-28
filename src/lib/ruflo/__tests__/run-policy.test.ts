import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The coding agent's run route must obey the admin's policy: off = no run, and the limits go to the runner.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => undefined }));
vi.mock("@/lib/workspace-guard", () => ({ ownerRoute: (h: unknown) => h }));
vi.mock("@/lib/ai-coding/route-support", () => ({
  projectAccess: async () => ({ ok: true, project: { id: "p_aaaaaaaaaaaa", sessionId: undefined }, ctx: { ws: null, userId: "u1", projectId: "p_aaaaaaaaaaaa" } }),
  runnerFailure: () => new Response("down", { status: 503 }),
  upstreamFailure: () => new Response("bad", { status: 502 }),
}));
const hold = vi.fn(() => ({ ok: true, ws: null, key: null, held: 0, budgetUsd: 0.5 }));
vi.mock("@/lib/ai-coding/usage", () => ({ holdForRun: () => hold(), settleRun: vi.fn() }));
const callRunner = vi.fn();
vi.mock("@/lib/ai-coding/runner", () => ({ callRunner: (...a: unknown[]) => callRunner(...a) }));
vi.mock("@/lib/ai-coding/relay", () => ({ relayRun: () => new ReadableStream() }));
vi.mock("@/lib/ai-coding/store", () => ({ setSession: vi.fn() }));

const run = (body: unknown) => new NextRequest("http://localhost/api/ai-coding/projects/p_aaaaaaaaaaaa/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const ctx = { params: Promise.resolve({ id: "p_aaaaaaaaaaaa" }) };
type Post = (r: NextRequest, c: typeof ctx) => Promise<Response>;

let policy: typeof import("../policy");
let defs: typeof import("../agent-defs");
let POST: Post;
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), "rpol-"));
  process.env.RUFLO_POLICY_PATH = join(dir, "p.json");
  process.env.RUFLO_SUBAGENTS_PATH = join(dir, "a.json");
  vi.resetModules(); hold.mockClear(); callRunner.mockReset();
  callRunner.mockResolvedValue(new Response("{}", { status: 200 }));
  policy = await import("../policy");
  defs = await import("../agent-defs");
  POST = (await import("@/app/api/ai-coding/projects/[id]/run/route")).POST as unknown as Post;
});

describe("coding run route follows the admin policy", () => {
  it("refuses every run when switched off, before any credit is held or the runner called", async () => {
    policy.setPolicy({ enabled: false }, "admin");
    const res = await POST(run({ prompt: "build a page" }), ctx);
    expect(res.status).toBe(503);
    expect(hold).not.toHaveBeenCalled();
    expect(callRunner).not.toHaveBeenCalled();
  });
  it("refuses a model the admin has not allowed", async () => {
    policy.setPolicy({ models: ["claude-haiku-5-5"] }, "admin");
    const res = await POST(run({ prompt: "x", model: "claude-opus-5-6" }), ctx);
    expect(res.status).toBe(400);
    expect(callRunner).not.toHaveBeenCalled();
  });
  it("passes a known effort to the runner, sends none when not asked, and refuses an unknown one before any credit is held", async () => {
    const sent = async (body: Record<string, unknown>) => { callRunner.mockClear(); const res = await POST(run({ prompt: "x", ...body }), ctx); return { res, opts: callRunner.mock.calls[0]?.[2] as { body: Record<string, unknown> } | undefined }; };
    expect((await sent({ effort: "xhigh" })).opts?.body.effort).toBe("xhigh");
    const plain = await sent({});
    expect(plain.res.status).toBe(200);
    expect(plain.opts && "effort" in plain.opts.body).toBe(false);
    hold.mockClear();
    for (const effort of ["extreme", 3, "", "__proto__"]) {
      const bad = await sent({ effort });
      expect(bad.res.status).toBe(400);
      expect(bad.opts).toBeUndefined();
    }
    expect(hold).not.toHaveBeenCalled();
  });
  it("sends the policy's limits and default model to the runner", async () => {
    policy.setPolicy({ models: ["claude-haiku-5-5"], maxTurns: 7, runSeconds: 90, web: true }, "admin");
    const res = await POST(run({ prompt: "build a page" }), ctx);
    expect(res.status).toBe(200);
    const [rc, path, opts] = callRunner.mock.calls[0] as [{ limits: Record<string, unknown> }, string, { body: { model: string } }];
    expect(path).toBe("/run");
    expect(rc.limits).toMatchObject({ maxTurns: 7, runSeconds: 90, web: true, budgetUsd: 0.5 });
    expect(opts.body.model).toBe("claude-haiku-5-5");
  });

  it("publishing a reviewer changes what the next run can delegate to", async () => {
    const sent = async () => { callRunner.mockClear(); await POST(run({ prompt: "build a page" }), ctx); return (callRunner.mock.calls[0] as [unknown, string, { body: { agents?: { name: string; tools: string[] }[] } }])[2].body.agents; };
    expect(await sent()).toBeUndefined(); // nothing live: the run carries no agents
    defs.saveDraft("reviewer", { description: "Reviews code", prompt: "Review it.", model: "inherit", tools: ["Read", "Grep"] }, "admin");
    expect(await sent()).toBeUndefined(); // a draft is not live
    defs.publish("reviewer", "admin");
    expect(await sent()).toEqual([{ name: "reviewer", description: "Reviews code", prompt: "Review it.", tools: ["Read", "Grep"] }]);
    defs.setRetired("reviewer", true, "admin");
    expect(await sent()).toBeUndefined(); // retired: gone again from the very next run
  });
});
