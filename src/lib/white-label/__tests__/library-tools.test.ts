// The Tool Library's tools as things a reseller can give a white-label client.
import { describe, expect, it } from "vitest";
import { LIBRARY_TOOLS, isLibraryToolOpen } from "../../tool-library/catalogue";
import { CLIENT_DENIED_PAGES, WL_CATEGORIES, WL_TOOLS, accessFor, hrefsFor, isGrantable, toolByKey } from "../tools";

const GIVEN = ["website-builder", "logo-maker", "seo-aeo-geo", "thumbnail-generator", "short-video-reels"];
const SHARED = ["ai-video", "ai-voice-assistant", "ai-meeting"];

describe("Tool Library tools for clients", () => {
  it("has a Tool Library group in the picker, and every library tool in it", () => {
    expect(WL_CATEGORIES.map((c) => c.key)).toContain("library");
    for (const t of LIBRARY_TOOLS) expect(toolByKey(t.key)?.category, t.key).toBe("library");
    expect(WL_TOOLS.filter((t) => t.category === "library")).toHaveLength(LIBRARY_TOOLS.length);
  });

  it("can give out the tools that keep each client's data apart", () => {
    for (const k of GIVEN) expect(isGrantable(k), k).toBe(true);
  });

  it("lists AI Video and AI Voice Assistant but never grants them (one shared studio / platform for everyone)", () => {
    for (const k of SHARED) { expect(toolByKey(k)?.status, k).toBe("soon"); expect(isGrantable(k), k).toBe(false); }
    expect(CLIENT_DENIED_PAGES).toEqual(expect.arrayContaining(["/ai-video", "/ai-voice-assistant"]));
  });

  it("opens a granted tool's page and switch, and keeps every other one off", () => {
    const a = accessFor(["website-builder", "thumbnail-generator"]);
    expect(a["website-builder"]).toBe(true);
    expect(a["thumbnail-generator"]).toBe(true);
    for (const off of ["logo-maker", "seo-geo", "short-video-reels", "ai-video", "ai-voice-assistant", "outreach", "tool-library", "client-portals"]) expect(a[off], off).toBe(false);
    expect(hrefsFor(["website-builder", "thumbnail-generator"]).sort()).toEqual(["/thumbnail-generator", "/website-builder"]);
  });

  it("no longer blocks the pages of tools that can be given, but still blocks the reseller's own", () => {
    for (const p of ["/website-builder", "/logo-maker", "/seo-geo", "/thumbnail-generator", "/short-video-reels"]) expect(CLIENT_DENIED_PAGES, p).not.toContain(p);
    for (const p of ["/tool-library", "/reselling", "/client-portals", "/outreach", "/control"]) expect(CLIENT_DENIED_PAGES, p).toContain(p);
  });

  it("matches the Tool Library catalogue for every open tool", () => {
    for (const t of LIBRARY_TOOLS.filter(isLibraryToolOpen)) expect(toolByKey(t.key)?.name).toBe(t.name);
  });
});

// ─── A client gets only what it was given ───────────────────────────────────

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";

async function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "wl-gate-"));
  for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["WHITE_LABEL_STORE_PATH", "wl"], ["ADMIN_ACCESS_PATH", "acc"], ["CREDITS_STORE_PATH", "cr"], ["ADMIN_AUDIT_PATH", "aud"]]) process.env[k] = join(dir, `${f}.json`);
  vi.resetModules();
  const access = await import("@/lib/admin/access");
  const credits = await import("@/lib/credits/store");
  const auth = await import("@/lib/auth/store");
  const svc = await import("../service");
  const gate = await import("../page-gate");
  access.updateRecord("rs-1", { tools: { "tool-library": true } }, "paid");
  credits.balanceOf("rs-1", 2000);
  return { access, auth, svc, gate };
}

describe("a client opens only the tools it was given", () => {
  const input = { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["link-in-bio", "courses"] };

  it("turns every other tool switch off, whatever the switch (nothing is left to the plan's default)", async () => {
    const t = await fresh();
    expect((await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null)).ok).toBe(true);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    const tools = t.access.resolveAccess(user.resellerId!).tools;
    for (const k of t.access.TOOL_KEYS) expect(tools[k], k).toBe(["link-in-bio", "courses", "settings"].includes(k));
  });

  it("opens only the pages of its tools plus the always-open ones", async () => {
    const t = await fresh();
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    for (const ok of ["/apps", "/account", "/support/new", "/settings", "/link-in-bio", "/courses/abc", "/coming-soon"]) expect(t.gate.clientMayOpenPage(user.id, ok), ok).toBe(true);
    for (const no of ["/pipeline", "/lead-magnets", "/social-media", "/client-portals", "/tool-library", "/reselling", "/outreach", "/control", "/website-builder", "/contacts", "/some-new-page"]) expect(t.gate.clientMayOpenPage(user.id, no), no).toBe(false);
  });

  it("opens the pages of a granted Tool Library tool", async () => {
    const t = await fresh();
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", { ...input, tools: ["website-builder"] }, null);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    expect(t.gate.clientMayOpenPage(user.id, "/website-builder")).toBe(true);
    expect(t.gate.clientMayOpenPage(user.id, "/logo-maker")).toBe(false);
  });

  it("closes everything but the always-open pages for an unknown account", async () => {
    const t = await fresh();
    expect(t.gate.clientMayOpenPage("nobody", "/apps")).toBe(true);
    expect(t.gate.clientMayOpenPage("nobody", "/courses")).toBe(false);
  });
});

describe("a client made before every switch was written down", () => {
  it("has every switch set the first time it opens its dashboard", async () => {
    const t = await fresh();
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"] }, null);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    // Put the account back the way an old one looked: only a few switches written.
    t.access.updateRecord(user.resellerId!, { tools: { "social-media": true, "thumbnail-generator": true } });
    expect(t.access.resolveAccess(user.resellerId!).tools["social-media"]).toBe(true);
    t.svc.clientBootstrap(user.id);
    const tools = t.access.resolveAccess(user.resellerId!).tools;
    expect(tools["social-media"]).toBe(false);
    expect(tools["thumbnail-generator"]).toBe(false);
    expect(tools["courses"]).toBe(true);
  });
});

describe("signing out", () => {
  it("returns a client to its own login page, named by its provider's login name and its own link name", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"], linkName: "iron-gym" }, null);
    expect(made.ok).toBe(true);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    const me = t.svc.clientBootstrap(user.id)!;
    const brand = t.svc.getBrand("rs-1", "Iconik");
    expect(me.loginPath).toBe(`/login/${brand.slug}/iron-gym`);
    expect(me.loginPath).toMatch(/^\/login\/[a-z0-9-]+\/[a-z0-9-]+$/);
  });
});

describe("dashboard internal colour", () => {
  const input = { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"] };

  it("is the platform's own look until one is picked, and gives the client no CSS", async () => {
    const t = await fresh();
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    const me = t.svc.clientBootstrap(user.id)!;
    expect(me.internal).toBe("");
    expect(me.themeCss).toBe("");
  });

  it("saves the colour picked when adding a client and hands the client that scheme's colours, with its own accent", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", { ...input, internal: "navy-grid", accent: "#3B82F6" }, null);
    expect(made.ok).toBe(true);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    const me = t.svc.clientBootstrap(user.id)!;
    expect(me.internal).toBe("navy-grid");
    expect(me.themeCss).toContain("html:root[data-console-theme]");
    expect(me.themeCss).toContain("--bg-base:#0A1020");
    expect(me.themeCss).toContain("--bg-panel:#101A30");
    expect(me.themeCss).toContain("--accent:#3B82F6");
  });

  it("changes when the reseller edits the client, and goes back to the default when cleared", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    expect((await t.svc.updateClient("rs-1", "r@x.in", made.client.id, { internal: "pure-white" })).ok).toBe(true);
    expect(t.svc.clientBootstrap(user.id)!.themeCss).toContain("--bg-base:#F7F7FB");
    expect((await t.svc.updateClient("rs-1", "r@x.in", made.client.id, { internal: "" })).ok).toBe(true);
    expect(t.svc.clientBootstrap(user.id)!.themeCss).toBe("");
  });

  it("refuses a colour that isn't one of the schemes, whatever it looks like", async () => {
    const t = await fresh();
    for (const bad of ["#FF0000", "</style><script>", "nope", "navy-grid; x"]) {
      const r = await t.svc.createClient("rs-1", "Iconik", "r@x.in", { ...input, loginEmail: `a${Math.random()}@gym.in`, internal: bad }, null);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.code).toBe("internal");
    }
  });
});

describe("Powered by", () => {
  const input = { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"] };

  it("is on for a new client and carries the provider's address from My brand", async () => {
    const t = await fresh();
    expect(t.svc.saveBrand("rs-1", "Iconik", { address: "12 Park Street, Kolkata 700016", phone: "+91 98310 00000", email: "hello@iconik.in" }).ok).toBe(true);
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    const me = t.svc.clientBootstrap(user.id)!;
    expect(me.poweredBy).toBe(true);
    expect(me.brand).toMatchObject({ address: "12 Park Street, Kolkata 700016", phone: "+91 98310 00000", email: "hello@iconik.in" });
  });

  it("can be switched off when adding or editing a client, and then the address is not sent", async () => {
    const t = await fresh();
    t.svc.saveBrand("rs-1", "Iconik", { address: "12 Park Street, Kolkata" });
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", { ...input, poweredBy: false }, null);
    if (!made.ok) throw new Error("create failed");
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    expect(t.svc.clientBootstrap(user.id)).toMatchObject({ poweredBy: false, brand: { address: "" } });
    expect(t.svc.updateClient("rs-1", "r@x.in", made.client.id, { poweredBy: true }).ok).toBe(true);
    expect(t.svc.clientBootstrap(user.id)).toMatchObject({ poweredBy: true, brand: { address: "12 Park Street, Kolkata" } });
  });

  it("keeps the address short and plain text", () => {
    return fresh().then((t) => {
      const r = t.svc.saveBrand("rs-1", "Iconik", { address: "x".repeat(500) });
      expect(r.ok && r.brand.address.length).toBe(200);
    });
  });
});

describe("the client's login page: Powered by", () => {
  const input = { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"], linkName: "iron-gym" };

  it("shows the provider's details on a client's link, and hides the address when the provider switched it off for that client", async () => {
    const t = await fresh();
    const brand = t.svc.getBrand("rs-1", "Iconik");
    t.svc.saveBrand("rs-1", "Iconik", { address: "12 Park Street, Kolkata", phone: "+91 98310 00000", email: "hello@iconik.in", website: "https://iconik.in" });
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    expect(t.svc.loginMeta(brand.slug, "iron-gym")).toMatchObject({ poweredBy: true, address: "12 Park Street, Kolkata", phone: "+91 98310 00000", name: "Iconik" });
    t.svc.updateClient("rs-1", "r@x.in", made.client.id, { poweredBy: false });
    const off = t.svc.loginMeta(brand.slug, "iron-gym");
    expect(off).toMatchObject({ poweredBy: false, address: "" });
    expect(off?.client?.businessName).toBe("Iron Gym");
  });

  it("is the provider's own contact panel on the provider's general link", async () => {
    const t = await fresh();
    const brand = t.svc.getBrand("rs-1", "Iconik");
    t.svc.saveBrand("rs-1", "Iconik", { address: "12 Park Street, Kolkata" });
    expect(t.svc.loginMeta(brand.slug)).toMatchObject({ client: null, poweredBy: true, address: "12 Park Street, Kolkata" });
  });
});

describe("the colours are ready when the client's dashboard loads", () => {
  it("come with the client's login page data, so they are kept at sign-in and used for the first paint", async () => {
    const t = await fresh();
    const brand = t.svc.getBrand("rs-1", "Iconik");
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"], linkName: "iron-gym", internal: "cream" }, null);
    const meta = t.svc.loginMeta(brand.slug, "iron-gym");
    expect(meta?.themeCss).toContain("--bg-base:#FBF6EC");
    expect(t.svc.loginMeta(brand.slug)?.themeCss).toBe(""); // the provider's general link has no client colours
  });
});

describe("template colours as a client's dashboard colour", () => {
  it("accepts a colour taken from the Lead Magnet templates and hands the client its colours", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"], internal: "tpl-maroon" }, null);
    expect(made.ok).toBe(true);
    const user = t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;
    const { clientSchemeById } = await import("@/lib/theme/client-picker");
    const s = clientSchemeById("tpl-maroon")!;
    const css = t.svc.clientBootstrap(user.id)!.themeCss;
    expect(css).toContain(`--bg-base:${s.base}`);
    expect(css).toContain(`--bg-panel:${s.panel}`);
  });
});

describe("the free trial is 30 days at most", () => {
  const input = { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"] };
  const DAY = 86_400_000;
  const status = (t: Awaited<ReturnType<typeof fresh>>, days: number) => t.svc.listClients("rs-1", {}, Date.now() + days * DAY)[0].status;

  it("ends on day 30 with no grace days", async () => {
    const t = await fresh();
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    expect(status(t, 29)).toBe("trial");
    expect(status(t, 31)).toBe("frozen");
  });

  it("can't be made longer by an expiry date, when adding a client or editing one", async () => {
    const t = await fresh();
    const far = new Date(Date.now() + 120 * DAY).toISOString().slice(0, 10);
    const r = await t.svc.createClient("rs-1", "Iconik", "r@x.in", { ...input, accessExpiresAt: far }, null);
    expect(r).toMatchObject({ ok: false, code: "expiry" });
    expect(!r.ok && r.error).toContain("30 days");
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    expect(t.svc.updateClient("rs-1", "r@x.in", made.client.id, { accessExpiresAt: far })).toMatchObject({ ok: false, code: "expiry" });
    expect(status(t, 40)).toBe("frozen");
  });

  it("lets the reseller end a trial sooner", async () => {
    const t = await fresh();
    const soon = new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10);
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", { ...input, accessExpiresAt: soon }, null);
    expect(made.ok).toBe(true);
    expect(status(t, 5)).toBe("trial");
    expect(status(t, 12)).toBe("frozen");
  });

  it("pausing and resuming does not give the trial more days", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    const ends = made.client.trialEndsAt;
    await t.svc.actOnClient("rs-1", "r@x.in", "Iconik", made.client.id, "pause", null, Date.now() + 5 * DAY);
    await t.svc.actOnClient("rs-1", "r@x.in", "Iconik", made.client.id, "resume", null, Date.now() + 20 * DAY);
    expect(t.svc.listClients("rs-1", {}, Date.now() + 20 * DAY)[0].trialEndsAt).toBe(ends);
    expect(status(t, 31)).toBe("frozen");
  });

  it("is replaced by the paid year once the reseller pays, and then any expiry date is allowed", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    const paid = t.svc.payNow("rs-1", "r@x.in", made.client.id);
    expect(paid.ok && paid.client.status).toBe("paid");
    const far = new Date(Date.now() + 200 * DAY).toISOString().slice(0, 10);
    expect(t.svc.updateClient("rs-1", "r@x.in", made.client.id, { accessExpiresAt: far }).ok).toBe(true);
  });
});

describe("a client that was not paid for, and the platform admin", () => {
  const input = { clientName: "Asha Rao", businessName: "Iron Gym", loginEmail: "asha@gym.in", phone: "+91 98310 12129", city: "Kolkata", category: "Gym & Fitness", pricePerYear: 19999, tools: ["courses"] };
  const DAY = 86_400_000;
  const admin = { id: "u_admin", email: "admin@x.in" };
  const status = (t: Awaited<ReturnType<typeof fresh>>, days: number) => t.svc.adminListClients(Date.now() + days * DAY)[0].status;
  const userOf = (t: Awaited<ReturnType<typeof fresh>>) => t.auth.getAuthDb().users.find((u) => u.email === "asha@gym.in")!;

  it("blocks itself when the trial ends unpaid, and the admin sees it", async () => {
    const t = await fresh();
    await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    expect(status(t, 29)).toBe("trial");
    expect(status(t, 31)).toBe("frozen");
    const row = t.svc.adminListClients(Date.now() + 31 * DAY)[0];
    expect(row.endsAt).toBeLessThan(Date.now() + 31 * DAY);
  });

  it("extends a trial after it ended (past the 30 days a reseller is held to) and the client works again", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    const later = Date.now() + 40 * DAY; // 10 days after the trial ended
    const r = t.svc.adminClientAction(made.client.id, "extend", { days: 14, reason: "waiting for the cheque" }, admin, later);
    expect(r.ok).toBe(true);
    expect(r.ok && r.client.endsAt).toBe(later + 14 * DAY);
    expect(t.svc.adminListClients(later + 5 * DAY)[0].status).toBe("trial");
    expect(t.svc.adminListClients(later + 15 * DAY)[0].status).toBe("frozen"); // not paid by then: it blocks itself again
  });

  it("lets the admin unblock an expired client (more days by default) and lift its own block", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    const later = Date.now() + 45 * DAY;
    expect(t.svc.adminListClients(later)[0].status).toBe("frozen");
    const un = t.svc.adminClientAction(made.client.id, "unblock", {}, admin, later);
    expect(un.ok && un.client.status).toBe("trial");
    expect(un.ok && un.client.endsAt).toBe(later + 7 * DAY);
    t.svc.adminClientAction(made.client.id, "block", { reason: "abuse" }, admin, later);
    expect(t.svc.adminListClients(later)[0].status).toBe("blocked");
    const lifted = t.svc.adminClientAction(made.client.id, "unblock", {}, admin, later);
    expect(lifted.ok && lifted.client.status).toBe("trial");
  });

  it("switches the client's sign-in off while blocked, and the reseller cannot lift it or pay over it", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    t.svc.adminClientAction(made.client.id, "block", { reason: "chargeback" }, admin);
    expect(userOf(t).accountState).toBe("suspended");
    expect(userOf(t).status).toBe("active");
    expect(t.svc.clientBootstrap(userOf(t).id)!.frozen).toBe(true);
    const resumed = await t.svc.actOnClient("rs-1", "r@x.in", "Iconik", made.client.id, "resume", null);
    expect(resumed).toMatchObject({ ok: false, code: "blocked" });
    expect(t.svc.payNow("rs-1", "r@x.in", made.client.id)).toMatchObject({ ok: false, code: "blocked" });
    t.svc.adminClientAction(made.client.id, "unblock", {}, admin);
    expect(userOf(t).accountState).toBe("trial");
  });

  it("marks a year paid without taking credits, and every action reaches the audit log with who did it", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    const before = (await import("@/lib/credits/store")).balanceOf("rs-1");
    const r = t.svc.adminClientAction(made.client.id, "mark-paid", { reason: "bank transfer" }, admin);
    expect(r.ok && r.client.status).toBe("paid");
    expect((await import("@/lib/credits/store")).balanceOf("rs-1")).toBe(before);
    const { listAudit } = await import("@/lib/admin/audit");
    expect(listAudit({}).some((a) => a.action === "wl.admin.mark-paid" && a.actorEmail === "admin@x.in" && a.reason === "bank transfer")).toBe(true);
  });

  it("refuses an unknown client and a bad number of days", async () => {
    const t = await fresh();
    const made = await t.svc.createClient("rs-1", "Iconik", "r@x.in", input, null);
    if (!made.ok) throw new Error("create failed");
    expect(t.svc.adminClientAction("nope", "extend", { days: 7 }, admin)).toMatchObject({ ok: false, status: 404 });
    for (const days of [0, -3, 9999, "x"]) expect(t.svc.adminClientAction(made.client.id, "extend", { days }, admin)).toMatchObject({ ok: false, code: "days" });
  });
});
