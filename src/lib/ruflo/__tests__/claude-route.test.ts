import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => undefined }));
const guard = vi.fn();
vi.mock("@/lib/auth/session", () => ({ guard: (...a: unknown[]) => guard(...a) }));
const audit = vi.fn();
vi.mock("@/lib/admin/audit", () => ({ recordAudit: (...a: unknown[]) => audit(...a) }));
const cfg = { on: true, why: null as string | null };
vi.mock("@/lib/ai-coding/config", () => ({ aiCodingEnabled: () => cfg.on, unavailableReason: () => cfg.why }));
const account = { status: vi.fn(), connect: vi.fn(), disconnect: vi.fn() };
vi.mock("@/lib/ai-coding/claude-account", () => ({ claudeStatus: (...a: unknown[]) => account.status(...a), claudeConnect: (...a: unknown[]) => account.connect(...a), claudeDisconnect: (...a: unknown[]) => account.disconnect(...a) }));

const post = (body: unknown) => new NextRequest("http://localhost/api/control/ruflo/claude", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = () => new NextRequest("http://localhost/api/control/ruflo/claude");

beforeEach(() => {
  guard.mockReset(); audit.mockReset(); account.status.mockReset(); account.connect.mockReset(); account.disconnect.mockReset();
  cfg.on = true; cfg.why = null;
  guard.mockReturnValue({ ok: true, user: { id: "u1", email: "admin@example.com" } });
});

describe("the Claude Code sign-in route", () => {
  it("shows the account to an admin", async () => {
    account.status.mockResolvedValue({ ok: true, value: { available: true, connected: true, email: "boss@example.com", plan: "max", apiKey: false } });
    const { GET } = await import("@/app/api/control/ruflo/claude/route");
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ account: { connected: true, email: "boss@example.com" } });
  });

  it("starts the sign-in with the email given, and records who did it, without the email in the audit text", async () => {
    account.connect.mockResolvedValue({ ok: true, value: { started: true } });
    const { POST } = await import("@/app/api/control/ruflo/claude/route");
    const res = await POST(post({ action: "connect", email: "  boss@example.com " }));
    expect(res.status).toBe(200);
    expect(account.connect).toHaveBeenCalledWith("boss@example.com");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ actorId: "u1", action: "ruflo.claude-connect" }));
    expect(JSON.stringify(audit.mock.calls[0][0].reason)).not.toContain("boss@example.com");
  });

  it("signs out and records it", async () => {
    account.disconnect.mockResolvedValue({ ok: true, value: { done: true } });
    const { POST } = await import("@/app/api/control/ruflo/claude/route");
    expect((await POST(post({ action: "disconnect" }))).status).toBe(200);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "ruflo.claude-disconnect" }));
  });

  it("refuses an unknown action, passes a bad email back as a 400, and records nothing when it fails", async () => {
    const { POST } = await import("@/app/api/control/ruflo/claude/route");
    expect((await POST(post({ action: "run", command: "dir" }))).status).toBe(400);
    expect((await POST(post({}))).status).toBe(400);
    account.connect.mockResolvedValue({ ok: false, error: "Enter the email address of your Claude account.", status: 400 });
    expect((await POST(post({ action: "connect", email: 7 }))).status).toBe(400);
    expect(account.connect).toHaveBeenCalledWith("");
    account.connect.mockResolvedValue({ ok: false, error: "The coding agent could not be reached.", status: 503 });
    expect((await POST(post({ action: "connect", email: "boss@example.com" }))).status).toBe(503);
    expect(audit).not.toHaveBeenCalled();
  });

  it("does nothing while the AI Coding Agent is switched off or not set up", async () => {
    const { GET, POST } = await import("@/app/api/control/ruflo/claude/route");
    cfg.on = false;
    expect((await GET(get())).status).toBe(503);
    expect((await POST(post({ action: "connect", email: "boss@example.com" }))).status).toBe(503);
    cfg.on = true; cfg.why = "No runner is set up.";
    expect((await GET(get())).status).toBe(503);
    expect(account.status).not.toHaveBeenCalled();
    expect(account.connect).not.toHaveBeenCalled();
  });
});
