import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sync-test-"));
for (const n of ["FUNNELS", "BUILDER_DOCS", "AGENCY_LOGO", "UI_U1", "UI_U2", "UI_ANON"]) process.env[`SYNC_PATH_${n}`] = path.join(dir, `${n}.json`);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");

describe("revisioned documents", () => {
  it("starts empty, accepts the first save, and refuses a stale revision", () => {
    expect(store.readSync("funnels")).toMatchObject({ rev: 0, value: null });
    expect(store.writeSync("funnels", '{"a":1}', null)).toEqual({ ok: true, rev: 1 });
    expect(store.writeSync("funnels", '{"a":2}', 1)).toEqual({ ok: true, rev: 2 });
    expect(store.writeSync("funnels", '{"a":0}', 1)).toMatchObject({ ok: false, reason: "conflict", rev: 2, value: '{"a":2}' });
    expect(store.readSync("funnels").value).toBe('{"a":2}');
  });

  it("rejects unknown names, non-text values and oversized values", () => {
    expect(store.isSyncName("funnels")).toBe(true);
    expect(store.isSyncName("__proto__")).toBe(false);
    expect(store.isSyncName("constructor")).toBe(false);
    expect(store.writeSync("nope", "x", 0)).toMatchObject({ ok: false, reason: "unknown" });
    expect(store.writeSync("builder-docs", { not: "text" }, 0)).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.writeSync("agency-logo", "x".repeat(3_300_000), 0)).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.readSync("agency-logo").rev).toBe(0);
  });

  it("keeps per-user documents separate", () => {
    expect(store.writeSync("ui", "mine", null, "u1")).toEqual({ ok: true, rev: 1 });
    expect(store.writeSync("ui", "yours", null, "u2")).toEqual({ ok: true, rev: 1 });
    expect(store.readSync("ui", "u1").value).toBe("mine");
    expect(store.readSync("ui", "u2").value).toBe("yours");
    expect(store.readSync("ui", null).value).toBeNull();
    // and shared documents ignore the user entirely
    store.writeSync("builder-docs", "{}", null, "u1");
    expect(store.readSync("builder-docs", "u2").value).toBe("{}");
  });
});

describe("public page lookup", () => {
  it("returns only the requested page, by own key, and never the list", () => {
    store.writeSync("funnels", JSON.stringify({ lm1: { title: "A" }, "free-guide": { title: "A" }, other: { title: "B" } }), 2);
    store.writeSync("builder-docs", JSON.stringify({ lm1: { id: "doc" } }), 1);
    expect(store.publicPage("free-guide")).toEqual({ funnel: { title: "A" }, builder: null });
    expect(store.publicPage("lm1")).toEqual({ funnel: { title: "A" }, builder: { id: "doc" } });
    expect(store.publicPage("missing")).toEqual({ funnel: null, builder: null });
  });

  it("is not fooled by prototype keys or corrupt data", () => {
    for (const key of ["__proto__", "constructor", "toString", "hasOwnProperty"]) expect(store.publicPage(key)).toEqual({ funnel: null, builder: null });
    store.writeSync("funnels", "not json at all", store.readSync("funnels").rev);
    expect(store.publicPage("lm1").funnel).toBeNull();
  });
});
