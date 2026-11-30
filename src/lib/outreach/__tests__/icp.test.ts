// The ideal customer profile (ICP): reading the company's website, suggesting the persona, saving it with its people search, and the rule that a
// LinkedIn campaign cannot start without one. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-icp-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const E = await import("../engine");
const I = await import("../icp");
const V = await import("../service");
const { mutate } = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const HTML = `<html><head><title>Acme Mail | Email finder for sales teams</title><meta name="description" content="Acme Mail finds verified work emails for sales teams &amp; recruiters."><script>var x = "ignore me";</script></head><body><nav>Home Pricing</nav><h1>Find any work email</h1><p>Acme Mail helps sales teams reach decision makers.</p><footer>Copyright</footer></body></html>`;
const meter: Parameters<typeof I.describeWebsite>[1] = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, status: 502, error: e instanceof Error ? e.message : "x" }; } };
const reset = () => mutate((db) => { Object.assign(db, E.emptyDb()); });
const base = { company: "Acme", product: "Acme Mail", description: "Acme Mail finds verified work emails for sales teams.", productDescription: "Acme Mail looks up the work email of a person from their name and company.", features: "Bulk lookups, verification", benefits: "Less time finding emails" };

describe("step 1: the company's website", () => {
  it("reads only what the page says: title, meta description and text, without scripts or menus", () => {
    const t = I.siteText(HTML);
    expect(t.title).toBe("Acme Mail | Email finder for sales teams");
    expect(t.meta).toBe("Acme Mail finds verified work emails for sales teams & recruiters.");
    expect(t.text).toContain("Acme Mail helps sales teams reach decision makers.");
    expect(t.text).not.toMatch(/ignore me|Pricing|Copyright/);
  });

  it("fills the company, product and description from the page by rules, or through the AI Employee, which is only trusted for what it returns", async () => {
    const fetchText = async () => ({ body: HTML });
    const rules = await I.describeWebsite("acme.test/mail", meter, { fetchText, useAi: false });
    expect(rules).toMatchObject({ ok: true, engine: "builtin", company: "Email finder for sales teams", product: "Acme Mail", description: "Acme Mail finds verified work emails for sales teams & recruiters." });
    const ai = await I.describeWebsite("https://acme.test", meter, { fetchText, ask: (async (_s: string, _t: string, _m?: number, payload?: { title: string }) => ({ json: { company: "Acme Mail", product: "Email finder", description: `Acme Mail finds work emails for sales teams (${payload?.title ? "read" : "?"}).` }, engine: "lmstudio", why: "" })) as never });
    expect(ai).toMatchObject({ ok: true, engine: "lmstudio", company: "Acme Mail", product: "Email finder" });
    const off = await I.describeWebsite("https://acme.test", meter, { fetchText, ask: (async () => ({ json: null, engine: "builtin", why: "off" })) as never });
    expect(off).toMatchObject({ ok: true, engine: "builtin", why: expect.stringMatching(/AI Employee was not available/) });
  });

  it("refuses an empty or bad link, a page that cannot be opened, and a page with no text", async () => {
    expect(await I.describeWebsite("", meter)).toMatchObject({ ok: false, status: 400 });
    expect(await I.describeWebsite("ftp://x.test", meter)).toMatchObject({ ok: false, status: 400 });
    expect(await I.describeWebsite("acme.test", meter, { fetchText: async () => { throw new Error("blocked"); } })).toMatchObject({ ok: false, status: 422 });
    expect(await I.describeWebsite("acme.test", meter, { fetchText: async () => ({ body: "<html><body><script>app()</script></body></html>" }) })).toMatchObject({ ok: false, status: 422, error: expect.stringMatching(/no text to read/) });
  });
});

describe("step 3: generate ideal customer profiles", () => {
  const ask = (json: Record<string, unknown> | null) => (async () => ({ json, engine: "lmstudio" as const, why: "" })) as never;
  const row = (n: number) => ({ name: `Profile ${n}`, industry: "Marketing services", location: "India", jobTitle: "Marketing director, Head of growth", companySize: "10-50 employees", painPoints: "Finding leads takes too long." });
  it("has the AI Employee write up to three profiles, dropping any without a name or job title, and a note without links", async () => {
    const r = await I.generateIcps(base, meter, { ask: ask({ icps: [row(1), row(2), { ...row(3), jobTitle: "" }, row(4), row(5)], note: "Hi {{first_name|there}}, I work on Acme Mail." }) });
    expect(r).toMatchObject({ ok: true, engine: "lmstudio", note: "Hi {{first_name|there}}, I work on Acme Mail." });
    if (r.ok) { expect(r.icps.map((x) => x.name)).toEqual(["Profile 1", "Profile 2"]); expect(r.icps[0]).toMatchObject({ industry: "Marketing services", jobTitle: "Marketing director, Head of growth", companySize: "10-50 employees" }); }
    const links = await I.generateIcps(base, meter, { ask: ask({ icps: [row(1)], note: "Join us https://spam.test now" }) });
    if (links.ok) expect(links.note).not.toMatch(/https?:/);
  });
  it("sends the product details to the AI Employee, and invents nothing when it is off", async () => {
    const seen: unknown[] = [];
    await I.generateIcps({ ...base, features: "Bulk lookups", benefits: "Saves hours" }, meter, { ask: (async (_s: string, _t: string, _m?: number, payload?: unknown) => { seen.push(payload); return { json: { icps: [row(1)] }, engine: "lmstudio", why: "" }; }) as never });
    expect(seen[0]).toMatchObject({ productDescription: expect.stringContaining("work email"), keyFeatures: "Bulk lookups", benefits: "Saves hours" });
    const off = await I.generateIcps(base, meter, { ask: ask(null) });
    expect(off).toMatchObject({ ok: true, icps: [], engine: "builtin", why: expect.stringMatching(/not available/) });
    expect(await I.generateIcps({ ...base, description: "short", productDescription: "" }, meter)).toMatchObject({ ok: false, status: 400 });
  });
  it("reads the plain text of the form into what the search can match, and keeps it as written", () => {
    const p = I.cleanPersona({ jobTitle: "Marketing director, Head of growth", location: "New York, NY; India", industry: "Marketing services", companySize: "10-50 employees", painPoints: "Slow lead generation." });
    expect(p).toMatchObject({ titles: ["Marketing director", "Head of growth"], locations: ["New York", "NY", "India"], industryText: "Marketing services", sizeText: "10-50 employees", painPoints: "Slow lead generation." });
    expect(p.industries.length).toBe(1);
    expect(p.sizes).toHaveLength(1);
    expect(I.cleanPersona({ industry: "Underwater basket weaving" }).industries).toEqual([]); // unknown industries are kept as text only
  });
});

describe("step 3: save the ideal customer profiles", () => {
  const profile = (n: number, over: Record<string, unknown> = {}) => ({ name: `Profile ${n}`, industry: "Marketing services", location: "India", jobTitle: "Marketing director", companySize: "10-50 employees", painPoints: "Finding leads takes too long.", ...over });
  it("needs every field of every profile, and saves nothing until all are complete", () => runInWorkspace("rs_1", () => {
    reset();
    for (const [key, label] of [["name", "name"], ["industry", "industry"], ["location", "location"], ["jobTitle", "job title"], ["companySize", "company size"], ["painPoints", "pain points"]] as const)
      expect(I.saveIcps({ ...base, profiles: [profile(1), profile(2, { [key]: "  " })] })).toMatchObject({ ok: false, status: 400, error: `Ideal customer profile #2: add the ${label}.` });
    expect(I.saveIcps({ ...base, profiles: [] })).toMatchObject({ ok: false, status: 400 });
    expect(I.saveIcps({ ...base, productDescription: "", profiles: [profile(1)] })).toMatchObject({ ok: false, status: 400 });
    expect(V.snapshot().icps).toHaveLength(0);
  }));

  it("saves each profile as its own ICP with its own search, sharing the company and product, and changes one by its id", () => runInWorkspace("rs_1", () => {
    reset();
    const r = I.saveIcps({ ...base, website: "acme.test", profiles: [profile(1), profile(2, { jobTitle: "CTO", location: "United States" })] });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.icps).toHaveLength(2);
    expect(r.icps[0]).toMatchObject({ name: "Profile 1", company: "Acme", product: "Acme Mail", productDescription: base.productDescription, website: "acme.test", persona: { industryText: "Marketing services", sizeText: "10-50 employees", painPoints: "Finding leads takes too long." } });
    expect(r.icps[0].searchId).not.toBe(r.icps[1].searchId);
    const searches = V.snapshot().searches.filter((x) => x.name.startsWith("ICP:"));
    expect(searches.map((x) => x.filters.jobTitles).sort()).toEqual([["CTO"], ["Marketing director"]]);
    const again = I.saveIcps({ ...base, profiles: [{ ...profile(1, { jobTitle: "VP Marketing" }), id: r.icps[0].id }] });
    expect(again).toMatchObject({ ok: true, icps: [{ id: r.icps[0].id, searchId: r.icps[0].searchId }] });
    expect(V.snapshot().icps).toHaveLength(2);
    expect(V.snapshot().searches.find((x) => x.id === r.icps[0].searchId)!.filters.jobTitles).toEqual(["VP Marketing"]);
  }));

  it("keeps at most twenty profiles", () => runInWorkspace("rs_1", () => {
    reset();
    for (let n = 0; n < 4; n++) expect(I.saveIcps({ ...base, profiles: Array.from({ length: 5 }, (_, k) => profile(n * 5 + k)) })).toMatchObject({ ok: true });
    expect(I.saveIcps({ ...base, profiles: [profile(99)] })).toMatchObject({ ok: false, status: 409 });
  }));
});

describe("saving an ICP, and the rule before any LinkedIn campaign", () => {
  it("saves the profile with the people search that finds its persona, and keeps them in step", () => runInWorkspace("rs_1", () => {
    reset();
    expect(I.saveIcp({ ...base, product: "" , persona: { titles: ["CEO"] } })).toMatchObject({ ok: false, status: 400 });
    expect(I.saveIcp({ ...base, company: "", persona: { titles: ["CEO"] } })).toMatchObject({ ok: false, status: 400 });
    expect(I.saveIcp({ ...base, description: "tiny", persona: { titles: ["CEO"] } })).toMatchObject({ ok: false, status: 400 });
    expect(I.saveIcp({ ...base, productDescription: "", persona: { titles: ["CEO"] } })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/what your product or service does/) });
    expect(I.saveIcp({ ...base, persona: { painPoints: "only words" } })).toMatchObject({ ok: false, error: expect.stringMatching(/Describe the persona/) });
    const made = I.saveIcp({ ...base, name: "Sales leaders", website: "acme.test", persona: { titles: ["Head of Sales"], levels: ["VP"], locations: ["India"] }, note: "" });
    expect(made).toMatchObject({ ok: true });
    if (!made.ok) return;
    const snap = V.snapshot();
    expect(snap.icps).toHaveLength(1);
    const search = snap.searches.find((s) => s.id === made.icp.searchId)!;
    expect(search).toMatchObject({ name: "ICP: Sales leaders", kind: "people", filters: { jobTitles: ["Head of Sales"], locations: ["India"] } });
    expect(made.icp.note).toContain("{{first_name|there}}"); // a plain note when none was written
    const again = I.saveIcp({ ...base, name: "Sales leaders 2", persona: { titles: ["CTO"] } }, made.icp.id);
    expect(again).toMatchObject({ ok: true, icp: { id: made.icp.id, searchId: made.icp.searchId } });
    expect(V.snapshot().searches.filter((s) => s.name.startsWith("ICP:"))).toHaveLength(1); // the same search, updated
    expect(V.snapshot().searches[0].filters.jobTitles).toEqual(["CTO"]);
    expect(I.saveIcp(base, "nope")).toMatchObject({ ok: false, status: 400 });
  }));

  it("a campaign with LinkedIn steps cannot start without a profile, and can with one", () => runInWorkspace("rs_1", () => {
    reset();
    const acct = (V.saveLiAccount({ name: "Sam", url: "https://www.linkedin.com/in/sam" }) as { id: string }).id;
    mutate((db) => { db.lists.push({ id: "l", name: "L", createdAt: 0 }); });
    const steps = [{ id: "s1", type: "linkedin", action: "connect", note: "Hi" }];
    const camp = V.saveCampaign({ name: "Connect", listIds: ["l"], liAccountIds: [acct], steps });
    expect(camp.ok).toBe(true);
    const id = (camp as { id: string }).id;
    expect(V.snapshot().campaigns[0].problems.join(" ")).toMatch(/ideal customer profile \(ICP\)/);
    expect(V.launchCampaign(id)).toMatchObject({ ok: false, status: 422, error: expect.stringMatching(/ideal customer profile/) });
    // An email-only campaign needs none.
    mutate((db) => { db.senders.push({ id: "s", label: "M", host: "h", port: 587, secure: false, user: "u", pass: "p", fromEmail: "a@b.test", fromName: "A", dailyLimit: 10, sentToday: { day: "", n: 0 }, paused: false, lastError: "", createdAt: 0 } as never); });
    const mail = V.saveCampaign({ name: "Mail", listIds: ["l"], senderIds: ["s"], steps: [{ id: "s1", type: "email", subject: "Hi", body: "Hello {{unsubscribe}}" }] });
    expect(V.snapshot().campaigns.find((c) => c.name === "Mail")!.problems.join(" ")).not.toMatch(/ICP/);
    expect(mail.ok).toBe(true);
    const icp = I.saveIcp({ ...base, persona: { titles: ["CEO"] } });
    if (!icp.ok) throw new Error(icp.error);
    expect(V.saveCampaign({ icpId: icp.icp.id }, id)).toMatchObject({ ok: true, problems: [] });
    expect(V.launchCampaign(id)).toMatchObject({ ok: true });
  }));

  it("deleting a profile is refused while a running campaign uses it, then removes it and its search", () => runInWorkspace("rs_1", () => {
    reset();
    const acct = (V.saveLiAccount({ name: "Sam", url: "https://www.linkedin.com/in/sam" }) as { id: string }).id;
    mutate((db) => { db.lists.push({ id: "l", name: "L", createdAt: 0 }); });
    const icp = I.saveIcp({ ...base, persona: { titles: ["CEO"] } });
    if (!icp.ok) throw new Error(icp.error);
    const id = (V.saveCampaign({ name: "C", icpId: icp.icp.id, listIds: ["l"], liAccountIds: [acct], steps: [{ id: "s1", type: "linkedin", action: "connect", note: "Hi" }] }) as { id: string }).id;
    V.launchCampaign(id);
    expect(I.deleteIcp(icp.icp.id)).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/running campaign/) });
    V.setCampaignStatus(id, "paused");
    expect(I.deleteIcp(icp.icp.id)).toEqual({ ok: true });
    expect(V.snapshot().icps).toHaveLength(0);
    expect(V.snapshot().searches.some((s) => s.id === icp.icp.searchId)).toBe(false);
    expect(I.deleteIcp("nope")).toMatchObject({ ok: false, status: 404 });
  }));
});

describe("the extension is not given connection requests for a campaign without a profile", () => {
  it("offers nothing, and says why, until the campaign has an ICP", () => runInWorkspace("rs_1", () => {
    reset();
    const acct = (V.saveLiAccount({ name: "Sam", url: "https://www.linkedin.com/in/sam" }) as { id: string }).id;
    mutate((db) => {
      db.liAccounts[0].connectedAt = 1;
      db.campaigns.push({ id: "c", name: "Old", status: "running", listIds: [], senderIds: [], liAccountIds: [acct], steps: [], rules: {}, createdAt: 0 } as never);
      db.prospects.push({ id: "p", listId: "l", firstName: "Ann", lastName: "X", email: "", emailStatus: "unknown", emailNote: "", company: "", domain: "", title: "", phone: "", linkedin: "https://www.linkedin.com/in/ann", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 } as never);
      db.tasks.push({ id: "t", enrollmentId: "e", campaignId: "c", prospectId: "p", action: "connect", note: "Hi", accountId: acct, dueAt: 1 } as never);
    });
    const none = V.extensionTasks(acct, Date.now());
    expect(none).toMatchObject({ ok: true, tasks: [], hint: expect.stringMatching(/no ideal customer profile/) });
    const made = I.saveIcp({ ...base, persona: { titles: ["CEO"] } });
    if (!made.ok) throw new Error(made.error);
    mutate((db) => { db.campaigns[0].icpId = made.icp.id; });
    expect(V.extensionTasks(acct, Date.now())).toMatchObject({ ok: true, tasks: [{ id: "t", name: "Ann X" }], hint: "" });
  }));
});

describe("step 2: more product details", () => {
  it("must describe the product, and the profile keeps the features and benefits", () => runInWorkspace("rs_1", () => {
    reset();
    const made = I.saveIcp({ ...base, persona: { titles: ["CEO"] } });
    expect(made).toMatchObject({ ok: true, icp: { productDescription: base.productDescription, features: base.features, benefits: base.benefits } });
  }));
});
