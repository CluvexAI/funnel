import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ENV = { RECALL_API_KEY: "test-key", RECALL_REGION: "eu-central-1" };

function fakeFetch(handler: (url: string, init: RequestInit) => unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const body = handler(url, init);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

async function load() {
  vi.resetModules();
  process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "aimeet-")), "store.json");
  return { store: await import("../store"), types: await import("../types"), recall: await import("../recall") };
}

describe("AI Meeting helpers", () => {
  it("always names the bot as an AI and introduces itself", async () => {
    const { types } = await load();
    expect(types.botName({ name: "Mira" })).toBe("Mira (AI)");
    expect(types.botName({ name: "Mira (AI)" })).toBe("Mira (AI)");
    expect(types.introLine({ name: "Mira", role: "sales coach" }, true)).toMatch(/AI assistant.*recorded/);
  });
  it("accepts only https links on known meeting sites", async () => {
    const { types } = await load();
    expect(types.validMeetingUrl("https://meet.google.com/abc-defg-hij")).toBe(true);
    expect(types.validMeetingUrl("https://us02web.zoom.us/j/123")).toBe(true);
    expect(types.validMeetingUrl("http://meet.google.com/abc")).toBe(false);
    expect(types.validMeetingUrl("https://evil.example.com/meet.google.com")).toBe(false);
    expect(types.validMeetingUrl("not a url")).toBe(false);
  });
  it("flags price, discount and contract lines for a person", async () => {
    const { types } = await load();
    expect(types.needsHuman("We can give a 20% off discount")).toBe(true);
    expect(types.needsHuman("Let's start with the onboarding timeline")).toBe(false);
  });
});

describe("AI Meeting personas", () => {
  beforeEach(() => { delete process.env.RECALL_API_KEY; });

  it("activates an original character and refuses public figures", async () => {
    const { store } = await load();
    const ok = store.createPersona({ name: "Mira", kind: "fictional", role: "Sales coach" }, "o");
    expect(ok.ok && ok.value.status).toBe("active");
    const bad = store.createPersona({ name: "Elon Musk", kind: "fictional" }, "o");
    expect(bad.ok).toBe(false);
    expect(store.createPersona({ name: "", kind: "fictional" }, "o").ok).toBe(false);
    expect(store.createPersona({ name: "X", kind: "robot" }, "o").ok).toBe(false);
  });

  it("holds another person's persona until consent is recorded, and revoking stops it", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Ravi", kind: "authorized" }, "o");
    expect(p.ok && p.value.status).toBe("pending_consent");
    if (!p.ok) return;
    expect(store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" }).ok).toBe(false);
    expect(store.updatePersona(p.value.id, { consent: { subjectName: "Ravi", subjectEmail: "nope", confirmed: true } }, "o").ok).toBe(false);
    const g = store.updatePersona(p.value.id, { consent: { subjectName: "Ravi", subjectEmail: "ravi@example.com", confirmed: true } }, "o");
    expect(g.ok && g.value.status).toBe("active");
    const r = await store.revokePersona(p.value.id, {}, fakeFetch(() => ({})).f);
    expect(r.ok && r.value.status).toBe("revoked");
    expect(store.updatePersona(p.value.id, { role: "x" }, "o").ok).toBe(false);
  });
});

describe("AI Meeting meetings", () => {
  it("refuses a bad link and an inactive persona", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!p.ok) throw new Error("setup");
    expect(store.createMeeting({ personaId: p.value.id, url: "https://example.com/x" }).ok).toBe(false);
    expect(store.createMeeting({ personaId: "nope", url: "https://meet.google.com/a-b-c" }).ok).toBe(false);
  });

  it("will not join without the meeting-service key", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!p.ok) throw new Error("setup");
    const m = store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" });
    if (!m.ok) throw new Error("setup");
    const r = await store.startMeeting(m.value.id, {}, fakeFetch(() => ({})).f);
    expect(r.ok).toBe(false);
  });

  it("joins as a labelled AI, defers money lines, and builds the summary at the end", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional", role: "Sales coach" }, "o");
    if (!p.ok) throw new Error("setup");
    const m = store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c", title: "Kickoff" });
    if (!m.ok) throw new Error("setup");
    const id = m.value.id;

    const net = fakeFetch((url, init) => {
      if (url.endsWith("/bot/") && init.method === "POST") return { id: "bot_1" };
      if (url.endsWith("/bot/bot_1/")) return { status_changes: [{ code: "in_call_recording" }] };
      if (url.endsWith("/send_chat_message/")) return {};
      return {};
    });
    const joined = await store.startMeeting(id, ENV, net.f);
    expect(joined.ok && joined.value.state).toBe("joining");
    const body = JSON.parse(String(net.calls[0].init.body));
    expect(body.bot_name).toBe("Mira (AI)");
    expect(body.chat.on_bot_join.message).toMatch(/AI assistant/);
    expect(net.calls[0].url).toContain("eu-central-1.recall.ai");
    expect((net.calls[0].init.headers as Record<string, string>).Authorization).toBe("Token test-key");

    expect((await store.startMeeting(id, ENV, net.f)).ok).toBe(false); // already in

    await store.refreshMeeting(id, ENV, net.f);
    expect(store.getMeeting(id)?.state).toBe("live");

    const ok = await store.sayInMeeting(id, "Welcome everyone", ENV, net.f);
    expect(ok.ok && ok.value.transcript.at(-1)?.ai).toBe(true);
    const sent = net.calls.length;
    const money = await store.sayInMeeting(id, "I can offer a 20% off discount", ENV, net.f);
    expect(money.ok && money.value.deferred).toHaveLength(1);
    expect(net.calls.length).toBe(sent); // nothing was posted to the meeting

    expect(store.pauseMeeting(id, true).ok).toBe(true);
    expect((await store.sayInMeeting(id, "hello", ENV, net.f)).ok).toBe(false); // muted

    const end = fakeFetch((url) => {
      if (url.endsWith("/leave_call/")) return {};
      return {};
    });
    const stopped = await store.stopMeeting(id, ENV, end.f);
    expect(stopped.ok && stopped.value.state).toBe("ended");
    expect(stopped.ok && stopped.value.minutes).toBeGreaterThanOrEqual(1);
  });

  it("reports a join failure without leaking the key", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!p.ok) throw new Error("setup");
    const m = store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" });
    if (!m.ok) throw new Error("setup");
    const net = fakeFetch(() => ({ detail: "bad" }), 401);
    const r = await store.startMeeting(m.value.id, ENV, net.f);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("test-key");
    expect(store.getMeeting(m.value.id)?.state).toBe("failed");
  });

  it("summarizes a transcript honestly", async () => {
    const { store } = await load();
    expect(store.summarize([])).toEqual({ summary: "", actions: [] });
    const s = store.summarize([{ speaker: "Sam", text: "Let us start." }, { speaker: "Mira (AI)", text: "I'll send the notes by Friday." }]);
    expect(s.summary).toContain("2 speakers");
    expect(s.actions).toHaveLength(1);
  });

  it("maps meeting-service statuses", async () => {
    const { recall } = await load();
    expect(recall.mapStatus("in_call_recording")).toBe("live");
    expect(recall.mapStatus("call_ended")).toBe("ended");
    expect(recall.mapStatus("fatal")).toBe("failed");
    expect(recall.mapStatus("joining_call")).toBe("joining");
    expect(recall.recallBase({ RECALL_REGION: "evil.com/x" })).toBe("https://us-east-1.recall.ai/api/v1");
  });
});

describe("AI Meeting languages", () => {
  it("offers Hindi and the regional languages, and introduces itself in them", async () => {
    const { types } = await load();
    for (const k of ["Hindi", "Bengali", "Marathi", "Gujarati", "Tamil", "Telugu", "Kannada", "Malayalam", "Punjabi", "Odia", "Urdu"]) expect(types.LANGUAGES.some((l) => l.key === k), k).toBe(true);
    const hi = types.introLine({ name: "Mira", role: "", language: "Hindi" }, true);
    expect(hi).toContain("नमस्ते");
    expect(hi).toContain("Mira (AI)");
    expect(hi).not.toMatch(/AI assistant/); // one introduction, in the persona's language only: no second copy in English
    expect(hi.split("\n")).toHaveLength(1);
    expect(types.introLine({ name: "Mira", role: "", language: "Tamil" }, false)).toContain("வணக்கம்");
    expect(types.languageKey("klingon")).toBe("English");
  });
  it("introduces itself in every regional language we offer, with no English", async () => {
    const { types } = await load();
    for (const k of types.LANGUAGES.map((l) => l.key).filter((k) => k !== "English" && k !== "Hinglish" && /^[A-Z]/.test(k) && ["Hindi", "Bengali", "Marathi", "Gujarati", "Tamil", "Telugu", "Kannada", "Malayalam", "Punjabi", "Odia", "Urdu"].includes(k))) {
      const line = types.introLine({ name: "Mira", role: "", language: k }, true);
      expect(line, k).not.toMatch(/\bassistant\b|being recorded|Ask me anything/i);
      expect(line.split("\n"), k).toHaveLength(1);
    }
    expect(types.introLine({ name: "Mira", role: "", language: "Odia" }, false)).toContain("ନମସ୍କାର");
    expect(types.introLine({ name: "Mira", role: "", language: "Urdu" }, false)).toContain("السلام علیکم");
  });
  it("stores only a known language", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional", language: "marathi" }, "o");
    expect(p.ok && p.value.language).toBe("Marathi");
    const q = store.createPersona({ name: "Ravi", kind: "fictional", language: "nonsense" }, "o");
    expect(q.ok && q.value.language).toBe("English");
  });
});

describe("AI Meeting persona setup (wizard fields)", () => {
  it("keeps a saved draft out of meetings until it is saved for real", async () => {
    const { store } = await load();
    const d = store.createPersona({ name: "Mira", kind: "fictional", draft: true }, "o");
    expect(d.ok && d.value.status).toBe("draft");
    if (!d.ok) return;
    expect(store.createMeeting({ personaId: d.value.id, url: "https://meet.google.com/a-b-c" }).ok).toBe(false);
    const live = store.updatePersona(d.value.id, { draft: false }, "o");
    expect(live.ok && live.value.status).toBe("active");
  });
  it("cleans tone, topics, default mode and the never-commit list", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional", defaultMode: "presenter", topics: "  onboarding  ", neverCommit: ["Pricing", "pricing ", "", "Legal advice"], tone: { formality: 150, pace: -5, humour: "x" } }, "o");
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.value.defaultMode).toBe("presenter");
    expect(p.value.topics).toBe("onboarding");
    expect(p.value.neverCommit).toEqual(["Pricing", "pricing", "Legal advice"]);
    expect(p.value.tone).toEqual({ formality: 100, pace: 0, humour: 20 });
    expect(store.createPersona({ name: "X", kind: "fictional", defaultMode: "bogus" }, "o").ok && true).toBe(true);
  });
  it("hands a never-commit subject to a person", async () => {
    vi.resetModules();
    const brain = await import("../brain");
    const persona = { name: "Mira", status: "active" as const, neverCommit: ["Pricing", "Legal advice"] };
    expect(brain.neverCommitHit(persona, "What are your pricing tiers?")).toBe(true);
    expect(brain.neverCommitHit(persona, "Do I need legal advice for this?")).toBe(true);
    expect(brain.neverCommitHit(persona, "Walk me through onboarding")).toBe(false);
    expect(brain.neverCommitHit({}, "pricing")).toBe(false);
  });
});

describe("AI Meeting region discovery", () => {
  it("finds the region the key belongs to, once, and remembers it", async () => {
    const { recall } = await load();
    const urls: string[] = [];
    const f = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({}), { status: url.includes("ap-northeast-1") ? 200 : 401 });
    }) as unknown as typeof fetch;
    const env = { RECALL_API_KEY: "k1", RECALL_REGION: "us-east-1" };
    expect((await recall.checkRecall(env, f)).ok).toBe(true);
    expect(urls[0]).toContain("us-east-1");
    expect(urls.at(-1)).toContain("ap-northeast-1");
    urls.length = 0;
    expect((await recall.checkRecall(env, f)).ok).toBe(true);
    expect(urls).toHaveLength(1); // straight to the remembered region
    expect(recall.recallBase(env)).toContain("ap-northeast-1");
  });
  it("still says the key is rejected when no region accepts it", async () => {
    const { recall } = await load();
    const f = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    const r = await recall.checkRecall({ RECALL_API_KEY: "bad" }, f);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/rejected the key/);
  });
});

describe("Meeting BaaS provider", () => {
  const ENV_BAAS = { MEETING_BAAS_API_KEY: "baas-key" };
  const net = (handler: (url: string, init: RequestInit) => { status?: number; body: unknown }) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const r = handler(url, init);
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
    }) as unknown as typeof fetch;
    return { f, calls };
  };

  it("is chosen when its key is set, and sends a labelled bot with the introduction", async () => {
    const bot = await import("../meeting-bot");
    expect(bot.providerOf(ENV_BAAS)).toBe("meetingbaas");
    expect(bot.providerOf({ RECALL_API_KEY: "r" })).toBe("recall");
    const n = net(() => ({ body: { success: true, data: { bot_id: "b-1" } } }));
    const id = await bot.joinMeeting({ url: "https://meet.google.com/a-b-c", name: "Mira (AI)", intro: "Hello, I'm Mira (AI)" }, ENV_BAAS, n.f);
    expect(id).toBe("b-1");
    expect(n.calls[0].url).toBe("https://api.meetingbaas.com/v2/bots");
    expect((n.calls[0].init.headers as Record<string, string>)["x-meeting-baas-api-key"]).toBe("baas-key");
    const body = JSON.parse(String(n.calls[0].init.body));
    expect(body.bot_name).toBe("Mira (AI)");
    expect(body.entry_message).toMatch(/Mira \(AI\)/);
    expect(body.transcription_enabled).toBe(true);
  });

  it("maps status codes, leaves, chats and says when the key is rejected", async () => {
    const baas = await import("../meetingbaas");
    expect(baas.mapBaasStatus("in_call_recording")).toBe("live");
    expect(baas.mapBaasStatus("completed")).toBe("ended");
    expect(baas.mapBaasStatus("bot_rejected")).toBe("failed");
    expect(baas.mapBaasStatus("in_waiting_room")).toBe("joining");
    const n = net((url) => (url.endsWith("/status") ? { body: { success: true, data: { bot_id: "b", status: "in_call_recording" } } } : { body: { success: true, data: {} } }));
    expect((await baas.botStatus("b", ENV_BAAS, n.f)).state).toBe("live");
    await baas.postChat("b", "hello", ENV_BAAS, n.f);
    await baas.leaveMeeting("b", ENV_BAAS, n.f);
    expect(n.calls.map((c) => c.url.replace("https://api.meetingbaas.com/v2", ""))).toEqual(["/bots/b/status", "/bots/b/send-chat-message", "/bots/b/leave"]);
    const bad = net(() => ({ status: 401, body: {} }));
    const r = await baas.checkBaas(ENV_BAAS, bad.f);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/rejected the key/);
    expect(JSON.stringify(r)).not.toContain("baas-key");
  });

  it("reads the finished transcript from the file the bot points to, without sending the key there", async () => {
    const baas = await import("../meetingbaas");
    expect(baas.parseTranscript([{ speaker: "Sam", words: [{ text: "Let" }, { text: "us" }, { text: "start" }] }, { speaker_name: "Mira (AI)", text: "Happy to." }, { text: "" }]))
      .toEqual([{ speaker: "Sam", text: "Let us start" }, { speaker: "Mira (AI)", text: "Happy to." }]);
    expect(baas.parseTranscript({ utterances: [{ speaker: "A", text: "Hi" }] })).toEqual([{ speaker: "A", text: "Hi" }]);
    expect(baas.parseTranscript("nope")).toEqual([]);
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(url.includes("/v2/") ? { success: true, data: { transcription: "https://8.8.8.8/t.json" } } : [{ speaker: "Sam", text: "Hello team" }]), { status: 200 });
    }) as unknown as typeof fetch;
    const lines = await baas.fetchTranscript("b", ENV_BAAS, f);
    expect(lines).toEqual([{ speaker: "Sam", text: "Hello team" }]);
    expect(JSON.stringify(calls[1].init.headers ?? {})).not.toContain("baas-key");
    // a link to a private address is never fetched
    const f2 = (async (url: string) => new Response(JSON.stringify(url.includes("/v2/") ? { data: { transcription: "https://127.0.0.1/t.json" } } : []), { status: 200 })) as unknown as typeof fetch;
    expect(await baas.fetchTranscript("b", ENV_BAAS, f2)).toEqual([]);
  });
});

describe("AI Meeting consent validity", () => {
  it("gives a consent an expiry, and a lapsed one keeps the persona out of meetings until renewed", async () => {
    const { store, types } = await load();
    const p = store.createPersona({ name: "Ravi", kind: "authorized", consentMonths: 3, consent: { subjectName: "Ravi", subjectEmail: "ravi@example.com", confirmed: true } }, "o");
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const months = Math.round(((p.value.consent?.expiresAt ?? 0) - Date.now()) / (30 * 86_400_000));
    expect(months).toBe(3);
    expect(p.value.consentMonths).toBe(3);
    expect(store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" }).ok).toBe(true);
    // wrong values fall back to 12 months
    expect(Math.round((types.consentExpiry(5, 0)) / (30 * 86_400_000))).toBe(12);

    // time passes: the consent lapses
    const lapsed = { ...p.value, consent: { ...p.value.consent!, expiresAt: Date.now() - 1000 } };
    expect(types.consentLapsed(lapsed)).toBe(true);
    expect(types.consentLapsed(p.value)).toBe(false);
    expect(types.consentLapsed({ kind: "fictional", consent: undefined })).toBe(false);
  });

  it("asks the person again when the owner renews an expired consent", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Ravi", kind: "authorized", consent: { subjectName: "Ravi", subjectEmail: "ravi@example.com", confirmed: true } }, "o");
    if (!p.ok) throw new Error("setup");
    // age the stored consent past its expiry by rewriting the store file through a fresh load
    const fs = await import("node:fs");
    const file = process.env.AI_MEETING_STORE_PATH as string;
    const db = JSON.parse(fs.readFileSync(file, "utf8"));
    const doc = db.doc ?? db;
    (doc.personas ?? db.personas)[0].consent.expiresAt = Date.now() - 1000;
    fs.writeFileSync(file, JSON.stringify(db));
    vi.resetModules();
    const again = await import("../store");
    const m = again.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" });
    expect(m.ok).toBe(false);
    expect(!m.ok && m.error).toMatch(/expired/);
    const renewed = again.updatePersona(p.value.id, { consent: { subjectName: "Ravi", subjectEmail: "ravi@example.com", confirmed: false } }, "o");
    expect(renewed.ok && renewed.value.status).toBe("pending_consent");
    expect(again.requestConsent(p.value.id).ok).toBe(true);
  });
});

describe("provider choice and live answers", () => {
  const both = { RECALL_API_KEY: "r", MEETING_BAAS_API_KEY: "b" };
  it("keeps Meeting BaaS when there is no public https address", async () => {
    const bot = await import("../meeting-bot");
    expect(bot.providerOf({ ...both, APP_BASE_URL: "http://localhost:3000" })).toBe("meetingbaas");
    const s = bot.liveReplyStatus({ ...both, APP_BASE_URL: "http://localhost:3000" });
    expect(s.on).toBe(false);
    expect(s.reason).toMatch(/MEETING_BOT_PROVIDER=recall/);
  });
  it("uses Recall with both keys on a public https address, and answers live", async () => {
    const bot = await import("../meeting-bot");
    const env = { ...both, APP_BASE_URL: "https://app.example.com" };
    expect(bot.providerOf(env)).toBe("recall");
    expect(bot.liveReplyStatus(env)).toEqual({ on: true, reason: "" });
  });
  it("lets MEETING_BOT_PROVIDER force one, but never one without a key", async () => {
    const bot = await import("../meeting-bot");
    expect(bot.providerOf({ ...both, MEETING_BOT_PROVIDER: "recall" })).toBe("recall");
    expect(bot.providerOf({ MEETING_BAAS_API_KEY: "b", MEETING_BOT_PROVIDER: "recall" })).toBe("meetingbaas");
  });
  it("explains a Recall setup without a public address", async () => {
    const bot = await import("../meeting-bot");
    const s = bot.liveReplyStatus({ RECALL_API_KEY: "r", APP_BASE_URL: "http://localhost:3000" });
    expect(s.on).toBe(false);
    expect(s.reason).toMatch(/public https/);
  });
});
