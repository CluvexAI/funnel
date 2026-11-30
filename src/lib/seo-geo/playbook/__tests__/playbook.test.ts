// The guide's step states: verified by scan checks, self-reported, link-checked, skipped with a reason, prerequisites, and per-workspace records.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SeoScan } from "../../types";

const dir = mkdtempSync(path.join(os.tmpdir(), "seo-pb-"));
process.env.SEO_GEO_PLAYBOOK_PATH = path.join(dir, "pb.json");
process.env.SEO_GEO_PLAYBOOK_PATH_RS_1 = path.join(dir, "pb1.json");
process.env.SEO_GEO_PLAYBOOK_PATH_RS_2 = path.join(dir, "pb2.json");

const { derive, roadmapMarkdown } = await import("../derive");
const store = await import("../store");
const { STEPS, PHASES, stepById } = await import("../steps");
const { runInWorkspace } = await import("@/lib/workspace-context");

const chk = (id: string, status: "pass" | "fail" | "warn" | "unknown") => ({ id, status });
const scan = (createdAt: number, checks: ReturnType<typeof chk>[]): SeoScan => ({ id: `s${createdAt}`, createdAt, status: "ready", host: "a.com", checks, actions: [] } as unknown as SeoScan);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const view = (scans: SeoScan[], rec: any, id: string) => derive(scans, rec).steps.find((s) => s.id === id)!;

describe("the catalogue", () => {
  it("has unique ids, known phases, and prerequisites that exist", () => {
    expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
    for (const s of STEPS) {
      expect(PHASES.some((p) => p.n === s.phase)).toBe(true);
      for (const n of s.needs ?? []) expect(stepById(n)).toBeDefined();
      expect(s.how.length).toBeGreaterThan(0);
    }
  });
});

describe("step states", () => {
  it("is verified when every linked check passes, and open while one fails", () => {
    expect(view([scan(1, [chk("ai-crawlers", "pass"), chk("sitemap-robots", "pass")])], {}, "crawler-policy")).toMatchObject({ state: "done", how: "verified" });
    const v = view([scan(1, [chk("ai-crawlers", "fail"), chk("sitemap-robots", "pass")])], {}, "crawler-policy");
    expect(v.state).toBe("todo");
    expect(v.failing).toEqual(["ai-crawlers"]);
  });
  it("does not trust 'done' when the scan says it fails, and keeps self-reported steps that have no check", () => {
    expect(view([scan(1, [chk("ai-crawlers", "fail")])], { "crawler-policy": { status: "done", source: "self" } }, "crawler-policy").state).toBe("doing");
    expect(view([], { market: { status: "done", source: "self" } }, "market")).toMatchObject({ state: "done", how: "self" });
    expect(view([], { "baseline-ai": { status: "done", source: "link" } }, "baseline-ai").how).toBe("link");
  });
  it("treats unknown checks as not measured, and a scan as the run-scan step", () => {
    expect(view([scan(1, [chk("ai-crawlers", "unknown")])], {}, "crawler-policy").state).toBe("todo");
    expect(view([scan(1, [])], {}, "run-scan").state).toBe("done");
    expect(view([], {}, "run-scan").state).toBe("todo");
    expect(view([scan(1, []), scan(2, [])], {}, "rescan").state).toBe("done");
  });
  it("blocks a step until its prerequisites are done or skipped, and picks the next step", () => {
    expect(view([], {}, "prompts").blockedBy).toContain("longtail");
    expect(derive([], {}).next?.id).toBe("market");
    const d = derive([scan(1, [chk("titles", "fail"), chk("descriptions", "pass")])], { market: { status: "done" }, "baseline-ai": { status: "done" }, "key-pages": { status: "done" } });
    expect(d.next?.failing.length).toBeGreaterThan(0);
  });
  it("keeps a skipped step out of the progress count", () => {
    const all = derive([], {}).overall.total;
    expect(derive([], { market: { status: "skipped", skippedWhy: "not needed" } }).overall.total).toBe(all - 1);
  });
  it("exports a roadmap that shows what is done, open and skipped with the reason", () => {
    const md = roadmapMarkdown("a.com", [scan(1, [])], { market: { status: "skipped", skippedWhy: "one market only" } }, "2026-11-18");
    expect(md).toContain("# Optimization roadmap: a.com");
    expect(md).toContain("[-] Choose your market and up to three competitors - skipped: one market only");
    expect(md).toContain("[x] Run the scan");
  });
});

describe("the record", () => {
  it("saves status, requires a known step, and clears the reason when no longer skipped", () => {
    expect(store.updateStep("a.com", "nope", { status: "done" })).toBeNull();
    store.updateStep("www.A.com", "market", { status: "skipped", skippedWhy: " not needed " });
    expect(store.getPlaybook("a.com").steps.market).toMatchObject({ status: "skipped", skippedWhy: "not needed" });
    store.updateStep("a.com", "market", { status: "done" });
    const m = store.getPlaybook("a.com").steps.market;
    expect(m.skippedWhy).toBeUndefined();
    expect(m.source).toBe("self");
  });
  it("marks a done step as link-checked only when a good link was kept, and ignores bad status values", () => {
    store.updateStep("b.com", "pr", { evidence: [{ url: "https://x.com/a", ok: false }], status: "done" });
    expect(store.getPlaybook("b.com").steps.pr.source).toBe("self");
    store.updateStep("b.com", "pr", { evidence: [{ url: "https://x.com/b", ok: true }] });
    expect(store.getPlaybook("b.com").steps.pr.source).toBe("link");
    store.updateStep("b.com", "pr", { status: "banana" });
    expect(store.getPlaybook("b.com").steps.pr.status).toBe("done");
  });
  it("limits competitors to three and keeps workspaces apart", () => {
    runInWorkspace("rs_1", () => store.setProfile("c.com", " India ", ["a.com", "b.com", "c.com", "d.com", 5]));
    expect(runInWorkspace("rs_1", () => store.getPlaybook("c.com")).competitors).toHaveLength(3);
    expect(runInWorkspace("rs_1", () => store.getPlaybook("c.com")).market).toBe("India");
    expect(runInWorkspace("rs_2", () => store.getPlaybook("c.com")).market).toBe("");
  });
});
