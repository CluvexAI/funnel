import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runInWorkspace } from "@/lib/workspace-context";
import { previewAudience } from "../preview";
import { inactiveAudience } from "../types";
import { cleanMessages, readSite, writeMessages, type Slot } from "../writer";

const page = (body: string, patch = {}) => async () => ({ finalUrl: "https://acme.example/", status: 200, contentType: "text/html", body, bytes: body.length, truncated: false, ms: 1, redirects: 0, ...patch });
const SITE = `<html><head><title>Acme Dental</title><style>.x{}</style></head><body><script>secret()</script><p>${"We clean and straighten teeth in Kolkata. ".repeat(4)}</p></body></html>`;

describe("reading a website", () => {
  it("keeps the words and drops scripts and styles", async () => {
    const r = await readSite("acme.example", page(SITE));
    expect(r.ok && r.text).toContain("Acme Dental");
    expect(r.ok && r.text).not.toMatch(/secret|\.x\{/);
  });

  it("refuses private and local addresses without fetching them", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    for (const url of ["http://127.0.0.1/", "http://localhost:3000", "http://169.254.169.254/latest", "http://192.168.1.1", "file:///etc/passwd"]) {
      expect(await readSite(url), url).toMatchObject({ ok: false, status: 400, code: "url" });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("says so when a page cannot be read", async () => {
    for (const get of [page(SITE, { status: 404 }), page(SITE, { contentType: "application/pdf" }), page("<p>Loading</p>"), async () => { throw new Error("timeout"); }]) {
      expect(await readSite("acme.example", get)).toMatchObject({ ok: false, code: "unreadable" });
    }
  });
});

describe("writing messages", () => {
  const slots: Slot[] = [{ channel: "sms", delayMin: 0 }, { channel: "email", delayMin: 2880 }];
  const answer = { messages: [{ body: "Hi {{first_name|there}} {{password}}, see http://evil.example today" }, { subject: "Hello", body: "Hi,\n{{sender_name}}" }] };

  it("removes unknown variables and links, and adds the opt-out line to the first text", () => {
    const out = cleanMessages(answer, slots)!;
    expect(out[0].body).toBe("Hi {{first_name|there}} , see today Reply STOP to opt out.");
    expect(out[1]).toEqual({ subject: "Hello", body: "Hi,\n{{sender_name}}" });
  });

  it("rejects an answer with a message or subject missing", () => {
    expect(cleanMessages({ messages: [{ body: "a" }] }, slots)).toBeNull();
    expect(cleanMessages({ messages: [{ body: "a" }, { body: "b" }] }, slots)).toBeNull();
  });

  it("returns nothing when no AI provider answered, so nothing is charged", async () => {
    const builtin = (async (_req: unknown, fallback: () => unknown) => ({ ok: true, data: fallback(), provider: "builtin", raw: "" })) as never;
    expect(await writeMessages("text", slots, builtin)).toBeNull();
  });
});

describe("preview", () => {
  const NOW = 1_800_000_000_000;
  const old = NOW - 200 * 86_400_000;
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "reactivation-preview-"));
    process.env.CRM_STORE_PATH_RS_P = path.join(dir, "crm.json");
    process.env.OUTREACH_STORE_PATH_RS_P = path.join(dir, "outreach.json");
    const lead = (id: string, patch = {}) => ({ id, name: id, phone: "+919830012345", email: `${id}@example.com`, createdAt: old, updatedAt: old, doNotContact: false, ...patch });
    const leads = [lead("asha"), lead("dnc", { doNotContact: true }), lead("blank", { phone: "", email: "" }), lead("blocked", { phone: "" }), lead("fresh", { updatedAt: NOW })];
    writeFileSync(process.env.CRM_STORE_PATH_RS_P, JSON.stringify({ version: 1, rev: 1, updatedAt: NOW, doc: { pipelines: [], lanes: [], leads } }));
    writeFileSync(process.env.OUTREACH_STORE_PATH_RS_P, JSON.stringify({ version: 1, suppressions: [{ kind: "email", value: "blocked@example.com", reason: "manual", at: 1 }] }));
  });
  afterAll(() => { delete process.env.CRM_STORE_PATH_RS_P; delete process.env.OUTREACH_STORE_PATH_RS_P; rmSync(dir, { recursive: true, force: true }); });

  it("counts who would be reached and why the others are not", () => {
    const p = runInWorkspace("rs-p", () => previewAudience({ audience: inactiveAudience() }, NOW));
    expect(p).toMatchObject({ total: 1, sms: 1, email: 1, assumedBoth: true, skipped: { do_not_contact: 1, no_address: 1, opted_out: 1, recently_contacted: 0 } });
    expect(p.sample).toEqual([{ name: "asha", channels: ["sms", "email"] }]);
  });

  it("counts only the channels that have a sender", () => {
    const p = runInWorkspace("rs-p", () => previewAudience({ audience: inactiveAudience(), emailSenderId: "m1" }, NOW));
    expect(p).toMatchObject({ total: 1, sms: 0, email: 1, assumedBoth: false });
  });
});
