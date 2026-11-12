// Server side of the CRM sync: optimistic revisions, the public inbox, and what visitors may send.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "crm-test-"));
const crmFile = path.join(dir, "crm.json");
const inboxFile = path.join(dir, "inbox.json");
process.env.CRM_STORE_PATH = crmFile;
process.env.CRM_INBOX_PATH = inboxFile;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");

const doc = (extra: object = {}) => ({ pipelines: [{ id: "pl1", name: "Main" }], lanes: [], leads: [], ...extra });

beforeEach(() => {
  writeFileSync(crmFile, JSON.stringify({ version: 1, rev: 0, doc: null, updatedAt: 0 }));
  writeFileSync(inboxFile, JSON.stringify({ version: 1, items: [] }));
});

describe("revisions", () => {
  it("starts empty and accepts the first save, then requires the current revision", () => {
    expect(store.readCrm()).toMatchObject({ rev: 0, doc: null });
    const first = store.writeCrm(doc(), null, []);
    expect(first).toMatchObject({ ok: true, rev: 1 });
    const second = store.writeCrm(doc({ leads: [{ id: "l1" }] }), 1, []);
    expect(second).toMatchObject({ ok: true, rev: 2 });
    // a stale tab still on revision 1 must not overwrite revision 2
    const stale = store.writeCrm(doc({ leads: [] }), 1, []);
    expect(stale).toMatchObject({ ok: false, reason: "conflict", rev: 2 });
    expect((store.readCrm().doc as { leads: unknown[] }).leads).toHaveLength(1);
  });

  it("rejects things that are not a CRM database and oversized ones", () => {
    expect(store.writeCrm({ nope: 1 }, 0, [])).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.writeCrm(null, 0, [])).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.writeCrm(doc({ blob: "x".repeat(store.MAX_DOC_BYTES) }), 0, [])).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.readCrm().rev).toBe(0);
  });
});

describe("public capture inbox", () => {
  it("whitelists and clamps what a visitor sends", () => {
    const out = store.sanitizeCapture({
      pipelineId: "pl1", name: "  Asha  ", email: "a@x.com", phone: "9".repeat(100), admin: true, __proto__: { polluted: 1 },
      formSnapshot: Array.from({ length: 80 }, (_, i) => ({ question: "q", fieldType: "text", answer: "a".repeat(5000), order: i, evil: 1 })),
      sourceMeta: { pageTitle: "t", url: "https://x.in", extra: "drop" },
      consent: { consented: true, channels: ["sms", "teleport", 5], text: "ok" },
    })!;
    expect(out.name).toBe("Asha");
    expect((out.phone as string).length).toBe(40);
    expect(out).not.toHaveProperty("admin");
    expect((out.formSnapshot as unknown[]).length).toBe(30);
    expect((out.formSnapshot as { answer: string }[])[0].answer.length).toBe(1000);
    expect(out.sourceMeta).not.toHaveProperty("extra");
    expect((out.consent as { channels: string[] }).channels).toEqual(["sms"]);
    expect(store.sanitizeCapture({ pipelineId: "pl1", name: "   " })).toBeNull();
    expect(store.sanitizeCapture({ name: "A" })).toBeNull();
    expect(store.sanitizeCapture("string")).toBeNull();
  });

  it("queues leads, drops them for unknown pipelines once the CRM exists, and acknowledges on save", () => {
    // before the first sync we can't validate the pipeline, so the lead waits
    expect(store.appendCapture({ pipelineId: "plX", name: "Early" })).toEqual({ ok: true });
    store.writeCrm(doc(), 0, []);
    expect(store.appendCapture({ pipelineId: "plX", name: "Nope" })).toMatchObject({ ok: false, status: 404 });
    expect(store.appendCapture({ pipelineId: "pl1", name: "Asha", phone: "99999" })).toEqual({ ok: true });
    expect(store.appendCapture({ name: "no pipeline" })).toMatchObject({ ok: false, status: 400 });

    const waiting = store.readInbox();
    expect(waiting.map((i) => i.input.name)).toEqual(["Early", "Asha"]);
    // saving with acknowledgements removes exactly those items, atomically with the CRM write
    const saved = store.writeCrm(doc({ leads: [{ id: "l1" }] }), 1, [waiting[0].id]);
    expect(saved).toMatchObject({ ok: true });
    expect(store.readInbox().map((i) => i.input.name)).toEqual(["Asha"]);
    // a conflicting save acknowledges nothing
    store.writeCrm(doc(), 0, [waiting[1].id]);
    expect(store.readInbox()).toHaveLength(1);
  });

  it("stops accepting when the inbox is full", () => {
    writeFileSync(inboxFile, JSON.stringify({ version: 1, items: Array.from({ length: store.MAX_INBOX }, (_, i) => ({ id: `c${i}`, receivedAt: 0, input: {} })) }));
    expect(store.appendCapture({ pipelineId: "pl1", name: "Late" })).toMatchObject({ ok: false, status: 503 });
  });
});
