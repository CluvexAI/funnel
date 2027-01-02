// The daily limit (India time) and the tools: what needs a tap, what only reads, and what each one returns.

import { describe, expect, it } from "vitest";
import { assistantEnabled, dailyLimit, indiaDay, isLanguage } from "../limits";
import { CONFIRM_TOOLS, isTool, needsConfirm, OPENABLE, propose, READ_TOOLS, runConfirmed, runRead, TOOL_DEFS } from "../tools";
import { fakeDeps, T0 } from "./fakes";

describe("the day and the limit", () => {
  it("runs the day on India time", () => {
    expect(indiaDay(Date.UTC(2026, 11, 28, 18, 29))).toBe("2026-12-28"); // 23:59 India
    expect(indiaDay(Date.UTC(2026, 11, 28, 18, 30))).toBe("2026-12-29"); // 00:00 India
    expect(indiaDay(Date.UTC(2026, 11, 28, 0, 0))).toBe("2026-12-28");
  });

  it("defaults to 10 a day, honours ASSISTANT_DAILY_LIMIT, ignores nonsense, and gives the agency team at least 200", () => {
    const env = (v?: string) => ({ ASSISTANT_DAILY_LIMIT: v }) as unknown as NodeJS.ProcessEnv;
    expect(dailyLimit("rs_1", env())).toBe(10);
    expect(dailyLimit("rs_1", env("50"))).toBe(50);
    for (const bad of ["0", "-3", "abc", "2.5", "5000"]) expect(dailyLimit("rs_1", env(bad)), bad).toBe(10);
    expect(dailyLimit(null, env())).toBe(200);
    expect(dailyLimit(null, env("500"))).toBe(500);
  });

  it("can be switched off, and knows its languages", () => {
    expect(assistantEnabled({} as NodeJS.ProcessEnv)).toBe(true);
    expect(assistantEnabled({ ASSISTANT_ENABLED: "0" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    for (const l of ["en", "hi", "hinglish"]) expect(isLanguage(l)).toBe(true);
    for (const l of ["fr", "", null, 5]) expect(isLanguage(l)).toBe(false);
  });
});

describe("which tools need a tap", () => {
  it("only the two that spend credits wait for a confirm", () => {
    expect([...CONFIRM_TOOLS]).toEqual(["find_leads", "run_audit", "build_funnel"]);
    for (const t of CONFIRM_TOOLS) expect(needsConfirm(t)).toBe(true);
    for (const t of READ_TOOLS) { expect(needsConfirm(t), t).toBe(false); expect(isTool(t)).toBe(true); }
    expect(isTool("send_whatsapp")).toBe(false);
    expect(TOOL_DEFS.map((t) => t.name).sort()).toEqual([...CONFIRM_TOOLS, ...READ_TOOLS].sort());
  });
});

describe("propose", () => {
  const { deps } = fakeDeps();

  it("find_leads needs both the kind and the city, and shows the price", () => {
    expect(propose("find_leads", { query: "dentist", city: "Pune" }, deps)).toEqual({ ok: true, args: { query: "dentist", city: "Pune" }, summary: "Find dentist in Pune (up to 20 businesses)", credits: 1 });
    expect(propose("find_leads", { query: "dentist" }, deps)).toMatchObject({ ok: false });
    expect(propose("find_leads", "junk", deps)).toMatchObject({ ok: false });
  });

  it("run_audit prices quick and deep, and refuses an invalid business", () => {
    expect(propose("run_audit", { name: "Smile Dental" }, deps)).toMatchObject({ ok: true, credits: 5, summary: "Quick audit of Smile Dental" });
    expect(propose("run_audit", { name: "Smile Dental", depth: "deep" }, deps)).toMatchObject({ ok: true, credits: 15, summary: "Deep audit of Smile Dental" });
    expect(propose("run_audit", { name: " " }, deps)).toEqual({ ok: false, text: "Enter the business name." });
  });

  it("tidies what the model sends", () => {
    const p = propose("find_leads", { query: "  den\u0000tist \n\n shop ", city: "x".repeat(500) }, deps);
    expect(p.ok && p.args.query).toBe("den tist shop");
    expect(p.ok && String(p.args.city)).toHaveLength(80);
  });
});

describe("runConfirmed", () => {
  it("find_leads searches once, charges once and shows the best businesses", async () => {
    const { deps, counts } = fakeDeps();
    const r = await runConfirmed("find_leads", { query: "dentist", city: "Pune" }, deps);
    expect(r.ok).toBe(true);
    expect(counts.search).toBe(1);
    expect(counts.charged).toEqual(["lead-finder"]);
    expect(r.cards[0]).toMatchObject({ type: "leads", city: "Pune", items: [{ name: "Smile Dental", why: ["No website"] }] });
  });

  it("run_audit starts one audit, charged as quick or deep", async () => {
    const { deps, counts } = fakeDeps();
    await runConfirmed("run_audit", { business: { name: "Smile Dental" }, depth: "deep" }, deps);
    expect(counts.charged).toEqual(["ai-audit-deep"]);
    expect(counts.audit).toBe(1);
    const q = await runConfirmed("run_audit", { business: { name: "Smile Dental" } }, deps);
    expect(counts.charged[1]).toBe("ai-audit");
    expect(q.cards[0]).toMatchObject({ type: "audit", id: "au_1", href: "/ai-audit/au_1" });
  });

  it("does nothing and says why when credits are short", async () => {
    const { deps, counts } = fakeDeps({ credits: false });
    const r = await runConfirmed("find_leads", { query: "dentist", city: "Pune" }, deps);
    expect(r).toEqual({ ok: false, text: "You do not have enough credits.", cards: [] });
    expect(counts.search).toBe(0);
  });

  it("lets a search failure through so the charge is returned", async () => {
    const { deps } = fakeDeps({ search: async () => ({ configured: false, businesses: [] }) });
    await expect(runConfirmed("find_leads", { query: "a", city: "b" }, deps)).rejects.toThrow(/not set up/);
    const { deps: d2 } = fakeDeps({ search: async () => ({ configured: true, error: "Google Places request failed", businesses: [] }) });
    await expect(runConfirmed("find_leads", { query: "a", city: "b" }, d2)).rejects.toThrow(/Google Places/);
  });

  it("says plainly when nothing was found, and refuses a tool it does not run", async () => {
    const { deps } = fakeDeps({ search: async () => ({ configured: true, businesses: [] }) });
    const r = await runConfirmed("find_leads", { query: "yeti", city: "Pune" }, deps);
    expect(r).toMatchObject({ ok: true, cards: [] });
    expect(r.text).toContain("No yeti found in Pune");
    expect(await runConfirmed("delete_everything", {}, deps)).toMatchObject({ ok: false });
  });
});

describe("the tools that only read", () => {
  const audit = (over: object) => ({ id: "au_1", createdAt: T0, name: "Smile Dental", status: "ready", percent: 100, score: 62, slug: "abc", ...over });

  it("audit_status finds by id or by part of the name (newest first) and reports progress", async () => {
    const { deps } = fakeDeps({ audits: [audit({}), audit({ id: "au_2", name: "Smile Dental Studio", createdAt: T0 + 5, status: "analysing", percent: 40, score: null })] });
    expect((await runRead("audit_status", { id: "au_1" }, deps)).text).toContain("overall score 62");
    const byName = await runRead("audit_status", { name: "smile" }, deps);
    expect(byName.text).toContain("still running (40%)");
    expect(byName.cards[0]).toMatchObject({ id: "au_2", href: "/ai-audit/au_2" });
    expect((await runRead("audit_status", { id: "au_1" }, deps)).cards[0]).toMatchObject({ shareHref: "/audit/abc" });
    expect(await runRead("audit_status", { name: "nobody" }, deps)).toMatchObject({ ok: false });
  });

  it("draft_whatsapp builds a link and never sends", async () => {
    const { deps } = fakeDeps();
    const r = await runRead("draft_whatsapp", { phone: "+91 98765-43210", message: "Hi Dr Rao & team" }, deps);
    expect(r.cards[0]).toMatchObject({ type: "whatsapp", to: "919876543210", href: "https://wa.me/919876543210?text=Hi%20Dr%20Rao%20%26%20team" });
    expect(r.text).toContain("nothing has been sent");
    expect((await runRead("draft_whatsapp", { message: "Hi" }, deps)).cards[0]).toMatchObject({ to: "", href: "https://wa.me/?text=Hi" });
    expect((await runRead("draft_whatsapp", { phone: "12", message: "Hi" }, deps)).cards[0]).toMatchObject({ to: "" });
    expect(await runRead("draft_whatsapp", { message: "  " }, deps)).toMatchObject({ ok: false });
  });

  const crm = {
    pipelines: [{ id: "p1", name: "Sales Pipeline" }],
    lanes: [{ id: "l2", pipelineId: "p1", name: "Report Sent", sortOrder: 2 }, { id: "l1", pipelineId: "p1", name: "New Leads", sortOrder: 1 }],
    leads: [
      { name: "Smile Dental", pipelineId: "p1", laneId: "l1", createdAt: T0 - 1000, nextTaskDueAt: T0 - 3600_000 },
      { name: "Yoga Hub", pipelineId: "p1", laneId: "l1", createdAt: T0 - 90_000_000 },
      { name: "Other", pipelineId: "p9", laneId: "l1", createdAt: T0 },
    ],
  };

  it("list_pipeline counts leads by stage in order and lists overdue follow-ups", async () => {
    const { deps } = fakeDeps({ crm });
    const r = await runRead("list_pipeline", {}, deps);
    expect(r.cards[0]).toMatchObject({ type: "pipeline", pipelines: [{ name: "Sales Pipeline", lanes: [{ name: "New Leads", count: 2 }, { name: "Report Sent", count: 0 }] }], overdue: [{ name: "Smile Dental", lane: "New Leads" }] });
    expect(r.text).toBe("2 leads across 1 pipeline; 1 follow-up is overdue.");
    expect((await runRead("list_pipeline", { pipeline: "nope" }, deps)).text).toBe("No pipeline with that name.");
  });

  it("list_pipeline copes with no saved data or a damaged document", async () => {
    for (const doc of [null, "junk", { pipelines: "x", leads: 5 }, {}]) {
      const r = await runRead("list_pipeline", {}, fakeDeps({ crm: doc }).deps);
      expect(r.ok, JSON.stringify(doc)).toBe(true);
      expect(r.cards).toEqual([]);
    }
  });

  it("daily_summary counts today's leads and audits on India time", async () => {
    const { deps } = fakeDeps({ crm, audits: [audit({ createdAt: T0 - 60_000 }), audit({ id: "au_old", createdAt: T0 - 3 * 86_400_000 })] });
    const r = await runRead("daily_summary", {}, deps);
    expect(r.text).toBe("Today so far: 2 new leads in the pipeline, 1 audit started, and 0 actions you confirmed with me.");
  });

  it("open_tool only opens the tools on its list", async () => {
    const { deps } = fakeDeps();
    expect((await runRead("open_tool", { tool: "lead-finder" }, deps)).cards[0]).toEqual({ type: "link", label: "Lead Finder", href: "/lead-finder" });
    for (const bad of ["../admin", "https://evil.example", "control", ""]) expect(await runRead("open_tool", { tool: bad }, deps), bad).toMatchObject({ ok: false });
    for (const t of Object.values(OPENABLE)) expect(t.href).toMatch(/^\/[a-z-]+$/);
  });

  it("refuses a tool it does not have", async () => {
    expect(await runRead("send_whatsapp", {}, fakeDeps().deps)).toMatchObject({ ok: false, text: "You do not have a tool called send_whatsapp." });
  });
});
