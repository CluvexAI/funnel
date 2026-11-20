// Per-agent API keys: encrypted at rest, never shown back, used by that agent only, with the shared environment key as the fallback.
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-keys-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = { a: process.env.ANTHROPIC_API_KEY, l: process.env.LMSTUDIO_API_KEY };
process.env.ANTHROPIC_API_KEY = "shared-anthropic-key";
process.env.LMSTUDIO_API_KEY = "";
// Some pools share one process between test files, so put the shared keys back for whoever runs next.
afterAll(() => { for (const [k, v] of [["ANTHROPIC_API_KEY", was.a], ["LMSTUDIO_API_KEY", was.l]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const K = await import("../keys");
const store = await import("../store");
const { AGENT_SEEDS } = await import("../defs");
const { profilePayload } = await import("../admin");

const admin = { id: "a1", email: "admin@example.com" };
const SECRET = "sk-ant-own-key-ABCD1234";

describe("an agent's own API key", () => {
  it("falls back to the shared key until an admin connects one", () => {
    expect(K.agentApiKey("ai-ads-promote")).toBe("shared-anthropic-key");
    expect(K.keyStatus("ai-ads-promote")).toMatchObject({ source: "shared", provider: "claude", providerLabel: "Anthropic (Claude)", last4: "" });
    expect(K.keyStatus("outreach-search-lmstudio")).toMatchObject({ source: "none", provider: "lmstudio", providerLabel: "LM Studio", sharedEnv: "LMSTUDIO_API_KEY", keyOptional: true });
  });

  it("is used by that agent only, and removing it returns to the shared key", () => {
    expect(K.saveAgentKey("ai-ads-promote", `  ${SECRET}  `, admin)).toEqual({ ok: true });
    expect(K.agentApiKey("ai-ads-promote")).toBe(SECRET);
    expect(K.agentApiKey("ai-ads-create-ad")).toBe("shared-anthropic-key");
    expect(K.keyStatus("ai-ads-promote")).toMatchObject({ source: "agent", last4: "1234", setBy: "admin@example.com" });
    expect(K.removeAgentKey("ai-ads-promote", admin)).toEqual({ ok: true });
    expect(K.agentApiKey("ai-ads-promote")).toBe("shared-anthropic-key");
  });

  it("is encrypted on disk and never appears in the admin payload, the audit log or the run log", () => {
    K.saveAgentKey("seo-geo-fix-writer", SECRET, admin);
    for (const file of ["config.json", "audit.json", "runs.json"]) {
      let text = "";
      try { text = readFileSync(path.join(dir, file), "utf8"); } catch { /* not written */ }
      expect(text).not.toContain(SECRET);
    }
    expect(JSON.stringify(profilePayload("seo-geo-fix-writer"))).not.toContain(SECRET);
    expect(profilePayload("seo-geo-fix-writer")!.apiKey).toMatchObject({ source: "agent", last4: "1234" });
  });

  it("refuses an empty, spaced or unknown-agent key", () => {
    expect(K.saveAgentKey("ai-ads-promote", "", admin)).toMatchObject({ ok: false, status: 400 });
    expect(K.saveAgentKey("ai-ads-promote", "two parts", admin)).toMatchObject({ ok: false, status: 400 });
    expect(K.saveAgentKey("ai-ads-promote", "short", admin)).toMatchObject({ ok: false });
    expect(K.saveAgentKey("no-such-agent", SECRET, admin)).toMatchObject({ ok: false, status: 404 });
  });

  it("is offered for every agent and AI employee", () => {
    for (const s of AGENT_SEEDS) expect(profilePayload(s.slug)!.apiKey.providerLabel.length).toBeGreaterThan(0);
  });

  it("gives the LM Studio agent its own key, never the Anthropic one", () => {
    expect(K.agentApiKey("outreach-search-lmstudio")).toBe(K.LM_NO_KEY); // LM Studio needs no key unless its owner turned one on
    K.saveAgentKey("outreach-search-lmstudio", "lms-sk-test-0000", admin);
    expect(K.agentApiKey("outreach-search-lmstudio")).toBe("lms-sk-test-0000");
    expect(K.agentApiKey("ai-audit-agent")).toBe("shared-anthropic-key");
  });
});

describe("the shared connector library", () => {
  it("lists LM Studio, and the LM Studio agent is linked to it instead of to Claude", () => {
    const lm = store.listConnectors().find((c) => c.type === "lmstudio");
    expect(lm).toMatchObject({ name: "LM Studio (local model)", secretRef: "LMSTUDIO_API_KEY" });
    const linked = store.getAgentConnectors("outreach-search-lmstudio").map((l) => l.connectorId);
    expect(linked).toEqual([lm!.id]);
  });
});

describe("keys in the Shared connector library, and the model provider of any agent", () => {
  const lm = () => store.listConnectors().find((c) => c.type === "lmstudio")!;
  const save = (over: Record<string, unknown>) => K.saveConnectorWithKey({ id: lm().id, type: "lmstudio", name: lm().name, secretRef: "", ...over }, admin);

  it("refuses an API key typed into the secret reference box, and says where it goes", () => {
    const r = K.saveConnectorWithKey({ id: lm().id, type: "lmstudio", name: "LM Studio", secretRef: "lms-sk-fake-example-key-0000" }, admin);
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/looks like an API key.*API key box/) });
  });

  it("saves a connector key encrypted, shows only its last four characters, and every agent on that provider uses it", () => {
    expect(save({ apiKey: "lms-sk-library-9999", baseUrl: "http://10.0.0.5:1234/", model: "qwen2.5-7b" })).toMatchObject({ ok: true });
    expect(K.lmSettings()).toEqual({ baseUrl: "http://10.0.0.5:1234/v1", model: "qwen2.5-7b" });
    const view = JSON.stringify(profilePayload("ai-ads-promote"));
    expect(view).not.toContain("lms-sk-library-9999");
    expect(readFileSync(path.join(dir, "config.json"), "utf8")).not.toContain("lms-sk-library-9999");
    expect(store.listConnectors().find((c) => c.type === "lmstudio")).toMatchObject({ last4: "9999", baseUrl: "http://10.0.0.5:1234" });
    store.setProvider("ai-ads-promote", "lmstudio", admin);
    expect(K.agentApiKey("ai-ads-promote")).toBe("lms-sk-library-9999");
    expect(K.keyStatus("ai-ads-promote")).toMatchObject({ provider: "lmstudio", source: "connector", last4: "9999" });
    // The agent's own key still wins over the library's.
    K.saveAgentKey("ai-ads-promote", "own-key-for-promote-0001", admin);
    expect(K.agentApiKey("ai-ads-promote")).toBe("own-key-for-promote-0001");
    K.removeAgentKey("ai-ads-promote", admin);
    expect(save({ clearKey: true })).toMatchObject({ ok: true });
    expect(K.keyStatus("ai-ads-promote").source).toBe("none");
  });

  it("refuses a bad provider and a bad server address", () => {
    expect(K.setAgentProvider("ai-ads-promote", "openai", admin)).toMatchObject({ ok: false, status: 400 });
    expect(save({ baseUrl: "localhost:1234" })).toMatchObject({ ok: false });
  });

  it("an agent switched to LM Studio sends its Claude-style request to LM Studio and reads the answer as before", async () => {
    const { modelFetch, toChatRequest, lmModel } = await import("../provider");
    expect(save({ apiKey: "lms-sk-library-9999", baseUrl: "http://10.0.0.5:1234", model: "qwen2.5-7b" })).toMatchObject({ ok: true });
    store.setProvider("ai-audit-narrative", "lmstudio", admin);
    const seen: { url: string; headers: Record<string, string>; body: { model: string; messages: { role: string; content: unknown }[] } }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
      seen.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      const res = await modelFetch("ai-audit-narrative")("https://api.anthropic.com/v1/messages", { method: "POST", body: JSON.stringify({ model: "claude-sonnet-4-5", max_tokens: 100, system: "Be brief.", messages: [{ role: "user", content: "Hi" }] }) });
      const j = (await res.json()) as { content: { text: string }[]; usage: { input_tokens: number; output_tokens: number } };
      expect(j.content[0].text).toBe('{"ok":true}');
      expect(j.usage).toEqual({ input_tokens: 7, output_tokens: 3 });
      expect(seen[0].url).toBe("http://10.0.0.5:1234/v1/chat/completions");
      expect(seen[0].headers.authorization).toBe("Bearer lms-sk-library-9999");
      expect(seen[0].body.model).toBe("qwen2.5-7b"); // never a Claude model name
      expect(seen[0].body.messages).toEqual([{ role: "system", content: "Be brief." }, { role: "user", content: "Hi" }]);
      // An agent still on Claude goes to Anthropic untouched.
      await modelFetch("ai-audit-agent")("https://api.anthropic.com/v1/messages", { method: "POST", body: "{}" });
      expect(seen[1].url).toBe("https://api.anthropic.com/v1/messages");
    } finally { globalThis.fetch = real; }
    expect(lmModel("claude-sonnet-4-5", "m")).toBe("m");
    expect(lmModel("my-model", "m")).toBe("my-model");
    expect(toChatRequest({ messages: [{ role: "user", content: [{ type: "text", text: "a" }, { type: "image", source: { type: "url", url: "https://x.test/i.png" } }] }] }, "m").messages[0].content).toEqual([{ type: "text", text: "a" }, { type: "image_url", image_url: { url: "https://x.test/i.png" } }]);
  });
});
