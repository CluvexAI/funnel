// Phase A template: the six checks every agent that reads the Configuration Center must pass. They run with the model call stubbed
// (no network, no credits). Create Ad and Promote are tested end to end through their real functions; the other prompt agents are
// tested through the shared loader call (openAgentCall) they all use.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// The sign-in guard, reduced to what the access check needs: the "who" cookie names the kind of account, none means signed out.
vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  guard: (request: { cookies: { get: (n: string) => { value: string } | undefined } }, kinds: string[]) => {
    const who = request.cookies.get("who")?.value;
    if (!who) return { ok: false, status: 401, error: "Sign in required." };
    if (!kinds.includes(who)) return { ok: false, status: 403, error: "You don't have access to this." };
    return { ok: true, user: { id: "u", email: "u@x.in", kind: who }, session: null, legacyOpen: false };
  },
}));

const dir = mkdtempSync(path.join(os.tmpdir(), "agents-template-"));
const goodConfig = path.join(dir, "config.json");
process.env.AGENT_CONFIG_STORE_PATH = goodConfig;
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json"); // the admin audit log: never the real one

const store = await import("../store");
const runtime = await import("../runtime");
const { openAgentCall, OVERLAY_AGENTS } = await import("../use");
const { CREATE_AD_SYSTEM, PROMOTE_SYSTEM } = await import("@/lib/ai-ads/prompts");
const { createAd } = await import("@/lib/ai-ads/create-ad-server");
const { suggestOffers } = await import("@/lib/ai-ads/promote-server");

const admin = { id: "a1", email: "admin@example.com" };
const PROMPT_AGENTS = ["ai-ads-create-ad", "ai-ads-promote", ...OVERLAY_AGENTS];

/** A stand-in for Anthropic: records the request body and answers with usable JSON for Create Ad and Promote. */
function stub() {
  const bodies: { system: string; model: string; max_tokens: number }[] = [];
  const impl = (async (_url: unknown, init: { body: string }) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    const text = body.system.includes("offer")
      ? JSON.stringify({ suggestions: ["One 🚀", "Two 🎁", "Three ✅", "Four ⭐", "Five 📞"] })
      : JSON.stringify({ adCopies: ["Copy one"], headlines: ["Headline"], descriptions: ["Description"], cta: "Sign up", image: { headline: "H", subline: "S", badge: "B", theme: "bold", icon: "🔥" } });
    return new Response(JSON.stringify({ content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 50 } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { bodies, impl };
}

const adInput = { niche: "Dentist", discount: "", offer: "Free check-up", platforms: { meta: true, google: false }, creativeMode: "ai" as const, business: {} };
const ctx = { niche: "Dentist", discount: "" };
const ownerOf = (slug: string) => store.updateAgentSettings(slug, { owner: "Tanmoy" }, admin);

describe("1. parity: nothing changes until a version is published", () => {
  it.each(PROMPT_AGENTS)("%s runs on its built-in prompt, model and limit", (slug) => {
    const call = openAgentCall(slug, { model: "builtin-model", maxTokens: 123 });
    // The built-in prompt is untouched and comes first; the starting skill and memory follow it.
    expect(call.system("BUILT-IN PROMPT").startsWith("BUILT-IN PROMPT")).toBe(true);
    expect(call.model).toBe("builtin-model");
    expect(call.maxTokens).toBe(123);
  });

  it("Create Ad's assembled prompt equals the original text exactly", () => {
    const r = runtime.resolveAgent("ai-ads-create-ad");
    expect(r.ok && r.config.systemPrompt.startsWith(CREATE_AD_SYSTEM)).toBe(true);
    const p = runtime.resolveAgent("ai-ads-promote");
    expect(p.ok && p.config.systemPrompt.startsWith(PROMOTE_SYSTEM)).toBe(true);
  });

  it("the request Create Ad and Promote send carries the original prompt", async () => {
    const s = stub();
    await createAd(adInput, { apiKey: "k", fetchImpl: s.impl });
    await suggestOffers(ctx, "", 0, { apiKey: "k", fetchImpl: s.impl });
    expect(s.bodies[0].system.startsWith(CREATE_AD_SYSTEM)).toBe(true);
    expect(s.bodies[1].system.startsWith(PROMOTE_SYSTEM)).toBe(true);
  });
});

describe("2. publish: a published change reaches the model; a saved draft does not", () => {
  it("Create Ad", async () => {
    ownerOf("ai-ads-create-ad");
    const live = store.liveVersion("ai-ads-create-ad")!;
    store.saveDraft("ai-ads-create-ad", { instructions: `${live.instructions}\nAlways mention the free parking.` }, admin);
    const s = stub();
    await createAd(adInput, { apiKey: "k", fetchImpl: s.impl });
    expect(s.bodies[0].system).not.toContain("free parking"); // a draft is never used
    expect(store.publishDraft("ai-ads-create-ad", admin, "parking").ok).toBe(true);
    await createAd(adInput, { apiKey: "k", fetchImpl: s.impl });
    expect(s.bodies[1].system).toContain("Always mention the free parking.");
  });

  it("an overlay agent keeps its built-in prompt and gets the admin's text after it", () => {
    const slug = "ai-audit-narrative";
    ownerOf(slug);
    store.saveDraft(slug, { instructions: "Write in a warm tone." }, admin);
    expect(openAgentCall(slug, { model: "m", maxTokens: 1 }).system("BASE")).not.toContain("Write in a warm tone."); // still the draft
    expect(store.publishDraft(slug, admin).ok).toBe(true);
    const out = openAgentCall(slug, { model: "m", maxTokens: 1 }).system("BASE");
    expect(out.startsWith("BASE")).toBe(true);
    expect(out).toContain("Additional instructions from the administrator");
    expect(out).toContain("Write in a warm tone.");
  });

  it("the published model and token limit replace the built-in ones", () => {
    const slug = "business-profile-inference";
    ownerOf(slug);
    store.saveDraft(slug, { instructions: "x", model: "claude-opus-5-5", maxTokens: 321 }, admin);
    store.publishDraft(slug, admin);
    const call = openAgentCall(slug, { model: "builtin", maxTokens: 700 });
    expect(call.model).toBe("claude-opus-5-5");
    expect(call.maxTokens).toBe(321);
  });
});

describe("3. rollback: the original prompt returns", () => {
  it("Create Ad", async () => {
    const s = stub();
    expect(store.rollbackTo("ai-ads-create-ad", 1, admin).ok).toBe(true);
    await createAd(adInput, { apiKey: "k", fetchImpl: s.impl });
    expect(s.bodies[0].system.startsWith(CREATE_AD_SYSTEM)).toBe(true);
    expect(s.bodies[0].system).not.toContain("Always mention the free parking.");
  });
  it("an overlay agent", () => {
    expect(store.rollbackTo("ai-audit-narrative", 1, admin).ok).toBe(true);
    const out = openAgentCall("ai-audit-narrative", { model: "m", maxTokens: 1 }).system("BASE");
    expect(out.startsWith("BASE")).toBe(true);
    expect(out).not.toContain("Write in a warm tone.");
  });
});

describe("4. fallback without a key", () => {
  it("Create Ad and Promote still return a result and never call the model", async () => {
    const s = stub();
    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const ad = await createAd(adInput, { fetchImpl: s.impl });
      const offers = await suggestOffers(ctx, "", 0, { fetchImpl: s.impl });
      expect(ad.engine).toBe("builtin");
      expect(offers.engine).toBe("builtin");
      expect(offers.suggestions).toHaveLength(5);
      expect(s.bodies).toHaveLength(0);
    } finally {
      if (prev !== undefined) process.env.ANTHROPIC_API_KEY = prev;
    }
  });
});

describe("5. fallback when the config store fails", () => {
  it("the agent runs on its built-in prompt instead of erroring", async () => {
    // A path under a regular file cannot be created, so every read-modify-write of the store throws.
    const blocker = path.join(dir, "blocker");
    writeFileSync(blocker, "x");
    process.env.AGENT_CONFIG_STORE_PATH = path.join(blocker, "config.json");
    try {
      const s = stub();
      const ad = await createAd(adInput, { apiKey: "k", fetchImpl: s.impl });
      expect(ad.headlines.length).toBeGreaterThan(0);
      expect(s.bodies[0].system).toBe(CREATE_AD_SYSTEM);
      expect(openAgentCall("ai-audit-agent", { model: "m", maxTokens: 1 }).system("BASE")).toBe("BASE");
      expect(runtime.gateAction("ai-ads-create-ad", "draft_ad").allowed).toBe(true);
    } finally {
      process.env.AGENT_CONFIG_STORE_PATH = goodConfig;
      mkdirSync(dir, { recursive: true });
    }
  });
});

describe("6. access: every config route refuses anyone who is not an admin", () => {
  it("returns 401 signed out and 403 for a reseller, on every route and method", async () => {
    const { NextRequest } = await import("next/server");
    {
      const list = await import("../../../app/api/control/agents/route");
      const one = await import("../../../app/api/control/agents/[slug]/route");
      const ctxArg = { params: Promise.resolve({ slug: "ai-ads-create-ad" }) };
      const make = (method: string, who?: string) => new NextRequest("http://localhost/api/control/agents", { method, headers: who ? { cookie: `who=${who}` } : {}, ...(method === "POST" ? { body: "{}" } : {}) });
      for (const who of [undefined, "reseller", "client"]) {
        const want = who ? 403 : 401;
        expect((await list.GET(make("GET", who))).status).toBe(want);
        expect((await list.POST(make("POST", who))).status).toBe(want);
        expect((await one.GET(make("GET", who), ctxArg)).status).toBe(want);
        expect((await one.POST(make("POST", who), ctxArg)).status).toBe(want);
      }
    }
  });
});
