// The admin side of the assistant: limits in the right order, a message taken once and given back on failure, the monthly cap,
// and what the admin switches (apps, Tool Library, assistant tools) really change in a chat turn.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "assistant-admin-"));
process.env.ASSISTANT_STORE_PATH = path.join(dir, "a.json");
process.env.ASSISTANT_ADMIN_PATH = path.join(dir, "admin.json");

import { LIBRARY_TOOLS } from "@/lib/tool-library/catalogue";
import { appOn, assistantOn, clearOverride, dailySeries, getOverride, libraryOn, monthChats, planLimits, resolveLimits, setAccess, setAssistantOn, setOverride, setPlanLimit, toolOn, usageSummary } from "../admin-store";
import { admit, nextReset, release } from "../gate";
import { chat } from "../run";
import { liveToolDefs, runRead } from "../tools";
import { usedToday } from "../store";
import { fakeClaude, fakeDeps, T0, textReply, toolReply } from "./fakes";

const env = { ASSISTANT_DAILY_LIMIT: "10" } as unknown as NodeJS.ProcessEnv;
const resolve = (() => ({ ok: true, config: { systemPrompt: "S", model: "claude-test", maxTokens: 1000 } })) as never;
let n = 0;
const who = () => ({ ws: `rs_${++n}`, user: `user_${n}` });

describe("limits are resolved: override, then plan, then default", () => {
  it("uses the default, then the plan, then a reseller's own override; an expired override is ignored", () => {
    const { ws } = who();
    expect(resolveLimits(ws, "trial", T0, env)).toMatchObject({ daily: 10, monthly: 0, source: "default" });
    expect(setPlanLimit("trial", { daily: 5, monthly: 100, enabled: true })).toEqual({ daily: 5, monthly: 100, enabled: true });
    expect(resolveLimits(ws, "trial", T0, env)).toMatchObject({ daily: 5, monthly: 100, source: "plan" });
    expect(resolveLimits(ws, "active", T0, env)).toMatchObject({ daily: 10, source: "default" }); // the paid plan is untouched
    const o = setOverride(ws, { daily: 25, reason: "launch week", setBy: "a@x", expiresAt: T0 + 86_400_000 }, T0);
    expect(typeof o).toBe("object");
    expect(resolveLimits(ws, "trial", T0, env)).toMatchObject({ daily: 25, monthly: 100, source: "override" }); // monthly still comes from the plan
    expect(resolveLimits(ws, "trial", T0 + 2 * 86_400_000, env)).toMatchObject({ daily: 5, source: "plan" });
    expect(clearOverride(ws)).toBe(true);
    expect(getOverride(ws, T0)).toBeNull();
  });

  it("never caps the agency's own team by a plan, and shows a plan as switched off", () => {
    setPlanLimit("active", { daily: 3, monthly: 0, enabled: false });
    expect(resolveLimits(null, "active", T0, env).daily).toBe(200);
    expect(resolveLimits("rs_x", "active", T0, env).enabled).toBe(false);
    setPlanLimit("active", { daily: 50, monthly: 0, enabled: true });
    expect(planLimits(env).active).toMatchObject({ daily: 50, custom: true });
  });

  it("refuses limits that are not whole numbers in range, and an override that sets nothing", () => {
    expect(setPlanLimit("trial", { daily: 0, monthly: 0, enabled: true })).toBeNull();
    expect(setPlanLimit("trial", { daily: 1001, monthly: 0, enabled: true })).toBeNull();
    expect(setPlanLimit("trial", { daily: 5.5, monthly: 0, enabled: true })).toBeNull();
    expect(setPlanLimit("trial", { daily: 5, monthly: -1, enabled: true })).toBeNull();
    expect(setPlanLimit("trial", { daily: 5, monthly: 0, enabled: "yes" })).toBeNull();
    expect(typeof setOverride("rs_z", { reason: "r", setBy: "a" })).toBe("string");
    expect(typeof setOverride("rs_z", { daily: 5, expiresAt: T0 - 1, reason: "r", setBy: "a" }, T0)).toBe("string");
    expect(typeof setOverride("rs_z", { daily: 99999, reason: "r", setBy: "a" })).toBe("string");
  });
});

describe("the gate takes a message once, and gives it back", () => {
  it("lets the last message of the day go to one request only, and says when the limit resets", () => {
    const { ws, user } = who();
    setOverride(ws, { daily: 1, reason: "test", setBy: "a" }, T0);
    const first = admit({ ws, user, plan: "active", now: T0, env });
    const second = admit({ ws, user, plan: "active", now: T0, env }); // a second tab at the same moment
    expect(first).toMatchObject({ ok: true, limit: 1, used: 1 });
    expect(second).toMatchObject({ ok: false, status: 429, code: "daily_limit", limit: 1, used: 1 });
    expect(second.ok === false && second.resetsAt).toBe(nextReset(T0));
    expect(nextReset(T0)).toBeGreaterThan(T0);
    expect(nextReset(T0) - T0).toBeLessThanOrEqual(86_400_000);
    expect(usedToday(user, T0)).toBe(1);
    expect(usageSummary(T0).resellers.find((r) => r.ws === ws)).toMatchObject({ chat: 1, refused: 1 });
  });

  it("applies the monthly cap across the whole account", () => {
    const { ws } = who();
    setOverride(ws, { daily: 50, monthly: 3, reason: "test", setBy: "a" }, T0);
    for (const u of ["u1", "u2", "u3"]) expect(admit({ ws, user: `${ws}${u}`, plan: "active", now: T0, env }).ok).toBe(true);
    expect(monthChats(ws, T0)).toBe(3);
    expect(admit({ ws, user: `${ws}u4`, plan: "active", now: T0, env })).toMatchObject({ ok: false, status: 429, code: "monthly_limit" });
  });

  it("refuses a paused reseller and a plan that is switched off, and the master switch", () => {
    const a = who(), b = who();
    setOverride(a.ws, { paused: true, reason: "abuse", setBy: "x" }, T0);
    expect(admit({ ...a, plan: "active", now: T0, env })).toMatchObject({ ok: false, status: 403, code: "paused" });
    setPlanLimit("trial", { daily: 5, monthly: 0, enabled: false });
    expect(admit({ ...b, plan: "trial", now: T0, env })).toMatchObject({ ok: false, code: "paused" });
    setPlanLimit("trial", { daily: 5, monthly: 0, enabled: true });
    setAssistantOn(false);
    expect(admit({ ...b, plan: "active", now: T0, env })).toMatchObject({ ok: false, status: 503, code: "disabled" });
    setAssistantOn(true);
    expect(assistantOn()).toBe(true);
  });

  it("release gives the message back and counts an error", () => {
    const { ws, user } = who();
    expect(admit({ ws, user, plan: "active", now: T0, env }).ok).toBe(true);
    release({ ws, user, now: T0 });
    expect(usedToday(user, T0)).toBe(0);
    expect(usageSummary(T0).resellers.find((r) => r.ws === ws)).toMatchObject({ chat: 0, errors: 1 });
    release({ ws, user, now: T0 }); // never below zero
    expect(usedToday(user, T0)).toBe(0);
  });
});

describe("a chat turn and the admin's decisions", () => {
  const run = (w: { ws: string; user: string }, claude: ReturnType<typeof fakeClaude>, extra: object = {}) => {
    const { deps } = fakeDeps();
    return chat({ ...w, message: "hello", language: "en", ...extra }, { tools: deps, fetchImpl: claude.fetchImpl, resolve, env });
  };

  it("counts an answered message with its tokens, and gives the message back when Claude fails", async () => {
    const w = who();
    const ok = await run(w, fakeClaude(textReply("Hi!")));
    expect(ok).toMatchObject({ ok: true, limit: 50, left: 49 }); // the paid plan was set to 50 a day above
    expect(usageSummary(T0).resellers.find((r) => r.ws === w.ws)).toMatchObject({ chat: 1, tokensIn: 10, tokensOut: 5 });
    const w2 = who();
    const failing = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    const { deps } = fakeDeps();
    const bad = await chat({ ...w2, message: "hello", language: "en" }, { tools: deps, fetchImpl: failing, resolve, env });
    expect(bad).toMatchObject({ ok: false, code: "upstream" });
    expect(usedToday(w2.user, T0)).toBe(0); // not charged for an answer that never came
    expect(usageSummary(T0).resellers.find((r) => r.ws === w2.ws)).toMatchObject({ chat: 0, errors: 1 });
    expect(dailySeries(w.ws, T0).length).toBeGreaterThan(0);
  });

  it("answers 429 with the limit when the day is used up", async () => {
    const w = who();
    setOverride(w.ws, { daily: 1, reason: "t", setBy: "a" }, T0);
    await run(w, fakeClaude(textReply("one")));
    const r = await run(w, fakeClaude(textReply("two")));
    expect(r).toMatchObject({ ok: false, status: 429, code: "daily_limit", limit: 1 });
  });

  it("a trial reseller gets the trial limit and a paid one the paid limit", async () => {
    setPlanLimit("trial", { daily: 2, monthly: 0, enabled: true });
    setPlanLimit("active", { daily: 7, monthly: 0, enabled: true });
    expect(await run(who(), fakeClaude(textReply("a")), { plan: "trial" })).toMatchObject({ ok: true, limit: 2, left: 1 });
    expect(await run(who(), fakeClaude(textReply("b")), { plan: "active" })).toMatchObject({ ok: true, limit: 7, left: 6 });
  });

  it("an assistant tool the admin turned off is not offered to Claude and does not run", async () => {
    setAccess("tools", "find_leads", false);
    expect(toolOn("find_leads")).toBe(false);
    const w = who();
    const claude = fakeClaude(toolReply({ name: "find_leads", input: { query: "dentist", city: "Pune" } }), textReply("I cannot search right now."));
    const { deps, counts } = fakeDeps();
    const r = await chat({ ...w, message: "find dentists", language: "en" }, { tools: deps, fetchImpl: claude.fetchImpl, resolve, env });
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.cards.filter((c) => c.type === "confirm")).toEqual([]); // no confirm card, nothing to spend
    expect(counts.search).toBe(0);
    const offered = ((claude.bodies[0].tools as { name: string }[]) ?? []).map((t) => t.name);
    expect(offered).not.toContain("find_leads");
    expect(offered).toContain("run_audit");
    setAccess("tools", "find_leads", true);
  });

  it("when every assistant tool is off, no tool list is sent at all", async () => {
    const names = ["find_leads", "run_audit", "build_funnel", "audit_status", "draft_whatsapp", "list_pipeline", "daily_summary", "open_tool"];
    for (const t of names) setAccess("tools", t, false);
    const claude = fakeClaude(textReply("Only talking now."));
    await run(who(), claude);
    expect(claude.bodies[0].tools).toBeUndefined();
    for (const t of names) setAccess("tools", t, true);
  });
});

describe("open_tool follows the admin's Apps and Tool Library switches", () => {
  const lib = LIBRARY_TOOLS.find((t) => t.status === "active" && t.href && /^\/[a-z0-9\-/]+$/.test(t.href));
  const { deps } = fakeDeps();

  it("opens an app that is on and refuses one the admin turned off", async () => {
    expect(appOn("pipeline")).toBe(true);
    expect((await runRead("open_tool", { tool: "pipeline" }, deps)).cards[0]).toMatchObject({ type: "link", href: "/pipeline" });
    setAccess("apps", "pipeline", false);
    const off = await runRead("open_tool", { tool: "pipeline" }, deps);
    expect(off.ok).toBe(false);
    expect(off.cards).toEqual([]);
    expect(off.text).not.toContain("Sales Pipeline");
    expect(JSON.stringify(liveToolDefs().find((d) => d.name === "open_tool"))).not.toContain('"pipeline"');
    setAccess("apps", "pipeline", true);
  });

  it("keeps Tool Library tools shut until the admin turns one on", async () => {
    expect(lib).toBeDefined();
    const key = `library:${lib!.key}`;
    expect(libraryOn(lib!.key)).toBe(false);
    expect((await runRead("open_tool", { tool: key }, deps)).ok).toBe(false);
    setAccess("library", lib!.key, true);
    expect((await runRead("open_tool", { tool: key }, deps)).cards[0]).toMatchObject({ type: "link", label: lib!.name, href: lib!.href });
    expect(JSON.stringify(liveToolDefs().find((d) => d.name === "open_tool"))).toContain(key);
    setAccess("library", lib!.key, false);
  });

  it("never lets the model open a path it made up", async () => {
    expect((await runRead("open_tool", { tool: "library:../../admin" }, deps)).ok).toBe(false);
    expect((await runRead("open_tool", { tool: "https://evil.example" }, deps)).ok).toBe(false);
  });
});
