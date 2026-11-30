// The browser store saves the Reselling Program to InsForge: fake window + an in-memory fake of /api/reselling.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Server = { rev: number; value: string | null; puts: number; readOnly?: boolean; status?: number };

function install(server: Server, ls: Record<string, string>) {
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => (k in ls ? ls[k] : null),
      setItem: (k: string, v: string) => { ls[k] = v; },
      removeItem: (k: string) => { delete ls[k]; },
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    setInterval: (f: () => void, ms: number) => setInterval(f, ms),
  });
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
    const respond = (status: number, body: object) => ({ status, ok: status < 400, json: async () => body });
    if (server.status) return respond(server.status, { ok: false });
    if ((init?.method ?? "GET") === "GET") {
      const known = /rev=(\d+)/.exec(url)?.[1];
      return known !== undefined && Number(known) === server.rev ? respond(200, { ok: true, unchanged: true, rev: server.rev }) : respond(200, { ok: true, rev: server.rev, value: server.value });
    }
    const body = JSON.parse(init!.body!) as { value: string; baseRev: number | null };
    if ((body.baseRev ?? 0) !== server.rev) return respond(409, { ok: false, rev: server.rev, value: server.value });
    server.rev += 1;
    server.value = body.value;
    server.puts += 1;
    return respond(200, { ok: true, rev: server.rev });
  });
}

const flush = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const saved = (s: Server) => JSON.parse(s.value ?? "null") as { signupSlug: string; resellers: { id: string; name: string; code: string }[]; clients: { name: string }[] } | null;

beforeEach(() => { vi.useFakeTimers(); vi.stubEnv("NODE_ENV", "development"); vi.resetModules(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function open() {
  const store = await import("../store");
  const seen: number[] = [];
  store.subscribeReselling(() => seen.push(1));
  return store;
}

describe("saving the Reselling Program to InsForge", () => {
  it("creates and saves the default program (with its signup code) as soon as the server turns out to be empty", async () => {
    const server: Server = { rev: 0, value: null, puts: 0 };
    install(server, {});
    const store = await open();
    const shown = store.getReselling().signupSlug; // what the page displays first
    await flush(2000);
    expect(server.puts).toBe(1);
    const db = saved(server)!;
    expect(db.signupSlug).toBe(shown); // the code on screen is the one that was saved
    expect(db.resellers[0]).toMatchObject({ id: "rs-root", code: shown });
  });

  it("uploads a program that only existed in this browser, then removes the browser copy", async () => {
    const server: Server = { rev: 0, value: null, puts: 0 };
    const local = { version: 1, clients: [{ id: "c1", name: "Acme Dental" }], ledger: [], signupSlug: "4tj286c1" };
    const ls = { "cluvex:reselling-v1": JSON.stringify(local) };
    install(server, ls);
    const store = await open();
    expect(store.getReselling().clients[0].name).toBe("Acme Dental"); // first paint straight from the old copy
    await flush(2000);
    expect(saved(server)).toMatchObject({ signupSlug: "4tj286c1", clients: [{ name: "Acme Dental" }] });
    expect("cluvex:reselling-v1" in ls).toBe(false);
  });

  it("adopts the server's program and never writes back over it just by opening the page", async () => {
    const remote = { version: 1, clients: [{ id: "c9", name: "From Server" }], ledger: [], signupSlug: "srv00001" };
    const server: Server = { rev: 7, value: JSON.stringify(remote), puts: 0 };
    install(server, { "cluvex:reselling-v1": JSON.stringify({ version: 1, clients: [{ id: "old", name: "Stale" }], ledger: [], signupSlug: "old" }) });
    const store = await open();
    await flush(2000);
    expect(store.getReselling().signupSlug).toBe("srv00001");
    expect(store.getReselling().clients.map((c) => c.name)).toEqual(["From Server"]);
    expect(server.puts).toBe(0);
  });

  it("saves every edit with the revision it was based on", async () => {
    const server: Server = { rev: 0, value: null, puts: 0 };
    install(server, {});
    const store = await open();
    await flush(2000);
    expect(server.rev).toBe(1);
    store.addClient({ name: "New Client" });
    store.addReseller({ name: "Asha Kumar" });
    await flush(2000);
    expect(server.rev).toBe(2); // two quick edits, one save
    const db = saved(server)!;
    expect(db.clients.map((c) => c.name)).toEqual(["New Client"]);
    expect(db.resellers.map((r) => r.name)).toContain("Asha Kumar");
  });

  it("takes the newer copy when another device saved first", async () => {
    const server: Server = { rev: 0, value: null, puts: 0 };
    install(server, {});
    const store = await open();
    await flush(2000);
    const base = saved(server)!;
    server.rev = 5;
    server.value = JSON.stringify({ ...base, clients: [{ id: "x", name: "From Other Device" }] });
    store.addClient({ name: "Local Edit" });
    await flush(2000);
    expect(store.getReselling().clients.map((c) => c.name)).toEqual(["From Other Device"]);
    expect(saved(server)!.clients.map((c) => c.name)).toEqual(["From Other Device"]);
  });

  it("does not try to save when the account is read-only (a reseller)", async () => {
    const server: Server = { rev: 0, value: null, puts: 0, status: 403 };
    install(server, {});
    const store = await open();
    store.addClient({ name: "Ignored" });
    await flush(3000);
    expect(server.puts).toBe(0);
  });
});
