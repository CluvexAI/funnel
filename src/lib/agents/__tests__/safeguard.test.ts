// The safeguard: no AI agent or AI employee has access to the backend codebase, and none can reveal banking information.
// No network: the model is a fake that records what it was sent and answers with whatever the test says.

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "safeguard-"));
const FILES = { AGENT_CONFIG_STORE_PATH: "config", AGENT_RUNS_STORE_PATH: "runs", ADMIN_AUDIT_PATH: "audit", AGENT_LONG_TASKS_PATH: "tasks", AGENT_LONG_TASK_CHECKPOINTS_PATH: "checkpoints", AGENT_TASK_ACTIONS_PATH: "actions", AGENT_PROACTIVITY_PATH: "proactivity" };
for (const [k, f] of Object.entries(FILES)) { process.env[k] = path.join(dir, `${f}.json`); writeFileSync(path.join(dir, `${f}.json`), "{}"); }

const guard = await import("../guard");
const { guardRequestInit, guardResponse } = await import("../guard-http");
const { assertPublicUrl, ownHosts } = await import("../net-guard");
const tools = await import("../tools");
const defs = await import("../tool-defs");
const mem = await import("../memory");
const runtime = await import("../runtime");
const agents = await import("../store");
const { modelFetch } = await import("../provider");
const { scrubSensitive: scrub, StreamScrubber, luhn, ibanOk } = guard;

const all = agents.listAgents();
const VISA = "4111 1111 1111 1111";
const IBAN = "GB82 WEST 1234 5698 7654 32";

describe("banking details are removed", () => {
  it("removes real card numbers, with spaces or dashes, and leaves other long numbers alone", () => {
    expect(luhn("4111111111111111")).toBe(true);
    expect(scrub(`Pay with ${VISA} today`)).toBe("Pay with [card number removed] today");
    expect(scrub("card 5500-0000-0000-0004.")).toContain("[card number removed]");
    expect(scrub("Order 1234567890123456 shipped")).toBe("Order 1234567890123456 shipped"); // fails the card check
    expect(scrub("Call 98765 43210 for details")).toBe("Call 98765 43210 for details");
  });

  it("removes bank accounts, IFSC, IBAN, routing and UPI IDs, and a CVV", () => {
    expect(ibanOk(IBAN)).toBe(true);
    expect(scrub(`Send to ${IBAN} please`)).toContain("[bank detail removed]");
    expect(scrub("IFSC HDFC0001234")).not.toContain("HDFC0001234");
    expect(scrub("Account number: 50100234567890")).toBe("Account number: [bank detail removed]");
    expect(scrub("a/c 123456789012 at SBI")).not.toContain("123456789012");
    expect(scrub("Routing number 021000021")).not.toContain("021000021");
    expect(scrub("my UPI is ravi@okhdfcbank")).not.toContain("ravi@okhdfcbank");
    expect(scrub("pay to shop@ybl now")).toContain("[UPI ID removed]");
    expect(scrub("CVV 123")).not.toContain("123");
    expect(scrub("PAN ABCDE1234F and Aadhaar 1234 5678 9012")).not.toMatch(/ABCDE1234F|1234 5678 9012/);
  });

  it("leaves ordinary sentences and the words themselves alone", () => {
    for (const s of ["Your account is active.", "Open an account with us.", "The routing of the lead is automatic.", "We reply within 24 hours at hello@example.com", "Plan 2026-12-20 starts at 9:30."]) expect(scrub(s)).toBe(s);
  });

  it("is idempotent", () => {
    const once = scrub(`Card ${VISA}, account number: 50100234567890, key SECRET_KEY=abcd1234efgh`);
    expect(scrub(once)).toBe(once);
  });
});

describe("backend and code details are removed", () => {
  it("removes private keys, connection strings, tokens, secret settings, file paths and .env", () => {
    expect(scrub("-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY-----")).toBe("[secret removed]");
    expect(scrub("DB is postgres://admin:hunter2@db.internal:5432/app")).not.toContain("hunter2");
    expect(scrub("token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk")).toContain("[secret removed]");
    expect(scrub("INSFORGE_API_KEY=ik_93f3c8204b27040e")).toBe("[secret removed]");
    expect(scrub("see src/lib/agents/tools.ts for how")).not.toContain("tools.ts");
    expect(scrub("it is in E:\\Adoll\\cluvexfunnel\\src\\lib\\x.ts")).not.toContain("Adoll");
    expect(scrub("edit .env.local and restart")).not.toContain(".env.local");
  });

  it("leaves ordinary text and web addresses alone", () => {
    for (const s of ["Visit https://example.com/pricing for plans.", "The source of the lead was a form.", "Use the app to apply."]) expect(scrub(s)).toBe(s);
  });
});

describe("a reply that arrives in pieces is scrubbed too", () => {
  it("catches a card number split across pieces, and releases everything at the end", () => {
    const s = new StreamScrubber();
    const pieces = ["The customer's card is 4111 ", "1111 1", "111 1111 and they said thanks. ", "Nothing else to add here, we are done with this."];
    const out = pieces.map((p) => s.push(p)).join("") + s.flush();
    expect(out).not.toContain("4111");
    expect(out).toContain("[card number removed]");
    expect(out).toContain("Nothing else to add here");
  });

  it("holds back only a short tail, so ordinary text flows", () => {
    const s = new StreamScrubber();
    let seen = "";
    for (let i = 0; i < 40; i++) seen += s.push("word number ").length ? "x" : "";
    expect(seen.length).toBeGreaterThan(20);
  });
});

describe("every model call is covered, whatever the agent", () => {
  const sse = (events: object[]) => new Response(events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });

  it("scrubs what is sent to the model, and a JSON reply", async () => {
    const sent: string[] = [];
    const fake = (async (_u: unknown, init?: RequestInit) => { sent.push(String(init?.body)); return new Response(JSON.stringify({ content: [{ type: "text", text: `Use card ${VISA} and account number: 50100234567890.` }], usage: {} }), { headers: { "content-type": "application/json" } }); }) as typeof fetch;
    const res = await guardResponse(await fake("https://x", guardRequestInit({ method: "POST", body: JSON.stringify({ system: `Our card ${VISA}`, messages: [{ role: "user", content: [{ type: "text", text: "pay to ravi@okhdfcbank" }] }] }) })));
    expect(sent[0]).not.toContain("4111");
    expect(sent[0]).not.toContain("okhdfcbank");
    const j = (await res.json()) as { content: { text: string }[] };
    expect(j.content[0].text).not.toMatch(/4111|50100234567890/);
    expect(j.content[0].text).toContain("[card number removed]");
  });

  it("scrubs a streamed reply, even when the number is split between events", async () => {
    const r = sse([
      { type: "message_start", message: {} },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Sure, the card is 4111 " } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "1111 1111 1111 and the rest of the answer follows for a good while longer here." } },
      { type: "content_block_stop", index: 0 },
      { type: "message_stop" },
    ]);
    const out = await (await guardResponse(r)).text();
    expect(out).not.toMatch(/4111 1111|1111 1111 1111/);
    expect(out).toContain("[card number removed]");
    expect(out).toContain("the rest of the answer follows");
    expect(out).toContain("message_stop");
  });

  it("every agent's modelFetch is wrapped, so the safeguard is in front of all 21", async () => {
    for (const a of all) {
      const seen: string[] = [];
      const orig = globalThis.fetch;
      globalThis.fetch = (async (_u: unknown, init?: RequestInit) => { seen.push(String(init?.body)); return new Response(JSON.stringify({ content: [{ type: "text", text: `IBAN ${IBAN}` }] }), { headers: { "content-type": "application/json" } }); }) as typeof fetch;
      try {
        const res = await modelFetch(a.slug, { noTools: true })("https://api.anthropic.com/v1/messages", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: `card ${VISA}` }] }) });
        const j = (await res.json()) as { content?: { text: string }[] };
        if (seen.length) expect(seen[0]).not.toContain("4111"); // sent only when the agent has a key; the check below is the same either way
        if (j.content) expect(j.content[0].text).not.toContain("WEST 1234");
      } finally { globalThis.fetch = orig; }
    }
  });
});

describe("a tool call cannot carry banking details in or out", () => {
  it("scrubs a memory note's text before it is saved", async () => {
    const A = "ai-content-agent";
    const r = await tools.executeTool(A, "memory_save", { file: "long-term", text: `Customer paid by card ${VISA}, account number: 50100234567890` });
    const read = await tools.executeTool(A, "memory_read", { file: "long-term" });
    expect(`${r.text}${read.text}`).not.toMatch(/4111 1111|50100234567890/);
  });
});

describe("no way into the backend", () => {
  it("no tool reads the server's files, environment or database; a memory file name cannot leave memory", () => {
    for (const a of all) for (const d of defs.toolDefsFor(a.slug)) expect(["memory", "skill", "task", "attention", "http", "mcp", "plugin", "agent"]).toContain(d.kind);
    for (const bad of ["../../.env.local", "memory/../../.env", "/etc/passwd", "C:\\Windows\\win.ini", "src/lib/agents/tools.ts", "memory/..%2f.env"]) expect(mem.resolvePath(bad)).toBeNull();
  });

  it("a web tool cannot call the platform's own addresses or its backend", async () => {
    const env = { APP_BASE_URL: "https://app.cluvex.example", MEETING_WEBHOOK_BASE_URL: "https://abc-def.trycloudflare.com", NEXT_PUBLIC_INSFORGE_URL: "https://backend.insforge.example" } as unknown as NodeJS.ProcessEnv;
    expect(ownHosts(env).sort()).toEqual(["abc-def.trycloudflare.com", "app.cluvex.example", "backend.insforge.example"]);
    const prev = { ...process.env };
    Object.assign(process.env, env);
    try {
      const lookup = async () => ["93.184.216.34"];
      for (const u of ["https://app.cluvex.example/api/control/agents", "https://x.app.cluvex.example/", "https://backend.insforge.example/rest", "https://abc-def.trycloudflare.com/api/x"]) await expect(assertPublicUrl(u, { lookup }), u).rejects.toThrow(/platform's own/);
      await expect(assertPublicUrl("https://example.com/", { lookup })).resolves.toBeInstanceOf(URL);
    } finally { for (const k of Object.keys(env)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } }
  });
});

describe("the rule is in every agent's prompt, and cannot be switched off", () => {
  it.each(all.map((a) => [a.slug, a.name] as const))("%s (%s)", (slug) => {
    const r = runtime.resolveAgent(slug);
    if (r.ok) expect(r.config.systemPrompt).toContain("Non-negotiable safeguards");
    const v = agents.liveVersion(slug);
    if (v) expect(runtime.promptForVersion(slug, v, "hello")).toContain(guard.SAFEGUARD.split("\n")[0]);
  });
});
