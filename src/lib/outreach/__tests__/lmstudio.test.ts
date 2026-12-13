// The LM Studio search agent: the address is cleaned, a good answer is used, and every failure falls back to the built-in reader. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-lm-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");

const L = await import("../lmstudio");
const { validateParams, resolveParams, PARAM_SCHEMAS } = await import("@/lib/agents/params");
const { AGENT_SEEDS } = await import("@/lib/agents/defs");

const reply = (content: string, ok = true, status = 200) => vi.fn(async () => ({ ok, status, json: async () => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) }));
afterEach(() => vi.unstubAllGlobals());

describe("the LM Studio address", () => {
  it("accepts a server with or without /v1 and falls back to LM Studio's default", () => {
    expect(L.lmBaseUrl("http://localhost:1234")).toBe("http://localhost:1234/v1");
    expect(L.lmBaseUrl("http://192.168.1.5:1234/v1/")).toBe("http://192.168.1.5:1234/v1");
    expect(L.lmBaseUrl("")).toBe("http://localhost:1234/v1");
    expect(L.lmBaseUrl("ftp://x")).toBe("http://localhost:1234/v1");
  });
  it("is an agent with settings an admin can edit, and a bad address is refused when saving", () => {
    const seed = AGENT_SEEDS.find((s) => s.slug === L.LMSTUDIO_SLUG)!;
    expect(seed.wired).toBe(true);
    expect(PARAM_SCHEMAS[L.LMSTUDIO_SLUG].map((d) => d.key)).toEqual(["temperature", "timeout_s"]); // the address and model live on the LM Studio connector
    expect(validateParams(L.LMSTUDIO_SLUG, { temperature: "0.3" }).ok).toBe(true);
    expect(validateParams(L.LMSTUDIO_SLUG, { temperature: "5" }).ok).toBe(false);
    expect(resolveParams(L.LMSTUDIO_SLUG, null).timeout_s).toBe(30);
  });
});

describe("asking LM Studio", () => {
  it("sends the sentence to the chat endpoint and returns the JSON it answers with", async () => {
    const f = reply('Sure:\n```json\n{"levels": ["VP"], "locations": ["Pune"]}\n```');
    vi.stubGlobal("fetch", f);
    const r = await L.askLmStudio("system", "VPs in Pune");
    expect(r).toMatchObject({ engine: "lmstudio", json: { levels: ["VP"], locations: ["Pune"] } });
    const [url, init] = f.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe("http://localhost:1234/v1/chat/completions");
    expect(JSON.parse(init.body)).toMatchObject({ stream: false, messages: [{ role: "system" }, { role: "user", content: JSON.stringify({ sentence: "VPs in Pune" }) }] });
  });
  it("sends the API key from the environment as a Bearer token, only when one is set, and explains a refusal", async () => {
    const f = reply('{"levels": ["VP"]}');
    vi.stubGlobal("fetch", f);
    vi.stubEnv("LMSTUDIO_API_KEY", "test-key-123");
    await L.askLmStudio("s", "x");
    expect((f.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers.authorization).toBe("Bearer test-key-123");
    vi.stubGlobal("fetch", reply("", false, 401));
    expect(await L.askLmStudio("s", "x")).toMatchObject({ json: null, why: expect.stringMatching(/API key/) });
    vi.stubEnv("LMSTUDIO_API_KEY", "");
    const g = reply('{"levels": ["VP"]}');
    vi.stubGlobal("fetch", g);
    await L.askLmStudio("s", "x");
    expect((g.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers.authorization).toBeUndefined();
    vi.unstubAllEnvs();
  });
  it("falls back to the built-in reader when LM Studio is off, errors, or answers with something unusable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    expect(await L.askLmStudio("s", "x")).toMatchObject({ json: null, engine: "builtin", why: expect.stringMatching(/could not be reached at http/) });
    // Not asked again for a minute: the second question does not even call fetch.
    const again = vi.fn(async () => { throw new Error("ECONNREFUSED"); });
    vi.stubGlobal("fetch", again);
    expect(await L.askLmStudio("s", "x")).toMatchObject({ json: null, why: expect.stringMatching(/could not be reached at http/) });
    expect(again).not.toHaveBeenCalled();
    L.lmForgetDown();
    vi.stubGlobal("fetch", reply("", false, 404));
    expect(await L.askLmStudio("s", "x")).toMatchObject({ json: null, why: expect.stringMatching(/404/) });
    vi.stubGlobal("fetch", reply("I cannot help with that."));
    expect(await L.askLmStudio("s", "x")).toMatchObject({ json: null, why: expect.stringMatching(/could not be used/) });
    vi.stubGlobal("fetch", reply("[1, 2]"));
    expect((await L.askLmStudio("s", "x")).json).toBeNull();
  });
});
