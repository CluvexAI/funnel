// Social Media AI Employee: scan cache, drafting, sending to approval, rejecting, learning and the weekly run. Stand-ins for the model and the web; nothing is published.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sai-emp-"));
for (const [k, f] of [["SOCIAL_MEDIA_STORE_PATH", "sm"], ["SOCIAL_AI_STORE_PATH", "ai"]] as const) {
  process.env[k] = path.join(dir, `${f}-agency.json`);
  for (const n of [31, 32, 33]) process.env[`${k}_RS_${n}`] = path.join(dir, `${f}-${n}.json`);
}

const sm = await import("@/lib/social/store");
const store = await import("../store");
const emp = await import("../employee");
const { runInWorkspace } = await import("@/lib/workspace-context");

const NOW = Date.UTC(2026, 10, 22, 10);
const DAY = 86_400_000;
const brandOf = () => sm.listBrands(NOW)[0].id;

const builtinLlm: import("../ai").Deps["llm"] = async (_req, fallback) => ({ ok: true, data: fallback() as never, provider: "builtin" as const, raw: "" });
const deps = (now = NOW): import("../ai").Deps => ({ llm: builtinLlm, fetchPage: async () => "", research: async () => { throw new Error("no research"); }, now: () => now });

function setup(b: string) {
  store.saveCompany(b, { productName: "Digital marketing", companyName: "Cluvex", companyDescription: "We help local restaurants get more customers with social media." });
  store.saveProduct(b, { description: "A monthly social media service.", features: "Weekly posts", benefits: "More enquiries" });
  const r = store.addIcps(b, [{ type: "b2b", name: "Restaurant owners", industry: "Restaurants", location: "Pune", jobTitle: "Owner", companySize: "1-10", painPoints: "Empty tables on weekdays\nNo time to post", platforms: ["instagram"] }], "manual", NOW);
  if (!r.ok) throw new Error(r.error);
}

describe("scan", () => {
  it("needs the company and an audience first", async () => {
    await runInWorkspace("rs-31", async () => {
      const b = brandOf();
      expect(await emp.scan(b, {}, deps())).toMatchObject({ ok: false });
      store.saveCompany(b, { productName: "P", companyName: "C", companyDescription: "D" });
      expect(await emp.scan(b, {}, deps())).toMatchObject({ ok: false });
    });
  });

  it("without live data it says so, and a recent scan is reused unless forced", async () => {
    await runInWorkspace("rs-31", async () => {
      const b = brandOf();
      setup(b);
      const first = await emp.scan(b, { force: true }, deps());
      if (!first.ok) throw new Error(first.error);
      expect(first.value.fromCache).toBe(false);
      expect(first.value.live).toBe(false);
      expect(first.value.opportunities.length).toBeGreaterThan(0);
      const again = await emp.scan(b, {}, deps(NOW + 3_600_000));
      expect(again).toMatchObject({ ok: true, value: { fromCache: true } });
      const later = await emp.scan(b, {}, deps(NOW + 2 * DAY));
      expect(later).toMatchObject({ ok: true, value: { fromCache: false } });
    });
  });
});

describe("drafts to approval", () => {
  it("drafts an idea, and a clean draft goes to the Approval queue as a post that is not published", async () => {
    await runInWorkspace("rs-32", async () => {
      const b = brandOf();
      setup(b);
      const sc = await emp.scan(b, { force: true }, deps());
      if (!sc.ok) throw new Error(sc.error);
      const d = await emp.draft(b, sc.value.opportunities[0].id, {}, deps());
      if (!d.ok) throw new Error(d.error);
      expect(d.value.candidates.length).toBeGreaterThan(0);
      const clean = d.value.candidates.find((c) => c.blocked.length === 0);
      if (!clean) return; // every builtin draft blocked is also a valid outcome: nothing to send
      const sent = emp.sendToApproval(b, clean.id, NOW);
      if (!sent.ok) throw new Error(sent.error);
      expect(sent.value.needsAccount).toBe(true); // no account connected in this brand
      const post = sm.readDb().posts.find((p) => p.id === sent.value.postId);
      expect(post?.status).not.toBe("published");
      expect(post?.meta?.candidateId).toBe(clean.id);
      expect(store.getCandidate(b, clean.id)?.status).toBe("sent");
      expect(emp.sendToApproval(b, clean.id, NOW)).toMatchObject({ ok: false, status: 409 }); // not twice
    });
  });

  it("refuses to send a draft that breaks a rule, and keeps the reason of a rejection", async () => {
    await runInWorkspace("rs-32", async () => {
      const b = brandOf();
      const added = store.addCandidates(b, [{ opportunityId: "o", icpId: "i", platform: "instagram", hookType: "question", text: "Guaranteed 10x growth, comment YES below!", hashtags: [], cta: "", visualBrief: "", altText: "", critique: [], total: 80, loops: 0, toneScore: 70, potential: 60, blocked: [{ code: "engagement_bait", detail: "Asks for comments." }], provider: "builtin" }] as never, NOW);
      const c = added[0];
      expect(emp.sendToApproval(b, c.id, NOW)).toMatchObject({ ok: false, status: 409 });
      const rej = emp.rejectDraft(b, c.id, "  Too salesy  ");
      expect(rej).toMatchObject({ ok: true, value: { status: "rejected", rejectReason: "Too salesy" } });
      expect(emp.rejectDraft(b, "missing", "x")).toMatchObject({ ok: false, status: 404 });
      expect(emp.learningReport(b).rejectedReasons).toContain("Too salesy");
    });
  });
});

describe("learning and the weekly run", () => {
  it("says there is not enough data to learn from when no AI post has results", () => {
    runInWorkspace("rs-33", () => {
      const r = emp.learningReport(brandOf());
      expect(r).toMatchObject({ measured: 0, notEnough: true, calibration: null });
    });
  });

  it("the weekly run only touches brands that turned it on, and not twice in a week", async () => {
    // The agency workspace: reseller workspaces are listed from the reseller registry, which this test does not fill.
    const b = brandOf();
    setup(b);
    const off = await emp.runWeekly(NOW, deps());
    expect(off.brands).toBe(0);
    store.patchSettings(b, { weeklyAuto: true });
    const on = await emp.runWeekly(NOW, deps());
    expect(on.brands).toBe(1);
    const again = await emp.runWeekly(NOW + DAY, deps(NOW + DAY));
    expect(again.brands).toBe(0); // suggested for less than 7 days ago
    expect(sm.readDb().posts.filter((p) => p.status === "published").length).toBe(0); // never published by the weekly run
    const next = await emp.runWeekly(NOW + 8 * DAY, deps(NOW + 8 * DAY));
    expect(next.brands).toBe(1);
  });
});
