import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "dp-store-"));
process.env.DIGITAL_PRODUCTS_STORE_PATH = path.join(dir, "dp.json");
process.env.PAYMENTS_STORE_PATH = path.join(dir, "pay.json");

const shared = await import("../shared");
const store = await import("../store");

function mustStore(name: string) {
  const r = store.createStore({ name });
  if (!r.ok) throw new Error(r.error);
  return r.store;
}
function liveProduct(storeId: string, title: string) {
  const c = store.createProduct({ title, price: 499, currency: "INR", storeId });
  if (!c.ok) throw new Error(c.error);
  store.addFile(c.product.id, { name: "p.pdf", size: 10, ext: "pdf", storedName: `${title}.pdf` }, 5);
  const u = store.updateProduct(c.product.id, { status: "live" });
  if (!u.ok) throw new Error(u.error);
  return u.product;
}

describe("store validation", () => {
  it("has 24 templates and only keeps a #rrggbb accent", () => {
    expect(shared.STORE_TEMPLATES).toHaveLength(24);
    expect(shared.safeStoreAccent("#F59E0B")).toBe("#f59e0b");
    expect(shared.safeStoreAccent("red; background:url(x)")).toBe(shared.DEFAULT_STORE_ACCENT);
  });
  it("refuses an unknown template, an empty name and a too-short address", () => {
    expect(shared.sanitizeStorePatch({ template: "nope" }).error).toMatch(/template/);
    expect(shared.sanitizeStorePatch({ name: "  " }).error).toMatch(/name/);
    expect(shared.sanitizeStorePatch({ slug: "ab" }).error).toMatch(/3/);
  });
  it("drops an unsafe logo address", () => {
    expect(shared.sanitizeStorePatch({ logoUrl: "javascript:alert(1)" }).patch.logoUrl).toBe("");
  });
});

describe("several stores", () => {
  it("needs a name, then starts as an unpublished draft with its own free address", () => {
    expect(store.createStore({ headline: "x" }).ok).toBe(false);
    const a = mustStore("Cluvex");
    const b = mustStore("Cluvex");
    expect(a).toMatchObject({ slug: "cluvex", published: false });
    expect(b.slug).toBe("cluvex-2"); // a second store with the same name never clashes
    expect(store.listStores().map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
  });
  it("changes one store without touching the other, and refuses a taken address", () => {
    const [x, y] = [mustStore("Alpha Shop"), mustStore("Beta Shop")];
    expect(store.updateStore(x.id, { slug: y.slug, published: true })).toMatchObject({ ok: false, error: expect.stringMatching(/taken/) });
    const r = store.updateStore(x.id, { slug: "alpha-books", published: true });
    if (!r.ok) throw new Error(r.error);
    expect(store.getStoreBySlug("alpha-books")?.id).toBe(x.id);
    expect(store.getStoreBySlug("alpha-shop")).toBeNull();
    expect(store.getStoreById(y.id)?.published).toBe(false);
    expect(store.updateStore("ds_missing", { name: "z" })).toMatchObject({ ok: false, status: 404 });
  });
  it("counts visits only on a published store", () => {
    const s = mustStore("Visits");
    store.recordStoreView(s.slug);
    expect(store.getStoreById(s.id)?.views).toBe(0);
    store.updateStore(s.id, { published: true });
    store.recordStoreView(s.slug);
    expect(store.getStoreById(s.id)?.views).toBe(1);
  });
  it("shows only a store's own live products, and counts paid orders as sold", () => {
    const [one, two] = [mustStore("One"), mustStore("Two")];
    const p = liveProduct(one.id, "Playbook");
    liveProduct(two.id, "Presets");
    const draft = store.createProduct({ title: "Draft", price: 5, storeId: one.id });
    expect(draft.ok).toBe(true);
    expect(store.storeProducts(one.id).map((x) => x.id)).toEqual([p.id]);
    expect(store.createProduct({ title: "Lost", price: 5, storeId: "ds_missing" }).ok).toBe(false);
    const o = store.createPendingOrder(p, { gateway: "razorpay", buyerName: "A", buyerEmail: "a@b.co", pageKey: "" });
    expect(store.soldCounts().get(p.id) ?? 0).toBe(0); // pending is not a sale
    store.completeOrder(o!.id, "pay_1");
    expect(store.soldCounts().get(p.id)).toBe(1);
    store.recordProductView(p.id);
    expect(store.getProduct(p.id)?.views).toBe(1);
  });
  it("deleting a store removes its products and hands back their files, and frees the address", () => {
    const s = mustStore("Gone");
    liveProduct(s.id, "Temp");
    expect(store.deleteStore(s.id)).toEqual(["Temp.pdf"]);
    expect(store.getStoreById(s.id)).toBeNull();
    expect(store.storeProducts(s.id)).toHaveLength(0);
    expect(store.deleteStore(s.id)).toBeNull();
    expect(mustStore("Gone").slug).toBe("gone");
  });
});
