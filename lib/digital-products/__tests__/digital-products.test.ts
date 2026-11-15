import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "dp-"));
process.env.DIGITAL_PRODUCTS_STORE_PATH = path.join(dir, "dp.json");
process.env.PAYMENTS_STORE_PATH = path.join(dir, "pay.json");

const shared = await import("../shared");
const store = await import("../store");

const good = { title: "Growth Playbook", price: 499, currency: "INR", description: "A short eBook" };
const pdf = (n = 100) => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, ...new Array(n).fill(65)]);

function liveProduct(extra: Record<string, unknown> = {}) {
  const c = store.createProduct({ ...good, ...extra });
  if (!c.ok) throw new Error(c.error);
  const f = store.addFile(c.product.id, { name: "playbook.pdf", size: 105, ext: "pdf", storedName: "dp-abc.pdf" }, 5);
  if (!f.ok) throw new Error(f.error);
  const u = store.updateProduct(c.product.id, { status: "live" });
  if (!u.ok) throw new Error(u.error);
  return u.product;
}

describe("product validation", () => {
  it("needs a title and a valid price", () => {
    expect(shared.sanitizeProductPatch({ price: 5 }, { creating: true }).error).toMatch(/title/);
    expect(shared.sanitizeProductPatch({ title: "x", price: "abc" }, { creating: true }).error).toMatch(/price/);
    expect(shared.sanitizeProductPatch({ title: "x", price: -1 }, { creating: true }).error).toMatch(/price/);
    expect(shared.sanitizeProductPatch({ title: "x", price: "199.999" }, { creating: true }).patch.price).toBe(200);
  });
  it("limits SEO text, clamps delivery rules and drops a compare-at price that is not higher", () => {
    const r = shared.sanitizeProductPatch({ seo: { title: "t".repeat(90), description: "d".repeat(200), handle: " My Book! " }, delivery: { maxDownloads: 999, validDays: 0 }, price: 100, compareAtPrice: 80 });
    expect(r.patch.seo).toMatchObject({ handle: "my-book" });
    expect(r.patch.seo!.title).toHaveLength(70);
    expect(r.patch.seo!.description).toHaveLength(155);
    expect(r.patch.delivery).toEqual({ maxDownloads: 50, validDays: 1 });
    expect(r.patch.compareAtPrice).toBeNull();
  });
  it("only accepts upload or https cover images, and only known currencies", () => {
    expect(shared.safeImageUrl("javascript:alert(1)")).toBe("");
    expect(shared.safeImageUrl("/api/uploads/cover.png")).toBe("/api/uploads/cover.png");
    expect(shared.safeImageUrl("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(shared.sanitizeProductPatch({ currency: "XXX" }).error).toMatch(/currency/);
  });
});

describe("files", () => {
  it("accepts a type only when the extension and the leading bytes agree, and never active content", () => {
    expect(shared.matchesSignature("pdf", pdf())).toBe(true);
    expect(shared.matchesSignature("pdf", new Uint8Array([1, 2, 3, 4, 5, 6]))).toBe(false);
    expect(shared.matchesSignature("zip", new Uint8Array([0x50, 0x4b, 3, 4]))).toBe(true);
    expect(shared.matchesSignature("txt", new Uint8Array([104, 105, 0, 1]))).toBe(false);
    expect((shared.DELIVERABLE_EXTS as readonly string[]).some((e) => ["html", "svg", "js", "exe"].includes(e))).toBe(false);
  });
  it("cleans a buyer-visible file name", () => {
    expect(shared.cleanFileName("../../etc/pass wd<>.pdf")).toBe("pass wd_.pdf");
  });
});

describe("products", () => {
  it("cannot go live without a price and a file", () => {
    const c = store.createProduct({ title: "Free thing", price: 0 });
    if (!c.ok) throw new Error(c.error);
    expect(store.updateProduct(c.product.id, { status: "live" })).toMatchObject({ ok: false });
    const d = store.createProduct({ title: "No file", price: 10 });
    if (!d.ok) throw new Error(d.error);
    expect(store.updateProduct(d.product.id, { status: "live" })).toMatchObject({ ok: false, error: expect.stringMatching(/file/) });
  });
  it("gives each product a unique address", () => {
    const a = store.createProduct({ ...good, title: "Same name" });
    const b = store.createProduct({ ...good, title: "Same name" });
    if (!a.ok || !b.ok) throw new Error("create failed");
    expect(a.product.slug).not.toBe(b.product.slug);
  });
  it("goes back to draft when its last file is removed, and the public view never shows stored file names", () => {
    const p = liveProduct({ title: "Drop file" });
    expect(JSON.stringify(shared.toPublicProduct(p))).not.toContain("dp-abc");
    expect(JSON.stringify(shared.toSellerProduct(p))).not.toContain("dp-abc");
    store.removeFile(p.id, p.files[0].id);
    expect(store.getProduct(p.id)!.status).toBe("draft");
  });
  it("is buyable only when live, priced and has files", () => {
    const p = liveProduct({ title: "Buyable" });
    expect(shared.isBuyable(p)).toBe(true);
    expect(shared.isBuyable({ ...p, status: "draft" })).toBe(false);
    expect(shared.isBuyable({ ...p, price: 0 })).toBe(false);
    expect(shared.isBuyable({ ...p, files: [] })).toBe(false);
  });
});

describe("orders and download access", () => {
  const start = () => {
    const p = liveProduct({ title: "Order me" });
    const o = store.createPendingOrder(p, { gateway: "razorpay", buyerName: "Asha", buyerEmail: "asha@example.com", pageKey: "my-page" });
    if (!o) throw new Error("no order");
    return { p, o };
  };

  it("takes the amount and currency from the product, not from the request", () => {
    const { p, o } = start();
    expect(o).toMatchObject({ amount: p.price, currency: p.currency, status: "pending" });
  });
  it("refuses an order for a draft product", () => {
    const p = liveProduct({ title: "Was live" });
    expect(store.createPendingOrder({ ...p, status: "draft" }, { gateway: "stripe", buyerName: "A", buyerEmail: "a@b.co", pageKey: "" })).toBeNull();
  });
  it("completes once even if the confirmation arrives twice, and records one transaction", () => {
    const { o } = start();
    const first = store.completeOrder(o.id, "pay_1");
    const again = store.completeOrder(o.id, "pay_1");
    expect(first).toMatchObject({ first: true });
    expect(again).toMatchObject({ first: false });
    expect(store.getOrder(o.id)).toMatchObject({ status: "paid", providerPaymentId: "pay_1" });
  });
  it("opens downloads only with the exact token, and only while paid", () => {
    const { o } = start();
    expect(store.checkAccess(store.accessToken(o.id))).toMatchObject({ ok: false, reason: "unpaid" });
    store.completeOrder(o.id, "pay_2");
    const token = store.accessToken(o.id);
    expect(store.checkAccess(token)).toMatchObject({ ok: true });
    expect(store.checkAccess(`${o.id}.${"x".repeat(32)}`)).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.checkAccess("nonsense")).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.checkAccess(`other_order.${token.split(".")[1]}`)).toMatchObject({ ok: false, reason: "invalid" });
  });
  it("stops at the expiry date and after a refund", () => {
    const { o } = start();
    store.completeOrder(o.id, "pay_3");
    const token = store.accessToken(o.id);
    expect(store.checkAccess(token, Date.now() + 8 * 86_400_000)).toMatchObject({ ok: false, reason: "expired" });
    store.markRefunded(o.id);
    expect(store.checkAccess(token)).toMatchObject({ ok: false, reason: "refunded" });
    expect(store.completeOrder(o.id, "pay_3")).toMatchObject({ first: false }); // a refunded order is never re-opened
    expect(store.getOrder(o.id)!.status).toBe("refunded");
  });
  it("counts downloads per file and refuses past the limit", () => {
    const { o } = start();
    store.completeOrder(o.id, "pay_4");
    for (let i = 0; i < 3; i++) expect(store.useDownload(o.id, "f1", 3)).toBe(true);
    expect(store.useDownload(o.id, "f1", 3)).toBe(false);
    expect(store.useDownload(o.id, "f2", 3)).toBe(true); // another file has its own count
  });
  it("shows the seller no access secrets", () => {
    const { o } = start();
    expect(JSON.stringify(shared.toSellerOrder(o))).not.toContain(store.accessToken(o.id).split(".")[1]);
  });
});
