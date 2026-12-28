// A reseller's own MCP servers: only public https addresses, keys kept encrypted and never shown, per workspace.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "ai-coding-mcp-"));
process.env.AI_CODING_MCP_STORE_PATH = path.join(dir, "mcp.json");
for (const ws of ["RS_A", "RS_B"]) process.env[`AI_CODING_MCP_STORE_PATH_${ws}`] = path.join(dir, `mcp-${ws}.json`);

import { runInWorkspace } from "@/lib/workspace-context";
import { addMcp, isInternalHost, listMcp, MAX_MCP, mcpForRun, removeMcp, resolvedProblem, setMcpEnabled, validateMcp } from "../mcp";

describe("where a name leads", () => {
  const leadsTo = (...addresses: string[]) => async () => addresses.map((address) => ({ address }));

  it("keeps names whose addresses are all public", async () => {
    expect(await resolvedProblem("mcp.example.com", leadsTo("8.8.8.8", "2606:4700::1111"))).toBeNull();
  });

  it("refuses a name with any private address, or none at all", async () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "::1", "fd00::1", "::ffff:192.168.0.1"]) {
      expect(await resolvedProblem("sneaky.example.com", leadsTo("8.8.8.8", ip)), ip).toMatch(/inside a network/);
    }
    expect(await resolvedProblem("gone.example.com", leadsTo())).toMatch(/could not be found/);
    expect(await resolvedProblem("gone.example.com", async () => { throw new Error("ENOTFOUND"); })).toMatch(/could not be found/);
  });
});

const add = (name: string, extra: Record<string, unknown> = {}) => {
  const c = addMcp({ name, url: `https://${name}.example.com/mcp`, ...extra });
  if (!c.ok) throw new Error(c.error);
  return c.server;
};

describe("addresses", () => {
  it("refuses addresses that lead inside a network and keeps public ones", () => {
    for (const h of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.0.1", "172.20.0.1", "169.254.169.254", "my-mac.tailnet", "box.ts.net", "nas.local", "intranet", "[::1]", "[fd00::1]", "2130706433", "0x7f.1", "127.1", "0.0.0.0"]) {
      expect(isInternalHost(h), h).toBe(true);
    }
    for (const h of ["mcp.example.com", "8.8.8.8", "172.32.0.1", "[2606:4700::1111]"]) expect(isInternalHost(h), h).toBe(false);
  });

  it("accepts a plain https server and tidies the name", () => {
    expect(validateMcp({ name: " My Docs ", url: " https://mcp.example.com/mcp " })).toEqual({ ok: true, name: "my_docs", url: "https://mcp.example.com/mcp" });
  });

  it("explains each refusal", () => {
    const bad = (input: Record<string, unknown>) => { const r = validateMcp(input); expect(r.ok, JSON.stringify(input)).toBe(false); return r.ok ? "" : r.error; };
    expect(bad({ name: "9x", url: "https://a.example.com" })).toMatch(/lowercase letters/);
    expect(bad({ name: "x", url: "mcp.example.com" })).toMatch(/https:\/\//);
    expect(bad({ name: "x", url: "http://a.example.com" })).toMatch(/https:\/\//);
    expect(bad({ name: "x", url: "ws://my-mac.tailnet:9100" })).toMatch(/https:\/\//);
    expect(bad({ name: "x", url: "https://u:p@a.example.com" })).toMatch(/https:\/\//);
    expect(bad({ name: "x", url: "https://my-mac.tailnet/mcp" })).toMatch(/inside a network/);
    expect(bad({ name: "x", url: "https://169.254.169.254/" })).toMatch(/inside a network/);
    expect(bad({ name: "x", url: "https://a.example.com:8443/" })).toMatch(/443/);
    expect(bad({ name: "x", url: "https://a.example.com", secret: "a\nb" })).toMatch(/not valid/);
    expect(bad({ name: "x", url: "https://a.example.com", secret: "k", headerName: "Host" })).toMatch(/not allowed/);
    expect(bad({ name: "x", url: "https://a.example.com", secret: "k", headerName: "bad name" })).toMatch(/not allowed/);
  });
});

describe("the list", () => {
  it("never shows the key, stores it encrypted, and gives it to a run decrypted", () => {
    const s = add("crm", { secret: "super-secret-token", headerName: "x-api-key" });
    expect(s).toMatchObject({ name: "crm", hasKey: true, enabled: true, headerName: "x-api-key" });
    expect(JSON.stringify(listMcp())).not.toContain("super-secret-token");
    expect(readFileSync(process.env.AI_CODING_MCP_STORE_PATH!, "utf8")).not.toContain("super-secret-token");
    expect(mcpForRun().find((x) => x.name === "crm")).toEqual({ name: "crm", url: "https://crm.example.com/mcp", headerName: "x-api-key", secret: "super-secret-token" });
    removeMcp(s.id);
  });

  it("refuses duplicates and a sixth server", () => {
    const first = add("one");
    const dup = addMcp({ name: "one", url: "https://other.example.com/" });
    expect(dup).toMatchObject({ ok: false, code: "duplicate" });
    const more = ["two", "three", "four", "five"].map((n) => add(n));
    expect(listMcp()).toHaveLength(MAX_MCP);
    expect(addMcp({ name: "six", url: "https://six.example.com/" })).toMatchObject({ ok: false, code: "limit" });
    for (const s of [first, ...more]) expect(removeMcp(s.id)).toBe(true);
    expect(listMcp()).toEqual([]);
  });

  it("leaves a switched-off server out of runs, and removing twice says no", () => {
    const s = add("docs");
    expect(mcpForRun().map((x) => x.name)).toEqual(["docs"]);
    expect(setMcpEnabled(s.id, false)).toMatchObject({ enabled: false });
    expect(mcpForRun()).toEqual([]);
    expect(setMcpEnabled("m_000000000a", true)).toBeNull();
    expect(removeMcp(s.id)).toBe(true);
    expect(removeMcp(s.id)).toBe(false);
  });

  it("keeps each workspace's servers apart", () => {
    runInWorkspace("RS_A", () => { add("alpha"); });
    runInWorkspace("RS_B", () => { expect(listMcp()).toEqual([]); add("beta"); });
    runInWorkspace("RS_A", () => { expect(listMcp().map((s) => s.name)).toEqual(["alpha"]); expect(mcpForRun().map((s) => s.name)).toEqual(["alpha"]); });
  });
});
