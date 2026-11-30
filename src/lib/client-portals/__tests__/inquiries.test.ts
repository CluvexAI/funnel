// Client Portals — shop enquiry form (Inquiry ordering mode): validation, saving, customer upsert, alerts.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_INQUIRY_FIELDS } from "@/lib/client-portals/defaults-shared";
import { cleanAnswer, cleanPhone, inquiryFormFor, placeInquiry, setInquiryStatus } from "@/lib/client-portals/inquiries";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import type { InquiryField, PortalProduct, PortalSettings } from "@/lib/client-portals/types";
import { seedPortal, TEST_NOW } from "./helpers";

let dir: string;
let previous: string | undefined;

const product = (portalId: string, over: Partial<PortalProduct> = {}): PortalProduct => ({
  id: "prd_1", portalId, categoryId: null, name: "Brand Lift Blueprint", description: "", price: 4999, currency: "INR", imageUrl: "", tags: [],
  variants: [], stock: null, isAvailable: true, position: 0, ...over,
});

function seed(settings: Partial<PortalSettings> = {}) {
  const portal = seedPortal();
  mutatePortalsDb((db) => {
    db.products.push(product(portal.id), product(portal.id, { id: "prd_off", name: "Hidden", isAvailable: false }), product(portal.id, { id: "prd_draft", name: "Draft", status: "draft" }));
    db.settings.push({
      portalId: portal.id, hours: {}, delivery: { enabled: true, fee: 40, radiusKm: 8, freeAbove: null }, payments: { cod: true, upi: true, upiId: "", links: true },
      notifications: { email: true, whatsapp: true, newOrderAlerts: true }, branding: { primary: "#F97316", logoUrl: null, tagline: "" }, exclusiveOwnerControl: false, ...settings,
    } as PortalSettings);
  });
  return portal;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-inquiries-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});
afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("the form the buyer sees", () => {
  it("defaults to Name*, Phone*, Email, Preferred date, Preferred time", () => {
    const portal = seed();
    const form = inquiryFormFor(getPortalsDb(), portal.id);
    expect(form.formTitle).toBe("Send an enquiry");
    expect(form.submitLabel).toBe("Send enquiry");
    expect(form.fields.map((f) => [f.label, f.required])).toEqual([["Name", true], ["Phone", true], ["Email", false], ["Preferred date", false], ["Preferred time", false]]);
  });
  it("uses the owner's design and hides switched-off fields", () => {
    const fields: InquiryField[] = DEFAULT_INQUIRY_FIELDS.map((f) => (f.id === "email" ? { ...f, enabled: false } : f));
    const portal = seed({ inquiry: { buttonLabel: "Ask us", formTitle: "Talk to us", formSubtitle: "", submitLabel: "Send it", successMessage: "Got it!", fields } });
    const form = inquiryFormFor(getPortalsDb(), portal.id);
    expect(form).toMatchObject({ buttonLabel: "Ask us", formTitle: "Talk to us", submitLabel: "Send it", successMessage: "Got it!" });
    expect(form.fields.map((f) => f.id)).not.toContain("email");
  });
});

describe("field validation", () => {
  const f = (type: InquiryField["type"], required = false): InquiryField => ({ id: type, label: type, type, required, enabled: true });
  it("normalises phones and rejects junk", () => {
    expect(cleanPhone("+91 98765-43210")).toBe("+919876543210");
    expect(cleanPhone("(022) 2345 6789")).toBe("02223456789");
    expect(cleanPhone("12345")).toBeNull();
    expect(cleanPhone("call me")).toBeNull();
  });
  it("checks each type", () => {
    expect(cleanAnswer(f("name", true), "  ")).toEqual({ error: "name is required." });
    expect(cleanAnswer(f("name"), "")).toEqual({ value: "" });
    expect(cleanAnswer(f("email"), "nope")).toHaveProperty("error");
    expect(cleanAnswer(f("email"), "a@b.co")).toEqual({ value: "a@b.co" });
    expect(cleanAnswer(f("date"), "2030-02-31")).toHaveProperty("error");
    expect(cleanAnswer(f("date"), "2030-02-28")).toEqual({ value: "2030-02-28" });
    expect(cleanAnswer(f("time"), "25:00")).toHaveProperty("error");
    expect(cleanAnswer(f("time"), "14:30")).toEqual({ value: "14:30" });
    expect(cleanAnswer(f("text"), "x".repeat(500))).toEqual({ value: "x".repeat(300) });
  });
});

describe("placeInquiry", () => {
  const values = { name: "Asha Kumar", phone: "+91 98765 43210", email: "asha@example.com", date: "2030-03-01", time: "10:30" };

  it("saves the enquiry, labels the answers and creates the customer", () => {
    const portal = seed();
    const r = mutatePortalsDb((db) => placeInquiry(db, { portalId: portal.id, productId: "prd_1", values, now: TEST_NOW }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.message).toMatch(/received your enquiry/i);
    const db = getPortalsDb();
    expect(db.inquiries).toHaveLength(1);
    expect(db.inquiries[0]).toMatchObject({ productName: "Brand Lift Blueprint", name: "Asha Kumar", phone: "+919876543210", email: "asha@example.com", status: "new" });
    expect(db.inquiries[0].answers.map((a) => `${a.label}=${a.value}`)).toContain("Preferred time=10:30");
    expect(db.customers).toHaveLength(1);
    expect(db.customers[0]).toMatchObject({ name: "Asha Kumar", phone: "+919876543210", channel: "web" });
  });
  it("reuses the customer for the same phone", () => {
    const portal = seed();
    for (let i = 0; i < 2; i++) mutatePortalsDb((db) => placeInquiry(db, { portalId: portal.id, productId: "prd_1", values, now: TEST_NOW + i }));
    expect(getPortalsDb().customers).toHaveLength(1);
    expect(getPortalsDb().inquiries).toHaveLength(2);
  });
  it("rejects missing required fields and unavailable / draft products", () => {
    const portal = seed();
    const run = (productId: string, v: Record<string, unknown>) => mutatePortalsDb((db) => placeInquiry(db, { portalId: portal.id, productId, values: v, now: TEST_NOW }));
    expect(run("prd_1", { ...values, name: "" })).toMatchObject({ ok: false });
    expect(run("prd_1", { ...values, phone: "" })).toMatchObject({ ok: false });
    expect(run("prd_off", values)).toMatchObject({ ok: false, error: "That item is no longer available." });
    expect(run("prd_draft", values)).toMatchObject({ ok: false, error: "That item is no longer available." });
    expect(run("nope", values)).toMatchObject({ ok: false });
    expect(getPortalsDb().inquiries).toHaveLength(0);
  });
  it("won't save an enquiry nobody can answer when the owner switched the contact fields off", () => {
    const fields: InquiryField[] = DEFAULT_INQUIRY_FIELDS.map((f) => (f.type === "phone" || f.type === "email" ? { ...f, enabled: false } : f));
    const portal = seed({ inquiry: { buttonLabel: "Inquire", formTitle: "t", formSubtitle: "", submitLabel: "s", successMessage: "m", fields } });
    const r = mutatePortalsDb((db) => placeInquiry(db, { portalId: portal.id, productId: "prd_1", values: { name: "A" }, now: TEST_NOW }));
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.error).toMatch(/phone number or email/);
  });
  it("ignores answers for fields that aren't on the form", () => {
    const fields: InquiryField[] = DEFAULT_INQUIRY_FIELDS.map((f) => (f.id === "date" || f.id === "time" ? { ...f, enabled: false } : f));
    const portal = seed({ inquiry: { buttonLabel: "Inquire", formTitle: "t", formSubtitle: "", submitLabel: "s", successMessage: "m", fields } });
    mutatePortalsDb((db) => placeInquiry(db, { portalId: portal.id, productId: "prd_1", values: { ...values, injected: "<script>" }, now: TEST_NOW }));
    const answers = getPortalsDb().inquiries[0].answers;
    expect(answers.map((a) => a.fieldId)).toEqual(["name", "phone", "email"]);
  });
  it("alerts the owner (in-app, and WhatsApp when switched on) unless alerts are off", () => {
    const portal = seed();
    mutatePortalsDb((db) => placeInquiry(db, { portalId: portal.id, productId: "prd_1", values, now: TEST_NOW }));
    const templates = getPortalsDb().notifications.map((n) => n.template);
    expect(templates).toContain("new_inquiry");
    expect(templates).toContain("new_inquiry_owner");

    resetPortalsStore();
    const quiet = seed({ notifications: { email: true, whatsapp: true, newOrderAlerts: false } });
    mutatePortalsDb((db) => placeInquiry(db, { portalId: quiet.id, productId: "prd_1", values, now: TEST_NOW }));
    expect(getPortalsDb().notifications.filter((n) => n.template.startsWith("new_inquiry"))).toHaveLength(0);
  });
});

describe("setInquiryStatus", () => {
  it("moves an enquiry through new → contacted → closed, only within its own portal", () => {
    const portal = seed();
    const r = mutatePortalsDb((db) => placeInquiry(db, { portalId: portal.id, productId: "prd_1", values: { name: "A", phone: "9876543210" }, now: TEST_NOW }));
    if (!r.ok) throw new Error("enquiry failed");
    const id = r.inquiry.id;
    expect(mutatePortalsDb((db) => setInquiryStatus(db, portal.id, id, "contacted"))).toEqual({ ok: true });
    expect(getPortalsDb().inquiries[0].status).toBe("contacted");
    expect(mutatePortalsDb((db) => setInquiryStatus(db, "other_portal", id, "closed"))).toMatchObject({ ok: false });
    expect(mutatePortalsDb((db) => setInquiryStatus(db, portal.id, id, "bogus" as "new"))).toMatchObject({ ok: false });
  });
});
