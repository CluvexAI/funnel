// POST /api/ai-coding/projects: a kind writes real starter files through the runner, and a project is never kept half-made.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => undefined }));
vi.mock("@/lib/workspace-guard", () => ({ ownerRoute: (handler: unknown) => handler }));
vi.mock("@/lib/ai-coding/route-support", () => ({ notReady: () => null, callerOf: () => ({ ws: "rs-1", userId: "u-1" }) }));
const callRunner = vi.fn();
vi.mock("@/lib/ai-coding/runner", () => ({ callRunner: (...a: unknown[]) => callRunner(...a) }));
const createProject = vi.fn();
const deleteProject = vi.fn();
vi.mock("@/lib/ai-coding/store", () => ({ createProject: (...a: unknown[]) => createProject(...a), deleteProject: (...a: unknown[]) => deleteProject(...a), listProjects: () => [] }));

let POST: (r: NextRequest) => Promise<Response>;
const post = (body: unknown) => POST(new NextRequest("http://localhost/api/ai-coding/projects", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost" }, body: JSON.stringify(body) }));
const project = (kind?: string) => ({ ok: true, project: { id: "p_0123456789ab", name: "Shop", ...(kind ? { kind } : {}), createdAt: 1, updatedAt: 1, runs: 0, credits: 0 } });
const ok = () => new Response("{}", { status: 200 });

beforeEach(async () => {
  vi.resetModules(); callRunner.mockReset(); createProject.mockReset(); deleteProject.mockReset();
  callRunner.mockImplementation(async () => ok());
  POST = (await import("@/app/api/ai-coding/projects/route")).POST as unknown as typeof POST;
});

describe("creating a project", () => {
  it("a blank project writes nothing to the runner", async () => {
    createProject.mockReturnValue(project());
    const res = await post({ name: "Shop" });
    expect(res.status).toBe(201);
    expect((await res.json()).project).toMatchObject({ id: "p_0123456789ab", kind: "blank" });
    expect(callRunner).not.toHaveBeenCalled();
  });

  it("a kind writes each starter file once, as a new file, for this project and workspace", async () => {
    createProject.mockReturnValue(project("webapp"));
    const res = await post({ name: "Shop", kind: "webapp" });
    expect(res.status).toBe(201);
    expect((await res.json()).project.kind).toBe("webapp");
    const writes = callRunner.mock.calls as [{ ws: string; projectId: string }, string, { method: string; body: { path: string; content: string; expected: unknown } }][];
    expect(writes.length).toBeGreaterThanOrEqual(5);
    expect(new Set(writes.map((w) => w[2].body.path)).size).toBe(writes.length);
    for (const [ctx, path, opts] of writes) {
      expect(ctx).toMatchObject({ ws: "rs-1", projectId: "p_0123456789ab" });
      expect(path).toBe("/file");
      expect(opts.method).toBe("PUT");
      expect(opts.body.expected).toBeNull(); // never overwrites a file that is already there
      expect(opts.body.content.length).toBeGreaterThan(0);
    }
    expect(writes.map((w) => w[2].body.path)).toEqual(expect.arrayContaining(["package.json", "PLAN.md", "docs/ARCHITECTURE.md"]));
    expect(deleteProject).not.toHaveBeenCalled();
  });

  it("forgets the project and says why when the runner is down", async () => {
    createProject.mockReturnValue(project("mobile"));
    callRunner.mockRejectedValue(new Error("down"));
    const res = await post({ name: "Shop", kind: "mobile" });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/not running/);
    expect(deleteProject).toHaveBeenCalledWith("p_0123456789ab");
  });

  it("forgets the project when the runner stops half way, and names a full disk plainly", async () => {
    createProject.mockReturnValue(project("api"));
    callRunner.mockImplementationOnce(async () => ok()).mockImplementationOnce(async () => new Response("{}", { status: 413 }));
    const res = await post({ name: "Shop", kind: "api" });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/storage/);
    expect(callRunner).toHaveBeenCalledTimes(2);
    expect(deleteProject).toHaveBeenCalledWith("p_0123456789ab");
  });

  it("passes a refusal from the store through and writes nothing", async () => {
    createProject.mockReturnValue({ ok: false, error: "Choose a kind of project from the list.", code: "invalid" });
    const res = await post({ name: "Shop", kind: "../../x" });
    expect(res.status).toBe(400);
    expect(callRunner).not.toHaveBeenCalled();
    expect(deleteProject).not.toHaveBeenCalled();
  });
});
