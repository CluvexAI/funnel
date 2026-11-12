import { describe, expect, it } from "vitest";
import { cleanupVisitorState, getValues, isVisitorId, isVisitorKey, MAX_KEYS_PER_VISITOR, MAX_VALUE_LENGTH, newVisitorId, publicVisitorId, setValue } from "../store";

describe("keys and ids", () => {
  it("only allows the known key families", () => {
    for (const ok of ["course-token:acme/intro", "student:name", "fav:c1", "webinar-session:launch", "exit:/f/free-guide", "banner:install:my-shop"]) expect(isVisitorKey(ok), ok).toBe(true);
    for (const bad of ["", "random:key", "student", "student:", "fav:<script>", "fav:a b", "__proto__", "fav:" + "x".repeat(200), 5, null, "../etc:passwd"]) expect(isVisitorKey(bad), String(bad)).toBe(false);
  });

  it("mints unguessable ids and only trusts well-formed ones", () => {
    const a = newVisitorId();
    expect(isVisitorId(a)).toBe(true);
    expect(newVisitorId()).not.toBe(a);
    for (const bad of ["", "short", "x".repeat(23), "has space in it 123456", undefined, 42]) expect(isVisitorId(bad)).toBe(false);
  });

  it("derives a stable public id that does not reveal the cookie", () => {
    const vid = newVisitorId();
    expect(publicVisitorId(vid)).toBe(publicVisitorId(vid));
    expect(publicVisitorId(vid)).toMatch(/^[0-9a-f]{16}$/);
    expect(publicVisitorId(vid)).not.toContain(vid);
    expect(publicVisitorId(newVisitorId())).not.toBe(publicVisitorId(vid));
  });
});

describe("storage (in-memory fallback)", () => {
  it("saves, reads and deletes values per visitor", async () => {
    const a = newVisitorId(), b = newVisitorId();
    expect(await setValue(a, "fav:c1", "1")).toEqual({ ok: true });
    expect(await setValue(b, "fav:c1", "0")).toEqual({ ok: true });
    expect(await getValues(a, ["fav:c1", "fav:other"])).toEqual({ "fav:c1": "1" });
    expect(await getValues(b, ["fav:c1"])).toEqual({ "fav:c1": "0" });
    await setValue(a, "fav:c1", null);
    expect(await getValues(a, ["fav:c1"])).toEqual({});
  });

  it("never reads or writes a key outside the allow-list", async () => {
    const v = newVisitorId();
    expect(await setValue(v, "admin:secret", "x")).toMatchObject({ ok: false });
    expect(await getValues(v, ["admin:secret", "student:name"])).toEqual({});
  });

  it("caps value size and keys per visitor, but always lets an existing key update", async () => {
    const v = newVisitorId();
    expect(await setValue(v, "student:name", "x".repeat(MAX_VALUE_LENGTH + 1))).toMatchObject({ ok: false });
    for (let i = 0; i < MAX_KEYS_PER_VISITOR; i++) expect((await setValue(v, `fav:c${i}`, "1")).ok).toBe(true);
    expect(await setValue(v, "fav:one-too-many", "1")).toMatchObject({ ok: false });
    expect(await setValue(v, "fav:c0", "0")).toEqual({ ok: true });
  });

  it("cleans up state untouched for a year", async () => {
    const v = newVisitorId();
    const old = Date.now() - 400 * 86_400_000;
    await setValue(v, "exit:/f/old", "1", old);
    await setValue(v, "exit:/f/new", "1");
    expect(await cleanupVisitorState()).toBeGreaterThanOrEqual(1);
    expect(await getValues(v, ["exit:/f/old", "exit:/f/new"])).toEqual({ "exit:/f/new": "1" });
  });
});
