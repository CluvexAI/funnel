// The SEO data plugin: an agent can read a workspace's rankings, backlinks, AI visibility and audit scores, only inside a workspace; the two requests that cost credits
// are marked as needing a person's approval and do nothing (spend nothing) without a data account.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-seo-plugin-"));
process.env.SEO_GEO_PROJECTS_PATH = path.join(dir, "projects.json");
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");
process.env.SEO_GEO_PLAYBOOK_PATH = path.join(dir, "playbooks.json");
process.env.SEO_GEO_USAGE_PATH = path.join(dir, "usage.json");
delete process.env.DATAFORSEO_LOGIN;
delete process.env.DATAFORSEO_PASSWORD;

const { PLUGINS } = await import("../plugins");
const { runInWorkspace } = await import("@/lib/workspace-context");
const projects = await import("@/lib/seo-geo/projects");
const pbStore = await import("@/lib/seo-geo/playbook/store");

const plugin = PLUGINS.find((p) => p.id === "seo-data")!;
const fn = (name: string) => plugin.functions.find((f) => f.name === name)!;
// The plugin functions ignore their settings and tool helpers, so empty ones are passed.
const run = (name: string, args: Record<string, unknown> = {}) => fn(name).run(args, {}, {} as never);
const call = (name: string, args: Record<string, unknown> = {}) => runInWorkspace(null, async () => run(name, args));

describe("seo-data plugin", () => {
  it("exists, reads without changing anything, and marks the two paid requests as needing approval", () => {
    expect(plugin).toBeTruthy();
    for (const n of ["seo_projects", "seo_rankings", "seo_backlinks", "seo_ai_visibility", "seo_audit_scores"]) expect(fn(n).readOnly, n).toBe(true);
    for (const n of ["request_position_check", "request_ai_check"]) { expect(fn(n).readOnly, n).toBe(false); expect(fn(n).applyOnApproval, n).toBe(true); }
    expect(plugin.functions.map((f) => f.name)).toHaveLength(7);
  });

  it("is not available outside a workspace", async () => {
    await expect(run("seo_projects")).rejects.toThrow(/not running for a workspace/);
    await expect(run("seo_rankings")).rejects.toThrow(/not running for a workspace/);
  });

  it("says so when there is nothing yet, and asks which website when there are several", async () => {
    await expect(call("seo_rankings")).rejects.toThrow(/no SEO project/);
    expect(await call("seo_projects")).toMatch(/no SEO projects/);
    const a = projects.createProject({ url: "plug-a.in", name: "Plug A" });
    const b = projects.createProject({ url: "plug-b.in" });
    if (!a.ok || !b.ok) throw new Error("setup");
    await expect(call("seo_rankings")).rejects.toThrow(/Say which website.*plug-a\.in, plug-b\.in/);
    await expect(call("seo_rankings", { host: "nope.in" })).rejects.toThrow(/no SEO project for nope\.in/);
    expect(await call("seo_rankings", { host: "https://www.plug-b.in/x" })).toMatch(/no positions logged/);
    expect(await call("seo_backlinks", { host: "plug-b.in" })).toMatch(/no backlink reading/);
    expect(await call("seo_ai_visibility", { host: "plug-b.in" })).toMatch(/no AI answers/);
    expect(await call("seo_audit_scores", { host: "plug-b.in" })).toMatch(/no finished audit/);
  });

  it("reads rankings, backlinks and AI visibility", async () => {
    const p = projects.createProject({ url: "plug-c.in" });
    if (!p.ok) throw new Error("setup");
    projects.addRank(p.value.id, { keyword: "bridal makeup", position: 12, date: "2026-12-10" });
    projects.addRank(p.value.id, { keyword: "bridal makeup", position: 7, date: "2026-12-17" });
    projects.addRank(p.value.id, { keyword: "unknown thing", position: null, date: "2026-12-17" });
    projects.addBacklinkSnapshot(p.value.id, { rank: 300, backlinks: 100, referringDomains: 20, brokenBacklinks: 2, newBacklinks: 5, lostBacklinks: 1, spamScore: 3 }, "2026-11-20");
    projects.addBacklinkSnapshot(p.value.id, { rank: 320, backlinks: 130, referringDomains: 24, brokenBacklinks: 2, newBacklinks: 40, lostBacklinks: 10, spamScore: 2 }, "2026-12-19");
    pbStore.setProfile("plug-c.in", "", ["Glow Studio"]);
    pbStore.setData("plug-c.in", "prompts", [{ id: "pr_plugcq1xx", q: "best bridal makeup in pune?", tag: "discovery" }]);
    pbStore.setData("plug-c.in", "runs", [
      { id: "rn_plugcr1xx", date: "2026-12-18", engine: "chatgpt", promptId: "pr_plugcq1xx", outcome: "linked", sources: ["plug-c.in", "glowstudio.com"], named: ["Glow Studio"] },
      { id: "rn_plugcr2xx", date: "2026-12-18", engine: "gemini", promptId: "pr_plugcq1xx", outcome: "absent", sources: ["glowstudio.com"], named: [] },
    ]);

    const ranks = await call("seo_rankings", { host: "plug-c.in" });
    expect(ranks).toMatch(/bridal makeup \| #7 \| up 5 \| 2026-12-17/);
    expect(ranks).toMatch(/unknown thing \| not in the top 100 \| first reading/);
    const links = await call("seo_backlinks", { host: "plug-c.in" });
    expect(links).toMatch(/read 2026-12-19: 130 backlinks \(\+30\), 24 referring sites \(\+4\), domain rank 320, spam score 2%/);
    const ai = await call("seo_ai_visibility", { host: "plug-c.in" });
    expect(ai).toMatch(/named or linked in 50% of 2 answers; linked to the site in 50%\. Small sample/);
    expect(ai).toMatch(/ChatGPT: 100% of 1/);
    expect(ai).toMatch(/glowstudio\.com \(2\)/);
    expect(await call("seo_projects")).toMatch(/plug-c\.in \(plug-c\.in\): 2 keywords tracked, 2 backlink readings/);
  });

  it("does not spend anything when a paid request is approved but no data account exists", async () => {
    const p = projects.createProject({ url: "plug-d.in" });
    if (!p.ok) throw new Error("setup");
    projects.addRank(p.value.id, { keyword: "a keyword", position: 5 });
    await expect(call("request_position_check", { host: "plug-d.in" })).rejects.toThrow(/not connected/);
    await expect(call("request_ai_check", { host: "plug-d.in" })).rejects.toThrow(/not connected/);
  });
});
