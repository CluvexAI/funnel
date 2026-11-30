// Browser helper: batching, caching, one-time localStorage migration, failure handling. Fake window + fake API.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Api = { values: Record<string, string>; gets: string[]; puts: { key: string; value: string | null }[]; fail?: boolean };

function install(api: Api, ls: Record<string, string>) {
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => (k in ls ? ls[k] : null),
      removeItem: (k: string) => { delete ls[k]; },
    },
  });
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
    if (api.fail) throw new Error("offline");
    if ((init?.method ?? "GET") === "GET") {
      const keys = decodeURIComponent(url.split("keys=")[1] ?? "").split(",");
      api.gets.push(keys.join(","));
      const values = Object.fromEntries(keys.filter((k) => k in api.values).map((k) => [k, api.values[k]]));
      return { ok: true, json: async () => ({ ok: true, id: "abcd1234abcd1234", values }) };
    }
    const body = JSON.parse(init!.body!) as { key: string; value: string | null };
    api.puts.push(body);
    if (body.value === null) delete api.values[body.key]; else api.values[body.key] = body.value;
    return { ok: true, json: async () => ({ ok: true, id: "abcd1234abcd1234" }) };
  });
}

beforeEach(() => { vi.stubEnv("NODE_ENV", "development"); vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("visitor client", () => {
  it("batches reads in the same tick into one request and caches the result", async () => {
    const api: Api = { values: { "fav:c1": "1", "student:name": "Asha" }, gets: [], puts: [] };
    install(api, {});
    const { visitorGet } = await import("../client");
    const [a, b, c] = await Promise.all([visitorGet("fav:c1"), visitorGet("student:name"), visitorGet("fav:none")]);
    expect([a, b, c]).toEqual(["1", "Asha", null]);
    expect(api.gets).toHaveLength(1);
    await visitorGet("fav:c1");
    expect(api.gets).toHaveLength(1); // cached
  });

  it("learns the anonymous id from the first response", async () => {
    install({ values: {}, gets: [], puts: [] }, {});
    const { visitorId, visitorIdReady } = await import("../client");
    expect(visitorId()).toBe("anon");
    expect(await visitorIdReady()).toBe("abcd1234abcd1234");
    expect(visitorId()).toBe("abcd1234abcd1234");
  });

  it("migrates an old localStorage value up exactly once, then removes it", async () => {
    const api: Api = { values: {}, gets: [], puts: [] };
    const ls: Record<string, string> = { "cluvex:course-token:acme/intro": "tok-123" };
    install(api, ls);
    const { visitorGet } = await import("../client");
    expect(await visitorGet("course-token:acme/intro", "cluvex:course-token:acme/intro")).toBe("tok-123");
    await new Promise((r) => setTimeout(r, 10));
    expect(api.values["course-token:acme/intro"]).toBe("tok-123");
    expect("cluvex:course-token:acme/intro" in ls).toBe(false);
  });

  it("prefers the server value over a stale local one", async () => {
    const api: Api = { values: { "fav:c1": "0" }, gets: [], puts: [] };
    install(api, { "cluvex:fav:c1": "1" });
    const { visitorGet } = await import("../client");
    expect(await visitorGet("fav:c1", "cluvex:fav:c1")).toBe("0");
    expect(api.puts).toHaveLength(0);
  });

  it("writes and deletes through the API and serves the new value from cache", async () => {
    const api: Api = { values: {}, gets: [], puts: [] };
    install(api, {});
    const { visitorGet, visitorSet } = await import("../client");
    expect(await visitorSet("exit:/f/x", "123")).toBe(true);
    expect(await visitorGet("exit:/f/x")).toBe("123");
    expect(api.gets).toHaveLength(0);
    await visitorSet("exit:/f/x", null);
    expect(api.puts.at(-1)).toEqual({ key: "exit:/f/x", value: null });
    expect(await visitorGet("exit:/f/x")).toBeNull();
  });

  it("behaves like an empty store when the network is down, and does not cache that", async () => {
    const api: Api = { values: { "fav:c1": "1" }, gets: [], puts: [], fail: true };
    install(api, {});
    const { visitorGet, visitorSet } = await import("../client");
    expect(await visitorGet("fav:c1")).toBeNull();
    expect(await visitorSet("fav:c2", "1")).toBe(false);
    api.fail = false;
    expect(await visitorGet("fav:c1")).toBe("1"); // retried, not stuck on "missing"
  });
});
