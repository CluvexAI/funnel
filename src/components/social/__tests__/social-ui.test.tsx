// @vitest-environment jsdom
// Social Media app, end to end in a browser-like page: the real store behind a stand-in for fetch.
// Connect a test account, write a post, schedule it, see it in the planner, publish it now.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dir = mkdtempSync(path.join(tmpdir(), "sm-ui-"));
process.env.SOCIAL_MEDIA_STORE_PATH = path.join(dir, "agency.json");
process.env.SOCIAL_AI_STORE_PATH = path.join(dir, "ai-agency.json");

vi.mock("next/navigation", () => ({ usePathname: () => "/social-media" }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

// No real AI call in a test: the generator answers with its built-in fallback.
vi.mock("@/lib/content-studio/llm", () => ({ generateStructured: async (_r: unknown, fb: () => unknown) => ({ ok: true, data: fb(), provider: "builtin", raw: "" }) }));

const store = await import("@/lib/social/store");
const sc = await import("@/lib/social/store-content");
const sm = await import("@/lib/social/store-more");
const connectMod = await import("@/lib/social/connect");
const { generateCaption } = await import("@/lib/social/caption-ai");
const guardKeys = await import("@/lib/social/oauth-guard");
const { createGrant } = await import("@/lib/content-studio/social-grants");
const { PLATFORMS, captionFor: shared_captionFor } = await import("@/lib/social/shared");
const ai = await import("@/lib/social-ai/store");
const aiAi = await import("@/lib/social-ai/ai");
const emp = await import("@/lib/social-ai/employee");
const aiRules = await import("@/lib/social-ai/rules");
const { computeStats } = await import("@/lib/social/content");
const http = await import("@/lib/social/http");
const { SocialShell } = await import("../shell");
const { Planner } = await import("../planner");
const { SocialSettings } = await import("../settings");
const { SettingsMore } = await import("../settings-more");
const { ContentHub } = await import("../content-hub");
const { Statistics } = await import("../statistics");
const { InviteConnect } = await import("../invite-connect");
const { Comments } = await import("../comments");
const { IntelligenceView } = await import("../intelligence");
const { Strategy } = await import("../strategy");

let FEED_XML = "";
let PLATFORM_READY: string[] = ["facebook", "instagram", "bluesky"];
let ADMIN_VIEW = false;

/** The routes of /api/social, answered by the real store. */
async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), "http://localhost");
  const method = (init?.method ?? "GET").toUpperCase();
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  const parts = url.pathname.split("/").filter(Boolean).slice(2); // after /api/social
  const ok = (o: object) => new Response(JSON.stringify({ ok: true, ...o }));
  const bad = (error: string, status = 400) => new Response(JSON.stringify({ ok: false, error }), { status });
  const aiRes = <T,>(r: { ok: true; value: T } | { ok: false; error: string; status: number }, key: string) => (r.ok ? ok(key === "ok" ? {} : { [key]: r.value }) : bad(r.error, r.status));
  const res = <T,>(r: import("@/lib/social/store").Result<T>, key: string) => (r.ok ? ok({ [key]: r.value }) : bad(r.error, r.status));

  if (parts[0] === "brands") return ok({ brands: store.listBrands() });
  if (parts[0] === "platforms") {
    const brandId = url.searchParams.get("brand") ?? "";
    return ok({ platforms: PLATFORMS.map((p) => ({
      key: p.key, label: p.label, configured: PLATFORM_READY.includes(p.key), method: p.key === "bluesky" ? "form" : "popup", publish: p.publish, comments: p.comments, insights: p.insights,
      start: p.key === "bluesky" ? null : `/api/auth/${p.key}/start?purpose=social&portalId=${encodeURIComponent(guardKeys.smGrantKey(null, brandId))}`,
      startDirect: p.key === "instagram" ? "/api/auth/instagram/start?x=1" : null, variants: p.key === "instagram" ? { facebook: true, direct: false } : undefined,
      ...(ADMIN_VIEW ? { missing: PLATFORM_READY.includes(p.key) ? [] : [`${p.key.toUpperCase()}_APP_ID`] } : {}),
    })) });
  }
  if (parts[0] === "invite") { // the public side of an invite link
    const token = parts[1];
    if (parts[2] === "bluesky") {
      const r = await connectMod.connectInviteBluesky(token, body.handle, body.appPassword, Date.now(), async () => ({ did: "did:plc:inv", handle: "client.bsky.social", accessJwt: "A", refreshJwt: "R" }));
      return r.ok ? ok({ connected: r.value.connected }) : bad(r.error, 400);
    }
    if (parts[2] === "grant") { const r = connectMod.confirmInviteGrant(token, body.grantId, body.picks ?? []); return r.ok ? ok({ connected: r.value.connected }) : bad(r.error, 400); }
    const r = sc.resolveInvite(token);
    if (!r.ok) return bad(r.error, 404);
    return ok({ brandName: r.brandName, platforms: PLATFORMS.map((p) => ({ key: p.key, label: p.label, configured: PLATFORM_READY.includes(p.key), method: p.key === "bluesky" ? "form" : "popup", publish: p.publish, comments: p.comments, insights: p.insights, start: p.key === "bluesky" ? null : `/api/auth/${p.key}/start?portalId=${encodeURIComponent(guardKeys.smInviteKey(r.inviteId))}` })) });
  }
  if (parts[1] === "grants") { const r = connectMod.confirmGrant(parts[0], decodeURIComponent(parts[2]), body.picks ?? []); return r.ok ? ok({ accounts: r.value.accounts.map((a) => http.publicAccount(a)) }) : bad(r.error, r.status); }
  if (parts[1] === "bluesky") { const r = await connectMod.connectBluesky(parts[0], body.handle, body.appPassword, Date.now(), async () => ({ did: "did:plc:own", handle: "own.bsky.social", accessJwt: "A", refreshJwt: "R" })); return r.ok ? ok({ account: http.publicAccount(r.value) }) : bad(r.error, r.status); }
  if (parts[1] === "sync") return ok({ accounts: 0, results: 0, comments: 0, followers: 0, errors: [] });
  if (parts[1] === "caption") { const g = await generateCaption(String(body.idea ?? ""), store.getBrand(parts[0])!, [], body.platforms ?? []); return ok({ caption: g.caption }); }
  if (parts[0] === "invite-old") {
    if (method === "GET") { const r = sc.lookupInvite(parts[1]); return r.ok ? ok({ brandName: r.brandName }) : bad(r.error, 404); }
    const r = sc.redeemInvite(parts[1], body.platform, body.name);
    return r.ok ? ok({ connected: r.account.name }) : bad(r.error, 400);
  }
  const brand = parts[0];
  if (parts[1] === "comments") {
    if (parts[2] === "read") return ok({ ...sm.markRead(brand, "all") });
    if (parts[2]) {
      if (method === "DELETE") { const r = sm.deleteComment(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
      if (body.action === "reply") return res(sm.replyToComment(brand, parts[2], body.reply), "comment");
      return res(sm.markRead(brand, [parts[2]]), "result");
    }
    if (method === "GET") {
      const sp = url.searchParams;
      return ok(sm.listComments(brand, { unread: sp.get("unread") === "1" || undefined, replied: sp.get("replied") === "1" ? true : undefined, q: sp.get("q") ?? "", accountId: sp.get("account") || undefined }, Number(sp.get("page")) || 1));
    }
    return res(sm.addComment(brand, body.accountId, body), "comment");
  }
  if (parts[1] === "results") {
    if (method === "GET") return ok({ results: sm.listResults(brand) });
    if (typeof body.accountId === "string") return res(sm.recordFollowers(brand, body.accountId, body.followers), "snapshot");
    return res(sm.recordResult(brand, body.postId, body), "result");
  }
  if (parts[1] === "categories") {
    if (method === "GET") return ok({ categories: sm.listCategories(brand) });
    if (method === "DELETE") { const r = sm.deleteCategory(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
    return res(sm.createCategory(brand, body), "category");
  }
  if (parts[1] === "feeds") {
    if (method === "GET") return ok({ feeds: sm.listFeeds(brand) });
    if (method === "DELETE") { const r = sm.deleteFeed(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
    if (method === "PATCH" && body.action === "check") return res(await sm.checkFeed(brand, parts[2], async () => FEED_XML), "result");
    if (method === "PATCH") return res(sm.setFeedStatus(brand, parts[2], body.status), "feed");
    return res(sm.createFeed(brand, body), "feed");
  }
  if (parts[1] === "review-rules") {
    if (method === "GET") return ok({ rules: sm.listReviewRules(brand) });
    if (method === "DELETE") { const r = sm.deleteReviewRule(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
    if (method === "PATCH") return res(sm.setReviewRuleStatus(brand, parts[2], body.status), "rule");
    return res(sm.createReviewRule(brand, body), "rule");
  }
  if (parts[1] === "reviews") return method === "GET" ? ok({ reviews: sm.listReviews(brand) }) : res(sm.addReview(brand, body), "review");
  if (parts[1] === "intelligence") return ok(sm.intelligence(brand));
  if (parts[1] === "setup") return sc.finishSetup(brand, body).ok ? ok({}) : bad("x");
  if (parts[1] === "company") return method === "GET" ? ok({ company: ai.getCompany(brand) }) : aiRes(ai.saveCompany(brand, body), "company");
  if (parts[1] === "product") return method === "GET" ? ok({ product: ai.getProduct(brand) }) : aiRes(ai.saveProduct(brand, body), "product");
  if (parts[1] === "icps") {
    if (parts[2]) {
      if (method === "DELETE") return aiRes(ai.deleteIcp(brand, parts[2]), "ok");
      if (body.action === "primary") return aiRes(ai.setPrimaryIcp(brand, parts[2]), "ok");
      if (body.action === "archive") return aiRes(ai.archiveIcp(brand, parts[2]), "ok");
      if (body.action === "duplicate") return aiRes(ai.duplicateIcp(brand, parts[2]), "icp");
      return aiRes(ai.updateIcp(brand, parts[2], body), "icp");
    }
    if (method === "GET") return ok({ icps: ai.listIcps(brand, url.searchParams.get("archived") === "1") });
    if (body.generate === true) {
      const g = await aiAi.generateIcps(ai.getCompany(brand)!, ai.getProduct(brand), ai.listIcps(brand));
      const saved = ai.addIcps(brand, g.icps, "ai");
      return saved.ok ? ok({ icps: saved.value.added, skipped: saved.value.skipped, provider: g.provider }) : bad(saved.error, saved.status);
    }
    const out = ai.addIcps(brand, body.profiles ?? [], "manual");
    return out.ok ? ok({ icps: out.value.added, skipped: out.value.skipped }) : bad(out.error, out.status);
  }
  if (parts[1] === "voice") {
    if (parts[2] === "learn") return ok({ suggestion: aiRules.learnVoiceFromPosts(body.posts ?? []), from: "your examples", count: (body.posts ?? []).length });
    if (parts[2] === "check") { const v = ai.getVoice(brand); return v ? ok({ ...aiRules.toneScore(body.text, v) }) : bad("Save the voice card first."); }
    return method === "GET" ? ok({ voice: ai.getVoice(brand) }) : aiRes(ai.saveVoice(brand, body), "voice");
  }
  if (parts[1] === "trends") {
    if (parts[2] === "scan") { const r = await emp.scan(brand, { force: body.force === true }); return r.ok ? ok({ ...r.value }) : bad(r.error, r.status); }
    return ok({ signals: ai.listSignals(brand), liveAvailable: aiRules.liveTrendData(), lastScanAt: ai.getSettings(brand).lastScanAt, lastUsedLive: false });
  }
  if (parts[1] === "opportunities") {
    if (parts[3] === "draft") { const r = await emp.draft(brand, parts[2], { platforms: body.platforms }); return r.ok ? ok({ ...r.value }) : bad(r.error, r.status); }
    if (parts[3] === "dismiss") return aiRes(ai.setOpportunityStatus(brand, parts[2], "dismissed"), "opportunity");
    const st = url.searchParams.get("status");
    return ok({ opportunities: ai.listOpportunities(brand, st === "new" || st === "drafted" || st === "dismissed" ? st : undefined) });
  }
  if (parts[1] === "candidates") {
    if (!parts[2]) return ok({ candidates: ai.listCandidates(brand) });
    if (parts[3] === "send") { const r = emp.sendToApproval(brand, parts[2]); return r.ok ? ok({ ...r.value }) : bad(r.error, r.status); }
    if (parts[3] === "reject") return aiRes(emp.rejectDraft(brand, parts[2], body.reason ?? ""), "candidate");
    if (parts[3] === "rewrite") return aiRes(await emp.rewrite(brand, parts[2], body.note), "candidate");
    return aiRes(ai.updateCandidate(brand, parts[2], { text: body.text, blocked: aiRules.hardFails(body.text, { facts: "" }) }), "candidate");
  }
  if (parts[1] === "ai-settings") return method === "GET" ? ok({ settings: ai.getSettings(brand) }) : aiRes(ai.patchSettings(brand, body), "settings");
  if (parts[1] === "learnings") return ok({ ...emp.learningReport(brand) });
  if (parts[1] === "templates") {
    if (method === "GET") return ok({ templates: sc.listTemplates(brand) });
    if (method === "DELETE") { const r = sc.deleteTemplate(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
    return res(sc.createTemplate(brand, body), "template");
  }
  if (parts[1] === "recurring") {
    if (method === "GET") return ok({ rules: sc.listRecurring(brand) });
    if (method === "PATCH") return res(sc.setRecurringStatus(brand, parts[2], body.status), "rule");
    if (method === "DELETE") { const r = sc.deleteRecurring(brand, parts[2], url.searchParams.get("withPosts") === "1"); return r.ok ? ok({}) : bad(r.error, r.status); }
    return res(sc.createRecurring(brand, body), "rule");
  }
  if (parts[1] === "imports") {
    if (method === "DELETE") return res(sc.undoImport(brand, parts[2]), "result");
    if (body.commit === true) return res(sc.commitImport(brand, body.csv, body.accountIds), "result");
    const r = sc.previewImport(brand, body.csv, body.accountIds);
    return r.ok ? ok({ ...r.value }) : bad(r.error, r.status);
  }
  if (parts[1] === "stats") { const to = Number(url.searchParams.get("to")); const from = Number(url.searchParams.get("from")); const d = store.readDb(); return ok({ from, to, ...computeStats(d.posts.filter((p) => p.brandId === brand), d.accounts.filter((a) => a.brandId === brand), from, to), results: sm.resultTotals(brand, from, to, []), lastSynced: null, note: "note" }); }
  if (parts[1] === "invites") {
    if (method === "GET") return ok({ invites: sc.listInvites(brand) });
    if (method === "DELETE") { const r = sc.revokeInvite(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
    const r = sc.createInvite(brand); return r.ok ? ok({ id: r.value.id, expiresAt: r.value.expiresAt, url: `http://localhost/social-connect/${r.value.token}` }) : bad(r.error, r.status);
  }
  if (parts[1] === "accounts") {
    if (method === "GET") return ok({ accounts: store.listAccounts(brand).map((a) => http.publicAccount(a)) });
    if (method === "POST") { const r = store.connectSandbox(brand, body.platform, body.name); return r.ok ? ok({ account: http.publicAccount(r.value) }) : bad(r.error, r.status); }
    if (method === "PATCH") { const r = store.setSyncPosts(brand, parts[2], body.syncPosts === true); return r.ok ? ok({ account: http.publicAccount(r.value) }) : bad(r.error, r.status); }
    if (method === "DELETE") { const r = store.removeAccount(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
  }
  if (parts[1] === "groups") return method === "GET" ? ok({ groups: store.listGroups(brand) }) : res(store.createGroup(brand, body.name, body.accountIds), "group");
  if (parts[1] === "posts" && !parts[2]) {
    if (method === "GET") {
      const q = http.filtersFromQuery(url.searchParams);
      return url.searchParams.get("all") === "1" ? ok({ items: store.listPostsAll(brand, q.filters) }) : ok(store.listPosts(brand, q.filters, q.page));
    }
    return res(store.createPost(brand, body), "post");
  }
  if (parts[1] === "posts" && parts[2]) {
    if (method === "DELETE") { const r = store.deletePost(brand, parts[2]); return r.ok ? ok({}) : bad(r.error, r.status); }
    if (body.action === "publish-now") return res(store.publishNow(brand, parts[2]), "post");
    if (body.action === "schedule") return res(store.schedulePost(brand, parts[2], body.scheduledAt), "post");
    if (body.action === "queue") return res(sm.queuePost(brand, parts[2], body.categoryId), "post");
    if (body.action === "approve") return res(sc.approvePost(brand, parts[2]), "post");
    if (body.action === "reject") return res(sc.rejectPost(brand, parts[2], body.note), "post");
    if (body.action === "cancel") return res(store.cancelPost(brand, parts[2]), "post");
    if (body.action === "duplicate") return res(store.duplicatePost(brand, parts[2]), "post");
    return res(store.updatePost(brand, parts[2], body), "post");
  }
  return bad("not found", 404);
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
beforeAll(() => { vi.stubGlobal("fetch", vi.fn(fakeFetch)); });
afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); root = null; host = null; });

const settle = async (ms = 80) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const text = () => host?.textContent ?? "";
const button = (label: string | RegExp) => [...(host?.ownerDocument.body.querySelectorAll("button") ?? [])].find((b) => (typeof label === "string" ? b.textContent?.trim() === label : label.test(b.textContent ?? ""))) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined) => { if (!el) throw new Error("not found"); await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};

async function mount(ui: React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(ui); });
  await settle(150);
  if (document.body.textContent?.includes("Set up Social Media")) await click(button("Skip for now")); // the first-run wizard
}

describe("Social Media in the browser", () => {
  it("opens with the first brand, a planner that asks for an account, and the tabs of the plan", async () => {
    await mount(<SocialShell><Planner /></SocialShell>);
    expect(text()).toContain("My brand");
    for (const t of ["Planner", "Content", "Comments", "Statistics", "Intelligence", "Settings"]) expect(text()).toContain(t);
    expect(text()).toContain("Start by adding an account");
  });

  it("connects a test account, writes a post, schedules it, and lists it; publishing now marks it published", async () => {
    await mount(<SocialShell><Planner /></SocialShell>);

    await click(button("Socials"));
    expect(document.body.textContent).toContain("nothing is posted to the platform");
    await click(button(/Test Facebook/));
    expect(document.body.textContent).toContain("Connected: Test Facebook 1.");
    await click(button("✕"));

    await click(button("New Post"));
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("New Social Post");
    const chip = [...document.body.querySelectorAll("button")].find((b) => b.getAttribute("aria-pressed") !== null && /Test Facebook/.test(b.textContent ?? ""));
    await click(chip);
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "AEO tips for local restaurants");
    const soon = new Date(Date.now() + 10 * 86_400_000); // inside the planner's default window (six months either way)
    const pad = (n: number) => String(n).padStart(2, "0");
    await click(button(/Advanced options/));
    await typeInto(document.getElementById("sm-when") as HTMLInputElement, `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T10:00`);
    await click(button("Schedule"));
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await settle(150);
    expect(text()).toContain("AEO tips for local restaurants");
    expect(text()).toContain("Scheduled");

    await click(button("Publish now"));
    await settle(150);
    expect(text()).toContain("Published");
  });

  it("shows a reason, and keeps the typed post as a draft, when scheduling is refused", async () => {
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("New Post"));
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "No account chosen");
    await click(button("Post now")); // no date chosen: the main button posts now
    expect(document.body.querySelector('[role="alert"]')?.textContent).toMatch(/at least one account/);
    await click(button("Save for later"));
    await settle(150);
    expect(text()).toContain("No account chosen");
    expect(text()).toContain("Draft");
  });

  it("lists the accounts in Settings with their type and validity, and disconnects one", async () => {
    await mount(<SocialShell><SocialSettings /></SocialShell>);
    expect(text()).toContain("Social accounts");
    expect(text()).toContain("Test Facebook 1");
    expect(text()).toContain("Page");
    expect(text()).toContain("No expiry");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await click(button("Disconnect"));
    await settle(150);
    expect(text()).not.toContain("Test Facebook 1");
  });
});

// ─── phase 2+: wizard, calendar, content hub, statistics, invite links ──────────────────────────────

const pickBrand = (id: string) => window.localStorage.setItem("cluvex.social.brand", id);
const firstBrand = () => store.listBrands()[0];
const tab = (name: string) => [...document.body.querySelectorAll('[role="tab"]')].find((b) => b.textContent === name);
const chipOf = (name: RegExp) => [...document.body.querySelectorAll("button")].find((b) => b.getAttribute("aria-pressed") !== null && name.test(b.textContent ?? ""));

describe("the first-run wizard", () => {
  it("opens on a new brand, walks Company, Product and ICPs with ICPs generated and written, and is not shown again", async () => {
    const made = store.createBrand({ name: "Wizard Brand" });
    if (!made.ok) throw new Error("x");
    pickBrand(made.value.id);
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<SocialShell><Planner /></SocialShell>); });
    await settle(200);
    expect(document.body.textContent).toContain("Step 1 of 3");
    await typeInto(document.getElementById("co-product") as HTMLInputElement, "Wedding photography");
    await typeInto(document.getElementById("co-company") as HTMLInputElement, "Lens Studio");
    await typeInto(document.getElementById("co-desc") as HTMLTextAreaElement, "We photograph weddings for couples in Pune.");
    await click(button("Save company"));
    await settle(100);
    expect(ai.getCompany(made.value.id)?.companyName).toBe("Lens Studio");
    await click(button("Next"));
    expect(document.body.textContent).toContain("Step 2 of 3");
    await typeInto(document.getElementById("pr-desc") as HTMLTextAreaElement, "Full-day wedding photography.");
    await click(button("Save product details"));
    await settle(100);
    await click(button("Next"));
    expect(document.body.textContent).toContain("Ideal customer profiles");
    await click(button("Generate ICPs"));
    await settle(150);
    expect(document.body.textContent).toContain("suggested");
    expect(document.body.textContent).toContain("Primary");
    await click(button(/Add custom ICP/));
    await typeInto(document.getElementById("icp-name") as HTMLInputElement, "Planning couples");
    await typeInto(document.getElementById("icp-industry") as HTMLInputElement, "Weddings");
    await typeInto(document.getElementById("icp-location") as HTMLInputElement, "Pune");
    await click(button("Consumer (B2C)"));
    await typeInto(document.getElementById("icp-pain") as HTMLTextAreaElement, "Short on time");
    await click(button("Save profile"));
    await settle(100);
    expect(document.body.textContent).toContain("written by you");
    await click(button("Finish"));
    await settle(150);
    expect(document.body.textContent).not.toContain("Step 3 of 3");
    expect(store.getBrand(made.value.id)).toMatchObject({ setupDone: true });
    expect(ai.listIcps(made.value.id).length).toBeGreaterThanOrEqual(3);
  });
});

describe("the calendar", () => {
  it("shows the month with its posts, moves between months, and returns to the list", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    const acc = store.listAccounts(b.id)[0] ?? (store.connectSandbox(b.id, "facebook", "Cal Page") as { ok: true; value: { id: string } }).value;
    store.createPost(b.id, { caption: "Calendar post today", accountIds: [acc.id], scheduledAt: Date.now() });
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("calendar"));
    expect(text()).toContain("Mon");
    expect(text()).toContain(new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" }));
    expect(text()).toContain("Calendar post today");
    // Two months on: next month's grid can start with the last days of this month (and show today's post).
    await click(document.querySelector('button[aria-label="Next month"]') as HTMLButtonElement);
    await click(document.querySelector('button[aria-label="Next month"]') as HTMLButtonElement);
    expect(text()).not.toContain("Calendar post today");
    await click(button("Today"));
    expect(text()).toContain("Calendar post today");
    await click(button("list"));
    expect(text()).toContain("Rows per page");
  });
});

describe("the content hub", () => {
  it("checks a CSV file row by row, schedules the good rows, and undoes the import", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    await mount(<SocialShell><ContentHub /></SocialShell>);
    expect(text()).toContain("Bulk upload");
    await click(chipOf(/Page|Test/));
    const csv = "date,text,link,media\n2099-05-01 10:00,CSV post one,,\n2020-01-01 10:00,Too old,,";
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([csv], "posts.csv", { type: "text/csv" });
    (file as unknown as { text: () => Promise<string> }).text = async () => csv;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle(50);
    await click(button(/Check the file/));
    expect(text()).toContain("The date is in the past.");
    expect(text()).toContain("1 ready, 1 with errors");
    await click(button(/Schedule 1 post/));
    expect(text()).toContain("1 post scheduled.");
    expect(store.listPosts(b.id, { q: "CSV post one" }, { page: 1, pageSize: 10 }).total).toBe(1);
    await click(button("Undo this import"));
    expect(text()).toContain("Import undone: 1 post removed.");
    expect(store.listPosts(b.id, { q: "CSV post one" }, { page: 1, pageSize: 10 }).total).toBe(0);
  });

  it("saves a template, and Use starts a new post from it", async () => {
    pickBrand(firstBrand().id);
    await mount(<SocialShell><ContentHub /></SocialShell>);
    await click(tab("Templates"));
    await typeInto(document.getElementById("tpl-name") as HTMLInputElement, "Weekly offer");
    await typeInto(document.getElementById("tpl-cap") as HTMLTextAreaElement, "This week only: 20% off");
    await click(button("Save template"));
    expect(text()).toContain("Weekly offer");
    await click(button("Use"));
    expect((document.getElementById("sm-caption") as HTMLTextAreaElement).value).toBe("This week only: 20% off");
  });

  it("approves a post that waits for review, and sends another back with a note", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    const acc = store.listAccounts(b.id)[0];
    const a = store.createPost(b.id, { caption: "Review me A", accountIds: [acc.id], scheduledAt: Date.now() + 86_400_000, submit: true });
    const c = store.createPost(b.id, { caption: "Review me B", accountIds: [acc.id], submit: true });
    if (!a.ok || !c.ok) throw new Error("x");
    await mount(<SocialShell><ContentHub /></SocialShell>);
    await click(tab("Approval"));
    expect(text()).toContain("Review me A");
    await click([...document.body.querySelectorAll("button")].find((x) => x.textContent === "Approve"));
    expect(store.getPost(b.id, a.value.id)?.status).toBe("scheduled");
    vi.spyOn(window, "prompt").mockReturnValue("Add the price");
    await click(button("Request changes"));
    expect(store.getPost(b.id, c.value.id)).toMatchObject({ status: "draft", error: "Changes requested: Add the price" });
    expect(text()).toContain("Nothing is waiting for approval.");
  });
});

describe("statistics", () => {
  it("shows the counts against the period before, and says what needs a real connection", async () => {
    pickBrand(firstBrand().id);
    await mount(<SocialShell><Statistics /></SocialShell>);
    await settle(150);
    expect(text()).toContain("Number of posts");
    expect(text()).toContain("Published");
    expect(text()).toContain("Total likes");
    expect(text()).toContain("Not available");
    expect(text()).toContain("Posts per platform");
  });
});

describe("invite links", () => {
  it("are made in Settings (shown once), revoked, and a client connects through the public page, once", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    await mount(<SocialShell><SettingsMore /></SocialShell>);
    await click(button("Social connect invite"));
    const shown = (document.querySelector('input[aria-label="New invite link"]') as HTMLInputElement).value;
    expect(shown).toMatch(/\/social-connect\/[A-Za-z0-9_-]{40,}$/);
    expect(text()).toContain("Active");
    await click(button("Revoke"));
    expect(text()).toContain("Revoked");
    expect(JSON.stringify(sc.listInvites(b.id))).not.toContain(shown.split("/").pop()!);

    const inv = sc.createInvite(b.id);
    if (!inv.ok) throw new Error("x");
    await act(async () => root?.unmount()); host?.remove();
    await mount(<InviteConnect token={inv.value.token} />);
    expect(text()).toContain(`Connect your account for ${b.name}`);
    await click(button(/Bluesky/));
    await typeInto(document.getElementById("bsky-handle") as HTMLInputElement, "client.bsky.social");
    await typeInto(document.getElementById("bsky-pw") as HTMLInputElement, "abcd-efgh-ijkl-mnop");
    await click(button("Connect"));
    expect(text()).toContain("client.bsky.social");
    expect(text()).toContain("connected");
    expect(store.listAccounts(b.id).some((a) => a.platform === "bluesky" && a.name === "client.bsky.social" && a.mode === "app-password")).toBe(true);

    await act(async () => root?.unmount()); host?.remove();
    await mount(<InviteConnect token={inv.value.token} />);
    expect(text()).toContain("Link not valid");
    expect(text()).not.toContain(b.name);
  });
});

// ─── phase 3: comments, results, categories, feeds, reviews, intelligence ───────────────────────────

describe("the comments inbox", () => {
  it("adds a sample comment on a test account, filters, replies, marks read and deletes", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    await mount(<SocialShell><Comments /></SocialShell>);
    expect(text()).toContain("No comments yet.");
    await click(button("Add a sample comment"));
    await typeInto(document.querySelector('input[aria-label="Author"]') as HTMLInputElement, "Asha");
    await typeInto(document.querySelector('textarea[aria-label="Comment text"]') as HTMLTextAreaElement, "Do you deliver on Sundays?");
    await click(button("Add comment"));
    expect(text()).toContain("Do you deliver on Sundays?");
    expect(text()).toContain("sample");
    expect(text()).toContain("Mark all read (1)");
    await click(button("Reply"));
    await typeInto(document.querySelector('textarea[aria-label="Your reply"]') as HTMLTextAreaElement, "Yes, 10am to 8pm.");
    await click(button("Send reply"));
    expect(text()).toContain("Yes, 10am to 8pm.");
    expect(text()).not.toContain("Mark all read (");
    expect(sm.listComments(b.id, { replied: true }).total).toBe(1);
    await typeInto(document.querySelector('input[aria-label="Search by word"]') as HTMLInputElement, "zzzz");
    await settle(100);
    expect(text()).toContain("No comments yet.");
    await typeInto(document.querySelector('input[aria-label="Search by word"]') as HTMLInputElement, "");
    await settle(100);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await click(button("Delete"));
    expect(sm.listComments(b.id, {}).total).toBe(0);
  });
});

describe("the new content tabs", () => {
  it("makes a category with slots, a feed that is checked, and a review rule that makes a post to approve", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    await mount(<SocialShell><ContentHub /></SocialShell>);

    await click(tab("Category queue"));
    await typeInto(document.getElementById("cat-name") as HTMLInputElement, "Weekly tips");
    await click(button("Add slot"));
    await click(button("Create category"));
    expect(text()).toContain("Weekly tips");
    expect(sm.listCategories(b.id)).toHaveLength(1);

    await click(tab("RSS"));
    await click(chipOf(/Page|Test/));
    await typeInto(document.getElementById("rss-url") as HTMLInputElement, "https://example.com/feed.xml");
    await click(button("Add feed"));
    expect(text()).toContain("https://example.com/feed.xml");
    FEED_XML = "<rss><channel><item><title>First</title><guid>g1</guid><description>Old</description></item></channel></rss>";
    await click(button("Check now"));
    expect(text()).toContain("Nothing new."); // the first check only remembers
    FEED_XML = "<rss><channel><item><title>Fresh article</title><guid>g2</guid><description>New</description></item><item><title>First</title><guid>g1</guid></item></channel></rss>";
    await click(button("Check now"));
    expect(text()).toContain("1 new post waiting for approval.");
    expect(store.listPosts(b.id, { q: "Fresh article" }, { page: 1, pageSize: 10 }).items[0]).toMatchObject({ status: "pending_approval", source: "rss" });

    await click(tab("Review"));
    await click(chipOf(/Page|Test/));
    await click(button("Create rule"));
    expect(text()).toContain("and above");
    await typeInto(document.querySelector('input[aria-label="Reviewer name"]') as HTMLInputElement, "Maya");
    await typeInto(document.querySelector('textarea[aria-label="Review text"]') as HTMLTextAreaElement, "Lovely service");
    await click(button("Add sample review"));
    expect(text()).toContain("made into a post");
    expect(store.listPosts(b.id, { q: "Lovely service" }, { page: 1, pageSize: 10 }).items[0]).toMatchObject({ status: "pending_approval", source: "review" });
  });

  it("puts a post in a category queue from the composer, in the category's next free slot", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    const cat = sm.listCategories(b.id)[0];
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("New Post"));
    await click(chipOf(/Page|Test/));
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "Queued by category");
    await click(button(/Advanced options/));
    const select = document.getElementById("sm-cat") as HTMLSelectElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, cat.id); select.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(button("Add to queue"));
    await settle(100);
    const made = store.listPosts(b.id, { q: "Queued by category" }, { page: 1, pageSize: 10 }).items[0];
    expect(made).toMatchObject({ status: "scheduled", categoryId: cat.id });
    expect(made.scheduledAt).toBeGreaterThan(Date.now());
  });
});

describe("results in Statistics", () => {
  it("takes the results of a published post by hand and shows them as totals", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    const acc = store.listAccounts(b.id)[0];
    const post = store.createPost(b.id, { caption: "Results post", accountIds: [acc.id], scheduledAt: Date.now() });
    if (!post.ok) throw new Error("x");
    store.publishNow(b.id, post.value.id);
    await mount(<SocialShell><Statistics /></SocialShell>);
    await settle(150);
    const select = document.querySelector('select[aria-label="Published post"]') as HTMLSelectElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, post.value.id); select.dispatchEvent(new Event("change", { bubbles: true })); });
    await typeInto(document.querySelector('input[aria-label="likes"]') as HTMLInputElement, "42");
    await typeInto(document.querySelector('input[aria-label="comments"]') as HTMLInputElement, "7");
    await click(button("Save results"));
    expect(text()).toContain("Results saved.");
    expect(sm.listResults(b.id).find((r) => r.postId === post.value.id)).toMatchObject({ likes: 42, comments: 7 });
    expect(text()).toContain("entered by hand");
    await typeInto(document.querySelector('input[aria-label="Followers today"]') as HTMLInputElement, "1500");
    await click(button("Save follower count"));
    expect(text()).toContain("Follower count saved.");
  });
});

describe("Social Intelligence", () => {
  it("asks for five published posts first, then describes the pattern with its sample size", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    await mount(<SocialShell><IntelligenceView /></SocialShell>);
    await settle(100);
    expect(text()).toContain("Based on");
    expect(text()).toContain("Beta.");
    const acc = store.listAccounts(b.id)[0];
    for (let i = 0; i < 6; i++) { const p = store.createPost(b.id, { caption: `Pattern post ${i} #tips`, accountIds: [acc.id], scheduledAt: Date.now() }); if (p.ok) store.publishNow(b.id, p.value.id); }
    await act(async () => root?.unmount()); host?.remove();
    await mount(<SocialShell><IntelligenceView /></SocialShell>);
    await settle(100);
    expect(text()).toContain("Posts by day (UTC)");
    expect(text()).toContain("#tips");
    expect(text()).toContain("Your busiest day");
    expect(text()).toContain("patterns in what you posted, not proof");
  });
});

// ─── real connections: the platform grid, Instagram's two ways in, the Bluesky form and the popup sign-in ───────────

describe("Connect socials (real accounts)", () => {
  it("lists the nine platforms with what each can do, shows the ones not set up as such, and tells only an admin what is missing", async () => {
    pickBrand(firstBrand().id);
    PLATFORM_READY = ["facebook", "instagram", "bluesky"];
    ADMIN_VIEW = false;
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("Socials"));
    for (const p of PLATFORMS) expect(document.body.textContent).toContain(p.label);
    expect(document.body.textContent).toContain("Post · Comments · Analytics"); // Facebook
    expect(document.body.textContent).toContain("Not set up yet"); // TikTok, Pinterest...
    expect(document.body.textContent).toContain("TikTok can be connected, but posting there is not available yet.");
    expect(document.body.textContent).not.toContain("Admin: set up");
    const li = [...document.body.querySelectorAll("button")].find((b) => /^TTikTok/.test(b.textContent ?? "")) as HTMLButtonElement;
    expect(li.disabled).toBe(true);
    await click(button("✕"));
    await act(async () => root?.unmount()); host?.remove();

    ADMIN_VIEW = true;
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("Socials"));
    expect(document.body.textContent).toContain("Admin: set up the platforms that are not ready");
    expect(document.body.textContent).toContain("TIKTOK_APP_ID");
    ADMIN_VIEW = false;
  });

  it("asks how to connect Instagram: with Facebook (ready) or directly (not set up), and goes back", async () => {
    pickBrand(firstBrand().id);
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("Socials"));
    await click([...document.body.querySelectorAll("button")].find((b) => /^IInstagram/.test(b.textContent ?? "")));
    expect(document.body.textContent).toContain("Choose how to connect Instagram");
    expect(document.body.textContent).toContain("Instagram with Facebook");
    expect(document.body.textContent).toContain("Direct Instagram Integration");
    expect(document.body.textContent).toContain("Meta API only supports business and creator Instagram accounts");
    const selects = [...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Select" || b.textContent === "Not set up") as HTMLButtonElement[];
    expect(selects.map((b) => [b.textContent, b.disabled])).toEqual([["Select", false], ["Not set up", true]]);
    await click(document.querySelector('button[aria-label="Back"]') as HTMLButtonElement);
    expect(document.body.textContent).toContain("Post · Comments · Analytics");
  });

  it("connects Bluesky with a handle and an app password, shows the tips, and refuses a main password in plain words", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("Socials"));
    await click([...document.body.querySelectorAll("button")].find((x) => /^BBluesky/.test(x.textContent ?? "")));
    expect(document.body.textContent).toContain("Connect to Bluesky");
    expect(document.body.textContent).toContain("Use an App Password, not your main Bluesky password.");
    expect(document.body.textContent).toContain("Generate an app password in your Bluesky account");
    const connectBtn = () => [...document.body.querySelectorAll("button")].find((x) => x.textContent === "Connect") as HTMLButtonElement;
    expect(connectBtn().disabled).toBe(true); // both fields are required
    await typeInto(document.getElementById("bsky-handle") as HTMLInputElement, "own.bsky.social");
    await typeInto(document.getElementById("bsky-pw") as HTMLInputElement, "my main password");
    await click(connectBtn());
    expect(document.body.querySelector('[role="alert"]')?.textContent).toMatch(/App Password/);
    expect(store.listAccounts(b.id).some((a) => a.platform === "bluesky" && a.name === "own.bsky.social")).toBe(false);
    await typeInto(document.getElementById("bsky-pw") as HTMLInputElement, "abcd-efgh-ijkl-mnop");
    await click(connectBtn());
    expect(document.body.textContent).toContain("Connected: own.bsky.social.");
    const saved = store.listAccounts(b.id).find((a) => a.name === "own.bsky.social");
    expect(saved).toMatchObject({ mode: "app-password", platform: "bluesky" });
    expect(JSON.stringify(store.readDb())).not.toContain("abcd-efgh-ijkl-mnop"); // the password is never kept
  });

  it("opens the platform's sign-in in a popup, takes the grant it reports, lets the person pick what to connect, and saves it with encrypted tokens", async () => {
    const b = firstBrand();
    pickBrand(b.id);
    const opened: string[] = [];
    const fakePopup = { closed: false, close() { this.closed = true; } };
    vi.stubGlobal("open", (url: string) => { opened.push(url); return fakePopup; });
    window.open = ((url: string) => { opened.push(url); return fakePopup; }) as unknown as typeof window.open;
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("Socials"));
    await click([...document.body.querySelectorAll("button")].find((x) => /^FFacebook/.test(x.textContent ?? "")));
    expect(opened[0]).toContain("/api/auth/facebook/start?purpose=social&portalId=");
    expect(decodeURIComponent(opened[0])).toContain(`sm|agency|${b.id}`);
    expect(document.body.textContent).toContain("Continue in the Facebook window");

    const { grantId, options } = createGrant(guardKeys.smGrantKey(null, b.id), "facebook", [
      { kind: "facebook", id: "pg-ui-1", label: "Cluvex Digital Solutions", sub: "Facebook Page", token: "PAGE-TOKEN-1", expiresAt: null },
      { kind: "facebook", id: "pg-ui-2", label: "Another Page", sub: "Facebook Page", token: "PAGE-TOKEN-2", expiresAt: null },
    ]);
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { origin: window.location.origin, data: { type: "fb-auth-success", social: true, grantId, options, fbUser: { name: "Tanmoy Mondal" } } })); });
    expect(document.body.textContent).toContain("Choose what to connect for Tanmoy Mondal");
    expect(document.body.textContent).toContain("Cluvex Digital Solutions");
    const connectBtn = () => [...document.body.querySelectorAll("button")].find((x) => /^Connect \d* ?accounts?$/.test((x.textContent ?? "").trim())) as HTMLButtonElement;
    expect(connectBtn().disabled).toBe(true);
    await act(async () => { (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click(); });
    await click(connectBtn());
    expect(document.body.textContent).toContain("Connected: Cluvex Digital Solutions.");
    const saved = store.listAccounts(b.id).find((a) => a.externalId === "pg-ui-1");
    expect(saved).toMatchObject({ platform: "facebook", mode: "oauth", status: "connected" });
    expect(saved?.encryptedToken).not.toContain("PAGE-TOKEN-1");
    expect(connectMod.accountToken(saved!)).toBe("PAGE-TOKEN-1");
    expect(store.listAccounts(b.id).some((a) => a.externalId === "pg-ui-2")).toBe(false); // not picked
  });

  it("ignores a message that does not come from this page, and shows the reason when the platform sign-in fails", async () => {
    pickBrand(firstBrand().id);
    window.open = (() => ({ closed: false, close() {} })) as unknown as typeof window.open;
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("Socials"));
    await click([...document.body.querySelectorAll("button")].find((x) => /^FFacebook/.test(x.textContent ?? "")));
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { origin: "https://evil.example.com", data: { type: "fb-auth-success", social: true, grantId: "x", options: [{ kind: "facebook", id: "1", label: "Fake" }] } })); });
    expect(document.body.textContent).not.toContain("Fake");
    expect(document.body.textContent).toContain("Continue in the Facebook window");
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { origin: window.location.origin, data: { type: "fb-auth-error", code: "permission_denied", reason: "You cancelled the sign-in." } })); });
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain("You cancelled the sign-in.");
    expect(document.body.textContent).toContain("Post · Comments · Analytics");
  });
});

// ─── the New Social Post screen ──────────────────────────────────────────────

describe("the New Social Post screen", () => {
  const openEditor = async () => {
    const b = firstBrand();
    pickBrand(b.id);
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("New Post"));
    return b;
  };
  const accountChips = () => [...document.body.querySelectorAll("button")].filter((x) => x.getAttribute("aria-pressed") !== null && /Test|Page|Insta|Cal/.test(x.textContent ?? ""));

  it("is a full screen with Back, the character limit, the toolbar, a follow up comment and the Post menu", async () => {
    await openEditor();
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    for (const t of ["New Social Post", "Post to", "Customize for each channel", "Type content", "Char limit", "Follow up comment", "Advanced options", "Post Preview", "Save for later"]) expect(dialog.textContent, t).toContain(t);
    for (const t of ["Emoji", "Add photos or videos", "Hashtag", "Link"]) expect(dialog.querySelector(`button[aria-label="${t}"]`), t).not.toBeNull();
    expect(dialog.textContent).toContain("✦ AI");
    await click(document.querySelector('button[aria-label="More ways to post"]') as HTMLButtonElement);
    for (const t of ["Post now", "Schedule", "Ask for approval"]) expect([...dialog.querySelectorAll('[role="menuitem"]')].some((x) => x.textContent === t), t).toBe(true);
    await click(document.querySelector('button[aria-label="Back"]') as HTMLButtonElement);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows a preview of the post per selected account, and the caption as typed", async () => {
    await openEditor();
    expect(document.body.textContent).toContain("Choose an account to see how the post will look.");
    await click(accountChips()[0]);
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "Fresh bread every morning");
    const preview = document.querySelector('aside[aria-label="Post preview"]') as HTMLElement;
    expect(preview.querySelector("article")?.textContent).toContain("Fresh bread every morning");
    expect(preview.textContent).toContain("JUST NOW");
    expect(preview.textContent).toContain("Make your post stand out with photos or a video or a GIF");
    expect(document.body.textContent).toContain("Posted on:");
  });

  it("customizes the caption for one channel, keeps the main caption for the rest, and saves both", async () => {
    const b = await openEditor();
    const ig = store.listAccounts(b.id).find((a) => a.platform === "instagram") ?? (store.connectSandbox(b.id, "instagram", "Test Instagram X") as { ok: true; value: { id: string } }).value;
    void ig;
    await act(async () => root?.unmount()); host?.remove();
    await mount(<SocialShell><Planner /></SocialShell>);
    await click(button("New Post"));
    for (const c of accountChips()) await click(c);
    const switchEl = document.querySelector('input[role="switch"]') as HTMLInputElement;
    await act(async () => { switchEl.click(); });
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "Main caption for everyone");
    const instaTab = [...document.querySelectorAll('[role="tab"]')].find((t) => /Instagram/.test(t.textContent ?? "") && t.closest('[aria-label="Channel"]'));
    await click(instaTab);
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "Instagram only caption #bread");
    await click(button("Save for later"));
    await settle(100);
    const made = store.listPosts(b.id, { q: "Main caption" }, { page: 1, pageSize: 10 }).items[0];
    expect(made.caption).toBe("Main caption for everyone");
    expect(made.variants).toEqual({ instagram: "Instagram only caption #bread" });
    expect(shared_captionFor(made, "instagram")).toBe("Instagram only caption #bread");
    expect(shared_captionFor(made, "facebook")).toBe("Main caption for everyone");
  });

  it("saves the follow up comment, writes a caption with AI, adds an emoji and a hashtag from the toolbar", async () => {
    const b = await openEditor();
    await click(accountChips()[0]);
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "new bakery offer");
    await click(button("✦ AI"));
    await settle(100);
    expect((document.getElementById("sm-caption") as HTMLTextAreaElement).value).toContain("new bakery offer");
    expect((document.getElementById("sm-caption") as HTMLTextAreaElement).value.length).toBeGreaterThan("new bakery offer".length); // the AI added to it
    await click(document.querySelector('button[aria-label="Emoji"]') as HTMLButtonElement);
    await click([...document.body.querySelectorAll("button")].find((x) => x.textContent === "🎉"));
    expect((document.getElementById("sm-caption") as HTMLTextAreaElement).value).toContain("🎉");
    await click(document.querySelector('button[aria-label="Hashtag"]') as HTMLButtonElement);
    expect((document.getElementById("sm-caption") as HTMLTextAreaElement).value.endsWith("#")).toBe(true);
    await typeInto(document.getElementById("sm-first") as HTMLTextAreaElement, "Order at the link in our bio!");
    await click(button("Save for later"));
    await settle(100);
    const made = store.listPosts(b.id, { q: "new bakery offer" }, { page: 1, pageSize: 10 }).items[0];
    expect(made.firstComment).toBe("Order at the link in our bio!");
  });

  it("posts now from the Post menu, and asks for approval from it", async () => {
    const b = await openEditor();
    await click(accountChips()[0]);
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "Menu approval post");
    await click(document.querySelector('button[aria-label="More ways to post"]') as HTMLButtonElement);
    await click([...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === "Ask for approval"));
    await settle(100);
    expect(store.listPosts(b.id, { q: "Menu approval" }, { page: 1, pageSize: 10 }).items[0].status).toBe("pending_approval");

    await click(button("New Post"));
    await click(accountChips()[0]);
    await typeInto(document.getElementById("sm-caption") as HTMLTextAreaElement, "Menu post now");
    await click(button("Post now"));
    await settle(100);
    expect(store.listPosts(b.id, { q: "Menu post now" }, { page: 1, pageSize: 10 }).items[0].status).toBe("published");
  });
});

describe("Strategy: the AI employee", () => {
  const mountStrategy = async () => {
    const made = store.createBrand({ name: `Strategy Brand ${Math.random().toString(36).slice(2, 6)}`, industry: "Restaurants", location: "Pune" });
    if (!made.ok) throw new Error("x");
    sc.finishSetup(made.value.id);
    pickBrand(made.value.id);
    ai.saveCompany(made.value.id, { productName: "Social media service", companyName: "Cluvex", companyDescription: "We help local restaurants get more customers with social media." });
    ai.addIcps(made.value.id, [{ type: "b2b", name: "Restaurant owners", industry: "Restaurants", location: "Pune", jobTitle: "Owner", companySize: "1-10", painPoints: "Empty tables on weekdays\nNo time to post" }], "manual");
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<SocialShell><Strategy /></SocialShell>); });
    await settle(250);
    return made.value;
  };
  const area = async (name: string) => { await click(tab(name) as HTMLElement); await settle(150); };

  it("scans without live data and says so, writes drafts, and sends a clean one to the Approval queue", async () => {
    const b = await mountStrategy();
    if (document.body.textContent?.includes("Step 1 of 3")) await click(button("Skip for now"));
    await area("Trends");
    await click(button("Scan for ideas"));
    await settle(250);
    expect(document.body.textContent).toContain("Live trend data unavailable");
    expect(document.body.textContent).toContain("Predicted engagement potential");
    expect(document.body.textContent).toContain("Not a trend");
    expect(document.body.textContent).not.toMatch(/viral guarantee/i);
    await click(button("Write drafts"));
    await settle(400);
    await area("Suggestions");
    const cards = document.body.querySelectorAll("article");
    expect(cards.length).toBeGreaterThan(0);
    const send = [...document.body.querySelectorAll("button")].find((x) => x.textContent === "Send to approval" && !x.hasAttribute("disabled"));
    if (send) {
      await click(send);
      await settle(200);
      expect(store.listPosts(b.id, {}, { page: 1, pageSize: 20 }).items.some((p) => p.status !== "published" && p.meta?.candidateId)).toBe(true);
      expect(document.body.textContent).toContain("Nothing is published until you approve it");
    }
  });

  it("learns the voice from pasted posts, saves the card and checks a tone", async () => {
    await mountStrategy();
    if (document.body.textContent?.includes("Step 1 of 3")) await click(button("Skip for now"));
    await area("Voice");
    await typeInto(document.querySelector('textarea[aria-label="Example posts"]') as HTMLTextAreaElement, "Fresh bread every morning. Come early, it goes fast!\n\nOur oven is on at five. The first loaf is yours if you are here.\n\nNo shortcuts, no tricks. Just flour, water and time to rest.");
    await click(button("Learn from these posts"));
    await settle(150);
    expect(document.body.textContent).toContain("Measured from 3 posts");
    await typeInto(document.getElementById("vc-tone") as HTMLTextAreaElement, "warm\nplain-spoken");
    await click(button("Save voice card"));
    await settle(150);
    expect(document.body.textContent).toContain("Voice card saved");
    await typeInto(document.querySelector('textarea[aria-label="Text to check"]') as HTMLTextAreaElement, "Fresh loaves at five. Come early.");
    await click(button("Check tone"));
    await settle(150);
    expect(document.body.textContent).toMatch(/\d+% match/);
  });

  it("shows an honest empty state for learnings and turns weekly suggestions on", async () => {
    const b = await mountStrategy();
    if (document.body.textContent?.includes("Step 1 of 3")) await click(button("Skip for now"));
    await area("Learnings");
    expect(document.body.textContent).toContain("Not enough data to learn from yet");
    await area("Suggestions");
    await click(document.querySelector('input[type="checkbox"]') as HTMLElement);
    await settle(150);
    expect(ai.getSettings(b.id).weeklyAuto).toBe(true);
  });
});
