import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A signed-in reseller (or nobody) must be refused on every Ruflo admin route, and nothing may reach Ruflo or the stores.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => undefined }));
const guard = vi.fn();
vi.mock("@/lib/auth/session", () => ({ guard: (...a: unknown[]) => guard(...a) }));
const callRuflo = vi.fn();
vi.mock("@/lib/ruflo/admin-client", async (orig) => ({ ...(await orig<typeof import("@/lib/ruflo/admin-client")>()), callRuflo: (...a: unknown[]) => callRuflo(...a), rufloConfig: () => ({ url: "http://x", token: "t".repeat(20) }) }));

const post = (body: unknown) => new NextRequest("http://localhost/api/control/ruflo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = () => new NextRequest("http://localhost/api/control/ruflo");

beforeEach(() => { guard.mockReset(); callRuflo.mockReset(); });

describe("Ruflo admin routes are admin-only", () => {
  for (const [status, error] of [[401, "Sign in required."], [403, "You don't have access to this."]] as const) {
    it(`refuse with ${status} and do nothing`, async () => {
      guard.mockReturnValue({ ok: false, status, error });
      const main = await import("@/app/api/control/ruflo/route");
      const policy = await import("@/app/api/control/ruflo/policy/route");
      const projects = await import("@/app/api/control/ruflo/projects/route");
      const subagents = await import("@/app/api/control/ruflo/subagents/route");
      const claude = await import("@/app/api/control/ruflo/claude/route");
      const responses = await Promise.all([
        main.GET(get()), main.POST(post({ tool: "agent_terminate", args: { agentId: "a1" } })),
        policy.GET(get()), policy.POST(post({ enabled: false })),
        projects.GET(get()), projects.POST(post({ action: "delete", ws: "agency", projectId: "p_aaaaaaaaaaaa" })),
        subagents.GET(get()), subagents.POST(post({ action: "publish", name: "reviewer" })),
        claude.GET(get()), claude.POST(post({ action: "connect", email: "boss@example.com" })),
      ]);
      expect(responses.map((r) => r.status)).toEqual(Array(10).fill(status));
      expect(callRuflo).not.toHaveBeenCalled();
      expect(guard).toHaveBeenCalledWith(expect.anything(), ["admin"]);
    });
  }

  it("an admin cannot reach a tool outside the allowlist", async () => {
    guard.mockReturnValue({ ok: true, user: { id: "u1", email: "a@x" } });
    const main = await import("@/app/api/control/ruflo/route");
    const res = await main.POST(post({ tool: "terminal_execute", args: { command: "dir" } }));
    expect(res.status).toBe(400);
    expect(callRuflo).not.toHaveBeenCalled();
  });
});
