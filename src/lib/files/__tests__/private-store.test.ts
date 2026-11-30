import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "pfiles-test-"));
process.env.PRIVATE_FILES_DIR = path.join(dir, "blobs");
process.env.PRIVATE_FILES_REGISTRY_PATH = path.join(dir, "registry.json");
process.env.PRIVATE_FILES_AUDIT_PATH = path.join(dir, "audit.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../private-store");
const access = await import("../access");

const MARKER = "TOP-SECRET-PAN-ABCDE1234F";
const pdf = (extra = MARKER) => Buffer.from(`%PDF-1.4\n${extra}\n%%EOF`);
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(MARKER)]);
const put = (over: Partial<Parameters<typeof store.putPrivateFile>[0]> = {}) =>
  store.putPrivateFile({ ownerKind: "reseller", ownerId: "rs-1", kind: "pan_card", name: "pan.pdf", bytes: pdf(), uploadedBy: "u1", ...over });

beforeEach(() => {
  writeFileSync(process.env.PRIVATE_FILES_REGISTRY_PATH!, JSON.stringify({ version: 1, files: [] }));
});

describe("what is accepted", () => {
  it("accepts PDF and image files of the allowed kinds", async () => {
    expect((await put()).ok).toBe(true);
    expect((await put({ bytes: png(), name: "cheque.png", kind: "bank_proof" })).ok).toBe(true);
  });

  it("has no Aadhaar document type, and refuses Aadhaar-looking names", async () => {
    expect(store.FILE_KINDS).not.toContain("aadhaar");
    expect(await put({ kind: "aadhaar" })).toMatchObject({ ok: false, status: 400 });
    for (const name of ["aadhaar.pdf", "My_Aadhar_Card.png", "eAadhaar_2024.pdf", "UIDAI-letter.pdf"]) {
      expect(await put({ name }), name).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("checks the real file contents, not the name or the claimed type", async () => {
    expect(await put({ bytes: Buffer.from("<html><script>alert(1)</script></html>"), name: "pan.jpg" })).toMatchObject({ ok: false, status: 415 });
    expect(await put({ bytes: Buffer.from("MZ\u0090\u0000 not a document"), name: "pan.pdf" })).toMatchObject({ ok: false, status: 415 });
  });

  it("rejects empty and oversized files", async () => {
    expect(await put({ bytes: Buffer.alloc(0) })).toMatchObject({ ok: false, status: 400 });
    expect(await put({ bytes: Buffer.concat([pdf(), Buffer.alloc(store.MAX_FILE_BYTES)]) })).toMatchObject({ ok: false, status: 413 });
  });
});

describe("encryption at rest", () => {
  it("stores only ciphertext and returns the original bytes", async () => {
    const out = await put();
    if (!out.ok) throw new Error(out.error);
    const blob = readFileSync(path.join(process.env.PRIVATE_FILES_DIR!, `${out.record.id}.bin`));
    expect(blob.includes(Buffer.from(MARKER))).toBe(false);
    expect(readFileSync(process.env.PRIVATE_FILES_REGISTRY_PATH!, "utf8")).not.toContain(MARKER);
    const read = await store.readPrivateFile(out.record.id);
    expect(read?.bytes.equals(pdf())).toBe(true);
    expect(read?.record.mime).toBe("application/pdf");
  });

  it("gives every file its own key and IV", async () => {
    const a = await put(), b = await put();
    if (!a.ok || !b.ok) throw new Error("put");
    expect(a.record.wrappedKey).not.toBe(b.record.wrappedKey);
    expect(a.record.iv).not.toBe(b.record.iv);
    expect(JSON.stringify(store.describe(a.record))).not.toContain(a.record.wrappedKey);
  });

  it("detects tampering with the stored blob", async () => {
    const out = await put();
    if (!out.ok) throw new Error(out.error);
    const file = path.join(process.env.PRIVATE_FILES_DIR!, `${out.record.id}.bin`);
    const blob = readFileSync(file);
    blob[3] ^= 0xff;
    writeFileSync(file, blob);
    await expect(store.readPrivateFile(out.record.id)).rejects.toThrow();
  });

  it("refuses a blob swapped in from another file or re-labelled to another owner", async () => {
    const a = await put({ ownerId: "rs-1" }), b = await put({ ownerId: "rs-2", bytes: pdf("OTHER-OWNER-DOC") });
    if (!a.ok || !b.ok) throw new Error("put");
    const dirp = process.env.PRIVATE_FILES_DIR!;
    writeFileSync(path.join(dirp, `${a.record.id}.bin`), readFileSync(path.join(dirp, `${b.record.id}.bin`)));
    await expect(store.readPrivateFile(a.record.id)).rejects.toThrow();
    // change the owner in the registry: the authentication data no longer matches
    const reg = JSON.parse(readFileSync(process.env.PRIVATE_FILES_REGISTRY_PATH!, "utf8"));
    reg.files.find((f: { id: string }) => f.id === b.record.id).ownerId = "rs-1";
    writeFileSync(process.env.PRIVATE_FILES_REGISTRY_PATH!, JSON.stringify(reg));
    await expect(store.readPrivateFile(b.record.id)).rejects.toThrow();
  });
});

describe("deletion and retention", () => {
  it("shreds on delete: object gone, key wiped, unreadable", async () => {
    const out = await put();
    if (!out.ok) throw new Error(out.error);
    expect(await store.deletePrivateFile(out.record.id, "admin")).toBe(true);
    expect(readdirSync(process.env.PRIVATE_FILES_DIR!).includes(`${out.record.id}.bin`)).toBe(false);
    expect(await store.readPrivateFile(out.record.id)).toBeNull();
    expect(store.getRecord(out.record.id)).toBeUndefined();
    expect(await store.deletePrivateFile(out.record.id, "admin")).toBe(false);
  });

  it("purges only files past their retention date", async () => {
    const now = Date.now();
    const old = await put({ retentionDays: 1 }), keep = await put({ retentionDays: 400 });
    if (!old.ok || !keep.ok) throw new Error("put");
    expect(await store.purgeExpired(now + 2 * 86_400_000)).toBe(1);
    expect(store.getRecord(old.record.id)).toBeUndefined();
    expect(store.getRecord(keep.record.id)).toBeDefined();
  });

  it("logs uploads and deletes", async () => {
    const out = await put();
    if (!out.ok) throw new Error(out.error);
    await store.deletePrivateFile(out.record.id, "admin-7");
    expect(store.readAudit(out.record.id).map((e) => e.action)).toEqual(["upload", "delete"]);
  });
});

describe("short-lived links", () => {
  const T0 = 1_800_000_000_000;

  it("works once for the user it was issued to, within its lifetime", () => {
    const { token, expiresAt } = store.createFileLink("pf_a", "u1", 60, T0);
    expect(expiresAt).toBe(T0 + 60_000);
    expect(store.checkFileLink(token, "pf_a", "u1", true, T0 + 1000)).toEqual({ ok: true, fileId: "pf_a" });
    expect(store.checkFileLink(token, "pf_a", "u1", true, T0 + 2000)).toMatchObject({ ok: false, reason: "used" });
  });

  it("expires, and caps the lifetime at 5 minutes", () => {
    const { token } = store.createFileLink("pf_a", "u1", 60, T0);
    expect(store.checkFileLink(token, "pf_a", "u1", true, T0 + 61_000)).toMatchObject({ ok: false, reason: "expired" });
    const long = store.createFileLink("pf_a", "u1", 3600, T0);
    expect(long.expiresAt - T0).toBe(store.LINK_MAX_SECONDS * 1000);
  });

  it("is bound to the file and the user", () => {
    const { token } = store.createFileLink("pf_a", "u1", 60, T0);
    expect(store.checkFileLink(token, "pf_b", "u1", false, T0)).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.checkFileLink(token, "pf_a", "u2", false, T0)).toMatchObject({ ok: false, reason: "wrong_user" });
    expect(store.checkFileLink(token, "pf_a", null, false, T0)).toMatchObject({ ok: false, reason: "wrong_user" });
  });

  it("rejects forged and malformed tokens", () => {
    const { token } = store.createFileLink("pf_a", "u1", 60, T0);
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ f: "pf_a", u: "u1", e: T0 + 9e9, j: "x" })).toString("base64url");
    for (const bad of [`${forged}.${sig}`, `${body}.AAAA`, "garbage", "", `${body}`, null, undefined]) {
      expect(store.checkFileLink(bad as string, "pf_a", "u1", false, T0), String(bad)).toMatchObject({ ok: false, reason: "invalid" });
    }
  });
});

describe("who may access", () => {
  const admin = { kind: "admin" } as never;
  const rita = { kind: "reseller", resellerId: "rs-1" } as never;
  const sam = { kind: "reseller", resellerId: "rs-2" } as never;
  const client = { kind: "client", portalId: "p" } as never;
  const file = { ownerKind: "reseller", ownerId: "rs-1" } as const;

  it("lets admins in, resellers only to their own, nobody else", () => {
    expect(access.canAccessFile(admin, file)).toBe(true);
    expect(access.canAccessFile(rita, file)).toBe(true);
    expect(access.canAccessFile(sam, file)).toBe(false);
    expect(access.canAccessFile(client, file)).toBe(false);
  });

  it("files a reseller's upload under their own record whatever they ask for", () => {
    expect(access.resolveOwner(rita, "rs-2")).toEqual({ ownerKind: "reseller", ownerId: "rs-1" });
    expect(access.resolveOwner(admin, "rs-2")).toEqual({ ownerKind: "reseller", ownerId: "rs-2" });
    expect(access.resolveOwner(admin, "")).toBeNull();
  });
});
