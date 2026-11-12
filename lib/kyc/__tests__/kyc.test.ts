import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "kyc-test-"));
process.env.PRIVATE_FILES_DIR = path.join(dir, "blobs");
process.env.PRIVATE_FILES_REGISTRY_PATH = path.join(dir, "registry.json");
process.env.PRIVATE_FILES_AUDIT_PATH = path.join(dir, "audit.json");
process.env.KYC_STORE_PATH = path.join(dir, "kyc.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const kyc = await import("../store");
const files = await import("@/lib/files/private-store");

const good = {
  legalName: "Asha Kumar", pan: "abcpe1234f", holderName: "ASHA KUMAR", accountNumber: "123456789012", ifsc: "hdfc0001234", consent: true,
};
const submit = (id = "rs-1", over: Record<string, unknown> = {}) => kyc.submitKyc(id, { ...good, ...over }, { ip: "1.2.3.4" });

beforeEach(() => {
  writeFileSync(process.env.KYC_STORE_PATH!, JSON.stringify({ version: 1, records: [] }));
  writeFileSync(process.env.PRIVATE_FILES_REGISTRY_PATH!, JSON.stringify({ version: 1, files: [] }));
});

describe("validation", () => {
  it("accepts correct details and normalises them", () => {
    const out = submit();
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.record).toMatchObject({ panLast4: "234F", bank: { accountLast4: "9012", ifsc: "HDFC0001234" }, status: "submitted" });
  });

  it("rejects bad PAN, account, IFSC and missing names", () => {
    for (const bad of ["ABCDE1234", "ABCDE12345", "1BCDE1234F", "ABCZE1234F", "ABCPE1234F1", ""]) expect(submit("rs-1", { pan: bad }), bad).toMatchObject({ ok: false });
    for (const bad of ["12345678", "1234567890123456789", "12AB5678901", ""]) expect(submit("rs-1", { accountNumber: bad }), bad).toMatchObject({ ok: false });
    for (const bad of ["HDFC1001234", "HDF0001234", "hdfc000123", ""]) expect(submit("rs-1", { ifsc: bad }), bad).toMatchObject({ ok: false });
    expect(submit("rs-1", { legalName: "  " })).toMatchObject({ ok: false });
    expect(submit("rs-1", { holderName: "" })).toMatchObject({ ok: false });
  });

  it("requires explicit consent, and records which notice was agreed to", () => {
    expect(submit("rs-1", { consent: false })).toMatchObject({ ok: false });
    expect(submit("rs-1", { consent: "yes" })).toMatchObject({ ok: false });
    const out = submit();
    if (out.ok) expect(out.record.consent).toMatchObject({ noticeVersion: kyc.NOTICE_VERSION, ip: "1.2.3.4" });
  });

  it("knows the PAN holder types", () => {
    expect(kyc.isValidPan("ABCPE1234F")).toBe(true); // individual
    expect(kyc.isValidPan("ABCCE1234F")).toBe(true); // company
    expect(kyc.isValidPan("ABCXE1234F")).toBe(false);
  });
});

describe("encryption and masking", () => {
  it("never stores the PAN or account number in clear", () => {
    submit();
    const raw = readFileSync(process.env.KYC_STORE_PATH!, "utf8");
    expect(raw).not.toContain("ABCPE1234F");
    expect(raw).not.toContain("123456789012");
  });

  it("shows only the last characters in every view", () => {
    const out = submit();
    if (!out.ok) throw new Error(out.error);
    const view = kyc.maskedView(out.record);
    expect(view.pan).toBe("••••••234F");
    expect(view.bank.account).toBe("••••9012");
    const json = JSON.stringify(view);
    for (const secret of ["ABCPE1234F", "123456789012", out.record.panEnc, out.record.bank.accountEnc, out.record.panHash]) expect(json).not.toContain(secret);
  });

  it("flags the same PAN on two resellers without exposing it", () => {
    submit("rs-1");
    const second = submit("rs-2");
    expect(second.ok && second.record.duplicatePan).toBe(true);
    expect(kyc.getKyc("rs-1")?.duplicatePan).toBe(false);
  });
});

describe("documents", () => {
  const pdf = Buffer.from("%PDF-1.4 test");

  it("only attaches a document uploaded for the same reseller and the right kind", async () => {
    const mine = await files.putPrivateFile({ ownerKind: "reseller", ownerId: "rs-1", kind: "pan_card", name: "pan.pdf", bytes: pdf, uploadedBy: "u" });
    const theirs = await files.putPrivateFile({ ownerKind: "reseller", ownerId: "rs-2", kind: "pan_card", name: "pan.pdf", bytes: pdf, uploadedBy: "u" });
    if (!mine.ok || !theirs.ok) throw new Error("put");
    expect(submit("rs-1", { documents: { panCard: mine.record.id } })).toMatchObject({ ok: true });
    expect(submit("rs-1", { documents: { panCard: theirs.record.id } })).toMatchObject({ ok: false });
    expect(submit("rs-1", { documents: { bankProof: mine.record.id } })).toMatchObject({ ok: false }); // wrong kind
    expect(submit("rs-1", { documents: { panCard: "pf_nope" } })).toMatchObject({ ok: false });
  });
});

describe("review", () => {
  it("approval needs the admin to confirm both checks, since no provider is connected", () => {
    submit();
    expect(kyc.reviewKyc("rs-1", { action: "approve" }, "admin")).toMatchObject({ ok: false });
    expect(kyc.reviewKyc("rs-1", { action: "approve", panChecked: true }, "admin")).toMatchObject({ ok: false });
    expect(kyc.reviewKyc("rs-1", { action: "approve", panChecked: true, bankChecked: true, note: "matched cheque" }, "admin-1")).toEqual({ ok: true });
    expect(kyc.getKyc("rs-1")).toMatchObject({ status: "approved", reviewedBy: "admin-1", reviewNote: "matched cheque", verification: { pan: "verified", bank: "verified", method: "manual" } });
  });

  it("can reject or ask for more information without any checks", () => {
    submit();
    expect(kyc.reviewKyc("rs-1", { action: "needs_info", note: "cheque unreadable" }, "a")).toEqual({ ok: true });
    expect(kyc.getKyc("rs-1")?.status).toBe("needs_info");
    expect(kyc.reviewKyc("nobody", { action: "reject" }, "a")).toMatchObject({ ok: false });
  });

  it("reveals the full values only for approved records, and logs it", () => {
    submit();
    expect(kyc.revealKyc("rs-1", "admin-1")).toBeNull();
    kyc.reviewKyc("rs-1", { action: "approve", panChecked: true, bankChecked: true }, "admin-1");
    expect(kyc.revealKyc("rs-1", "admin-1")).toEqual({ pan: "ABCPE1234F", accountNumber: "123456789012", ifsc: "HDFC0001234", holderName: "ASHA KUMAR" });
    expect(files.readAudit("kyc:rs-1").some((e) => e.detail === "kyc reveal" && e.actor === "admin-1")).toBe(true);
  });

  it("a resubmission replaces the old record and goes back to review", () => {
    submit();
    kyc.reviewKyc("rs-1", { action: "approve", panChecked: true, bankChecked: true }, "a");
    submit("rs-1", { accountNumber: "999988887777" });
    expect(kyc.getKyc("rs-1")).toMatchObject({ status: "submitted", bank: { accountLast4: "7777" } });
    expect(kyc.listKyc()).toHaveLength(1);
  });
});

describe("erasure", () => {
  it("wipes the details and the document copies", async () => {
    const doc = await files.putPrivateFile({ ownerKind: "reseller", ownerId: "rs-1", kind: "bank_proof", name: "c.pdf", bytes: Buffer.from("%PDF-1.4 x"), uploadedBy: "u" });
    if (!doc.ok) throw new Error("put");
    submit("rs-1", { documents: { bankProof: doc.record.id } });
    expect(await kyc.eraseKyc("rs-1", "admin")).toBe(true);
    expect(kyc.getKyc("rs-1")).toBeUndefined();
    expect(files.getRecord(doc.record.id)).toBeUndefined();
    const raw = readFileSync(process.env.KYC_STORE_PATH!, "utf8");
    expect(raw).not.toContain("234F");
    expect(raw).not.toContain("ASHA");
    expect(await kyc.eraseKyc("rs-1", "admin")).toBe(false);
  });

  it("erases records past their retention date and keeps the rest", async () => {
    submit("rs-1");
    submit("rs-2", { pan: "FGHPJ5678K" });
    const future = Date.now() + (kyc.KYC_RETENTION_DAYS + 1) * 86_400_000;
    const db = JSON.parse(readFileSync(process.env.KYC_STORE_PATH!, "utf8"));
    db.records.find((r: { resellerId: string }) => r.resellerId === "rs-2").retainUntil = Date.now() + 10 * 86_400_000 * 1000;
    writeFileSync(process.env.KYC_STORE_PATH!, JSON.stringify(db));
    expect(await kyc.eraseExpiredKyc(future)).toBe(1);
    expect(kyc.getKyc("rs-1")).toBeUndefined();
    expect(kyc.getKyc("rs-2")).toBeDefined();
  });
});
