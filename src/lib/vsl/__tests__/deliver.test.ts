import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { offerInput } from "./fixture";

const marked: unknown[][] = [];
vi.mock("@/lib/ai-audit/store", async () => {
  const { fakeAudit } = await import("./fixture");
  return { getAudit: () => fakeAudit(), getAuditBySlug: (s: string) => (s === "sharma-dental" ? fakeAudit() : undefined), listAudits: () => [], markSent: (...a: unknown[]) => { marked.push(a); } };
});

const NOW = 1_800_000_000_000;
const DAY = 24 * 3_600_000;

async function load() {
  vi.resetModules();
  marked.length = 0;
  const dir = mkdtempSync(join(tmpdir(), "vsl-deliver-"));
  process.env.VSL_OFFERS_STORE_PATH = join(dir, "offers.json");
  process.env.VSL_PROJECTS_STORE_PATH = join(dir, "projects.json");
  process.env.VSL_OPTOUT_STORE_PATH = join(dir, "optout.json");
  process.env.AGENT_CONFIG_STORE_PATH = join(dir, "agent-config.json");
  process.env.AGENT_RUNS_STORE_PATH = join(dir, "agent-runs.json");
  process.env.ADMIN_AUDIT_PATH = join(dir, "audit.json");
  const offers = await import("../offers");
  const store = await import("../store");
  const deliver = await import("../deliver");
  const watch = await import("../watch");
  const optout = await import("../optout");
  const o = offers.saveOffer(offerInput());
  if (!o.ok) throw new Error(o.error);
  const made = store.createProject("aud_1");
  if (!made.ok) throw new Error(made.error);
  await store.writeScript(made.project.id, async () => null);
  const id = made.project.id;
  store.patchProject(id, { video: { status: "done", runNo: 1, personaId: "per_1", presenterName: "Mira (AI)", percent: 100, stage: "Ready", credits: 0, url: "/api/uploads/v.mp4", srtUrl: "/api/uploads/v.srt", durationSec: 250, startedAt: NOW - 1000, finishedAt: NOW } });

  const out = { emails: [] as { to: string; subject: string; text: string }[], whatsapps: [] as { to: string; body: string }[] };
  let clock = NOW;
  const deps = (over: Partial<import("../deliver").Deps> = {}): import("../deliver").Deps => ({
    email: async (m) => { out.emails.push({ to: m.to, subject: m.subject, text: m.text }); return { ok: true, id: "e1" }; },
    whatsapp: async (to, body) => { out.whatsapps.push({ to, body }); return { ok: true }; },
    intro: async () => null,
    origin: () => "https://app.example.com",
    now: () => clock,
    ...over,
  });
  return { store, deliver, watch, optout, id, out, deps, setClock: (t: number) => { clock = t; } };
}
const GOOD = { email: "Owner@Sharma.example", phone: "+91 98765 43210", consent: true };

describe("sending the video", () => {
  it("sends the video link and the audit link by email and WhatsApp, with the AI label and a stop link", async () => {
    const m = await load();
    const r = await m.deliver.sendVsl(m.id, GOOD, m.deps());
    expect(r).toMatchObject({ ok: true, sentEmail: true, sentWhatsapp: true });
    const e = m.out.emails[0];
    expect(e.to).toBe("owner@sharma.example");
    expect(e.text).toContain("https://app.example.com/audit/sharma-dental/video");
    expect(e.text).toContain("https://app.example.com/audit/sharma-dental\n");
    expect(e.text).toMatch(/AI/);
    expect(e.text).toContain("/video?stop=1");
    const w = m.out.whatsapps[0];
    expect(w.to).toBe("919876543210");
    expect(w.body).toContain("/audit/sharma-dental/video");
    expect(w.body).toContain("/audit/sharma-dental");
    expect(w.body).toContain("AI");
    expect(w.body).toContain("stop=1");
    expect(m.store.getProject(m.id)!.delivery).toMatchObject({ emailOk: true, whatsappOk: true, consent: true, sentAt: NOW, email: "owner@sharma.example", phone: "919876543210" });
    expect(marked).toHaveLength(1); // the audit also shows it was sent
  });

  it("never promises a result in what it sends", async () => {
    const m = await load();
    await m.deliver.sendVsl(m.id, GOOD, m.deps());
    expect(m.out.emails[0].text + m.out.whatsapps[0].body).not.toMatch(/guarantee|risk[- ]free|#\s?1\b|overnight/i);
  });

  it("refuses without consent, without a contact, with bad addresses, and before the video exists", async () => {
    const m = await load();
    expect(await m.deliver.sendVsl(m.id, { ...GOOD, consent: false }, m.deps())).toMatchObject({ ok: false, code: "consent" });
    expect(await m.deliver.sendVsl(m.id, { consent: true }, m.deps())).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.deliver.sendVsl(m.id, { email: "not-an-email", consent: true }, m.deps())).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.deliver.sendVsl(m.id, { phone: "123", consent: true }, m.deps())).toMatchObject({ ok: false, code: "invalid" });
    expect(await m.deliver.sendVsl("vsl_missing", GOOD, m.deps())).toMatchObject({ ok: false, status: 404 });
    const fresh = m.store.createProject("aud_1");
    if (fresh.ok) expect(await m.deliver.sendVsl(fresh.project.id, GOOD, m.deps())).toMatchObject({ ok: false, code: "state" });
    expect(m.out.emails).toEqual([]);
    expect(m.out.whatsapps).toEqual([]);
  });

  it("never writes to someone who opted out, by email or by number written another way", async () => {
    const m = await load();
    m.optout.optOut({ email: "OWNER@sharma.example" });
    expect(await m.deliver.sendVsl(m.id, { email: "owner@sharma.example", consent: true }, m.deps())).toMatchObject({ ok: false, code: "optout" });
    m.optout.optOut({ phone: "+91-98765-43210" });
    expect(await m.deliver.sendVsl(m.id, { phone: "919876543210", consent: true }, m.deps())).toMatchObject({ ok: false, code: "optout" });
    expect(m.out.emails.length + m.out.whatsapps.length).toBe(0);
  });

  it("stops at the daily limit", async () => {
    const m = await load();
    for (let i = 0; i < m.deliver.DAILY_CAP; i++) {
      const p = m.store.createProject("aud_1");
      if (!p.ok) throw new Error(p.error);
      m.store.patchProject(p.project.id, { status: "scripted", delivery: { sentAt: NOW - 1000, subject: "s", consent: true, email: `x${i}@e.com`, emailOk: true } });
    }
    expect(await m.deliver.sendVsl(m.id, GOOD, m.deps())).toMatchObject({ ok: false, status: 429, code: "cap" });
    m.setClock(NOW + 2 * DAY); // a day later the limit is open again
    expect((await m.deliver.sendVsl(m.id, GOOD, m.deps())).ok).toBe(true);
  });

  it("keeps the reason when nothing could be sent, and does not use up the daily limit", async () => {
    const m = await load();
    const r = await m.deliver.sendVsl(m.id, GOOD, m.deps({ email: async () => ({ ok: false, error: "Email is not configured." }), whatsapp: async () => ({ ok: false, error: "Connect Twilio first." }) }));
    expect(r).toMatchObject({ ok: false, code: "failed", error: expect.stringContaining("Twilio") });
    expect(m.store.getProject(m.id)!.delivery).toMatchObject({ emailOk: false, whatsappOk: false, sentAt: 0 });
    expect(marked).toHaveLength(0);
    expect((await m.deliver.sendVsl(m.id, GOOD, m.deps())).ok).toBe(true);
  });

  it("counts it as sent when one channel works and the other fails", async () => {
    const m = await load();
    const r = await m.deliver.sendVsl(m.id, GOOD, m.deps({ whatsapp: async () => ({ ok: false, error: "Add your WhatsApp sender first." }) }));
    expect(r).toMatchObject({ ok: true, sentEmail: true, sentWhatsapp: false });
    expect(m.store.getProject(m.id)!.delivery).toMatchObject({ emailOk: true, whatsappOk: false, whatsappError: expect.stringContaining("sender") });
  });

  it("uses the writer's opening line only when it is safe", async () => {
    const m = await load();
    await m.deliver.sendVsl(m.id, GOOD, m.deps({ intro: async () => "I noticed your clinic has lovely reviews." }));
    expect(m.out.emails[0].text).toContain("lovely reviews");
    const n = await load();
    await n.deliver.sendVsl(n.id, GOOD, n.deps({ intro: async () => "We will guarantee 4000 new patients, see http://x.example" }));
    expect(n.out.emails[0].text).not.toContain("guarantee");
    expect(n.out.emails[0].text).not.toContain("x.example");
  });
});

describe("the reminder", () => {
  it("is sent once, three days later, when the video was never opened", async () => {
    const m = await load();
    await m.deliver.sendVsl(m.id, GOOD, m.deps());
    m.setClock(NOW + 2 * DAY);
    expect(await m.deliver.sendReminders(m.deps())).toEqual({ sent: 0, skipped: 0 });
    m.setClock(NOW + 3 * DAY + 1000);
    expect(await m.deliver.sendReminders(m.deps())).toEqual({ sent: 1, skipped: 0 });
    expect(m.out.emails).toHaveLength(2);
    expect(m.out.emails[1].subject).toContain("Did you get a chance");
    expect(m.out.emails[1].text).toContain("only reminder");
    m.setClock(NOW + 9 * DAY);
    expect(await m.deliver.sendReminders(m.deps())).toEqual({ sent: 0, skipped: 0 });
    expect(m.out.emails).toHaveLength(2);
  });

  it("is not sent when the video was opened or the person opted out", async () => {
    const a = await load();
    await a.deliver.sendVsl(a.id, GOOD, a.deps());
    expect(a.watch.recordEvent("sharma-dental", "view", NOW + 1000)).toBe(true);
    a.setClock(NOW + 4 * DAY);
    expect((await a.deliver.sendReminders(a.deps())).sent).toBe(0);

    const b = await load();
    await b.deliver.sendVsl(b.id, GOOD, b.deps());
    expect(b.watch.stopMessages("sharma-dental")).toBe(true);
    b.setClock(NOW + 4 * DAY);
    expect((await b.deliver.sendReminders(b.deps())).sent).toBe(0);
    expect(await b.deliver.sendVsl(b.id, GOOD, b.deps())).toMatchObject({ ok: false, code: "optout" });
  });
});

describe("what the visitor sees", () => {
  it("returns only what the page needs", async () => {
    const m = await load();
    const v = m.watch.publicVideo("sharma-dental")!;
    expect(v).toMatchObject({ videoUrl: "/api/uploads/v.mp4", presenter: "Mira (AI)", durationSec: 250, reportUrl: "/audit/sharma-dental" });
    const text = JSON.stringify(v);
    expect(text).not.toMatch(/auditId|personaId|credits|runNo|owner@|delivery/);
    expect(m.watch.publicVideo("nobody")).toBeNull();
  });

  it("drops a button address that is not https", async () => {
    const m = await load();
    const p = m.store.getProject(m.id)!;
    m.store.patchProject(m.id, { script: { ...p.script!, cta: { text: "Go", url: "javascript:alert(1)" } } });
    expect(m.watch.publicVideo("sharma-dental")!.cta.url).toBe("");
    m.store.patchProject(m.id, { script: { ...p.script!, cta: { text: "Go", url: "https://example.com/book" } } });
    expect(m.watch.publicVideo("sharma-dental")!.cta.url).toBe("https://example.com/book");
  });

  it("counts what the visitor did, and refuses an unknown video or event", async () => {
    const m = await load();
    for (const e of ["view", "play", "p25", "p50", "end", "cta"] as const) expect(m.watch.recordEvent("sharma-dental", e)).toBe(true);
    expect(m.store.getProject(m.id)!.watch).toMatchObject({ views: 1, plays: 1, reached25: 1, reached50: 1, reached75: 0, finished: 1, ctaClicks: 1 });
    expect(m.watch.recordEvent("nobody", "view")).toBe(false);
    expect(m.watch.isWatchEvent("hack")).toBe(false);
    expect(m.watch.isWatchEvent("p75")).toBe(true);
  });

  it("keeps line breaks out of the subject and the messages", async () => {
    const m = await load();
    const d = m.deliver.draftMessages({ business: "Sharma\r\nBcc: evil@x.com Dental", from: "Acme\nCo", person: "Ravi\u2028Kumar", minutes: 4, problems: 3, slug: "sharma-dental", origin: "https://app.example.com" });
    expect(d.subject).not.toMatch(/[\r\n]/);
    expect(d.subject).toContain("Sharma Bcc: evil@x.com Dental");
    expect(d.whatsapp.split("\n")[0]).not.toMatch(/\u2028/);
    expect(d.email).toContain("Hi Ravi,");
  });

  it("limits how fast one video can be called, whatever address the caller claims", async () => {
    const m = await load();
    const t = 9_000;
    for (let i = 0; i < 5; i++) expect(m.watch.allowedForVideo("s1", "event", 5, t + i)).toBe(true);
    expect(m.watch.allowedForVideo("s1", "event", 5, t + 10)).toBe(false);
    expect(m.watch.allowedForVideo("s2", "event", 5, t + 10)).toBe(true);
  });

  it("limits how fast one address can call", async () => {
    const m = await load();
    const t = 5_000;
    for (let i = 0; i < 3; i++) expect(m.watch.allowed("k", 3, 60_000, t + i)).toBe(true);
    expect(m.watch.allowed("k", 3, 60_000, t + 10)).toBe(false);
    expect(m.watch.allowed("k", 3, 60_000, t + 61_000)).toBe(true);
    expect(m.watch.clientKey(new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }))).toBe("1.2.3.4");
  });
});
