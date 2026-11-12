// Every tool with its own workspace store: reseller A adds records; reseller B and the agency see none of them, can't
// open them by id, and a public slug is served from the workspace that owns it. Public names never collide.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "tools-test-"));
const f = (n: string) => path.join(dir, n);
// agency file + one per reseller workspace for every store (env var = base + _<WORKSPACE>)
const STORES: [string, string][] = [
  ["COURSES_STORE_FILE", "courses"], ["WEBINARS_STORE_PATH", "webinars"], ["LINK_IN_BIO_STORE_PATH", "bio"], ["BOOKING_STORE_PATH", "booking"],
  ["PAYMENTS_STORE_PATH", "payments"], ["VOICE_KEYS_STORE_PATH", "voice"], ["AI_AUDITS_STORE_PATH", "audits"],
];
for (const [env, name] of STORES) {
  process.env[env] = f(`${name}-agency.json`);
  process.env[`${env}_RS_A`] = f(`${name}-a.json`);
  process.env[`${env}_RS_B`] = f(`${name}-b.json`);
}
process.env.AUTH_STORE_PATH = f("auth.json");
process.env.USAGE_STORE_PATH = f("usage.json");
process.env.ADMIN_ACCESS_PATH = f("access.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ctx = await import("../workspace-context");
const { mutateAuthDb } = await import("../auth/store");
const courses = await import("../courses/store");
const webinars = await import("../webinars/store");
const bio = await import("../link-in-bio/store");
const booking = await import("../booking/store");
const payments = await import("../payments/store");
const voice = await import("../voice-keys/store");
const { blankCalendar } = await import("../booking/shared");

const A = "rs-a", B = "rs-b";
const inWs = ctx.runInWorkspace;

beforeAll(() => {
  mutateAuthDb((db) => {
    const base = { passwordHash: "", mustChangePassword: false, status: "active" as const, portalId: null, totp: null, recoveryHashes: [], codeFailedAttempts: 0, codeLockedUntil: null, createdAt: 1, lastLoginAt: null };
    db.users = [
      { id: "ua", kind: "reseller", email: "a@x.in", name: "A", resellerId: A, ...base },
      { id: "ub", kind: "reseller", email: "b@x.in", name: "B", resellerId: B, ...base },
    ];
  });
});

describe("a fresh reseller workspace is empty, and one reseller never sees another's records", () => {
  it("courses", () => {
    const academy = inWs(A, () => courses.createAcademy("Academy"));
    expect(inWs(A, () => courses.listAcademies())).toHaveLength(1);
    expect(inWs(B, () => courses.listAcademies())).toHaveLength(0);
    expect(inWs(null, () => courses.listAcademies())).toHaveLength(0);
    expect(inWs(B, () => courses.getAcademy(academy.id))).toBeNull(); // guessing the id gives "not found"
    const other = inWs(B, () => courses.createAcademy("Academy")); // same name: a different public slug
    expect(other.slug).not.toBe(academy.slug);
  });

  it("webinars", () => {
    const w = inWs(A, () => webinars.createWebinar());
    expect(inWs(A, () => webinars.listWebinars())).toHaveLength(1);
    expect(inWs(B, () => webinars.listWebinars())).toHaveLength(0);
    expect(inWs(B, () => webinars.getWebinar(w.id))).toBeNull();
    expect(inWs(B, () => webinars.getWebinarBySlug(w.slug))).toBeNull();
  });

  it("link in bio", () => {
    const r = inWs(A, () => bio.createPage({ name: "Asha", slug: "asha-links" }));
    expect(r.ok).toBe(true);
    expect(inWs(A, () => bio.listPages())).toHaveLength(1);
    expect(inWs(B, () => bio.listPages())).toHaveLength(0);
    const clash = inWs(B, () => bio.createPage({ name: "Other", slug: "asha-links" }));
    expect(clash.ok).toBe(false); // a public address is never shared
  });

  it("calendar and booking", () => {
    const cal = inWs(A, () => booking.createCalendar({ ...blankCalendar(), title: "Consult" }));
    expect(inWs(A, () => booking.listCalendars())).toHaveLength(1);
    expect(inWs(B, () => booking.listCalendars())).toHaveLength(0);
    expect(inWs(B, () => booking.getCalendar(cal.id))).toBeNull();
    const second = inWs(B, () => booking.createCalendar({ ...blankCalendar(), title: "Consult" }));
    expect(second.slug).not.toBe(cal.slug);
    expect(inWs(A, () => booking.getSettings().feedToken)).not.toBe(inWs(B, () => booking.getSettings().feedToken)); // each has its own calendar feed secret
  });

  it("payment gateways and pay links", () => {
    inWs(A, () => payments.createLink({ title: "Pay A", amount: 100 } as never));
    expect(inWs(A, () => payments.listLinks())).toHaveLength(1);
    expect(inWs(B, () => payments.listLinks())).toHaveLength(0);
    expect(inWs(null, () => payments.listLinks())).toHaveLength(0);
  });

  it("phone and AI keys are per workspace, with no fallback to anyone else's", () => {
    inWs(A, () => voice.saveKey("twilio", { accountSid: "ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", authToken: "secret-a" }));
    expect(inWs(A, () => voice.getStored("twilio"))).not.toBeNull();
    expect(inWs(B, () => voice.getStored("twilio"))).toBeNull();
    expect(inWs(null, () => voice.getStored("twilio"))).toBeNull();
  });
});

describe("public pages find the workspace that owns the slug", () => {
  it("findWorkspace resolves a reseller's slug, and nothing for an unknown one", () => {
    const slug = inWs(A, () => courses.listAcademies()[0].slug);
    expect(ctx.findWorkspace(() => courses.getAcademyBySlug(slug))).toBe(A);
    expect(ctx.findWorkspace(() => courses.getAcademyBySlug("no-such-academy"))).toBeUndefined();
  });

  it("publicRoute runs the handler inside the owning workspace", async () => {
    const { publicRoute } = await import("../workspace-guard");
    const slug = inWs(A, () => bio.listPages()[0].slug);
    let seen: string | null | undefined;
    const handler = publicRoute(
      async (_r: unknown, c: { params: Promise<{ slug: string }> }) => { const { slug: s } = await c.params; return () => bio.getPageBySlug(s); },
      async () => { seen = ctx.currentWorkspace(); return new Response("ok"); },
    );
    await handler({} as never, { params: Promise.resolve({ slug }) });
    expect(seen).toBe(A);
    await handler({} as never, { params: Promise.resolve({ slug: "nobody" }) });
    expect(seen).toBeNull(); // unknown slug: agency workspace, which finds nothing
  });
});

describe("daily limits on metered tools", () => {
  it("limit a reseller but never the agency", async () => {
    const { takeQuota, resetQuotas, DAILY_LIMITS } = await import("../workspace-quota");
    resetQuotas();
    for (let i = 0; i < DAILY_LIMITS["ai-audit"]; i++) expect(takeQuota(A, "ai-audit")).toBe(true);
    expect(takeQuota(A, "ai-audit")).toBe(false);
    expect(takeQuota(B, "ai-audit")).toBe(true);
    for (let i = 0; i < 500; i++) expect(takeQuota(null, "ai-audit")).toBe(true);
  });
});
