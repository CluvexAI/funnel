import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CATEGORY_ORDER, KEY_PROVIDERS, groupedCards, isPublicHttpsUrl, providerById, sanitizeKeyInput } from "../catalog";
import { getStored, listStatuses, recordTest, removeKey, saveKey, statusFor } from "../store";
import { buildTestRequest, testCredentials } from "../test";

const SK = "sk-test-1234567890abcdef";

describe("provider catalogue", () => {
  it("covers every category of the reference integrations page", () => {
    expect(CATEGORY_ORDER.map((c) => c.title)).toEqual(["Voice Providers", "Model Providers", "Transcriber Providers", "Tool Providers", "Phone Number Providers", "Cloud Providers", "Observability Providers", "Server Configuration"]);
    const names = (cat: string) => KEY_PROVIDERS.filter((p) => p.cards.some((c) => c.category === cat)).map((p) => p.name);
    expect(names("voice")).toEqual(expect.arrayContaining(["ElevenLabs", "Cartesia", "Deepgram", "Azure Speech", "Inworld", "RimeAI", "SmallestAI", "Neuphonic", "Hume", "LMNT", "MiniMax", "PlayHT (Deprecated)"]));
    expect(names("model")).toEqual(expect.arrayContaining(["OpenAI", "Anthropic", "Anthropic Bedrock", "Google", "Azure OpenAI", "Inflection AI", "Cerebras", "xAI", "Mistral", "Together AI", "Anyscale", "OpenRouter", "Perplexity AI", "DeepInfra", "Custom LLM"]));
    expect(names("transcriber")).toEqual(expect.arrayContaining(["Deepgram", "AssemblyAI", "ElevenLabs", "Azure Speech", "Gladia", "Speechmatics", "Soniox", "Reson8"]));
    expect(names("tool")).toEqual(["Make", "Slack", "Google Calendar", "Google Sheets", "Twilio"]); // GoHighLevel and GoHighLevel MCP were removed
    expect(names("phone")).toEqual(expect.arrayContaining(["SIP Trunk", "Telnyx", "Vonage"]));
    expect(names("cloud")).toHaveLength(7);
    expect(names("observability")).toEqual(["Langfuse"]);
    expect(names("server")).toEqual(["Server Configuration"]);
  });
  it("has unique ids and every field key unique within its provider", () => {
    expect(new Set(KEY_PROVIDERS.map((p) => p.id)).size).toBe(KEY_PROVIDERS.length);
    for (const p of KEY_PROVIDERS) expect(new Set(p.fields.map((f) => f.key)).size, p.id).toBe(p.fields.length);
  });
  it("a provider used in two categories is one connection (ElevenLabs / Deepgram / Azure Speech)", () => {
    const { connected, groups } = groupedCards(new Set(["elevenlabs", "openai"]), "");
    expect(connected.map((p) => p.id)).toEqual(["elevenlabs", "openai"]);
    expect(groups.find((g) => g.id === "voice")!.items.some((i) => i.provider.id === "elevenlabs")).toBe(true);
    expect(groups.find((g) => g.id === "transcriber")!.items.some((i) => i.provider.id === "elevenlabs")).toBe(true);
  });
  it("search filters by name, description and category", () => {
    expect(groupedCards(new Set(), "deepgram").groups.flatMap((g) => g.items).every((i) => i.provider.id === "deepgram")).toBe(true);
    expect(groupedCards(new Set(), "slack").groups.map((g) => g.id)).toEqual(["tool"]);
    expect(groupedCards(new Set(), "zzzz").groups).toEqual([]);
    expect(groupedCards(new Set(["openai"]), "mistral").connected).toEqual([]);
  });
});

describe("sanitizeKeyInput", () => {
  it("requires the field the provider needs, and keeps optional ones optional", () => {
    expect(sanitizeKeyInput("openai", {}).error).toMatch(/API key is required/);
    expect(sanitizeKeyInput("openai", { apiKey: SK }).values).toEqual({ apiKey: SK });
    expect(sanitizeKeyInput("azure-speech", { apiKey: SK }).error).toMatch(/Region is required/);
    expect(sanitizeKeyInput("custom-llm", { baseUrl: "https://llm.example.com/v1" }).values).toEqual({ baseUrl: "https://llm.example.com/v1" });
  });
  it("a blank secret keeps the saved one; a non-secret blank does not", () => {
    expect(sanitizeKeyInput("azure-speech", { apiKey: "", region: "centralindia" }, { apiKey: SK, region: "old" }).values).toEqual({ apiKey: SK, region: "centralindia" });
    expect(sanitizeKeyInput("azure-speech", { apiKey: "", region: "" }, { apiKey: SK, region: "old" }).error).toMatch(/Region is required/);
  });
  it("rejects too-short keys, multi-line values and unknown providers", () => {
    expect(sanitizeKeyInput("openai", { apiKey: "short" }).error).toMatch(/too short/);
    expect(sanitizeKeyInput("azure-speech", { apiKey: SK, region: "a\nb" }).error).toMatch(/single line/);
    expect(sanitizeKeyInput("nope", { apiKey: SK }).error).toBe("Unknown provider.");
  });
  it("only accepts a Google service-account JSON for JSON fields", () => {
    expect(sanitizeKeyInput("google-calendar", { serviceAccountJson: "not json" }).error).toMatch(/valid JSON/);
    expect(sanitizeKeyInput("google-calendar", { serviceAccountJson: JSON.stringify({ a: 1 }) }).error).toMatch(/client_email/);
    expect(sanitizeKeyInput("google-calendar", { serviceAccountJson: JSON.stringify({ client_email: "a@b.iam", private_key: "-----BEGIN" }) }).values).toBeTruthy();
  });
  it("URL fields must be public https addresses", () => {
    for (const bad of ["http://llm.example.com", "https://localhost/x", "https://127.0.0.1", "https://10.0.0.5/v1", "https://192.168.1.2", "https://172.20.0.1", "https://169.254.169.254/latest", "https://metadata.google.internal", "https://user:pw@example.com", "ftp://x.com", "javascript:alert(1)", "https://[::1]/"]) {
      expect(isPublicHttpsUrl(bad), bad).toBe(false);
      expect(sanitizeKeyInput("custom-llm", { baseUrl: bad }).error, bad).toMatch(/public https/);
    }
    for (const good of ["https://llm.example.com/v1", "https://api.openai.com", "https://8.8.8.8/x"]) expect(isPublicHttpsUrl(good), good).toBe(true);
  });
});

describe("server store", () => {
  let prev: string | undefined;
  let file: string;
  beforeEach(() => { prev = process.env.VOICE_KEYS_STORE_PATH; file = path.join(mkdtempSync(path.join(tmpdir(), "vkeys-")), "k.json"); process.env.VOICE_KEYS_STORE_PATH = file; });
  afterEach(() => { if (prev === undefined) delete process.env.VOICE_KEYS_STORE_PATH; else process.env.VOICE_KEYS_STORE_PATH = prev; });

  it("saves, masks, tests and removes — secrets never leave the server", () => {
    expect(statusFor("openai").connected).toBe(false);
    saveKey("openai", { apiKey: SK });
    saveKey("azure-speech", { apiKey: SK, region: "centralindia" });
    expect(readFileSync(file, "utf8")).toContain(SK); // stored on the server …
    const all = listStatuses();
    expect(JSON.stringify(all)).not.toContain(SK); // … but never in what the browser gets
    expect(all.openai).toMatchObject({ connected: true, fields: { apiKey: { hasValue: true, hint: "••••cdef", value: "" } } });
    expect(all["azure-speech"].fields.region).toMatchObject({ value: "centralindia", hint: "" }); // non-secret values are returned
    expect(all.anthropic.connected).toBe(false);
    recordTest("openai", true, "Connected to OpenAI.", 123);
    expect(statusFor("openai").lastTest).toEqual({ ok: true, message: "Connected to OpenAI.", at: 123 });
    expect(removeKey("openai")).toBe(true);
    expect(getStored("openai")).toBeNull();
    expect(removeKey("openai")).toBe(false);
  });
  it("replacing a key clears the old test result", () => {
    saveKey("openai", { apiKey: SK });
    recordTest("openai", false, "rejected");
    saveKey("openai", { apiKey: "sk-another-key-9999" });
    expect(statusFor("openai").lastTest).toBeNull();
    expect(statusFor("openai").fields.apiKey.hint).toBe("••••9999");
  });
});

const reply = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe("testing a key against the provider", () => {
  it("builds the right authenticated request", () => {
    expect(buildTestRequest("openai", { apiKey: SK })).toMatchObject({ url: "https://api.openai.com/v1/models", headers: { authorization: `Bearer ${SK}` } });
    expect(buildTestRequest("anthropic", { apiKey: SK })?.headers).toMatchObject({ "x-api-key": SK, "anthropic-version": "2023-06-01" });
    expect(buildTestRequest("deepgram", { apiKey: SK })?.headers).toMatchObject({ authorization: `Token ${SK}` });
    expect(buildTestRequest("elevenlabs", { apiKey: SK })?.headers).toMatchObject({ "xi-api-key": SK });
    expect(buildTestRequest("langfuse", { publicKey: "pk", secretKey: "sk" })?.headers?.authorization).toBe(`Basic ${Buffer.from("pk:sk").toString("base64")}`);
  });
  it("never tests a private / non-https Langfuse host, and has no test for providers that can't be checked safely", () => {
    expect(buildTestRequest("langfuse", { publicKey: "pk", secretKey: "sk", host: "https://10.0.0.1" })).toBeNull();
    expect(buildTestRequest("langfuse", { publicKey: "pk", secretKey: "sk", host: "http://example.com" })).toBeNull();
    expect(buildTestRequest("make", { apiToken: SK, zone: "evil.com/x" })).toBeNull();
    expect(buildTestRequest("aws-s3", {})).toBeNull();
    expect(buildTestRequest("custom-llm", { baseUrl: "https://llm.example.com" })).toBeNull();
  });
  it("reports connected / rejected / unreachable / unverified", async () => {
    expect(await testCredentials("openai", { apiKey: SK }, reply(200))).toEqual({ ok: true, message: "Connected to OpenAI." });
    expect((await testCredentials("openai", { apiKey: SK }, reply(401))).ok).toBe(false);
    expect((await testCredentials("openai", { apiKey: SK }, reply(401))).message).toMatch(/rejected this key/);
    expect((await testCredentials("openai", { apiKey: SK }, reply(429))).ok).toBe(true);
    expect((await testCredentials("openai", { apiKey: SK }, reply(500))).message).toMatch(/500/);
    expect((await testCredentials("openai", { apiKey: SK }, (async () => { throw new TypeError("fetch failed"); }) as typeof fetch)).message).toMatch(/Couldn't reach OpenAI/);
    const slow = (async () => { throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); }) as typeof fetch;
    expect((await testCredentials("openai", { apiKey: SK }, slow)).message).toMatch(/didn't answer in time/);
    const none = await testCredentials("aws-s3", {}, reply(200));
    expect(none.ok).toBeNull();
    expect(none.message).toMatch(/hasn't been verified/);
    expect((await testCredentials("nope", {}, reply(200))).ok).toBe(false);
  });
  it("understands providers that answer 200 with an error in the body (Slack, Vonage)", async () => {
    expect((await testCredentials("slack", { botToken: "xoxb-1234567890" }, reply(200, { ok: true }))).ok).toBe(true);
    const bad = await testCredentials("slack", { botToken: "xoxb-1234567890" }, reply(200, { ok: false, error: "invalid_auth" }));
    expect(bad).toMatchObject({ ok: false });
    expect(bad.message).toContain("invalid_auth");
    expect((await testCredentials("vonage", { apiKeyPublic: "a", apiSecret: "s" }, reply(200, { value: 12.5 }))).ok).toBe(true);
    expect((await testCredentials("vonage", { apiKeyPublic: "a", apiSecret: "s" }, reply(200, { "error-code": "420", "error-code-label": "authentication failed" }))).ok).toBe(false);
  });
  it("never echoes the secret back in a message", async () => {
    for (const status of [200, 401, 403, 429, 500]) {
      const r = await testCredentials("openai", { apiKey: SK }, reply(status));
      expect(r.message).not.toContain(SK);
    }
  });
  it("does not follow redirects (a provider can't bounce the request somewhere internal)", async () => {
    let seen: RequestInit | undefined;
    await testCredentials("openai", { apiKey: SK }, (async (_u: unknown, init?: RequestInit) => { seen = init; return new Response("{}"); }) as typeof fetch);
    expect(seen?.redirect).toBe("error");
    expect(providerById("openai")?.verifiable).toBe(true);
  });
});

describe("Twilio (phone numbers, minutes, SMS, WhatsApp)", () => {
  const SID = "AC" + "a1".repeat(16);
  const TOKEN = "0123456789abcdef0123456789abcdef";
  const ok = { accountSid: SID, authToken: TOKEN };

  it("is offered under Phone Number Providers and Tool Providers, and is one connection", () => {
    const t = providerById("twilio")!;
    expect(t.cards.map((c) => c.category)).toEqual(["phone", "tool"]);
    expect(t.verifiable).toBe(true);
    const { groups } = groupedCards(new Set(["twilio"]), "");
    expect(groups.find((g) => g.id === "phone")!.items.some((i) => i.provider.id === "twilio")).toBe(true);
    expect(groups.find((g) => g.id === "tool")!.items.some((i) => i.provider.id === "twilio")).toBe(true);
    expect(groupedCards(new Set(["twilio"]), "").connected.filter((p) => p.id === "twilio")).toHaveLength(1);
  });
  it("needs the Account SID and Auth token; the sender numbers are optional", () => {
    expect(sanitizeKeyInput("twilio", {}).error).toMatch(/Account SID is required/);
    expect(sanitizeKeyInput("twilio", { accountSid: SID }).error).toMatch(/Auth token is required/);
    expect(sanitizeKeyInput("twilio", ok).values).toEqual(ok);
    expect(sanitizeKeyInput("twilio", { ...ok, phoneNumber: "+14155550123", whatsappSender: "whatsapp:+14155238886", messagingServiceSid: "MG" + "b2".repeat(16) }).error).toBeUndefined();
  });
  it("catches typos in the credentials before anything is stored", () => {
    expect(sanitizeKeyInput("twilio", { ...ok, accountSid: "AC123" }).error).toMatch(/starts with AC/);
    expect(sanitizeKeyInput("twilio", { ...ok, accountSid: "XX" + "a1".repeat(16) }).error).toMatch(/starts with AC/);
    expect(sanitizeKeyInput("twilio", { ...ok, accountSid: SID + "/../x" }).error).toMatch(/starts with AC/); // can't smuggle a path into the request URL
    expect(sanitizeKeyInput("twilio", { ...ok, authToken: "not-a-real-token-1234567890" }).error).toMatch(/32 characters/);
    expect(sanitizeKeyInput("twilio", { ...ok, phoneNumber: "415-555-0123" }).error).toMatch(/international format/);
    expect(sanitizeKeyInput("twilio", { ...ok, whatsappSender: "+14155238886" }).error).toMatch(/whatsapp:\+14155238886/);
    expect(sanitizeKeyInput("twilio", { ...ok, messagingServiceSid: "MG123" }).error).toMatch(/starts with MG/);
  });
  it("a blank auth token on edit keeps the saved one (and is re-checked against the pattern)", () => {
    expect(sanitizeKeyInput("twilio", { accountSid: SID, authToken: "" }, { accountSid: SID, authToken: TOKEN }).values?.authToken).toBe(TOKEN);
  });
  it("checks the credentials against the Twilio account with basic auth", () => {
    const req = buildTestRequest("twilio", ok)!;
    expect(req.url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}.json`);
    expect(req.headers?.authorization).toBe(`Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`);
    expect(buildTestRequest("twilio", { accountSid: "../../evil", authToken: TOKEN })).toBeNull();
  });
  it("reports connected / rejected / suspended, and never echoes the token", async () => {
    expect(await testCredentials("twilio", ok, reply(200, { status: "active", friendly_name: "Main" }))).toEqual({ ok: true, message: "Connected to Twilio." });
    expect((await testCredentials("twilio", ok, reply(401, { code: 20003 }))).message).toMatch(/Twilio rejected this key/);
    const suspended = await testCredentials("twilio", ok, reply(200, { status: "suspended" }));
    expect(suspended.ok).toBe(false);
    expect(suspended.message).toMatch(/account is “suspended”/);
    for (const status of [200, 401, 500]) expect((await testCredentials("twilio", ok, reply(status, { status: "closed" }))).message).not.toContain(TOKEN);
  });
});
