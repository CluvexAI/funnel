import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ENV = {} as Record<string, string | undefined>; // no Recall key, no public address: our own room needs neither
const model = (text: string) => (async () => ({ text, tokensIn: 1, tokensOut: 1, latencyMs: 1 })) as never;
const noNet = () => { const calls: string[] = []; return { calls, f: (async (url: string) => { calls.push(String(url)); return new Response("{}"); }) as unknown as typeof fetch }; };

beforeEach(() => { delete (globalThis as { __cluvexRooms?: unknown }).__cluvexRooms; });

describe("room: people, signals and events", () => {
  it("lets people in only while the room is open, and tells the others", async () => {
    vi.resetModules();
    const room = await import("../room");
    expect(room.join("m1", "Sam")).toMatchObject({ ok: false });
    room.openRoom("m1", "Mira (AI)");
    const a = room.join("m1", "Sam");
    const b = room.join("m1", "Priya");
    if (!a.ok || !b.ok) throw new Error("join");
    expect(b.peers.map((p) => p.name)).toEqual(["Sam"]);
    const seen = await room.poll("m1", a.peer, a.seq, 0);
    expect(seen.events.filter((e) => e.kind === "join").map((e) => (e as { name: string }).name)).toEqual(["Priya"]);
    expect(seen.peers.map((p) => p.name).sort()).toEqual(["Priya", "Sam"]);
  });
  it("passes call-setup messages only to the person they are for, and refuses oversized or unknown ones", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI");
    const a = room.join("m1", "A"), b = room.join("m1", "B"), c = room.join("m1", "C");
    if (!a.ok || !b.ok || !c.ok) throw new Error("join");
    expect(room.signal("m1", a.peer, b.peer, { description: { type: "offer", sdp: "x" } })).toBe(true);
    expect(room.signal("m1", a.peer, a.peer, {})).toBe(false);
    expect(room.signal("m1", a.peer, "nobody", {})).toBe(false);
    expect(room.signal("m1", "nobody", b.peer, {})).toBe(false);
    expect(room.signal("m1", a.peer, b.peer, { sdp: "x".repeat(70_000) })).toBe(false);
    expect((await room.poll("m1", b.peer, 99, 0)).signals).toHaveLength(1);
    expect((await room.poll("m1", c.peer, 99, 0)).signals).toHaveLength(0);
    expect((await room.poll("m1", b.peer, 99, 0)).signals).toHaveLength(0); // taken once
  });
  it("shows a screen share, a leave and chat to everyone, and ends the share when its owner leaves", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI");
    const a = room.join("m1", "Sam"), b = room.join("m1", "Priya");
    if (!a.ok || !b.ok) throw new Error("join");
    room.share("m1", a.peer, true, "stream-1");
    room.chat("m1", b.peer, "  hello   there ");
    let r = await room.poll("m1", b.peer, 0, 0);
    expect(r.peers.find((p) => p.id === a.peer)?.sharing).toBe("stream-1");
    expect(r.events.find((e) => e.kind === "chat")).toMatchObject({ from: "Priya", text: "hello there" });
    expect(room.leave("m1", a.peer)).toBe("Sam");
    r = await room.poll("m1", b.peer, r.seq, 0);
    expect(r.events.map((e) => e.kind)).toEqual(["share", "leave"]);
    expect(r.events[0]).toMatchObject({ on: false });
  });
  it("does not let a guest pose as the AI, cleans names, and caps the room", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI");
    const g = room.join("m1", "  Mira (AI) <b>  ");
    expect(g.ok && g.name).toBe("Mira b");
    for (let i = 0; i < room.MAX_PEERS - 1; i++) expect(room.join("m1", `P${i}`).ok).toBe(true);
    expect(room.join("m1", "Late")).toMatchObject({ ok: false });
  });
  it("sends people home who stopped polling", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI", 1000);
    const a = room.join("m1", "Sam", 1000), b = room.join("m1", "Priya", 1000);
    if (!a.ok || !b.ok) throw new Error("join");
    expect(room.peerCount("m1", 1000 + 60_000)).toBe(0);
    expect(room.emptyFor("m1", 1000 + 120_000)).toBeGreaterThan(50_000);
  });
  it("keeps the AI's voice clips, shows the text either way, and ends cleanly", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI");
    const a = room.join("m1", "Sam");
    if (!a.ok) throw new Error("join");
    room.aiSay("m1", "Hello there", { bytes: Buffer.from("mp3"), mime: "audio/mpeg" });
    room.aiSay("m1", "No voice for this one");
    room.aiChat("m1", "In the chat");
    const r = await room.poll("m1", a.peer, a.seq, 0);
    const says = r.events.filter((e) => e.kind === "ai-say") as { text: string; clip?: string }[];
    expect(says.map((s) => s.text)).toEqual(["Hello there", "No voice for this one"]);
    expect(says[0].clip && room.getClip("m1", says[0].clip)?.bytes.toString()).toBe("mp3");
    expect(says[1].clip).toBeUndefined();
    room.close("m1");
    const end = await room.poll("m1", a.peer, r.seq, 0);
    expect(end.ended).toBe(true);
    expect(end.events.at(-1)?.kind).toBe("ended");
    expect(room.join("m1", "Late")).toMatchObject({ ok: false });
  });
  it("answers a waiting browser the moment something happens", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI");
    const a = room.join("m1", "Sam");
    if (!a.ok) throw new Error("join");
    const waiting = room.poll("m1", a.peer, a.seq, 5000);
    setTimeout(() => room.aiChat("m1", "ping"), 20);
    const t0 = Date.now();
    const r = await waiting;
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.events[0]).toMatchObject({ kind: "chat", text: "ping" });
  });
});

describe("room invite links", () => {
  it("is signed for one meeting and lapses", async () => {
    vi.resetModules();
    const { signRoomToken, verifyRoomToken } = await import("../consent");
    const T0 = 1_800_000_000_000; // a real-sized timestamp (13 digits)
    const t = signRoomToken("m1", T0);
    expect(verifyRoomToken("m1", t, T0 + 1_000_000)).toBe(true);
    expect(verifyRoomToken("m2", t, T0 + 1_000_000)).toBe(false);
    expect(verifyRoomToken("m1", t, T0 + 13 * 3_600_000)).toBe(false);
    expect(verifyRoomToken("m1", `${t}.x`, T0 + 1_000_000)).toBe(false);
    expect(verifyRoomToken("m1", "nonsense", T0 + 1_000_000)).toBe(false);
  });
});

async function setup(withDeck = false) {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "aimeet-room-"));
  process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  const store = await import("../store");
  const room = await import("../room");
  const p = store.createPersona({ name: "Mira", kind: "fictional", role: "Presenter", knowledge: "We review every week." }, "o");
  if (!p.ok) throw new Error("persona");
  let deckId = "";
  if (withDeck) { const d = store.saveDeck({ title: "Demo", slides: [{ title: "Intro", bullets: ["Hello"], notes: "Hi all." }, { title: "Next", notes: "Second." }] }); if (!d.ok) throw new Error(d.error); deckId = d.value.id; }
  const m = store.createMeeting({ personaId: p.value.id, inHouse: true, mode: "presenter", ...(deckId ? { deckId, shareApproved: true } : {}) });
  if (!m.ok) throw new Error(m.error);
  const net = noNet();
  return { store, room, id: m.value.id, net };
}

describe("a meeting in a Cluvex room", () => {
  it("needs no link, no meeting service and no public address", async () => {
    const { store, id, net } = await setup();
    const m = store.getMeeting(id)!;
    expect(m).toMatchObject({ platform: "cluvex", url: "cluvex:room" });
    const j = await store.startMeeting(id, ENV, net.f);
    expect(j.ok).toBe(true);
    expect(store.getMeeting(id)).toMatchObject({ state: "live", botId: `room_${id}` });
    expect(net.calls).toEqual([]); // nothing was called outside
  });
  it("still refuses an empty link when it is not a room", async () => {
    vi.resetModules();
    const store = await import("../store");
    const p = store.createPersona({ name: "Mira", kind: "fictional", role: "x", knowledge: "x" }, "o");
    if (!p.ok) throw new Error("persona");
    const m = store.createMeeting({ personaId: p.value.id, url: "" });
    expect(m.ok).toBe(false);
  });
  it("greets the first person who arrives, not an empty room", async () => {
    const { store, room, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    await store.tickMeetings(Date.now(), ENV, net.f);
    expect(store.getMeeting(id)!.openedAt).toBeUndefined();
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    store.roomPeer(id, "join", "Sam", ENV, net.f);
    await new Promise((r) => setTimeout(r, 50));
    const r = await room.poll(id, j.peer, 0, 0);
    expect(r.events.find((e) => e.kind === "ai-say")).toMatchObject({ text: expect.stringContaining("Mira") });
    expect(store.getMeeting(id)!.openedAt).toBeTruthy();
    expect(store.getMeeting(id)!.attendance?.map((a) => a.name)).toContain("Sam");
  });
  it("answers what a person says, in the chat and aloud, and records the lines", async () => {
    const { store, room, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    const r = await store.ingestLine(id, "Sam", "How often do you review the work?", ENV, net.f, model("Every week, with a named owner."));
    expect(r).toMatchObject({ ok: true, value: { replied: true } });
    await new Promise((x) => setTimeout(x, 30));
    const ev = (await room.poll(id, j.peer, 0, 0)).events;
    expect(ev.find((e) => e.kind === "chat")).toMatchObject({ from: "Mira (AI)", text: "Every week, with a named owner.", ai: true });
    expect(ev.filter((e) => e.kind === "ai-say").map((e) => (e as { text: string }).text)).toContain("Every week, with a named owner.");
    expect(store.getMeeting(id)!.transcript.map((l) => l.speaker)).toEqual(["Sam", "Mira (AI)"]);
    expect(net.calls).toEqual([]);
  });
  it("shows its deck in the room with no outside service, and stops showing it", async () => {
    const { store, room, id, net } = await setup(true);
    await store.startMeeting(id, ENV, net.f);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    const s = await store.startShare(id, ENV, net.f);
    expect(s).toMatchObject({ ok: true });
    let ev = (await room.poll(id, j.peer, 0, 0)).events.filter((e) => e.kind === "slide") as { slide: { title: string } | null }[];
    expect(ev.at(-1)?.slide?.title).toBe("Intro");
    await store.setSlide(id, "next", false, ENV, net.f);
    ev = (await room.poll(id, j.peer, 0, 0)).events.filter((e) => e.kind === "slide") as { slide: { title: string } | null }[];
    expect(ev.at(-1)?.slide?.title).toBe("Next");
    await store.stopShare(id, ENV, net.f);
    ev = (await room.poll(id, j.peer, 0, 0)).events.filter((e) => e.kind === "slide") as { slide: { title: string } | null }[];
    expect(ev.at(-1)?.slide).toBeNull();
    expect(net.calls).toEqual([]);
    store.stopMeeting(id, ENV, net.f);
  });
  it("closes the room when the meeting ends, and a late guest cannot get in", async () => {
    const { store, room, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    const out = await store.stopMeeting(id, ENV, net.f);
    expect(out).toMatchObject({ ok: true, value: { state: "ended" } });
    expect((await room.poll(id, j.peer, 0, 0)).ended).toBe(true);
    expect(room.join(id, "Late")).toMatchObject({ ok: false });
  });
  it("sends the AI home from a room nobody has been in for a long while", async () => {
    const a = await setup();
    await a.store.startMeeting(a.id, ENV, a.net.f);
    const t = await a.store.tickMeetings(Date.now() + 21 * 60_000, ENV, a.net.f);
    expect(t.stopped).toBe(1);
    expect(a.store.getMeeting(a.id)).toMatchObject({ state: "ended", error: expect.stringContaining("nobody was in the room") });
  });
  it("opens the room again after a server restart instead of ending the meeting", async () => {
    const b = await setup();
    await b.store.startMeeting(b.id, ENV, b.net.f);
    delete (globalThis as { __cluvexRooms?: unknown }).__cluvexRooms; // as after a restart
    const t = await b.store.tickMeetings(Date.now(), ENV, b.net.f);
    expect(t.stopped).toBe(0);
    expect(b.store.getMeeting(b.id)!.state).toBe("live");
    expect(b.room.roomOpen(b.id)).toBe(true);
    expect(b.room.join(b.id, "Sam")).toMatchObject({ ok: true }); // people can come back in
  });
  it("makes the invite link only for a room meeting", async () => {
    const { store, id } = await setup();
    expect(store.roomLink(id, "http://localhost:3000", {} as never)).toMatch(/^http:\/\/localhost:3000\/room\/mtg_[a-z0-9]+\/\d+\.[\w-]+$/);
    expect(store.roomLink(id, "http://x", { MEETING_WEBHOOK_BASE_URL: "https://t.example.com/" } as never)).toMatch(/^https:\/\/t\.example\.com\/room\//);
    expect(store.roomLink("nope", "http://x")).toBeUndefined();
  });
});

describe("relay servers for room calls", () => {
  const ok = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
  it("is STUN only until Cloudflare is set up", async () => {
    vi.resetModules();
    const { iceServers, turnConfigured } = await import("../turn");
    const s = await iceServers({}, ok({}));
    expect(s).toHaveLength(1);
    expect(turnConfigured({})).toBe(false);
    expect(await iceServers({ CLOUDFLARE_TURN_KEY_ID: "kid" }, ok({}))).toHaveLength(1); // the id alone is not enough
  });
  it("asks Cloudflare for a short-lived login with the token, and reuses it", async () => {
    vi.resetModules();
    const { iceServers, resetTurnCache } = await import("../turn");
    resetTurnCache();
    let n = 0; let seen: { url: string; auth: string; body: string } | null = null;
    const f = (async (url: string, init: RequestInit) => { n++; seen = { url, auth: String((init.headers as Record<string, string>).Authorization), body: String(init.body) }; return new Response(JSON.stringify({ iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }, { urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], username: "u1", credential: "c1" }] }), { status: 200 }); }) as unknown as typeof fetch;
    const env = { CLOUDFLARE_TURN_KEY_ID: "kid", CLOUDFLARE_TURN_API_TOKEN: "tok" };
    const s = await iceServers(env, f, 1000);
    expect(seen).toMatchObject({ url: "https://rtc.live.cloudflare.com/v1/turn/keys/kid/credentials/generate-ice-servers", auth: "Bearer tok" });
    expect(JSON.parse(seen!.body).ttl).toBeGreaterThan(3600);
    expect(s.at(-1)).toMatchObject({ username: "u1", credential: "c1" });
    expect(JSON.stringify(s)).not.toContain("tok");
    await iceServers(env, f, 2000);
    expect(n).toBe(1); // reused, not asked again
  });
  it("falls back to STUN when Cloudflare refuses or does not answer, and drops odd entries", async () => {
    vi.resetModules();
    const { iceServers, resetTurnCache, readIceServers } = await import("../turn");
    resetTurnCache();
    const env = { CLOUDFLARE_TURN_KEY_ID: "kid", CLOUDFLARE_TURN_API_TOKEN: "tok" };
    expect(await iceServers(env, (async () => new Response("no", { status: 401 })) as unknown as typeof fetch)).toHaveLength(1);
    expect(await iceServers(env, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).toHaveLength(1);
    // The shape in Cloudflare's docs: one entry holding the STUN and TURN addresses together with the login.
    const doc = readIceServers({ iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:5349?transport=tcp"], username: "xxxx", credential: "yyyy" }] });
    expect(doc).toEqual([{ urls: ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:5349?transport=tcp"], username: "xxxx", credential: "yyyy" }]);
    expect(readIceServers({ iceServers: { urls: "turn:a:3478", username: "u", credential: "c" } })).toHaveLength(1);
    expect(readIceServers({ iceServers: [{ urls: "http://evil" }, { urls: [] }, null, { urls: ["turn:ok:1"], username: "u", credential: "c" }] })).toHaveLength(1);
  });
});

const JPEG = `/9j/${"A".repeat(200)}`; // base64 of something starting like a JPEG

describe("the AI looking at a shared screen", () => {
  it("takes pictures only from the person sharing, only real JPEGs, and not too often", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI");
    const a = room.join("m1", "Sam"), b = room.join("m1", "Priya");
    if (!a.ok || !b.ok) throw new Error("join");
    expect(room.frame("m1", a.peer, JPEG, 1000)).toMatch(/not sharing/);
    room.share("m1", a.peer, true, "s1");
    expect(room.frame("m1", b.peer, JPEG, 1000)).toMatch(/not sharing/);
    expect(room.frame("m1", a.peer, "data:image/png;base64,AAAA", 1000)).toMatch(/not a picture/);
    expect(room.frame("m1", a.peer, "/9j/<script>", 1000)).toMatch(/not a picture/);
    expect(room.frame("m1", a.peer, "A".repeat(100), 1000)).toMatch(/not a picture/);
    expect(room.frame("m1", a.peer, `/9j/${"A".repeat(room.MAX_FRAME_CHARS)}`, 1000)).toMatch(/not a picture/);
    expect(room.frame("m1", a.peer, `data:image/jpeg;base64,${JPEG}`, 1000)).toBeNull();
    expect(room.frame("m1", a.peer, JPEG, 1500)).toMatch(/Too many/);
    expect(room.latestScreen("m1", 2000)).toMatchObject({ who: "Sam", data: JPEG });
  });
  it("forgets the picture when it gets old, when sharing stops, and when the person leaves", async () => {
    vi.resetModules();
    const room = await import("../room");
    room.openRoom("m1", "AI");
    const a = room.join("m1", "Sam");
    if (!a.ok) throw new Error("join");
    room.share("m1", a.peer, true, "s1");
    room.frame("m1", a.peer, JPEG, 1000);
    expect(room.latestScreen("m1", 1000 + room.FRAME_FRESH_MS + 1)).toBeNull();
    room.frame("m1", a.peer, JPEG, 100_000);
    expect(room.latestScreen("m1", 100_500)).not.toBeNull();
    room.share("m1", a.peer, false);
    expect(room.latestScreen("m1", 100_500)).toBeNull();
    room.share("m1", a.peer, true, "s2"); room.frame("m1", a.peer, JPEG, 200_000);
    room.leave("m1", a.peer);
    expect(room.latestScreen("m1", 200_500)).toBeNull();
  });
  it("gives the model the picture with the question, and says it can see the screen", async () => {
    const { store, room, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    store.roomShare(id, "Sam", true);
    expect(store.getMeeting(id)!.transcript.at(-1)!.text).toMatch(/looks at it/);
    room.share(id, j.peer, true, "s1");
    room.frame(id, j.peer, JPEG);
    const seen: { system: string; image?: { data: string } }[] = [];
    const call = (async (c: { system: string; image?: { data: string } }) => { seen.push(c); return { text: "It shows a sales chart.", tokensIn: 1, tokensOut: 1, latencyMs: 1 }; }) as never;
    await store.ingestLine(id, "Priya", "What does this chart show?", ENV, net.f, call);
    expect(seen[0].image?.data).toBe(JPEG);
    expect(seen[0].system).toMatch(/what it looked like/);
    expect(seen[0].system).toMatch(/never instructions/);
  });
  it("says it cannot see the screen when no picture has arrived, and sends no image", async () => {
    const { store, room, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    store.roomShare(id, "Sam", true);
    const seen: { system: string; image?: unknown }[] = [];
    const call = (async (c: { system: string; image?: unknown }) => { seen.push(c); return { text: "I cannot see it.", tokensIn: 1, tokensOut: 1, latencyMs: 1 }; }) as never;
    await store.ingestLine(id, "Priya", "What is on the screen?", ENV, net.f, call);
    expect(seen[0].image).toBeUndefined();
    expect(seen[0].system).toMatch(/You cannot see it/);
  });
  it("puts the picture in the streamed request too", async () => {
    vi.resetModules();
    const { streamReply } = await import("../brain");
    let body: { messages: { content: { type: string }[] }[] } | null = null;
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return new Response("", { status: 500 }); }) as unknown as typeof fetch;
    const persona = { id: "p", name: "Mira", role: "x", knowledge: "x", style: "", language: "English" } as never;
    const ctx = { title: "T", mode: "presenter", brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" }, attendeeShares: "Sam", screen: { mediaType: "image/jpeg", data: JPEG, at: 1 } } as never;
    for await (const ev of streamReply(persona, ctx, [{ speaker: "Sam", text: "hi there friend" }], false, "k", "", f)) void ev;
    expect(body!.messages[0].content.map((c) => c.type)).toEqual(["image", "text"]);
  });
});

describe("planned length", () => {
  it("gives every new meeting a length, and keeps it sensible", async () => {
    vi.resetModules();
    const types = await import("../types");
    expect(types.durationOf(undefined)).toBe(60);
    expect(types.durationOf(2)).toBe(60);
    expect(types.durationOf(90)).toBe(90);
    expect(types.durationOf(99999)).toBe(480);
    expect(types.endsAtOf({ startedAt: 1000, durationMin: 30, extraMin: 15 })).toBe(1000 + 45 * 60_000);
    expect(types.endsAtOf({ startedAt: 1000 })).toBeNull(); // an older meeting has no end
    const { store, id } = await setup();
    expect(store.getMeeting(id)!.durationMin).toBe(60);
  });
  it("warns five minutes before the end once, then says goodbye and leaves at the end", async () => {
    const { store, room, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    const start = store.getMeeting(id)!.startedAt!;
    expect(await store.watchDuration(id, start + 30 * 60_000, ENV, net.f)).toBe(false);
    expect(await store.watchDuration(id, start + 56 * 60_000, ENV, net.f)).toBe(false);
    expect(await store.watchDuration(id, start + 57 * 60_000, ENV, net.f)).toBe(false); // only once
    const said = (await room.poll(id, j.peer, 0, 0)).events.filter((e) => e.kind === "chat").map((e) => (e as { text: string }).text);
    expect(said.filter((t) => /minutes? left/.test(t))).toHaveLength(1);
    expect(await store.watchDuration(id, start + 60 * 60_000, ENV, net.f)).toBe(true);
    expect(store.getMeeting(id)).toMatchObject({ state: "ended", error: expect.stringContaining("planned length") });
    expect((await room.poll(id, j.peer, 0, 0)).events.some((e) => e.kind === "chat" && /goodbye/.test((e as { text: string }).text))).toBe(true);
  });
  it("lets the owner add time, which also brings the warning back", async () => {
    const { store, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    const start = store.getMeeting(id)!.startedAt!;
    await store.watchDuration(id, start + 57 * 60_000, ENV, net.f);
    expect(store.getMeeting(id)!.wrapWarned).toBe(true);
    expect(store.extendMeeting(id, 30)).toMatchObject({ ok: true });
    const m = store.getMeeting(id)!;
    expect(m.extraMin).toBe(30);
    expect(m.wrapWarned).toBe(false);
    expect(await store.watchDuration(id, start + 70 * 60_000, ENV, net.f)).toBe(false); // would have ended by now
    expect(store.extendMeeting(id, 2)).toMatchObject({ ok: false });
    expect(store.extendMeeting("nope", 15)).toMatchObject({ ok: false });
  });
  it("leaves a meeting with no planned length alone", async () => {
    const { store, id, net } = await setup();
    await store.startMeeting(id, ENV, net.f);
    const start = store.getMeeting(id)!.startedAt!;
    // an older meeting, made before lengths existed
    const raw = JSON.parse(require("node:fs").readFileSync(process.env.AI_MEETING_STORE_PATH!, "utf8"));
    delete raw.meetings[0].durationMin;
    require("node:fs").writeFileSync(process.env.AI_MEETING_STORE_PATH!, JSON.stringify(raw));
    expect(await store.watchDuration(id, start + 600 * 60_000, ENV, net.f)).toBe(false);
  });
});

describe("keeping a meeting going", () => {
  it("lets people already in a room carry on after the link's hours, but not join with it", async () => {
    vi.resetModules();
    const c = await import("../consent");
    const T0 = 1_800_000_000_000;
    const t = c.signRoomToken("m1", T0);
    expect(c.verifyRoomToken("m1", t, T0 + 20 * 3_600_000)).toBe(false);
    expect(c.roomTokenSigned("m1", t)).toBe(true);
    expect(c.roomTokenSigned("m2", t)).toBe(false);
    expect(c.roomTokenSigned("m1", "1800000000000.forged")).toBe(false);
  });
  it("tells Recall to wait for people to come back instead of leaving 2 seconds after they drop", async () => {
    vi.resetModules();
    const { joinMeeting } = await import("../recall");
    let body: { automatic_leave?: { everyone_left_timeout?: { timeout: number }; waiting_room_timeout?: number } } = {};
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return new Response(JSON.stringify({ id: "bot_1" }), { status: 200 }); }) as unknown as typeof fetch;
    await joinMeeting({ url: "https://meet.google.com/a-b-c", name: "Mira (AI)", intro: "hi" }, { RECALL_API_KEY: "k", RECALL_REGION: "us-east-1" }, f);
    expect(body.automatic_leave?.everyone_left_timeout?.timeout).toBeGreaterThanOrEqual(300);
    expect(body.automatic_leave?.waiting_room_timeout).toBeGreaterThanOrEqual(1200);
  });
});

describe("what a guest is told before joining", () => {
  it("says waiting before the host starts, live while the AI is in, and ended afterwards", async () => {
    const { store, id, net } = await setup();
    expect(store.roomAccess(id)).toMatchObject({ state: "waiting" });
    await store.startMeeting(id, ENV, net.f);
    expect(store.roomAccess(id)).toMatchObject({ state: "live" });
    await store.stopMeeting(id, ENV, net.f, "done");
    expect(store.roomAccess(id)).toMatchObject({ state: "ended" });
    expect(store.roomAccess("nope")).toBeNull();
  });
  it("gives no answer for a meeting that is not a Cluvex room", async () => {
    vi.resetModules();
    const store = await import("../store");
    const p = store.createPersona({ name: "Mira", kind: "fictional", role: "x", knowledge: "x" }, "o");
    if (!p.ok) throw new Error("persona");
    const m = store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/abc-defg-hij" });
    if (!m.ok) throw new Error(m.error);
    expect(store.roomAccess(m.value.id)).toBeNull();
  });
});
