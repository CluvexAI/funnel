import { beforeEach, describe, expect, it, vi } from "vitest";

const callRunner = vi.fn();
vi.mock("../runner", async (orig) => ({ ...(await orig<typeof import("../runner")>()), callRunner: (...a: unknown[]) => callRunner(...a) }));

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
beforeEach(() => callRunner.mockReset());

describe("the admin's Claude Code sign-in", () => {
  it("is always asked as the agency, never as a reseller", async () => {
    callRunner.mockResolvedValue(reply(200, { available: true, verified: false }));
    const { claudeStatus } = await import("../claude-account");
    await claudeStatus();
    expect(callRunner.mock.calls[0][0]).toMatchObject({ ws: null });
    expect(callRunner.mock.calls[0][1]).toBe("/auth/status");
  });

  it("shows the email and plan only once the sign-in is confirmed", async () => {
    const { claudeStatus } = await import("../claude-account");
    callRunner.mockResolvedValueOnce(reply(200, { available: true, verified: true, email: "boss@example.com", plan: "max", apiKey: true, loggedIn: true }));
    expect(await claudeStatus()).toEqual({ ok: true, value: { available: true, connected: true, email: "boss@example.com", plan: "max", apiKey: true } });
    // signed in on the machine but as someone else, or not confirmed yet: nothing about the account is shown
    callRunner.mockResolvedValueOnce(reply(200, { available: true, verified: false, loggedIn: true, email: "someone@else.com", plan: "pro", apiKey: false }));
    expect(await claudeStatus()).toEqual({ ok: true, value: { available: true, connected: false, apiKey: false } });
  });

  it("refuses an email that is not a plain address before the runner hears of it", async () => {
    const { claudeConnect } = await import("../claude-account");
    for (const bad of ["", "no-at-sign", "a b@example.com", "x@example", "x@example.com; calc", "x@example.com && dir", "$(id)@example.com", "a@b.c\nrm", `${"a".repeat(70)}@example.com`]) {
      expect(await claudeConnect(bad)).toMatchObject({ ok: false, status: 400 });
    }
    expect(callRunner).not.toHaveBeenCalled();
  });

  it("starts the sign-in and says it has only started", async () => {
    callRunner.mockResolvedValue(reply(200, { ok: false, reason: "login-started" }));
    const { claudeConnect } = await import("../claude-account");
    expect(await claudeConnect("boss@example.com")).toEqual({ ok: true, value: { started: true } });
    expect(callRunner.mock.calls[0].slice(1)).toEqual(["/auth/connect", expect.objectContaining({ method: "POST", body: { email: "boss@example.com" } })]);
  });

  it("explains a runner that cannot do it, one that is busy, and one that is down", async () => {
    const { claudeConnect, claudeStatus, claudeDisconnect } = await import("../claude-account");
    callRunner.mockResolvedValueOnce(reply(404));
    expect(await claudeStatus()).toMatchObject({ ok: false, status: 503, error: expect.stringContaining("cannot manage a Claude sign-in") });
    callRunner.mockResolvedValueOnce(reply(429, { ok: false }));
    expect(await claudeConnect("boss@example.com")).toMatchObject({ ok: false, status: 429 });
    const { RunnerDown } = await import("../runner");
    callRunner.mockRejectedValueOnce(new RunnerDown());
    expect(await claudeDisconnect()).toMatchObject({ ok: false, status: 503 });
    callRunner.mockResolvedValueOnce(reply(200, { ok: true }));
    expect(await claudeDisconnect()).toEqual({ ok: true, value: { done: true } });
  });
});
