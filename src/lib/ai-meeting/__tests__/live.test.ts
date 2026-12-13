import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ENV = { RECALL_API_KEY: "test-key", RECALL_REGION: "eu-central-1" };
const HTTPS_ENV = { ...ENV, APP_BASE_URL: "https://app.example.com" };

function fakeFetch(handler: (url: string, init: RequestInit) => unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(handler(url, init)), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const okNet = () => fakeFetch((url, init) => (url.endsWith("/bot/") && init.method === "POST" ? { id: "bot_1" } : url.endsWith("/bot/bot_1/") ? { status_changes: [{ code: "in_call_recording" }] } : {}));
const llm = (text: string | null) => { const calls: unknown[] = []; const call = (async (c: unknown) => { calls.push(c); return text === null ? null : { text, tokensIn: 1, tokensOut: 1, latencyMs: 1 }; }) as unknown as typeof import("@/lib/agents/model").callClaude; return { call, calls }; };

async function load() {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "aimeet-live-"));
  process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
  process.env.AI_MEETING_STORE_PATH_RS_TEST = join(dir, "store-rs-test.json"); // the reseller workspace "rs_test" used below
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  return { store: await import("../store"), brain: await import("../brain"), consent: await import("../consent"), recall: await import("../recall"), billing: await import("../billing"), credits: await import("@/lib/credits/store"), ws: await import("@/lib/workspace-context") };
}

async function liveMeeting(over: { mode?: string; autoReply?: boolean; purpose?: string; mustNotSay?: string; knowledge?: string } = {}) {
  const t = await load();
  const p = t.store.createPersona({ name: "Mira", kind: "fictional", role: "Sales coach", knowledge: over.knowledge ?? "Onboarding takes two sessions." }, "o");
  if (!p.ok) throw new Error("setup");
  const m = t.store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c", title: "Kickoff", mode: over.mode, autoReply: over.autoReply, brief: { purpose: over.purpose, mustNotSay: over.mustNotSay } });
  if (!m.ok) throw new Error("setup");
  const net = okNet();
  const j = await t.store.startMeeting(m.value.id, HTTPS_ENV, net.f);
  if (!j.ok) throw new Error(j.error);
  await t.store.refreshMeeting(m.value.id, HTTPS_ENV, net.f);
  return { ...t, id: m.value.id, persona: p.value, net };
}

describe("brain.decide", () => {
  const base = { state: "live" as const, mode: "attend" as const, autoReply: true, lastReplyAt: undefined as number | undefined, brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" } };
  const persona = { name: "Mira", status: "active" as const };

  it("answers questions and being called by name, nothing else", async () => {
    const { brain } = await load();
    expect(brain.decide(base, persona, { speaker: "Sam", text: "What does onboarding include?" }).speak).toBe(true);
    expect(brain.decide(base, persona, { speaker: "Sam", text: "Mira, tell us about the plan" }).speak).toBe(true);
    expect(brain.decide(base, persona, { speaker: "Sam", text: "Thanks everyone for joining today" })).toMatchObject({ speak: false, reason: "not a question" });
    expect(brain.decide(base, persona, { speaker: "Sam", text: "ok" })).toMatchObject({ speak: false });
  });
  it("never answers itself, while paused or ended, when answers are off, or when the persona is not active", async () => {
    const { brain } = await load();
    const q = { speaker: "Sam", text: "What does onboarding include?" };
    expect(brain.decide(base, persona, { speaker: "Mira (AI)", text: "What does onboarding include?" }).speak).toBe(false);
    expect(brain.decide({ ...base, state: "paused" }, persona, q).speak).toBe(false);
    expect(brain.decide({ ...base, state: "ended" as never }, persona, q).speak).toBe(false);
    expect(brain.decide({ ...base, autoReply: false }, persona, q).speak).toBe(false);
    expect(brain.decide(base, { ...persona, status: "revoked" as never }, q).speak).toBe(false);
  });
  it("keeps a note-taker silent unless called by name, and spaces answers out", async () => {
    const { brain } = await load();
    const q = { speaker: "Sam", text: "What does onboarding include?" };
    expect(brain.decide({ ...base, mode: "notetaker" }, persona, q).speak).toBe(false);
    expect(brain.decide({ ...base, mode: "notetaker" }, persona, { speaker: "Sam", text: "Mira what did we decide?" }).speak).toBe(true);
    expect(brain.decide({ ...base, lastReplyAt: 1_000 }, persona, q, 3_000)).toMatchObject({ speak: false, reason: "too soon" });
    expect(brain.decide({ ...base, lastReplyAt: 1_000 }, persona, q, 20_000).speak).toBe(true);
  });
  it("hands money, date and banned topics to a person", async () => {
    const { brain } = await load();
    const d = brain.decide(base, persona, { speaker: "Sam", text: "Can you give us a discount on the plan?" });
    expect(d).toEqual({ speak: true, handOff: true });
    const banned = brain.decide({ ...base, brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "competitor, layoffs" } }, persona, { speaker: "Sam", text: "Is it true about the layoffs?" });
    expect(banned).toEqual({ speak: true, handOff: true });
  });
});

describe("brain.reply", () => {
  it("uses the persona and brief, treats the meeting as data, and returns the model's words", async () => {
    const { brain, store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional", role: "Sales coach", knowledge: "Onboarding takes two sessions." }, "o");
    if (!p.ok) throw new Error("setup");
    const m = llm("Onboarding takes two sessions.");
    const r = await brain.reply(p.value, { title: "Kickoff", mode: "attend", brief: { purpose: "Welcome", agenda: "", mustSay: "", mustNotSay: "" } }, [{ speaker: "Sam", text: "How long is onboarding?" }], false, m.call);
    expect(r).toEqual({ text: "Onboarding takes two sessions.", deferred: false });
    const sent = m.calls[0] as { system: string; user: string };
    expect(sent.system).toContain("Mira (AI)");
    expect(sent.system).toContain("Onboarding takes two sessions.");
    expect(sent.system).toMatch(/Never state prices/);
    expect(sent.user).toContain("Sam: How long is onboarding?");
  });
  it("does not call the model for a hand-off, and replaces an unsafe draft", async () => {
    const { brain, store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!p.ok) throw new Error("setup");
    const meeting = { title: "x", mode: "attend" as const, brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" } };
    const none = llm("never used");
    expect(await brain.reply(p.value, meeting, [{ speaker: "Sam", text: "price?" }], true, none.call)).toEqual({ text: brain.HAND_OFF, deferred: true });
    expect(none.calls).toHaveLength(0);
    const unsafe = llm("Sure, it costs $499 a month.");
    expect(await brain.reply(p.value, meeting, [{ speaker: "Sam", text: "How is it going?" }], false, unsafe.call)).toEqual({ text: brain.HAND_OFF, deferred: true });
  });
  it("stays silent when no answer could be made", async () => {
    const { brain, store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!p.ok) throw new Error("setup");
    const meeting = { title: "x", mode: "attend" as const, brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" } };
    expect(await brain.reply(p.value, meeting, [{ speaker: "Sam", text: "Hello there everyone?" }], false, llm(null).call)).toBeNull();
  });
});

describe("signed links", () => {
  it("accepts its own consent token, and refuses a changed, expired or foreign one", async () => {
    const { consent } = await load();
    const t = consent.signConsentToken("per_abc", 1_700_000_000_000);
    expect(consent.verifyConsentToken(t, 1_700_000_000_000 + 1000)).toEqual({ ok: true, personaId: "per_abc" });
    expect(consent.verifyConsentToken(t.replace("per_abc", "per_abd"), 1_700_000_000_000)).toEqual({ ok: false, reason: "invalid" });
    expect(consent.verifyConsentToken(t, 1_700_000_000_000 + 15 * 86_400_000)).toEqual({ ok: false, reason: "expired" });
    expect(consent.verifyConsentToken("nonsense", 0)).toEqual({ ok: false, reason: "invalid" });
    expect(consent.verifyConsentToken("a.b.c", 0)).toEqual({ ok: false, reason: "invalid" });
  });
  it("signs the webhook address per meeting", async () => {
    const { consent } = await load();
    const s = consent.hookSignature("mtg_1");
    expect(consent.verifyHookSignature("mtg_1", s)).toBe(true);
    expect(consent.verifyHookSignature("mtg_2", s)).toBe(false);
    expect(consent.verifyHookSignature("mtg_1", "")).toBe(false);
  });
});

describe("meeting-service events and join", () => {
  it("reads a transcript event and ignores other shapes", async () => {
    const { recall } = await load();
    const ev = { event: "transcript.data", data: { data: { words: [{ text: "How" }, { text: "long?" }], participant: { name: "Sam" } }, bot: { id: "bot_1" } } };
    expect(recall.parseTranscriptEvent(ev)).toEqual({ botId: "bot_1", speaker: "Sam", text: "How long?" });
    expect(recall.parseTranscriptEvent({ ...ev, event: "bot.status_change" })).toBeNull();
    expect(recall.parseTranscriptEvent({ event: "transcript.data", data: { data: { words: [] }, bot: { id: "b" } } })).toBeNull();
    expect(recall.parseTranscriptEvent(null)).toBeNull();
  });
  it("asks for live transcript lines only with a public https address", async () => {
    const { store } = await load();
    expect(store.hookUrl("mtg_1", { APP_BASE_URL: "http://localhost:3000" })).toBeUndefined();
    expect(store.hookUrl("mtg_1", {})).toBeUndefined();
    expect(store.hookUrl("mtg_1", { APP_BASE_URL: "https://app.example.com/" })).toMatch(/^https:\/\/app\.example\.com\/api\/webhooks\/recall\/mtg_1\/[A-Za-z0-9_-]{32}$/);
  });
  it("sends the realtime endpoint when joining", async () => {
    const t = await liveMeeting();
    const body = JSON.parse(String(t.net.calls[0].init.body));
    expect(body.recording_config.realtime_endpoints[0].type).toBe("webhook");
    expect(body.recording_config.realtime_endpoints[0].events).toEqual(["transcript.data", "participant_events.join", "participant_events.leave", "participant_events.screenshare_on", "participant_events.screenshare_off"]);
    expect(body.recording_config.realtime_endpoints[0].url).toContain(`/api/webhooks/recall/${t.id}/`);
  });
});

describe("live replies", () => {
  beforeEach(() => { delete process.env.RECALL_API_KEY; });

  it("answers a question in the meeting chat and records both lines", async () => {
    const t = await liveMeeting();
    const m = llm("Onboarding takes two sessions.");
    const r = await t.store.ingestLine(t.id, "Sam", "How long does onboarding take?", HTTPS_ENV, t.net.f, m.call);
    expect(r.ok && r.value.replied).toBe(true);
    const chat = t.net.calls.filter((c) => c.url.endsWith("/send_chat_message/"));
    expect(chat).toHaveLength(1);
    expect(JSON.parse(String(chat[0].init.body)).message).toBe("Onboarding takes two sessions.");
    const lines = t.store.getMeeting(t.id)!.transcript;
    expect(lines.map((l) => l.speaker)).toEqual(["Sam", "Mira (AI)"]);
    expect(lines[1].ai).toBe(true);
  });
  it("answers once, then waits before answering again", async () => {
    const t = await liveMeeting();
    const m = llm("Two sessions.");
    await t.store.ingestLine(t.id, "Sam", "How long does onboarding take?", HTTPS_ENV, t.net.f, m.call);
    const again = await t.store.ingestLine(t.id, "Sam", "And who runs the sessions?", HTTPS_ENV, t.net.f, m.call);
    expect(again.ok && again.value.replied).toBe(false);
    expect(m.calls).toHaveLength(1);
  });
  it("hands a price question to a person without asking the model", async () => {
    const t = await liveMeeting();
    const m = llm("never used");
    const r = await t.store.ingestLine(t.id, "Sam", "Can you give us a discount on the annual plan?", HTTPS_ENV, t.net.f, m.call);
    expect(r.ok && r.value.replied).toBe(true);
    expect(m.calls).toHaveLength(0);
    const meeting = t.store.getMeeting(t.id)!;
    expect(meeting.transcript.at(-1)?.text).toBe(t.brain.HAND_OFF);
    expect(meeting.deferred).toHaveLength(1);
    expect(meeting.deferred[0].text).toContain("discount");
  });
  it("stays quiet when paused, when answers are off, or when the persona is a silent note-taker", async () => {
    const paused = await liveMeeting();
    paused.store.pauseMeeting(paused.id, true);
    const m = llm("x");
    expect((await paused.store.ingestLine(paused.id, "Sam", "How long does onboarding take?", HTTPS_ENV, paused.net.f, m.call)).ok).toBe(true);
    expect(paused.store.getMeeting(paused.id)!.transcript.map((l) => l.speaker)).toEqual(["Sam"]); // still transcribed
    const off = await liveMeeting({ autoReply: false });
    await off.store.ingestLine(off.id, "Sam", "How long does onboarding take?", HTTPS_ENV, off.net.f, m.call);
    const quiet = await liveMeeting({ mode: "notetaker" });
    await quiet.store.ingestLine(quiet.id, "Sam", "How long does onboarding take?", HTTPS_ENV, quiet.net.f, m.call);
    expect(m.calls).toHaveLength(0);
  });
  it("posts nothing when the persona is taken over while the model is thinking", async () => {
    const t = await liveMeeting();
    const slow = (async () => { t.store.pauseMeeting(t.id, true); return { text: "Two sessions.", tokensIn: 1, tokensOut: 1, latencyMs: 1 }; }) as unknown as typeof import("@/lib/agents/model").callClaude;
    const r = await t.store.ingestLine(t.id, "Sam", "How long does onboarding take?", HTTPS_ENV, t.net.f, slow);
    expect(r.ok && r.value.replied).toBe(false);
    expect(t.net.calls.some((c) => c.url.endsWith("/send_chat_message/"))).toBe(false);
  });
  it("lets the owner turn answers off while live", async () => {
    const t = await liveMeeting();
    expect(t.store.setAutoReply(t.id, false).ok).toBe(true);
    const m = llm("x");
    await t.store.ingestLine(t.id, "Sam", "How long does onboarding take?", HTTPS_ENV, t.net.f, m.call);
    expect(m.calls).toHaveLength(0);
  });
  it("previews an answer in the test room without posting anywhere", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional", knowledge: "Two sessions." }, "o");
    if (!p.ok) throw new Error("setup");
    const r = await store.previewReply(p.value.id, "How long is onboarding?", llm("Two sessions.").call);
    expect(r.ok && r.value).toEqual({ text: "Two sessions.", deferred: false });
    const money = await store.previewReply(p.value.id, "What is the price?", llm("x").call);
    expect(money.ok && "deferred" in money.value && money.value.deferred).toBe(true);
    expect((await store.previewReply(p.value.id, "How long?", llm(null).call)).ok).toBe(true);
    expect((await store.previewReply("nope", "hi", llm("x").call)).ok).toBe(false);
  });
});

describe("consent by link", () => {
  it("keeps the persona closed until the person agrees in their own name", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Ravi", kind: "authorized", consent: { subjectName: "Ravi Kumar", subjectEmail: "ravi@example.com", scope: "Voice in sales calls" } }, "o");
    if (!p.ok) throw new Error("setup");
    expect(p.value.status).toBe("pending_consent");
    expect(p.value.consentRequest?.subjectName).toBe("Ravi Kumar");
    expect(store.consentView(p.value.id)).toMatchObject({ subjectName: "Ravi Kumar", scope: "Voice in sales calls", botName: "Ravi (AI)" });
    const link = store.requestConsent(p.value.id);
    expect(link.ok && link.value.token).toContain(p.value.id);
    expect(store.respondConsent(p.value.id, true, "Someone Else").ok).toBe(false);
    expect(store.getPersona(p.value.id)!.status).toBe("pending_consent");
    const yes = store.respondConsent(p.value.id, true, "  ravi   KUMAR ");
    expect(yes.ok && yes.value.agreed).toBe(true);
    const after = store.getPersona(p.value.id)!;
    expect(after.status).toBe("active");
    expect(after.consent).toMatchObject({ method: "link", recordedBy: "Ravi Kumar" });
    expect(after.consentRequest).toBeUndefined();
    expect(store.respondConsent(p.value.id, true, "Ravi Kumar")).toMatchObject({ ok: false, status: 409 }); // answered once
    expect(store.consentView(p.value.id)).toBeNull();
  });
  it("closes the persona when the person declines, and needs details before a link", async () => {
    const { store } = await load();
    const bare = store.createPersona({ name: "Ravi", kind: "authorized" }, "o");
    if (!bare.ok) throw new Error("setup");
    expect(store.requestConsent(bare.value.id).ok).toBe(false);
    const p = store.createPersona({ name: "Asha", kind: "authorized", consent: { subjectName: "Asha Rao", subjectEmail: "asha@example.com" } }, "o");
    if (!p.ok) throw new Error("setup");
    const no = store.respondConsent(p.value.id, false, "");
    expect(no.ok && no.value.agreed).toBe(false);
    expect(store.getPersona(p.value.id)!.status).toBe("revoked");
    expect(store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" }).ok).toBe(false);
    expect(store.requestConsent(store.getPersona(p.value.id)!.id).ok).toBe(false);
  });
  it("does not offer a link for an own or original persona", async () => {
    const { store } = await load();
    const p = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!p.ok) throw new Error("setup");
    expect(store.requestConsent(p.value.id).ok).toBe(false);
  });
});

describe("credits per minute", () => {
  async function paid(balance: number) {
    vi.resetModules();
    vi.doMock("@/lib/credits/meter", () => ({ startingCreditsOf: () => balance }));
    const t = await load();
    vi.doUnmock("@/lib/credits/meter");
    return t;
  }
  const inWs = <T>(t: Awaited<ReturnType<typeof load>>, fn: () => Promise<T> | T) => t.ws.runInWorkspace("rs_test", fn);

  it("charges the first minute at joining, then each new minute, and leaves when credits run out", async () => {
    const t = await paid(5);
    await inWs(t, async () => {
      const p = t.store.createPersona({ name: "Mira", kind: "fictional" }, "o");
      if (!p.ok) throw new Error("setup");
      const m = t.store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" });
      if (!m.ok) throw new Error("setup");
      const net = okNet();
      const started = await t.store.startMeeting(m.value.id, ENV, net.f);
      expect(started.ok && started.value.billedMinutes).toBe(1);
      expect(t.billing.creditStatus()).toEqual({ credits: 3, perMinute: 2 });
      const t0 = t.store.getMeeting(m.value.id)!.startedAt!;
      // Minute 2 starts: charged. Run twice: never charged twice.
      await t.store.tickMeetings(t0 + 61_000, ENV, net.f);
      await t.store.tickMeetings(t0 + 62_000, ENV, net.f);
      expect(t.billing.creditStatus().credits).toBe(1);
      expect(t.store.getMeeting(m.value.id)!.billedMinutes).toBe(2);
      // Minute 3 cannot be paid: the AI leaves and says why.
      const r = await t.store.tickMeetings(t0 + 125_000, ENV, net.f);
      expect(r.stopped).toBe(1);
      const ended = t.store.getMeeting(m.value.id)!;
      expect(ended.state).toBe("ended");
      expect(ended.error).toMatch(/credits ran out/i);
      expect(net.calls.some((c) => c.url.endsWith("/leave_call/"))).toBe(true);
    });
  });
  it("refuses to join without credits, and gives the first minute back when joining fails", async () => {
    const poor = await paid(1);
    await inWs(poor, async () => {
      const p = poor.store.createPersona({ name: "Mira", kind: "fictional" }, "o");
      if (!p.ok) throw new Error("setup");
      const m = poor.store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" });
      if (!m.ok) throw new Error("setup");
      const r = await poor.store.startMeeting(m.value.id, ENV, okNet().f);
      expect(r).toMatchObject({ ok: false, status: 402 });
      expect(poor.billing.creditStatus().credits).toBe(1);
    });
    const t = await paid(5);
    await inWs(t, async () => {
      const p = t.store.createPersona({ name: "Mira", kind: "fictional" }, "o");
      if (!p.ok) throw new Error("setup");
      const m = t.store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c" });
      if (!m.ok) throw new Error("setup");
      const bad = await t.store.startMeeting(m.value.id, ENV, fakeFetch(() => ({ detail: "no" }), 500).f);
      expect(bad.ok).toBe(false);
      expect(t.billing.creditStatus().credits).toBe(5);
      // A second try is charged again (a new run), not free.
      await new Promise((r) => setTimeout(r, 3));
      const ok = await t.store.startMeeting(m.value.id, ENV, okNet().f);
      expect(ok.ok).toBe(true);
      expect(t.billing.creditStatus().credits).toBe(3);
    });
  });
  it("does not charge the agency workspace", async () => {
    const t = await load();
    expect(t.billing.creditStatus()).toEqual({ credits: null, perMinute: 2 });
    expect(t.billing.canAffordStart()).toBe(true);
  });
});

describe("scheduled joining", () => {
  it("joins a meeting when its time comes, only if it was set to, and not long after", async () => {
    const t = await load();
    const p = t.store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!p.ok) throw new Error("setup");
    const now = Date.now();
    const mk = (over: { scheduledFor: number; autoJoin: boolean }) => { const m = t.store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c", ...over }); if (!m.ok) throw new Error("setup"); return m.value.id; };
    const due = mk({ scheduledFor: now + 30_000, autoJoin: true });
    const later = mk({ scheduledFor: now + 20 * 60_000, autoJoin: true });
    const manual = mk({ scheduledFor: now, autoJoin: false });
    const stale = mk({ scheduledFor: now - 2 * 3600_000, autoJoin: true });
    const net = okNet();
    const r = await t.store.tickMeetings(now, ENV, net.f);
    expect(r.joined).toBe(1);
    expect(t.store.getMeeting(due)!.state).toBe("joining");
    for (const id of [later, manual, stale]) expect(t.store.getMeeting(id)!.state).toBe("scheduled");
    expect((await t.store.tickMeetings(now, ENV, net.f)).joined).toBe(0); // idempotent
  });
});

describe("needsHuman", () => {
  it("catches prices in any currency, discounts, terms and dates", async () => {
    const { types } = { types: await import("../types") };
    for (const t of ["It costs $499 a month", "That is ₹4,999 per year", "Only €20 extra", "We can do 15% off", "Can you send a quote?", "I'll sign the contract", "Let's meet on March 3", "We start 3rd of April", "I'll send it by Friday", "What is the refund policy?", "The fee is small", "about 500 dollars"]) expect(types.needsHuman(t), t).toBe(true);
  });
  it("lets ordinary talk through", async () => {
    const { types } = { types: await import("../types") };
    for (const t of ["Onboarding takes two sessions", "Let's start with the agenda", "Happy to walk you through the design", "I'll share the notes", "How are you today?", "We have 3 people on the call"]) expect(types.needsHuman(t), t).toBe(false);
  });
});
