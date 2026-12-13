// Remaining parity work: the AI catalogue inside the magic flow (with its
// fallbacks) and the live route probes behind the "lazy" parity checks.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GenerateFn } from "../catalogue";
import { createPortalStandalone, repairPortal } from "../creation";
import { executeMagicJob, findJob, runMagicCreate, startMagicCreate, type MagicInput } from "../magic";
import { checkParity } from "../parity";
import { PROBE_TARGETS, judgeProbe, probeFailures, probePortalRoutes, runLiveProbe } from "../parity-probe";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "../store";
import { snapshotIdForCategory } from "../categories";

const NOW = new Date(2026, 10, 4, 12, 0, 0).getTime();
const base = { agencyId: "agency_demo", actorId: "u_admin", email: "client@example.com", now: NOW };

let dir: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "cat-probe-"));
  for (const k of ["PORTALS_STORE_PATH", "CONTENT_STUDIO_STORE_PATH", "CLIENT_PORTALS_PLAN_LIMIT", "ANTHROPIC_API_KEY"]) saved[k] = process.env[k];
  process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "cs.json");
  delete process.env.CLIENT_PORTALS_PLAN_LIMIT;
  delete process.env.ANTHROPIC_API_KEY;
  resetPortalsStore();
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const product = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  description: `${name} — done properly`,
  categoryName: "Services",
  type: "menu_item", // deliberately WRONG for an agency: must be coerced
  price: 4500,
  compareAtPrice: null,
  badges: [],
  confidence: 0.9,
  ...over,
});

const gen = (products: unknown[]): GenerateFn => async () => ({
  engine: "claude",
  catalog: { category: "agency", categories: ["Services"], products: products as never },
});

const input = (key: string, prompt = "Zenith digital marketing agency in Kolkata"): MagicInput => ({ ...base, prompt, idempotencyKey: key });

// ─── Task A: AI catalogue ───────────────────────────────────────────────────

describe("AI catalogue in the magic flow", () => {
  it("uses the AI catalogue: source ai, types fit the category, images filled, stage detail ai", async () => {
    const r = await runMagicCreate(input("a1"), { generate: gen([product("SEO Audit"), product("Ads Setup"), product("Monthly Retainer"), product("Brand Kit", { type: "digital" })]) });
    if (!r.ok) throw new Error(r.error);
    const db = getPortalsDb();
    const products = db.products.filter((p) => p.portalId === r.portalId);
    expect(products).toHaveLength(4);
    expect(products.every((p) => p.source === "ai")).toBe(true);
    expect(products.some((p) => p.type === "menu_item")).toBe(false); // coerced to service
    expect(products.find((p) => p.name === "Brand Kit")?.type).toBe("digital");
    expect(products.every((p) => p.imageUrl)).toBe(true);
    expect(products.every((p) => p.price >= 1 && p.price <= 1_000_000)).toBe(true);
    expect(r.job.stages.find((s) => s.id === "catalogue")?.detail).toMatch(/^ai · [0-9]+ products/);
    expect(r.job.parity?.passed).toBe(26);
  });

  it("falls back to the template catalogue on timeout and records why", async () => {
    const never: GenerateFn = () => new Promise(() => undefined);
    const r = await runMagicCreate(input("a2"), { generate: never, catalogueTimeoutMs: 40 });
    if (!r.ok) throw new Error(r.error);
    const detail = r.job.stages.find((s) => s.id === "catalogue")?.detail ?? "";
    expect(detail).toMatch(/^template-fallback: timed out/);
    const products = getPortalsDb().products.filter((p) => p.portalId === r.portalId);
    expect(products.length).toBeGreaterThanOrEqual(3);
    expect(products.every((p) => p.source === "template")).toBe(true);
    expect(r.job.parity?.passed).toBe(26);
  });

  it("falls back when the generator throws", async () => {
    const boom: GenerateFn = async () => {
      throw new Error("Claude returned 529");
    };
    const r = await runMagicCreate(input("a3"), { generate: boom });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.stages.find((s) => s.id === "catalogue")?.detail).toBe("template-fallback: Claude returned 529");
  });

  it("falls back on invalid / too-few output", async () => {
    const r = await runMagicCreate(input("a4"), { generate: gen([product("Only One"), { nonsense: true }]) });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.stages.find((s) => s.id === "catalogue")?.detail).toMatch(/^template-fallback: AI returned only 1 usable product/);
    expect(getPortalsDb().products.filter((p) => p.portalId === r.portalId).every((p) => p.source === "template")).toBe(true);
  });

  it("falls back when there is no AI key and no built-in catalogue for the category", async () => {
    const r = await runMagicCreate({ ...base, prompt: "Rahul Dental Clinic in Pune", idempotencyKey: "a5" });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.stages.find((s) => s.id === "catalogue")?.detail).toMatch(/^template-fallback: no AI engine available/);
  });

  it("uses the built-in engine where it has a real catalogue (no key needed)", async () => {
    const r = await runMagicCreate({ ...base, prompt: "Iconic restaurant in Mumbai", idempotencyKey: "a6" });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.stages.find((s) => s.id === "catalogue")?.detail).toMatch(/^ai · [0-9]+ products/);
    const products = getPortalsDb().products.filter((p) => p.portalId === r.portalId);
    expect(products.length).toBeGreaterThanOrEqual(3);
    expect(products.every((p) => p.type === "menu_item")).toBe(true);
  });

  it("saves low-confidence items as drafts, not live", async () => {
    const r = await runMagicCreate(input("a7"), {
      generate: gen([product("SEO Audit"), product("Ads Setup"), product("Monthly Retainer"), product("Mystery Add-on", { confidence: 0.3 })]),
    });
    if (!r.ok) throw new Error(r.error);
    const products = getPortalsDb().products.filter((p) => p.portalId === r.portalId);
    const draft = products.find((p) => p.name === "Mystery Add-on")!;
    expect(draft.status).toBe("draft");
    expect(draft.isAvailable).toBe(false);
    expect(products.filter((p) => p.status === "live")).toHaveLength(3);
  });

  it("a replayed key makes exactly one AI call and one charge", async () => {
    let calls = 0;
    const counted: GenerateFn = async (ctx) => {
      calls += 1;
      return gen([product("SEO Audit"), product("Ads Setup"), product("Monthly Retainer")])(ctx);
    };
    const a = await runMagicCreate(input("a8"), { generate: counted });
    const ledgerAfterFirst = getPortalsDb().creditLedger.length;
    const b = await runMagicCreate(input("a8"), { generate: counted });
    if (!a.ok || !b.ok) throw new Error("create failed");
    expect(calls).toBe(1);
    expect(b.job.id).toBe(a.job.id);
    expect(getPortalsDb().portals).toHaveLength(1);
    expect(getPortalsDb().billing).toHaveLength(1);
    expect(getPortalsDb().creditLedger).toHaveLength(ledgerAfterFirst); // no second charge
  });

  it("shows catalogue: running while the AI works, then done", async () => {
    const started = startMagicCreate(input("a9"));
    if (!started.ok) throw new Error(started.error);
    let during = "";
    const slow: GenerateFn = async (ctx) => {
      during = findJob(getPortalsDb(), started.job.id)?.stages.find((s) => s.id === "catalogue")?.status ?? "";
      return gen([product("SEO Audit"), product("Ads Setup"), product("Monthly Retainer")])(ctx);
    };
    expect(findJob(getPortalsDb(), started.job.id)?.status).toBe("running");
    const r = await executeMagicJob(started.job.id, input("a9"), { generate: slow });
    expect(during).toBe("running");
    if (!r.ok) throw new Error(r.error);
    expect(r.job.stages.find((s) => s.id === "catalogue")?.status).toBe("done");
  });
});

describe("P-12 category consistency", () => {
  it("fails parity for an agency portal that has menu items", () => {
    const r = createPortalStandalone({
      snapshotId: snapshotIdForCategory("agency"), category: "agency", firstName: "A", lastName: "B", email: "a@b.co", businessName: "Zenith", niche: "Digital / SaaS Agency",
      phone: "+91 98765 43210", website: "", timezone: "Asia/Kolkata", address: "", city: "", state: "", country: "", zip: "", includeSampleData: true, accountType: "business",
      idempotencyKey: "p12", agencyId: "agency_demo", actorId: "u", now: NOW,
    });
    if (!r.ok) throw new Error("create failed");
    expect(r.parity.ready).toBe(true);
    mutatePortalsDb((db) => {
      db.products.filter((p) => p.portalId === r.portal.id)[0].type = "menu_item";
    });
    const after = getPortalsDb();
    const report = checkParity(after, after.portals[0]);
    expect(report.failures.map((f) => f.id)).toContain("F-07");
    expect(report.failures.find((f) => f.id === "F-07")?.reason).toMatch(/menu_item/);
  });

  it("fails parity for an enquiry business with an order template, and a restaurant with agency wording", () => {
    const mk = (category: "agency" | "restaurant", key: string) => {
      const r = createPortalStandalone({
        snapshotId: snapshotIdForCategory(category), category, firstName: "A", lastName: "B", email: "a@b.co", businessName: `Biz ${key}`, niche: category,
        phone: "+91 98765 43210", website: "", timezone: "Asia/Kolkata", address: "", city: "", state: "", country: "", zip: "", includeSampleData: true, accountType: "business",
        idempotencyKey: key, agencyId: "agency_demo", actorId: "u", now: NOW,
      });
      if (!r.ok) throw new Error("create failed");
      return r.portal.id;
    };
    const agency = mk("agency", "t1");
    const resto = mk("restaurant", "t2");
    mutatePortalsDb((db) => {
      db.whatsappTemplates.find((t) => t.portalId === agency)!.body = "Your order #123 is confirmed.";
      db.whatsappTemplates.find((t) => t.portalId === resto)!.body = "Your strategy call is confirmed.";
    });
    const db = getPortalsDb();
    expect(checkParity(db, db.portals.find((p) => p.id === agency)!).failures.map((f) => f.id)).toContain("F-20");
    expect(checkParity(db, db.portals.find((p) => p.id === resto)!).failures.map((f) => f.id)).toContain("F-20");
  });
});

// ─── Task B: live route probes ──────────────────────────────────────────────

const okFetch = (overrides: Record<string, number> = {}): typeof fetch =>
  (async (url: string | URL | Request) => {
    const u = String(url);
    const hit = Object.entries(overrides).find(([frag]) => u.includes(frag));
    return new Response("ok", { status: hit ? hit[1] : 200 });
  }) as typeof fetch;

describe("live route probes", () => {
  const portal = () => {
    const r = createPortalStandalone({
      snapshotId: snapshotIdForCategory("salon"), category: "salon", firstName: "A", lastName: "B", email: "a@b.co", businessName: "Glow", niche: "Salon & Beauty",
      phone: "+91 98765 43210", website: "", timezone: "Asia/Kolkata", address: "", city: "", state: "", country: "", zip: "", includeSampleData: true, accountType: "business",
      idempotencyKey: "probe", agencyId: "agency_demo", actorId: "u", now: NOW,
    });
    if (!r.ok) throw new Error("create failed");
    return r.portal;
  };

  it("judges statuses: only 404 / 5xx (and a rejected owner session) fail", () => {
    expect(judgeProbe(200, false).ok).toBe(true);
    expect(judgeProbe(404, false).ok).toBe(false);
    expect(judgeProbe(500, false).ok).toBe(false);
    expect(judgeProbe(400, true).ok).toBe(true); // e.g. "not connected"
    expect(judgeProbe(401, true).ok).toBe(false);
    expect(judgeProbe(405, true)).toMatchObject({ ok: true, note: expect.stringContaining("POST-only") });
  });

  it("covers the public and owner routes in the plan", () => {
    const p = portal();
    const paths = PROBE_TARGETS.map((t) => t.path(p));
    for (const must of ["/review", "/poster", "/giveaway", "/refer", "manifest.webmanifest", "/sw.js", "/icon.png", "/workspace", "/studio/mobile-app", "/offers", "/ai-content", "/ai-products", "/google-reviews", "/facebook", "/google", "/domain", "/invoicing", "/brand-profile", "/api/snapshots/from-portal/"]) {
      expect(paths.some((x) => x.includes(must)), must).toBe(true);
    }
  });

  it("a 404 on the poster fails F-12; owner routes are skipped without a session", async () => {
    const p = portal();
    const results = await probePortalRoutes("http://x", p, null, { fetchImpl: okFetch({ "/poster": 404 }) });
    expect(results.some((r) => PROBE_TARGETS.find((t) => t.path(p) === r.url)?.owner)).toBe(false);
    expect(probeFailures(results)).toEqual([{ id: "F-12", reason: expect.stringContaining("/poster → 404") }]);
  });

  it("a route that gives no answer in time is unverified, not failed; a refused connection and a 500 still fail", async () => {
    const p = portal();
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const fetchImpl = (async (url: string) => {
      if (url.endsWith("/poster")) throw timeout;
      if (url.endsWith("/giveaway")) throw new Error("connect ECONNREFUSED 127.0.0.1:3000");
      if (url.endsWith("/refer")) return new Response("", { status: 500 });
      return new Response("", { status: 200 });
    }) as typeof fetch;
    const results = await probePortalRoutes("http://x", p, null, { fetchImpl });
    const poster = results.find((r) => r.url.endsWith("/poster"))!;
    expect(poster).toMatchObject({ ok: true, unverified: true, status: 0 });
    const failed = probeFailures(results);
    expect(failed.map((x) => x.reason).join(" ")).not.toContain("/poster");
    expect(failed.map((x) => x.reason).join(" ")).toContain("/giveaway → no response (connect ECONNREFUSED");
    expect(failed.map((x) => x.reason).join(" ")).toContain("/refer → 500");
  });

  it("asks only a few routes at a time", async () => {
    const p = portal();
    let inFlight = 0, peak = 0;
    const fetchImpl = (async () => { inFlight++; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 5)); inFlight--; return new Response("", { status: 200 }); }) as typeof fetch;
    const results = await probePortalRoutes("http://x", p, null, { fetchImpl, concurrency: 3 });
    expect(results.length).toBeGreaterThan(3);
    expect(peak).toBeLessThanOrEqual(3);
    expect(probeFailures(results)).toEqual([]);
  });

  it("the snapshot export (F-26) is an agency-side route: a sign-in refusal passes it, a missing route or a server error fails it", async () => {
    const p = portal();
    const target = PROBE_TARGETS.find((t) => t.featureId === "F-26")!;
    expect(target.owner).toBe(false); // the owner probe session can't sign in to an agency route
    for (const status of [401, 403, 405]) {
      const r = await probePortalRoutes("http://x", p, "cookie=1", { fetchImpl: okFetch({ "/api/snapshots/from-portal": status }) });
      expect(probeFailures(r).find((f) => f.id === "F-26"), String(status)).toBeUndefined();
    }
    for (const status of [404, 500]) {
      const r = await probePortalRoutes("http://x", p, "cookie=1", { fetchImpl: okFetch({ "/api/snapshots/from-portal": status }) });
      expect(probeFailures(r).find((f) => f.id === "F-26"), String(status)).toBeDefined();
    }
  });

  it("Facebook 'not connected' passes F-23; a 5xx fails it", async () => {
    const p = portal();
    const fine = await probePortalRoutes("http://x", p, "cookie=1", { fetchImpl: okFetch({ "/facebook": 400 }) });
    expect(probeFailures(fine).find((f) => f.id === "F-23")).toBeUndefined();
    const broken = await probePortalRoutes("http://x", p, "cookie=1", { fetchImpl: okFetch({ "/google": 503 }) });
    expect(probeFailures(broken).find((f) => f.id === "F-23")).toBeDefined();
  });

  it("the probe session is internal, audit-logged, revoked afterwards, and never touches the access code", async () => {
    const p = portal();
    const hashBefore = p.accessCodeHash;
    const seen: { url: string; cookie: string | undefined }[] = [];
    const spy: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), cookie: (init?.headers as Record<string, string> | undefined)?.cookie });
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const out = await runLiveProbe("http://x", p.id, { fetchImpl: spy, now: NOW });
    expect(out.failures).toEqual([]);
    expect(seen.filter((s) => s.url.includes("/api/p/")).every((s) => s.cookie?.startsWith("cluvex_portal_session="))).toBe(true);
    expect(seen.filter((s) => s.url.includes("/shop/")).every((s) => s.cookie === undefined)).toBe(true);
    const db = getPortalsDb();
    expect(db.sessions.filter((s) => s.portalId === p.id && s.deviceHash === "parity-probe").every((s) => s.revokedAt !== null)).toBe(true);
    expect(db.audit.filter((a) => a.action === "parity.probe").map((a) => a.details.phase)).toEqual(["open", "closed"]);
    expect(db.portals[0].accessCodeHash).toBe(hashBefore);
  });

  it("uses GET only — probes never change owner data", async () => {
    const p = portal();
    const methods: string[] = [];
    const spy: typeof fetch = (async (_u: string | URL | Request, init?: RequestInit) => {
      methods.push(init?.method ?? "GET");
      return new Response("ok");
    }) as typeof fetch;
    await probePortalRoutes("http://x", p, "c=1", { fetchImpl: spy });
    expect(new Set(methods)).toEqual(new Set(["GET"]));
  });

  it("magic flow: a failing live probe leaves the portal setup_incomplete with no links; repair finishes it", async () => {
    const r = await runMagicCreate({ ...base, prompt: "Glow salon in Pune", idempotencyKey: "live1" }, { origin: "http://x", fetchImpl: okFetch({ "/poster": 404 }) });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.status).toBe("setup_incomplete");
    expect(r.job.probe?.some((x) => !x.ok)).toBe(true);
    expect(r.job.parity?.failures.some((f) => f.id === "F-12")).toBe(true);
    const db = getPortalsDb();
    expect(db.portals[0].status).toBe("setup_incomplete");
    expect(db.notifications.filter((n) => n.portalId === r.portalId)).toHaveLength(0);

    // repair with the probe still failing → stays incomplete; with it fixed → active + links queued once
    const blocked = mutatePortalsDb((d) => repairPortal(d, r.portalId, NOW + 1, { brandProfile: true }, [{ id: "F-12", reason: "poster 404" }]));
    if (!blocked.ok) throw new Error("repair failed");
    expect(blocked.activated).toBe(false);
    const fixed = mutatePortalsDb((d) => repairPortal(d, r.portalId, NOW + 2, { brandProfile: true }, []));
    if (!fixed.ok) throw new Error("repair failed");
    expect(fixed.activated).toBe(true);
    expect(getPortalsDb().notifications.filter((n) => n.portalId === r.portalId && n.template === "portal_ready_links").length).toBeGreaterThan(0);
  });

  it("magic flow: all probes pass → active, links queued exactly once", async () => {
    const r = await runMagicCreate({ ...base, prompt: "Glow salon in Pune", idempotencyKey: "live2" }, { origin: "http://x", fetchImpl: okFetch() });
    if (!r.ok) throw new Error(r.error);
    expect(r.job.status).toBe("done");
    expect(r.job.probe?.every((x) => x.ok)).toBe(true);
    const links = getPortalsDb().notifications.filter((n) => n.portalId === r.portalId && n.template === "portal_ready_links");
    expect(links.length).toBeGreaterThan(0);
    const again = await runMagicCreate({ ...base, prompt: "Glow salon in Pune", idempotencyKey: "live2" }, { origin: "http://x", fetchImpl: okFetch() });
    expect(again.ok).toBe(true);
    expect(getPortalsDb().notifications.filter((n) => n.portalId === r.portalId && n.template === "portal_ready_links")).toHaveLength(links.length);
  });
});

// ─── A build that throws must say why ───────────────────────────────────────

describe("a build that stops unexpectedly", () => {
  it("records the real reason on the job and marks the unfinished steps failed (not a job that never ends)", async () => {
    const r = await runMagicCreate(input("boom-1"), { research: async () => { throw new Error("Google refused the lookup (Permission denied)"); } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("create_failed");
    expect(r.error).toBe("Google refused the lookup (Permission denied)");
    const job = findJob(getPortalsDb(), r.job!.id)!;
    expect(job.status).toBe("failed");
    expect(job.error).toBe("Google refused the lookup (Permission denied)");
    expect(job.stages.some((s) => s.status === "failed")).toBe(true);
    expect(job.stages.some((s) => s.status === "running" || s.status === "pending")).toBe(false);
    expect(getPortalsDb().portals).toHaveLength(0);
  });
  it("a picture generator that throws never fails the build", async () => {
    const r = await runMagicCreate(input("boom-2"), {
      generate: gen([product("SEO Audit"), product("Ads Setup"), product("Monthly Retainer")]),
      image: async () => { throw new Error("image service down"); },
    });
    expect(r.ok).toBe(true);
  });
});
