// Browser side: migration from localStorage, debounced pushes with revisions, stale-tab handling, visitors.
// A fake window + an in-memory fake server stand in for the browser and /api/sync.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Server = { rev: number; value: string | null; calls: string[]; deny?: number };

function install(server: Server, ls: Record<string, string>) {
  const win = {
    localStorage: {
      getItem: (k: string) => (k in ls ? ls[k] : null),
      setItem: (k: string, v: string) => { ls[k] = v; },
      removeItem: (k: string) => { delete ls[k]; },
    },
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    setInterval: (f: () => void, ms: number) => setInterval(f, ms),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    server.calls.push(`${method} ${url}`);
    const respond = (status: number, body: object) => ({ status, ok: status < 400, json: async () => body });
    if (server.deny) return respond(server.deny, { ok: false });
    if (method === "GET") {
      const known = /rev=(\d+)/.exec(url)?.[1];
      return known !== undefined && Number(known) === server.rev ? respond(200, { ok: true, unchanged: true, rev: server.rev }) : respond(200, { ok: true, rev: server.rev, value: server.value });
    }
    const body = JSON.parse(init!.body!) as { value: string; baseRev: number | null };
    if ((body.baseRev ?? 0) !== server.rev) return respond(409, { ok: false, rev: server.rev, value: server.value });
    server.rev += 1;
    server.value = body.value;
    return respond(200, { ok: true, rev: server.rev });
  });
}

const flush = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "development");
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function make(name = "funnels", legacy = "old:key") {
  const { remoteKey } = await import("../remote-key");
  return remoteKey(name, legacy, { pollMs: 1000 });
}

describe("remoteKey", () => {
  it("uploads the old localStorage text once when the server has nothing, then forgets it", async () => {
    const server: Server = { rev: 0, value: null, calls: [] };
    const ls: Record<string, string> = { "old:key": '{"page":1}' };
    install(server, ls);
    const key = await make();
    expect(key.get()).toBe('{"page":1}'); // first paint comes from the legacy text
    await flush(10);
    await flush(100);
    expect(server.value).toBe('{"page":1}');
    expect(server.rev).toBe(1);
    expect("old:key" in ls).toBe(false);
    expect(key.status()).toBe("ready");
  });

  it("adopts the server copy when it has one, ignoring stale local text", async () => {
    const server: Server = { rev: 4, value: '{"fresh":true}', calls: [] };
    const ls: Record<string, string> = { "old:key": '{"stale":true}' };
    install(server, ls);
    const key = await make();
    let notified = 0;
    key.subscribe(() => notified++);
    await flush(50);
    expect(key.get()).toBe('{"fresh":true}');
    expect(notified).toBeGreaterThan(0);
    expect("old:key" in ls).toBe(false);
    expect(server.calls.some((c) => c.startsWith("PUT"))).toBe(false); // adopting never writes back
  });

  it("debounces edits into one push and tracks the revision", async () => {
    const server: Server = { rev: 1, value: "a", calls: [] };
    install(server, {});
    const key = await make();
    key.start();
    await flush(50);
    key.set("b");
    key.set("c");
    key.set("d");
    await flush(300);
    expect(server.calls.filter((c) => c.startsWith("PUT"))).toHaveLength(0); // still inside the debounce window
    await flush(500);
    expect(server.calls.filter((c) => c.startsWith("PUT"))).toHaveLength(1);
    expect(server.value).toBe("d");
    key.set("e");
    await flush(1000);
    expect(server.value).toBe("e");
    expect(server.rev).toBe(3);
  });

  it("takes the newer server copy when another device saved first (409)", async () => {
    const server: Server = { rev: 1, value: "base", calls: [] };
    install(server, {});
    const key = await make();
    key.start();
    await flush(50);
    server.rev = 2; // another device saved in between
    server.value = "from-other-device";
    key.set("my-edit");
    await flush(1000);
    expect(key.get()).toBe("from-other-device");
    expect(server.value).toBe("from-other-device"); // the stale write was refused, not applied
  });

  it("picks up changes made elsewhere while idle", async () => {
    const server: Server = { rev: 1, value: "one", calls: [] };
    install(server, {});
    const key = await make();
    key.start();
    await flush(50);
    server.rev = 2;
    server.value = "two";
    await flush(1200);
    expect(key.get()).toBe("two");
  });

  it("treats a visitor (401) as read-only: no pushes, status blocked", async () => {
    const server: Server = { rev: 0, value: null, calls: [], deny: 401 };
    install(server, {});
    const key = await make();
    key.start();
    await flush(50);
    expect(key.status()).toBe("blocked");
    key.set("visitor edit");
    await flush(2000);
    expect(server.calls.filter((c) => c.startsWith("PUT"))).toHaveLength(0);
  });

  it("retries after the network fails instead of dropping the edit", async () => {
    const server: Server = { rev: 1, value: "a", calls: [] };
    install(server, {});
    const key = await make();
    key.start();
    await flush(50);
    server.deny = 500;
    key.set("b");
    await flush(800);
    expect(server.value).toBe("a");
    server.deny = undefined;
    await flush(6000);
    expect(server.value).toBe("b");
  });

  it("clears a value (null) by saving empty text", async () => {
    const server: Server = { rev: 1, value: "logo", calls: [] };
    install(server, {});
    const key = await make();
    key.start();
    await flush(50);
    key.set(null);
    await flush(1000);
    expect(server.value).toBe("");
    expect(key.get()).toBeNull();
  });
});
