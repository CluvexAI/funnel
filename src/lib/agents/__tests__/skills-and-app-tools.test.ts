// The shared skill library, the external provider tools and the application tools: what an agent is told, what it can load or call, and what is never
// done without a person (a change to the application waits for approval, in the workspace it was asked in).

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-skills-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.AGENT_MEMORY_INDEX_PATH = path.join(dir, "index.json");
process.env.CRM_STORE_PATH = path.join(dir, "crm.json");
process.env.CRM_INBOX_PATH = path.join(dir, "crm-inbox.json");
process.env.SERPENT_API_KEY = "serpent-test-key";

const store = await import("../store");
const defs = await import("../tool-defs");
const tools = await import("../tools");
const plugins = await import("../plugins");
const files = await import("../files");
const { resolveAgent } = await import("../runtime");
const crm = await import("@/lib/crm/store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const admin = { id: "a1", email: "admin@example.com" };
const SLUG = "ai-content-agent"; // a Claude agent
const RULES = store.listAgents().find((a) => a.cls === "C")!.slug;
const must = <T extends { ok: boolean }>(r: T): T => { if (!r.ok) throw new Error(JSON.stringify(r)); return r; };

describe("the skill library", () => {
  it("starts with three starter skills that no agent has yet", () => {
    const names = store.listSkills().map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(["india-local-business-copy", "fact-check-before-writing", "seo-page-structure"]));
    expect(store.getAgentSkills(SLUG)).toEqual([]);
    expect(defs.toolDefsFor(SLUG).some((d) => d.kind === "skill")).toBe(false);
  });

  it("checks a skill: its name, a real description, instructions, and text-only supporting files (scripts as text, never run)", () => {
    const ok = (o: object) => files.validateSkill({ name: "write-offers", description: "Use when writing an offer for a shop.", instructions: "1. Do this.", files: [], ...o });
    expect(ok({}).ok).toBe(true);
    expect(ok({ name: "Write Offers" }).ok).toBe(false);
    expect(ok({ name: "-x" }).ok).toBe(false);
    expect(ok({ description: "short" }).ok).toBe(false);
    expect(ok({ instructions: "  " }).ok).toBe(false);
    expect(ok({ files: [{ path: "scripts/check.py", content: "print('hi')" }] }).ok).toBe(true); // a script, kept as text
    for (const bad of ["../x.md", "/etc/passwd", "a//b.md", "tool.exe", "image.png", "SKILL.md"]) expect(ok({ files: [{ path: bad, content: "x" }] }).ok, bad).toBe(false);
    expect(ok({ files: [{ path: "a.md", content: "x" }, { path: "a.md", content: "y" }] }).ok).toBe(false);
    expect(ok({ files: [{ path: "a.md", content: "x".repeat(65 * 1024) }] }).ok).toBe(false);
    expect(ok({ files: [{ path: "a.md", content: "bad\u0000text" }] }).ok).toBe(false);
  });

  it("saves, changes and deletes a skill, and deleting it takes it off every agent", () => {
    const body = { name: "write-offers", description: "Use when writing an offer for a local shop.", instructions: "1. Lead with the saving.\n2. See reference/template.md.", files: [{ path: "reference/template.md", content: "# Offer\n- What\n- Price in rupees\n" }, { path: "scripts/count.py", content: "print(len(open('x').read()))" }] };
    must(store.saveSkill(body, admin));
    must(store.setAgentSkills(SLUG, ["write-offers", "no-such-skill"], admin));
    expect(store.getAgentSkills(SLUG).map((s) => s.name)).toEqual(["write-offers"]);
    must(store.saveSkill({ ...body, description: "Use when writing a sale offer for a shop." }, admin));
    expect(store.listSkills().filter((s) => s.name === "write-offers")).toHaveLength(1);
    expect(store.getSkill("write-offers")!.description).toContain("sale offer");
    must(store.deleteSkill("write-offers", admin));
    expect(store.getAgentSkills(SLUG)).toEqual([]);
    expect(store.deleteSkill("write-offers", admin).ok).toBe(false);
  });
});

describe("what an agent is told and can load", () => {
  it("lists only the names and descriptions in its prompt, and the full text only through skill_read", async () => {
    must(store.setAgentSkills(SLUG, ["india-local-business-copy", "fact-check-before-writing"], admin));
    const r = resolveAgent(SLUG);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.config.systemPrompt;
    expect(p).toContain("# Skills you can use");
    expect(p).toContain("- india-local-business-copy:");
    expect(p).toContain("- fact-check-before-writing:");
    expect(p).not.toContain("seo-page-structure"); // not enabled
    expect(p).not.toContain("Write in simple, warm English"); // the instructions are not in the prompt
    expect(p).not.toContain("dos-and-donts");

    const names = defs.toolDefsFor(SLUG).filter((d) => d.kind === "skill").map((d) => d.name);
    expect(names).toEqual(["skill_list", "skill_read"]);
    for (const d of defs.toolDefsFor(SLUG).filter((x) => x.kind === "skill")) { expect(d.description.length).toBeGreaterThan(20); expect(d.inputSchema).toMatchObject({ type: "object" }); }

    const list = await tools.executeTool(SLUG, "skill_list", {});
    expect(list.text).toContain("india-local-business-copy");
    const read = await tools.executeTool(SLUG, "skill_read", { name: "india-local-business-copy" });
    expect(read.ok).toBe(true);
    expect(read.text).toContain("Write in simple, warm English");
    expect(read.text).toContain("reference/dos-and-donts.md");
    const file = await tools.executeTool(SLUG, "skill_read", { name: "india-local-business-copy", file: "reference/dos-and-donts.md" });
    expect(file.text).toContain("Do and don't");
  });

  it("refuses a skill that is not enabled for this agent, and a file the skill does not have", async () => {
    expect((await tools.executeTool(SLUG, "skill_read", { name: "seo-page-structure" })).ok).toBe(false);
    const missing = await tools.executeTool(SLUG, "skill_read", { name: "india-local-business-copy", file: "../../etc/passwd" });
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain("has no file");
  });

  it("gives a rules agent no skill tools, and an agent with no skills nothing at all", () => {
    must(store.setAgentSkills(RULES, ["seo-page-structure"], admin));
    expect(defs.toolDefsFor(RULES)).toEqual([]);
    must(store.setAgentSkills("ai-product-agent", [], admin));
    expect(defs.toolDefsFor("ai-product-agent").some((d) => d.kind === "skill")).toBe(false);
    const p = resolveAgent("ai-product-agent");
    expect(p.ok && p.config.systemPrompt).not.toContain("# Skills you can use");
  });

  it("cuts a very long file and says so", async () => {
    must(store.saveSkill({ name: "long-skill", description: "A skill with one long reference file.", instructions: "Read the file.", files: [{ path: "reference/big.md", content: "line of text\n".repeat(4000) }] }, admin));
    must(store.setAgentSkills("ai-audit-agent", ["long-skill"], admin));
    const out = await tools.executeTool("ai-audit-agent", "skill_read", { name: "long-skill", file: "reference/big.md" });
    expect(out.text.length).toBeLessThan(13_000);
    expect(out.text).toContain("more characters");
  });
});

describe("external provider tools", () => {
  const connect = (slug: string, pluginId: string, name: string, access: "read" | "write" = "read") => {
    const c = must(store.saveConnector({ secretRef: "", type: "plugin", name, config: { pluginId, pluginFunction: "", config: {} } } as never, admin)) as unknown as { connector: { id: string } };
    must(store.setAgentTools(slug, [...store.getAgentConnectors(slug).map((g) => ({ connectorId: g.connectorId, access: g.access, scope: g.scope })), { connectorId: c.connector.id, access, scope: "" }], admin));
    return c.connector.id;
  };

  it("each has a description and an input schema that says what to pass", () => {
    for (const id of ["web-search", "places-lookup", "seo-metrics", "cluvex-crm"]) {
      const m = plugins.findPlugin(id)!;
      expect(m, id).toBeTruthy();
      expect(m.description.length).toBeGreaterThan(30);
      for (const f of m.functions) {
        expect(f.description.length, `${id}.${f.name}`).toBeGreaterThan(15);
        expect(f.inputSchema).toMatchObject({ type: "object" });
      }
    }
    expect(plugins.findPlugin("web-search")!.functions[0].inputSchema).toMatchObject({ required: ["query"] });
  });

  it("web search returns the provider's results, trimmed to the setting, and only when the agent has been given it", async () => {
    const ask = (slug: string) => tools.executeTool(slug, "web_search__search", { query: "dentist in Pune" }, { fetchImpl: fake });
    const fake = (async () => new Response(JSON.stringify({ success: true, results: { organic: Array.from({ length: 8 }, (_, i) => ({ title: `Result ${i}`, snippet: `Snippet ${i}`, url: `https://example.com/${i}` })) } }), { status: 200 })) as unknown as typeof fetch;
    expect((await ask(SLUG)).text).toContain("do not have a tool"); // not enabled yet
    connect(SLUG, "web-search", "Web search");
    const out = await ask(SLUG);
    expect(out.ok).toBe(true);
    expect(out.text).toContain("1. Result 0 — https://example.com/0");
    expect(out.text).not.toContain("Result 5"); // the default is five results
    expect((await tools.executeTool(SLUG, "web_search__search", { query: "x" }, { fetchImpl: fake })).ok).toBe(false);
  });

  it("says plainly when a provider is not set up, instead of guessing", async () => {
    const was = process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_MAPS_API_KEY;
    connect(SLUG, "places-lookup", "Places");
    const out = await tools.executeTool(SLUG, "places__find_place", { query: "Anand Clinic Pune" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("not set up");
    if (was) process.env.GOOGLE_MAPS_API_KEY = was;
  });
});

describe("application tools (the Sales Pipeline of a workspace)", () => {
  const NOW = Date.UTC(2026, 11, 17, 6, 0);
  const doc = {
    version: 1,
    pipelines: [{ id: "p1", name: "Sales Pipeline", system: "sales" }],
    lanes: [{ id: "l1", pipelineId: "p1", name: "New Leads", sortOrder: 1 }, { id: "l2", pipelineId: "p1", name: "Report Sent", sortOrder: 2 }],
    leads: [
      { id: "ld1", pipelineId: "p1", laneId: "l1", name: "Anand Dental Clinic", email: "anand@clinic.example", phone: "+91 98200 11111", city: "Pune", category: "Dentist", origin: "ai_audit", updatedAt: NOW, createdAt: NOW - 5 * 86_400_000, auditScore: 62, doNotContact: false },
      { id: "ld2", pipelineId: "p1", laneId: "l2", name: "Green Yoga Studio", email: "hello@yoga.example", phone: "+91 98200 22222", city: "Pune", category: "Yoga", origin: "form", updatedAt: NOW - 86_400_000, createdAt: NOW - 9 * 86_400_000, doNotContact: true },
    ],
    notes: [{ id: "n1", leadId: "ld1", authorId: "u", authorName: "Reseller", body: "Called on 12 Dec, call her on 9820011111 or anand@clinic.example next week.", pinned: false, createdAt: NOW - 3 * 86_400_000 }],
    tasks: [{ id: "t1", leadId: "ld1", type: "follow_up", title: "Send the report", dueAt: NOW + 86_400_000, status: "open", createdAt: NOW }],
  };
  beforeAll(() => { must(crm.writeCrm(doc, 0, [], NOW, null)); });
  const S = "ai-product-agent";
  const grant = (access: "read" | "write") => {
    const c = must(store.saveConnector({ secretRef: "", type: "plugin", name: "Pipeline", config: { pluginId: "cluvex-crm", pluginFunction: "", config: {} } } as never, admin)) as unknown as { connector: { id: string } };
    must(store.setAgentTools(S, [{ connectorId: c.connector.id, access, scope: "" }], admin));
    return c.connector.id;
  };
  const call = (fn: string, args: object, ws: "none" | null = null) => (ws === "none" ? tools.executeTool(S, `pipeline__${fn}`, args) : runInWorkspace(null, () => tools.executeTool(S, `pipeline__${fn}`, args)));

  it("reads leads for the workspace it works for, and never shows a phone number or an email address", async () => {
    grant("read");
    const sum = await call("pipeline_summary", {});
    expect(sum.text).toContain("New Leads 1");
    expect(sum.text).toContain("Report Sent 1");
    const found = await call("find_leads", { query: "pune", stage: "New Leads" });
    expect(found.text).toContain("ld1 | Anand Dental Clinic | Sales Pipeline / New Leads | Pune | Dentist");
    expect(found.text).not.toContain("Yoga");
    const one = await call("get_lead", { lead_id: "ld1" });
    expect(one.text).toContain("Send the report");
    expect(one.text).toContain("Called on 12 Dec");
    const all = (await call("find_leads", {})).text + one.text + (await call("get_lead", { lead_id: "ld2" })).text;
    for (const secret of ["anand@clinic.example", "hello@yoga.example", "98200", "9820011111", "+91"]) expect(all).not.toContain(secret);
    expect(all).toContain("DO NOT CONTACT");
  });

  it("will not read anything when the call is not running for a workspace, so it can never fall back to the agency's data", async () => {
    const out = await call("find_leads", {}, "none");
    expect(out.ok).toBe(false);
    expect(out.text).toContain("not running for a workspace");
  });

  it("refuses a change when the agent only has read access", async () => {
    const out = await call("add_lead_note", { lead_id: "ld1", note: "Interested in the audit." });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("read-only");
  });

  it("queues a note for approval and writes nothing until a person approves; then writes it, once, in that workspace", async () => {
    grant("write");
    const before = JSON.stringify(crm.readCrm(null).doc);
    const out = await call("add_lead_note", { lead_id: "ld1", note: "Wants the report by Friday. Phone 9820011111." });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("NOT been done");
    expect(JSON.stringify(crm.readCrm(null).doc)).toBe(before);
    const item = store.listApprovals().find((a) => a.agent === S && a.status === "pending")!;
    expect(item.run).toMatchObject({ fn: "add_lead_note", workspace: null });

    // not approved yet: nothing runs
    expect((await tools.runApprovedTool(item)).ok).toBe(false);
    const decided = must(store.decideApproval(item.id, "approved", admin)) as unknown as { item: import("../types").ApprovalItem };
    const done = await tools.runApprovedTool(decided.item);
    expect(done.ok).toBe(true);
    const notes = (crm.readCrm(null).doc as { notes: { leadId: string; body: string }[] }).notes;
    const added = notes.find((n) => n.body.includes("Wants the report by Friday"))!;
    expect(added.leadId).toBe("ld1");
    expect(added.body).not.toContain("9820011111"); // redacted
    // made once only
    store.setApprovalResult(item.id, "Done");
    const again = await tools.runApprovedTool(store.listApprovals().find((a) => a.id === item.id)!);
    expect(again.ok).toBe(false);
    expect((crm.readCrm(null).doc as { notes: unknown[] }).notes.filter((n) => (n as { body: string }).body.includes("Friday"))).toHaveLength(1);
  });

  it("does not queue a change when the call is not for a workspace, and a rejected change is never made", async () => {
    const none = await call("add_lead_note", { lead_id: "ld1", note: "Should not be queued." }, "none");
    expect(none.ok).toBe(false);
    expect(none.text).toContain("not running for a workspace");
    const queued = await call("add_lead_note", { lead_id: "ld2", note: "A note that gets rejected." });
    expect(queued.text).toContain("queued");
    const item = store.listApprovals().find((a) => a.agent === S && a.status === "pending")!;
    const rej = must(store.decideApproval(item.id, "rejected", admin)) as unknown as { item: import("../types").ApprovalItem };
    expect((await tools.runApprovedTool(rej.item)).ok).toBe(false);
    expect(JSON.stringify(crm.readCrm(null).doc)).not.toContain("gets rejected");
  });

  it("writes the note against the pipeline as it is when it runs, even if someone saved it in between", async () => {
    const queued = await call("add_lead_note", { lead_id: "ld1", note: "Second note after a conflict." });
    expect(queued.text).toContain("queued");
    const item = store.listApprovals().find((a) => a.agent === S && a.status === "pending")!;
    const approved = (must(store.decideApproval(item.id, "approved", admin)) as unknown as { item: import("../types").ApprovalItem }).item;
    // someone saves the pipeline between the approval and the write: the write uses the revision it read, so run it against a stale copy
    const env = crm.readCrm(null);
    must(crm.writeCrm(env.doc, env.rev, [], NOW + 1, null));
    const out = await tools.runApprovedTool(approved);
    expect(out.ok).toBe(true); // it re-reads the current revision at the time it runs, so a save before it is fine
  });
});
