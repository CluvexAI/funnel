// AI Meeting store: personas and meetings per reseller workspace (override the file with AI_MEETING_STORE_PATH).

import { cameraFrame } from "./camera";
import { ambientDoc, currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import {
  ANSWER_WAIT_MS, CONSENT_MONTHS, DEFAULT_TONE, MAX_KNOWLEDGE_CHARS, MAX_INTRO_CHARS, MAX_CONTENT_CHARS, MAX_PERSONAS, consentExpiry, consentLapsed, PERSONA_KINDS, botName, clip, introLine, languageKey, isPublicFigure, needsHuman, newId, platformOf, validMeetingUrl,
  MAX_ATTENDEES, MAX_DECKS, MAX_DEMOS, MAX_DEMO_RECORDS, MAX_DEMO_SHOTS, WARN_BEFORE_MIN, durationOf, endsAtOf, type Attendee, type Deck, type Demo, type DemoBrowserKind, type DemoPublic, type DemoRecord, type DemoStep, type DemoRecordStep, type Meeting, type MeetingMode, type Persona, type PersonaKind, type TranscriptLine,
} from "./types";
import { cleanDeck, clampSlide, newDeckId, slideRequest, stageSlide, type DeckInput } from "./decks";
import { fastTranscript } from "./recall";
import { faceAlive, faceClose, faceSay } from "./face";
import { cleanEyes, cleanMouth } from "./face-math";
import { addressProblem, ADDRESS_FIX, botConfigured as recallConfigured, botStatus, fetchTranscript, joinMeeting, leaveMeeting, postChat, speakAudio, startScreenshare, stopScreenshare, supportsScreenshare, supportsSpeech, webhookBase, type Fetch, type RecallEnv } from "./meeting-bot";
import { MEETING_MODES } from "./types";
import { callMeetingModel, meetingKey, meetingModelConfigured } from "@/lib/ai-meeting/model";
import { REPLY_MODEL, decide, gradeAnswer, neverCommitHit, reply, streamReply, type Call, type MeetingCtx, type Reply } from "./brain";
import { billUpTo, canAffordStart, minutePrice, refundFirstMinute } from "./billing";
import { hookSignature, signConsentToken, signRoomToken, signStageToken } from "./consent";
import * as room from "./room";
import { cleanDemo, demoLine, httpsUrl, newDemoId, sameSite, type DemoInput } from "./demos";
import { openPassword, sealPassword } from "./demo-secret";
import { RECOVERY_SYSTEM, parseRecovery, recoveryPrompt } from "./demo-recover";
import { playwrightRunner, type DemoRunner } from "./demo-runner";
import { ombConfig, openMausBotRunner } from "./demo-runner-omb";
import { purgeDemoShots, purgePersonaMedia, readDemoShot, readMedia, saveDemoShot, type MediaKind } from "./media";
import { cloneConfigured, deleteVoice, speakLine } from "./voice-clone";
import { elevenVoiceFor } from "./lipsync";

interface Db { version: 1; personas: Persona[]; meetings: Meeting[]; decks: Deck[]; demos?: Demo[] }
const io = ambientDoc("ai-meeting", "AI_MEETING_STORE_PATH", "ai-meeting-store.json");

function read(): Db {
  try {
    const raw = io.read() as (Partial<Db> & Record<string, unknown>) | null;
    // Fields this version does not know are kept as they are, so a write never drops data another version put there.
    return { ...(raw && typeof raw === "object" ? raw : {}), version: 1, personas: Array.isArray(raw?.personas) ? raw!.personas : [], meetings: Array.isArray(raw?.meetings) ? raw!.meetings : [], decks: Array.isArray(raw?.decks) ? raw!.decks : [] } as Db;
  } catch { return { version: 1, personas: [], meetings: [], decks: [] }; }
}
const write = (db: Db): void => io.write(db);

/**
 * Saved live demos live in a file of their own. They stay until the owner removes them by hand: nothing else rewrites this file, so a meeting being saved,
 * an older copy of the server writing the main store, or a persona being deleted can never take a demo away.
 */
const demoIo = ambientDoc("ai-meeting-demos", "AI_MEETING_DEMOS_PATH", "ai-meeting-demos-store.json");
function readDemos(): Demo[] {
  try {
    const raw = demoIo.read() as { demos?: unknown } | null;
    if (raw && Array.isArray(raw.demos)) return raw.demos as Demo[];
  } catch { /* fall through to the old place */ }
  // Demos saved before they had their own file sit in the main store: move them over once.
  const old = read().demos;
  const moved = Array.isArray(old) ? old : [];
  if (moved.length > 0) { try { demoIo.write({ version: 1, demos: moved }); } catch { /* the main store still has them */ } }
  return moved;
}
const writeDemos = (demos: Demo[]): void => demoIo.write({ version: 1, demos });

export type Result<T> = { ok: true; value: T } | { ok: false; error: string; status?: number };
const fail = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status });

export const listPersonas = (): Persona[] => read().personas;
export const getPersona = (id: string): Persona | null => read().personas.find((p) => p.id === id) ?? null;
export const listMeetings = (): Meeting[] => read().meetings.slice().sort((a, b) => (b.scheduledFor ?? b.createdAt) - (a.scheduledFor ?? a.createdAt));
export const getMeeting = (id: string): Meeting | null => read().meetings.find((m) => m.id === id) ?? null;

export interface PersonaInput { name?: unknown; kind?: unknown; role?: unknown; style?: unknown; knowledge?: unknown; language?: unknown; consentMonths?: unknown; defaultMode?: unknown; topics?: unknown; neverCommit?: unknown; tone?: unknown; introText?: unknown; content?: unknown; draft?: unknown; consent?: { subjectName?: unknown; subjectEmail?: unknown; scope?: unknown; confirmed?: unknown } }

function applyFields(p: Persona, b: PersonaInput): string | null {
  if (b.name !== undefined) {
    const name = clip(b.name, 60);
    if (!name) return "Give the persona a name.";
    if (isPublicFigure(name)) return "Personas of public figures are not allowed. Use your own name, a person who has agreed, or an original character.";
    p.name = name;
  }
  if (b.role !== undefined) p.role = clip(b.role, 80);
  if (b.style !== undefined) p.style = clip(b.style);
  if (b.knowledge !== undefined) p.knowledge = clip(b.knowledge, MAX_KNOWLEDGE_CHARS);
  if (b.language !== undefined) p.language = languageKey(b.language);
  if (b.consentMonths !== undefined) p.consentMonths = CONSENT_MONTHS.find((m) => m === b.consentMonths) ?? 12;
  if (b.defaultMode !== undefined) p.defaultMode = MEETING_MODES.find((m) => m.key === b.defaultMode)?.key;
  if (b.topics !== undefined) p.topics = clip(b.topics, 1000);
  if (b.introText !== undefined) { const t = clip(b.introText, MAX_INTRO_CHARS); if (t) p.introText = t; else delete p.introText; }
  if (b.content !== undefined) { const t = clip(b.content, MAX_CONTENT_CHARS); if (t) p.content = t; else delete p.content; }
  if (Array.isArray(b.neverCommit)) p.neverCommit = [...new Set(b.neverCommit.map((x) => clip(x, 40)).filter(Boolean))].slice(0, 12);
  if (b.tone && typeof b.tone === "object") {
    const t = b.tone as Record<string, unknown>;
    const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : d);
    p.tone = { formality: n(t.formality, DEFAULT_TONE.formality), pace: n(t.pace, DEFAULT_TONE.pace), humour: n(t.humour, DEFAULT_TONE.humour) };
  }
  return null;
}

/** An original character or yourself is active at once. Another person needs a recorded consent first. */
function settle(p: Persona, b: PersonaInput, by: string): string | null {
  if (p.kind !== "authorized") { p.status = p.status === "revoked" ? "revoked" : "active"; return null; }
  const c = b.consent;
  if (c && c.confirmed === true) {
    const subjectName = clip(c.subjectName, 80), subjectEmail = clip(c.subjectEmail, 120);
    if (!subjectName || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(subjectEmail)) return "Enter the person's name and a valid email for the consent record.";
    p.consent = { subjectName, subjectEmail, scope: clip(c.scope, 400) || "Voice, name and way of speaking in business meetings", grantedAt: Date.now(), expiresAt: consentExpiry(p.consentMonths), recordedBy: by, method: "owner" };
    p.consentRequest = undefined;
    p.status = "active";
    return null;
  }
  if (!p.consent || p.consent.revokedAt || consentLapsed(p)) {
    p.status = "pending_consent";
    // Not attested by the owner: remember who must agree, so a consent link can be made for them.
    if (c) {
      const subjectName = clip(c.subjectName, 80), subjectEmail = clip(c.subjectEmail, 120);
      if (subjectName && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(subjectEmail)) p.consentRequest = { subjectName, subjectEmail, scope: clip(c.scope, 400) || "Voice, name and way of speaking in business meetings" };
    }
  }
  return null;
}

/** "Save draft": the persona is kept but can't join meetings until it is saved for real. */
function keepDraft(p: Persona, b: PersonaInput): void {
  if (b.draft === true && p.status !== "revoked" && !(p.consent && !p.consent.revokedAt)) p.status = "draft";
}

export function createPersona(b: PersonaInput, by: string): Result<Persona> {
  const db = read();
  if (db.personas.length >= MAX_PERSONAS) return fail(`You can have up to ${MAX_PERSONAS} personas.`);
  const kind = PERSONA_KINDS.find((k) => k.key === b.kind)?.key as PersonaKind | undefined;
  if (!kind) return fail("Choose who the persona is.");
  if (!clip(b.name, 60)) return fail("Give the persona a name.");
  const now = Date.now();
  const p: Persona = { id: newId("per"), name: "", kind, role: "", style: "", knowledge: "", language: "English", status: "draft", createdAt: now, updatedAt: now };
  const err = applyFields(p, b) ?? settle(p, b, by);
  if (err) return fail(err);
  keepDraft(p, b);
  db.personas.push(p);
  write(db);
  return { ok: true, value: p };
}

export function updatePersona(id: string, b: PersonaInput, by: string): Result<Persona> {
  const db = read();
  const p = db.personas.find((x) => x.id === id);
  if (!p) return fail("Persona not found.", 404);
  if (p.status === "revoked") return fail("This persona's consent was withdrawn. Create a new one.");
  const err = applyFields(p, b) ?? settle(p, b, by);
  if (err) return fail(err);
  keepDraft(p, b);
  p.updatedAt = Date.now();
  write(db);
  return { ok: true, value: p };
}

/** Records (or clears, with null) what is kept of a persona's voice sample, video or photo. */
export function setPersonaMedia(id: string, kind: MediaKind, meta: { mime: string; size: number; seconds?: number } | null): Result<Persona> {
  const db = read();
  const p = db.personas.find((x) => x.id === id);
  if (!p) return fail("Persona not found.", 404);
  if (p.status === "revoked") return fail("This persona's consent was withdrawn. Create a new one.");
  const media = { ...(p.media ?? {}) };
  if (meta) media[kind] = { ...meta, at: Date.now() }; else delete media[kind];
  p.media = media;
  if (kind === "video") delete p.vmouth; // a new or removed video has its mouth somewhere else
  if (kind === "pose-rest") delete p.pmouth; // new posture pictures: the mouth is somewhere else
  if (kind === "photo") { delete p.mouth; delete p.eyes; } // a new or removed photo has its mouth and eyes somewhere else
  if (kind === "voice" && p.voiceId) { void deleteVoice(p.voiceId); delete p.voiceId; } // a new or removed sample makes the old clone stale
  p.updatedAt = Date.now();
  write(db);
  return { ok: true, value: p };
}

/** Where the mouth is on the persona's face photo, for the animated face. Kept inside the picture; null puts it back to the default. */
export function setPersonaMouth(id: string, mouth: unknown, target: "photo" | "video" | "pose" = "photo"): Result<Persona> {
  const db = read();
  const p = db.personas.find((x) => x.id === id);
  if (!p) return fail("Persona not found.", 404);
  const field = target === "video" ? "vmouth" : target === "pose" ? "pmouth" : "mouth";
  if (mouth === null) delete p[field]; else p[field] = cleanMouth(mouth);
  p.updatedAt = Date.now();
  write(db);
  return { ok: true, value: p };
}

/** Where the eyes are on the persona's face photo, for blinking. null puts it back to the estimate. */
export function setPersonaEyes(id: string, eyes: unknown): Result<Persona> {
  const db = read();
  const p = db.personas.find((x) => x.id === id);
  if (!p) return fail("Persona not found.", 404);
  if (eyes === null) delete p.eyes;
  else { const e = cleanEyes(eyes); if (!e) return fail("Click the left eye, then the right eye.", 400); p.eyes = e; }
  p.updatedAt = Date.now();
  write(db);
  return { ok: true, value: p };
}

/** Chooses which voice the persona speaks with. A library voice id is checked by the route against the ready-made list before it gets here. */
export function setPersonaVoiceChoice(id: string, choice: { mode?: unknown; id?: unknown; name?: unknown }): Result<Persona> {
  const db = read();
  const p = db.personas.find((x) => x.id === id);
  if (!p) return fail("Persona not found.", 404);
  const mode = choice.mode === "clone" || choice.mode === "library" || choice.mode === "browser" ? choice.mode : null;
  if (!mode) return fail("Choose a voice type.");
  const vid = typeof choice.id === "string" ? choice.id.trim().slice(0, 200) : "";
  const name = typeof choice.name === "string" ? choice.name.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80) : "";
  if (mode === "clone" && !p.voiceId) return fail("Create the cloned voice from your sample first.");
  if (mode === "library" && !/^[\w-]{6,64}$/.test(vid)) return fail("Pick a ready-made voice.");
  p.voiceChoice = mode === "clone" ? { mode } : mode === "library" ? { mode, id: vid, name } : { mode, ...(vid ? { id: vid, name } : {}) };
  p.updatedAt = Date.now();
  write(db);
  return { ok: true, value: p };
}

export function setPersonaVoiceId(id: string, voiceId: string): Result<Persona> {
  const db = read();
  const p = db.personas.find((x) => x.id === id);
  if (!p) return fail("Persona not found.", 404);
  p.voiceId = voiceId;
  p.updatedAt = Date.now();
  write(db);
  return { ok: true, value: p };
}

/** Withdraw consent: the persona stops working at once and any meeting it is in is left. */
export async function revokePersona(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Persona>> {
  const db = read();
  const p = db.personas.find((x) => x.id === id);
  if (!p) return fail("Persona not found.", 404);
  p.status = "revoked";
  if (p.consent) p.consent.revokedAt = Date.now();
  // Consent withdrawn: the cloned voice and every recording of the person go too.
  if (p.voiceId) { void deleteVoice(p.voiceId); delete p.voiceId; }
  purgePersonaMedia(id);
  delete p.media;
  p.updatedAt = Date.now();
  write(db);
  for (const m of db.meetings.filter((x) => x.personaId === id && (x.state === "joining" || x.state === "live" || x.state === "paused"))) await stopMeeting(m.id, env, f);
  return { ok: true, value: p };
}

export function deletePersona(id: string): Result<true> {
  const db = read();
  if (!db.personas.some((p) => p.id === id)) return fail("Persona not found.", 404);
  if (db.meetings.some((m) => m.personaId === id && ["joining", "live", "paused"].includes(m.state))) return fail("This persona is in a meeting. End it first.");
  const gone = db.personas.find((p) => p.id === id);
  if (gone?.voiceId) void deleteVoice(gone.voiceId);
  purgePersonaMedia(id);
  for (const m of db.meetings) if (m.personaId === id) purgeDemoShots(m.id);
  db.personas = db.personas.filter((p) => p.id !== id);
  db.meetings = db.meetings.filter((m) => m.personaId !== id);
  write(db);
  return { ok: true, value: true };
}

export interface MeetingInput { test?: unknown; demoBrowser?: unknown; durationMin?: unknown; inHouse?: unknown; personaId?: unknown; title?: unknown; url?: unknown; mode?: unknown; scheduledFor?: unknown; autoJoin?: unknown; autoReply?: unknown; face?: unknown; deckId?: unknown; demoId?: unknown; shareApproved?: unknown; brief?: { purpose?: unknown; agenda?: unknown; mustSay?: unknown; mustNotSay?: unknown; allowed?: unknown } }

/** A rehearsal from the Test room is short: the room closes by itself after this. */
export const TEST_MAX_MIN = 30;
export function createMeeting(b: MeetingInput): Result<Meeting> {
  const db = read();
  const p = db.personas.find((x) => x.id === b.personaId);
  if (!p) return fail("Choose a persona.");
  if (consentLapsed(p)) return fail("The person's consent has expired. Ask them to agree again (Personas tab).");
  if (p.status !== "active") return fail(p.status === "pending_consent" ? "This persona needs the person's consent before it can join a meeting." : "This persona can't join meetings.");
  const inHouse = b.inHouse === true; // Cluvex's own meeting room: no outside link
  const url = inHouse ? "cluvex:room" : clip(b.url, 500);
  if (!inHouse && !validMeetingUrl(url)) return fail("Paste a Google Meet, Zoom, Microsoft Teams or Webex link (https), or choose a Cluvex room.");
  const mode = MEETING_MODES.find((m) => m.key === b.mode)?.key as MeetingMode | undefined ?? "attend";
  const at = typeof b.scheduledFor === "number" && Number.isFinite(b.scheduledFor) ? b.scheduledFor : null;
  const deckId = typeof b.deckId === "string" && b.deckId ? b.deckId : "";
  if (deckId && !db.decks.some((d) => d.id === deckId)) return fail("That deck no longer exists.");
  const demoId = typeof b.demoId === "string" && b.demoId ? b.demoId : "";
  if (demoId && !readDemos().some((d) => d.id === demoId)) return fail("That live demo no longer exists.");
  if (demoId && deckId) return fail("Choose slides or a live demo for one meeting, not both.");
  const test = b.test === true;
  if (test && !inHouse) return fail("A test presentation runs in a Cluvex room.");
  const m: Meeting = {
    id: newId("mtg"), personaId: p.id, title: clip(b.title, 120) || "Meeting", url, platform: inHouse ? "cluvex" : platformOf(url), mode,
    brief: { purpose: clip(b.brief?.purpose, 1000), agenda: clip(b.brief?.agenda, 2000), mustSay: clip(b.brief?.mustSay, 1000), mustNotSay: clip(b.brief?.mustNotSay, 1000), allowed: clip(b.brief?.allowed, 1000) },
    durationMin: test ? Math.min(durationOf(b.durationMin), TEST_MAX_MIN) : durationOf(b.durationMin), ...(test ? { test: true } : {}), ...(demoId && (b.demoBrowser === "openmausbot" || b.demoBrowser === "playwright") ? { demoBrowser: b.demoBrowser } : {}), scheduledFor: at, autoJoin: b.autoJoin === true && at !== null, autoReply: b.autoReply !== false, ...(b.face === true && !inHouse ? { face: true } : {}), billedMinutes: 0, state: "scheduled", botId: "", transcript: [], approvals: [], deferred: [], summary: "", actions: [], minutes: 0, createdAt: Date.now(),
    ...(deckId ? { deckId, slideIndex: 0, sharing: false, shareApproved: b.shareApproved === true } : {}),
    ...(demoId ? { demoId, demo: { state: "idle" as const, step: 0 }, shareApproved: b.shareApproved === true } : {}),
  };
  db.meetings.push(m);
  write(db);
  return { ok: true, value: m };
}

function patch(id: string, fn: (m: Meeting) => void): Meeting | null {
  const db = read();
  const m = db.meetings.find((x) => x.id === id);
  if (!m) return null;
  fn(m);
  write(db);
  return m;
}

/** https address where the meeting service sends live transcript lines. None (no public https address): the transcript is read after the call and the AI does not answer live. */
export function hookUrl(meetingId: string, env: RecallEnv = process.env): string | undefined {
  const base = webhookBase(env);
  return base.startsWith("https://") ? `${base}/api/webhooks/recall/${encodeURIComponent(meetingId)}/${hookSignature(meetingId)}` : undefined;
}

/** Can the meeting service reach this server? A tunnel that has stopped answers with an error page or not at all. Only checked with the real fetch. */
export async function hearingProblem(env: RecallEnv, f: Fetch): Promise<string | undefined> {
  const base = webhookBase(env);
  if (!base.startsWith("https://")) return "The AI cannot hear the meeting: there is no public https address for it (set MEETING_WEBHOOK_BASE_URL). It will speak its own lines but not answer.";
  if (f !== fetch) return undefined;
  try {
    const r = await fetch(`${base}/api/webhooks/recall/check/check`, { method: "POST", body: "{}", signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (r.status >= 500) return `The AI cannot hear the meeting: its public address (${new URL(base).host}) is not answering (HTTP ${r.status}). Start the tunnel again, update MEETING_WEBHOOK_BASE_URL, leave, and start a new meeting.`;
    return undefined;
  } catch {
    return `The AI cannot hear the meeting: its public address (${new URL(base).host}) is not reachable. Start the tunnel again, update MEETING_WEBHOOK_BASE_URL, leave, and start a new meeting.`;
  }
}

/** Send the labelled AI bot into the meeting now. The first minute is paid before it joins and given back if joining fails. */
const starting = new Set<string>(); // two ticks (the in-app timer and the platform cron) must never send two bots to one meeting
export async function startMeeting(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  if (starting.has(id)) return fail("The AI is already joining this meeting.");
  starting.add(id);
  try { return await startMeetingNow(id, env, f); } finally { starting.delete(id); }
}

async function startMeetingNow(id: string, env: RecallEnv, f: Fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (m.state === "joining" || m.state === "live" || m.state === "paused") return fail("The AI is already in this meeting.");
  // One bot per call: a second meeting on the same link (a restart, a duplicate, a test) used to send another "AI" into the same Meet/Zoom.
  if (m.platform !== "cluvex") {
    const key = m.url.split("?")[0].toLowerCase();
    const twin = read().meetings.find((x) => x.id !== id && x.platform !== "cluvex" && x.url.split("?")[0].toLowerCase() === key && (x.state === "joining" || x.state === "live" || x.state === "paused"));
    if (twin) return fail(`Another meeting ("${twin.title}") already has an AI in this call. End it first, then start this one.`);
  }
  const p = getPersona(m.personaId);
  if (p && consentLapsed(p)) return fail("The person's consent has expired. Ask them to agree again (Personas tab).");
  if (!p || p.status !== "active") return fail("This persona can't join meetings right now.");
  if (m.platform !== "cluvex" && !recallConfigured(env)) return fail("The meeting service is not set up yet. Ask the Company admin to add the meeting-bot key.", 503);
  if (!m.test && !canAffordStart()) return fail(`Not enough Build Credits. A meeting costs ${minutePrice()} per minute. Ask your admin to top up.`, 402);
  const runId = Date.now();
  const paid = m.test ? { billed: 1, outOfCredits: false } : billUpTo(id, runId, 0, 1); // a Test room rehearsal is free
  if (paid.outOfCredits) return fail(`Not enough Build Credits. A meeting costs ${minutePrice()} per minute. Ask your admin to top up.`, 402);
  // Starting a meeting that is over, so the slides or live demo can be shown again: they begin from the start, as in a new meeting.
  if (m.state === "ended" || m.state === "failed") patch(id, (x) => { if (x.demoId) x.demo = { state: "idle", step: 0 }; if (x.deckId) { x.sharing = false; x.slideIndex = 0; x.deckDone = false; } x.shareError = undefined; });
  if (m.platform === "cluvex") {
    // Our own room: nothing outside to call. The AI is "in" as soon as the room opens, and speaks once the first person arrives.
    room.openRoom(id, botName(p));
    const out = patch(id, (x) => { x.botId = room.roomBotId(id); x.slowTranscript = false; x.deafNote = undefined; x.state = "live"; x.startedAt = runId; x.billedMinutes = 1; x.error = undefined; x.endedAt = undefined; x.minutes = 0; x.openedAt = undefined; x.extraMin = 0; x.wrapWarned = false; });
    return { ok: true, value: out! };
  }
  const deaf = await hearingProblem(env, f);
  try {
    const face = faceCamera(m, p, env);
    const botId = await joinMeeting({ url: m.url, name: botName(p), intro: await introIn(p, true), bigBot: Boolean(m.deckId || m.demoId), webhookUrl: hookUrl(id, env), cameraJpeg: await cameraOf(p), ...(face.url ? { faceUrl: face.url } : {}), language: p.language }, env, f);
    const out = patch(id, (x) => { x.botId = botId; x.faceOn = Boolean(face.url); x.faceNote = face.note; x.slowTranscript = !fastTranscript(p.language, env); x.deafNote = deaf; x.state = "joining"; x.startedAt = runId; x.billedMinutes = 1; x.error = undefined; x.endedAt = undefined; x.minutes = 0; x.openedAt = undefined; x.extraMin = 0; x.wrapWarned = false; });
    return { ok: true, value: out! };
  } catch (e) {
    refundFirstMinute(id, runId);
    const msg = e instanceof Error ? e.message : "Could not join.";
    patch(id, (x) => { x.state = "failed"; x.error = msg; });
    return fail(msg, 502);
  }
}

/**
 * The AI starts the conversation by itself: once it is in the call and the set time has come it says who it is (spoken, and in the chat),
 * then one short opening line saying why it is there. Once per run. The bot joins a minute early, so this waits for the meeting time.
 */
async function openConversation(m: Meeting, env: RecallEnv, f: Fetch): Promise<void> {
  if (m.openedAt || m.state !== "live" || !m.botId) return;
  if (room.isRoomBot(m.botId) && room.peerCount(m.id) === 0) return; // in our own room the AI greets the first person who arrives, not an empty room
  if (m.scheduledFor !== null && Date.now() < m.scheduledFor) return;
  const p = getPersona(m.personaId);
  if (!p || p.status !== "active" || consentLapsed(p)) return;
  patch(m.id, (x) => { x.openedAt = Date.now(); });
  let opener = "";
  if (m.mode !== "notetaker" && m.autoReply !== false && meetingModelConfigured()) {
    const r = await reply(p, m, [{ speaker: "Meeting", text: "The meeting has just started. You have already introduced yourself (name, that you are an AI, and that the meeting is recorded), so do NOT introduce yourself again and do not say hello again. In one or two short sentences, only say why you are here and what you will cover." }], false, callMeetingModel);
    if (r && !r.deferred) opener = r.text;
  }
  if (opener) {
    try { await postChat(m.botId, opener, env, f); patch(m.id, (x) => { x.transcript.push({ t: Date.now(), speaker: botName(p), text: opener, ai: true }); }); } catch { /* the spoken line still goes out */ }
  }
  await speakInMeeting(p, m.botId, [await introIn(p, true), opener].filter(Boolean).join(" "), env, f);
  await autoPresent(m.id, env, f);
  armNudge(m.id);
}

/**
 * A presenter does not wait for the owner to press a button. After the introduction, a Presenter meeting that has a live demo or a deck starts it by itself:
 * at once when the owner approved it in advance, otherwise a request waits on the Live tab (approving it starts the demo or the share). When it cannot start (for
 * example there is no public https address for the screen share), the reason is put on the Live tab and the AI carries on by explaining in words.
 */
async function autoPresent(id: string, env: RecallEnv, f: Fetch): Promise<void> {
  const m = getMeeting(id);
  if (!m || m.state !== "live" || m.mode !== "presenter" || m.autoReply === false || !m.botId) return;
  try {
    if (m.demoId && !m.deckId) {
      const d = getDemo(m.demoId);
      if (!d || m.demo?.state === "running" || m.demo?.state === "paused") return;
      if (m.shareApproved) {
        const r = await startDemo(id, env, f);
        if (!r.ok) {
          patch(id, (x) => { x.demo = { state: "failed", step: 0, error: r.error }; });
          try { await postChat(m.botId, "I could not start the screen share for the demo, so I will explain it in words instead.", env, f); } catch { /* the owner sees the reason on the Live tab */ }
        }
      } else if (!m.approvals.some((a) => a.kind === "share-screen" && !a.decided)) {
        patch(id, (x) => { x.approvals.push({ id: newId("apr"), kind: "share-screen", text: `Start the live demo "${d.title}" (${d.steps.length} step${d.steps.length === 1 ? "" : "s"}) on screen`, at: Date.now() }); });
      }
    } else if (m.deckId && getDeck(m.deckId) && !m.sharing) {
      const r = await requestShare(id, env, f);
      if (!r.ok) {
        patch(id, (x) => { x.shareError = r.error; });
        try { await postChat(m.botId, "I could not share my screen, so I will explain the slides in words instead.", env, f); } catch { /* the owner sees the reason on the Live tab */ }
      }
    }
  } catch { /* presenting must never break the meeting */ }
}

/**
 * A presenter does not wait to be asked. When nobody has spoken for NUDGE_MS after the AI's last line, it moves on to the next point and asks
 * the attendees one short question, up to MAX_NUDGES times in a row; any person speaking resets the count. Only Presenter / trainer meetings.
 */
const NUDGE_MS = ANSWER_WAIT_MS, MAX_NUDGES = 3;
/** When the AI cannot hear the meeting nobody's answers can reset the count, so it is allowed to keep presenting for longer. */
const MAX_NUDGES_DEAF = 10;
const nudgeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const quietCount = new Map<string, number>();
function armNudge(id: string, env: RecallEnv = process.env, f: Fetch = fetch): void {
  const old = nudgeTimers.get(id); if (old) clearTimeout(old);
  const m = getMeeting(id);
  // While a deck is on screen the owner (or the slide timer) moves the slides, and while a demo runs the demo does the talking: no self-started "next point".
  if (!m || m.mode !== "presenter" || (m.deckId && m.sharing) || m.demo?.state === "running" || m.demo?.state === "paused" || m.state !== "live" || (quietCount.get(id) ?? 0) >= (m.deafNote ? MAX_NUDGES_DEAF : MAX_NUDGES)) { nudgeTimers.delete(id); return; }
  const ws = currentWorkspace();
  nudgeTimers.set(id, setTimeout(() => { nudgeTimers.delete(id); void runInWorkspace(ws, () => nudgeMeeting(id, env, f)).then(() => undefined, () => undefined); }, NUDGE_MS));
}
async function nudgeMeeting(id: string, env: RecallEnv, f: Fetch): Promise<void> {
  const m = getMeeting(id);
  if (!m || m.state !== "live" || m.mode !== "presenter" || m.autoReply === false || !m.botId) return;
  if ((m.deckId && m.sharing) || m.demo?.state === "running" || m.demo?.state === "paused") return; // a demo or slides started meanwhile
  if (room.isRoomBot(m.botId) && room.peerCount(id) === 0) { armNudge(id, env, f); return; } // nobody in our own room to lead
  const lastHuman = [...m.transcript].reverse().find((l) => !l.ai);
  if (lastHuman && Date.now() - lastHuman.t < NUDGE_MS - 2000) { armNudge(id, env, f); return; } // someone spoke meanwhile
  const p = getPersona(m.personaId);
  const key = meetingKey();
  if (!p || p.status !== "active" || consentLapsed(p) || !key) return;
  quietCount.set(id, (quietCount.get(id) ?? 0) + 1);
  patch(id, (x) => { x.lastReplyAt = Date.now(); });
  let text = "", deferred = false;
  for await (const ev of streamReply(p, withSlide(m), m.transcript, false, key, m.deafNote ? "Keep presenting. Go on with the next point of the agenda or your facts in two or three short sentences, as a talk. Do not ask the attendees questions: you cannot hear them right now." : "Nobody has spoken for a little while. Go on with the next point of the agenda or your facts in one or two short sentences, then ask the attendees one short question to check they follow or to ask what they would like next.")) {
    if ("sentence" in ev) text = `${text} ${ev.sentence}`.trim();
    else deferred = ev.deferred;
  }
  const now = getMeeting(id);
  if (!text || !now || now.state !== "live" || now.autoReply === false) return;
  const said = speakInMeeting(p, now.botId, text, env, f);
  try { await postChat(now.botId, text, env, f); } catch { /* the voice may still go out */ }
  patch(id, (x) => { x.transcript.push({ t: Date.now(), speaker: botName(p), text, ai: true }); if (deferred) x.deferred.push({ id: newId("def"), text: "The AI handed a topic to a person while presenting.", at: Date.now() }); });
  await said.catch(() => undefined); // the next point is timed from when this one has been SPOKEN, not from when it was written; otherwise two points overlap
  armNudge(id, env, f);
}

const minutesSince = (startedAt: number, now: number): number => Math.max(1, Math.ceil((now - startedAt) / 60000));

/**
 * Puts slides or a live demo on a meeting that already exists (so a demo saved after the meeting was scheduled can still be shown).
 * Not once the meeting is over, and not for a Meet/Zoom/Teams call the bot already joined: it was made without the screen-share bot type.
 * Pass neither to take the slides or demo off again.
 */
/** Choose the browser a meeting's live demo runs in (""/"auto": automatic). Not while the demo is running. */
export function setDemoBrowser(id: string, kind: unknown): Result<Meeting> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (!m.demoId) return fail("This meeting has no live demo.");
  if (m.demo?.state === "running" || m.demo?.state === "paused") return fail("A demo is running now. Stop it first, then change the browser.");
  if (kind !== "" && kind !== "auto" && kind !== "openmausbot" && kind !== "playwright") return fail("Choose automatic, the built-in browser or the OpenMausBot browser.");
  const r = patch(id, (x) => { if (kind === "openmausbot" || kind === "playwright") x.demoBrowser = kind; else delete x.demoBrowser; });
  return r ? { ok: true, value: r } : fail("Meeting not found.", 404);
}

export function attachShow(id: string, b: { demoId?: unknown; deckId?: unknown; shareApproved?: unknown; demoBrowser?: unknown }): Result<Meeting> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (m.state === "ended" || m.state === "failed") return fail("This meeting is over. Schedule a new one with the demo chosen.");
  if (m.mode !== "presenter") return fail("Only a Presenter meeting can show slides or a live demo. Schedule one in Presenter mode.");
  if (m.demo?.state === "running" || m.demo?.state === "paused") return fail("A demo is running now. Stop it first.");
  if (m.botId && m.platform !== "cluvex") return fail("The AI already joined this call without screen sharing. Schedule a new meeting with the demo chosen, or use a Cluvex meeting room.");
  const demoId = typeof b.demoId === "string" ? b.demoId : "";
  const deckId = typeof b.deckId === "string" ? b.deckId : "";
  if (demoId && deckId) return fail("Choose slides or a live demo for one meeting, not both.");
  if (demoId && !readDemos().some((d) => d.id === demoId)) return fail("That live demo no longer exists.");
  if (deckId && !read().decks.some((d) => d.id === deckId)) return fail("That deck no longer exists.");
  const approved = b.shareApproved === true;
  const r = patch(id, (x) => {
    delete x.deckId; delete x.slideIndex; delete x.sharing; delete x.demoId; delete x.demo; delete x.shareApproved; delete x.demoBrowser;
    if (deckId) { x.deckId = deckId; x.slideIndex = 0; x.sharing = false; x.shareApproved = approved; }
    if (demoId) { x.demoId = demoId; x.demo = { state: "idle", step: 0 }; x.shareApproved = approved; if (b.demoBrowser === "openmausbot" || b.demoBrowser === "playwright") x.demoBrowser = b.demoBrowser; }
  });
  return r ? { ok: true, value: r } : fail("Meeting not found.", 404);
}

export async function stopMeeting(id: string, env: RecallEnv = process.env, f: Fetch = fetch, reason?: string): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  let stuck = "";
  stopDeckTimer(id);
  await endDemo(id, env, f, false);
  if (m.botId && m.sharing) { try { await stopScreenshare(m.botId, env, f); } catch { /* leaving ends it anyway */ } }
  if (m.botId) {
    try { await leaveMeeting(m.botId, env, f); }
    catch (e) {
      // "Already out" is fine. Anything else means the bot may still be in the call, and that is said instead of hidden.
      const over = await botStatus(m.botId, env, f).then((st) => st.state === "ended" || st.state === "failed").catch(() => false);
      if (!over) stuck = `The AI could not be told to leave (${e instanceof Error ? e.message : "no answer"}). If it is still in the call, remove "${m.botId.slice(0, 8)}…" there by hand.`;
    }
  }
  const now = Date.now();
  faceClose(id);
  const out = patch(id, (x) => {
    x.state = "ended"; x.endedAt = now; x.sharing = false; x.faceOn = false;
    if (x.startedAt) x.minutes = minutesSince(x.startedAt, now);
    if (reason) x.error = reason; else if (stuck) x.error = stuck;
  });
  return { ok: true, value: out! };
}

export function pauseMeeting(id: string, paused: boolean): Result<Meeting> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (m.state !== "live" && m.state !== "paused") return fail("The AI is not in this meeting yet.");
  return { ok: true, value: patch(id, (x) => { x.state = paused ? "paused" : "live"; })! };
}

/** An operator line for the AI to say. Money, price and contract wording is not said by the AI: it goes to the follow-up list. */
export async function sayInMeeting(id: string, text: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  const line = clip(text, 500);
  if (!line) return fail("Type what the AI should say.");
  if (m.state !== "live") return fail("The AI is not live in this meeting.");
  if (needsHuman(line)) {
    return { ok: true, value: patch(id, (x) => { x.deferred.push({ id: newId("def"), text: line, at: Date.now() }); })! };
  }
  try { await postChat(m.botId, line, env, f); } catch (e) { return fail(e instanceof Error ? e.message : "Could not send.", 502); }
  return { ok: true, value: patch(id, (x) => { x.transcript.push({ t: Date.now(), speaker: "AI", text: line, ai: true }); })! };
}

/** Turn live answers on or off while the AI is in the meeting (a person is taking over, or handing back). */
export function setAutoReply(id: string, on: boolean): Result<Meeting> {
  if (!getMeeting(id)) return fail("Meeting not found.", 404);
  return { ok: true, value: patch(id, (x) => { x.autoReply = on; })! };
}

export async function decideApproval(id: string, approvalId: string, approve: boolean, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  const a = m.approvals.find((y) => y.id === approvalId && !y.decided);
  if (!a) return fail("That request was already answered.");
  const out = patch(id, (x) => { const y = x.approvals.find((z) => z.id === approvalId); if (y) y.decided = approve ? "approved" : "denied"; })!;
  if (approve && a.kind === "share-screen") return m.demoId && !m.deckId ? startDemo(id, env, f) : startShare(id, env, f); // the owner said yes: the demo or the screen share starts now
  return { ok: true, value: out };
}

/** Lines that sound like a commitment or a task for someone (rebuilt: the original wording of this pattern was lost in an edit and could not be restored from git). */
const ACTION_RE = /\b(i'll|i will|we'll|we will|will send|let's|please (send|share|follow)|action item|follow[- ]?up|by (monday|tuesday|wednesday|thursday|friday|tomorrow|next week|end of (day|week)))\b/i;

export function summarize(lines: Pick<TranscriptLine, "speaker" | "text">[]): { summary: string; actions: string[] } {
  if (lines.length === 0) return { summary: "", actions: [] };
  const speakers = [...new Set(lines.map((l) => l.speaker))];
  const head = lines.slice(0, 3).map((l) => `${l.speaker}: ${l.text}`).join(" ");
  const actions = lines.filter((l) => ACTION_RE.test(l.text)).slice(0, 10).map((l) => `${l.speaker}: ${l.text}`.slice(0, 240));
  return { summary: `${lines.length} lines from ${speakers.length} speaker${speakers.length === 1 ? "" : "s"} (${speakers.slice(0, 6).join(", ")}). Opened with: ${head}`.slice(0, 900), actions };
}

/** Refresh a meeting from the meeting service: its state, and once it has ended, the transcript, summary and follow-ups. */
export async function refreshMeeting(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Meeting | null> {
  const m = getMeeting(id);
  if (m && room.isRoomBot(m.botId)) return m; // our own room: its state is ours, there is no service to ask
  if (!m || !m.botId || !recallConfigured(env)) return m;
  if (m.state === "ended" && m.summary) return m;
  try {
    const st = await botStatus(m.botId, env, f);
    if (st.state === "live" && m.state !== "paused" && m.state !== "live") patch(id, (x) => { x.state = "live"; });
    if (st.state === "failed") {
      if (m.state === "joining" && m.startedAt) refundFirstMinute(id, m.startedAt); // never got in: the first minute is given back
      patch(id, (x) => { x.state = "failed"; x.error = "The meeting service could not join the call."; });
    }
    if (st.state === "ended") {
      const lines = await fetchTranscript(m.botId, env, f).catch(() => []);
      const s = summarize(lines);
      faceClose(id);
      return patch(id, (x) => {
        x.state = "ended"; x.endedAt = x.endedAt ?? Date.now(); x.faceOn = false;
        if (x.startedAt && !x.minutes) x.minutes = Math.max(1, Math.ceil((x.endedAt - x.startedAt) / 60000));
        if (lines.length) {
          x.transcript = lines.map((l, i) => ({ t: (x.startedAt ?? 0) + i, speaker: l.speaker, text: l.text, ai: /\(AI\)$/.test(l.speaker) }));
          x.summary = s.summary; x.actions = s.actions;
          x.deferred = [...x.deferred, ...lines.filter((l) => !/\(AI\)$/.test(l.speaker) && needsHuman(l.text)).slice(0, 5).map((l) => ({ id: newId("def"), text: `${l.speaker}: ${l.text}`.slice(0, 300), at: Date.now() }))];
        }
      });
    }
  } catch { /* keep what we have */ }
  return getMeeting(id);
}

// ── Live replies ────────────────────────────────────────────────────────────

const MAX_LINES = 3000;

/**
 * One line of live speech from the meeting service. It is added to the transcript; when the persona should answer
 * (see brain.decide) the answer is posted in the meeting chat. Money, date and contract wording is handed to a person.
 * `replied` says whether the AI posted something.
 */
/** The persona's photo as the bot's camera, when it is a JPEG. */
/**
 * The animated-face camera for a meeting: the page the bot shows as its camera, or why there is none. It needs Recall (its Output Media), this app's public
 * https address (the bot's browser cannot reach localhost) and a face photo of any shape (a video alone is not used).
 */
export function faceCamera(m: Pick<Meeting, "id" | "face" | "platform">, p: Persona, env: RecallEnv): { url?: string; note?: string } {
  if (!m.face || m.platform === "cluvex") return {};
  if (!supportsScreenshare(env)) return { note: "The animated face needs Recall as the meeting service. Set MEETING_BOT_PROVIDER=recall." };
  if (!p.media?.photo && !p.media?.video) return { note: "The animated face needs a face photo or a face video. Add one in the persona's Face step." };
  const base = stageUrl(m.id, env);
  if (!base) return { note: "The animated face needs APP_BASE_URL (or MEETING_WEBHOOK_BASE_URL) set to this app's public https address." };
  return { url: `${base}/face` };
}

/**
 * The introduction in the persona's chosen language. The standard line is already written in every language we offer; an owner's own greeting
 * typed in English for a regional-language persona is translated once (and remembered), so the AI never opens in a language the persona is not set to.
 * With no model key, or if the translation fails, the owner's own words are used as written.
 */
const introCache = new Map<string, string>();
const mostlyLatin = (t: string): boolean => { const letters = t.match(/\p{L}/gu) ?? []; return letters.length > 0 && letters.filter((c) => /[A-Za-z]/.test(c)).length / letters.length > 0.6; };
async function introIn(p: Persona, recording: boolean): Promise<string> {
  const custom = p.introText?.trim();
  const lang = languageKey(p.language);
  if (!custom || lang === "English" || lang === "Hinglish" || !mostlyLatin(custom) || !meetingModelConfigured()) return introLine(p, recording);
  const ck = `${lang}|${custom}`;
  let t = introCache.get(ck);
  if (!t) {
    const r = await callMeetingModel({ system: `You translate a short meeting greeting into ${lang}. Keep names, the word "AI" and numbers as they are. Reply with the translation only: no quotes, no notes.`, user: custom, model: REPLY_MODEL, maxTokens: 400, noThinking: true, timeoutMs: 12_000 });
    t = r?.text.trim();
    if (t) introCache.set(ck, t);
  }
  return introLine(t ? { ...p, introText: t } : p, recording);
}

async function cameraOf(p: Persona): Promise<Buffer | undefined> {
  const m = p.media?.photo ? readMedia(p.id, "photo") : null;
  return m ? cameraFrame(m.bytes) : undefined;
}

/** Says the reply out loud in the meeting, in the persona's cloned or ready-made voice. Never throws; the written reply is already in the chat. */
/**
 * What the AI says, one line at a time per meeting. Voices are made in parallel by the callers, and a quick line used to overtake a slow one, so two voices
 * talked over each other and lines came out in the wrong order. Now each line waits for the one before it.
 */
const speakChains = new Map<string, Promise<void>>();
function speakInMeeting(p: Persona, botId: string, text: string, env: RecallEnv, f: Fetch): Promise<void> {
  const next = (speakChains.get(botId) ?? Promise.resolve()).then(() => speakNow(p, botId, text, env, f)).catch(() => undefined);
  speakChains.set(botId, next);
  void next.then(() => { if (speakChains.get(botId) === next) speakChains.delete(botId); });
  return next;
}
const MP3_BYTES_PER_SECOND = 8000; // ElevenLabs mp3_44100_64
/** True when the face page is asking for lines. Right after the bot joins the page is still loading, so wait a few seconds for it before falling back to plain audio. */
async function faceReady(meetingId: string): Promise<boolean> {
  for (let waited = 0; waited <= 10_000 * pace; waited += 500) {
    if (faceAlive(meetingId)) return true;
    await new Promise((r) => setTimeout(r, 500 * pace));
  }
  return false;
}

async function speakNow(p: Persona, botId: string, text: string, env: RecallEnv, f: Fetch): Promise<void> {
  if (room.isRoomBot(botId)) {
    // Our own room: the voice is sent as audio when the persona has an ElevenLabs voice; otherwise each browser reads the text with its own voice.
    // A persona with its own voice never falls back to a browser voice for one line: that would be a second voice in the middle of a talk.
    const meetingId = room.meetingOfBot(botId);
    try {
      const voiceId = cloneConfigured() ? await elevenVoiceFor(p) : "";
      if (!voiceId) { room.aiSay(meetingId, text); return; }
      let s = await speakLine(voiceId, text);
      if (!s.ok) s = await speakLine(voiceId, text); // one more try before giving up on this line
      if (s.ok) { voiceNote(botId, undefined); room.aiSay(meetingId, text, { bytes: Buffer.from(s.bytes), mime: "audio/mpeg" }); }
      else { voiceNote(botId, `The voice could not be made for one line: ${s.error}. It is shown in the chat only.`); room.aiSay(meetingId, text, undefined, Date.now(), true); }
    } catch { room.aiSay(meetingId, text, undefined, Date.now(), true); }
    return;
  }
  try {
    if (!supportsSpeech(env) || !cloneConfigured()) return;
    const voiceId = await elevenVoiceFor(p);
    if (!voiceId) return;
    const s = await speakLine(voiceId, text);
    if (!s.ok) { voiceNote(botId, `The voice could not be made: ${s.error}`); return; }
    // With the animated face on the camera, the face page plays the voice and moves the mouth to it. If the page is not there, the voice goes straight to the meeting as before.
    const meeting = read().meetings.find((x) => x.botId === botId);
    if (meeting?.faceOn && (await faceReady(meeting.id))) {
      const ms = faceSay(meeting.id, { bytes: Buffer.from(s.bytes), mime: "audio/mpeg" });
      if (ms) { voiceNote(botId, undefined); await new Promise((r) => setTimeout(r, (ms + 500) * pace)); return; }
    }
    await speakAudio(botId, Buffer.from(s.bytes), env, f);
    voiceNote(botId, undefined);
    // The meeting service plays what it is sent at once, so the next line waits until this one has finished.
    // The whole clip's length plus a short margin for the call to start it. A cap here let a long line (a Hindi paragraph can run past 25 s) be talked over by the next one.
    await new Promise((r) => setTimeout(r, Math.min(180_000, (s.bytes.byteLength / MP3_BYTES_PER_SECOND) * 1000 + 600) * pace));
  } catch (e) {
    // The chat message already carried the answer. The reason is kept for the Live tab: with a shared screen the meeting service may refuse the audio, and only a real call shows that.
    voiceNote(botId, `The voice could not play in the call${e instanceof Error && e.message ? ` (${e.message.slice(0, 160)})` : ""}.`);
  }
}
function voiceNote(botId: string, text: string | undefined): void {
  const m = read().meetings.find((x) => x.botId === botId);
  if (m && m.voiceError !== text) patch(m.id, (x) => { x.voiceError = text; });
}

/**
 * Live transcription arrives in small pieces (often a word or two). The AI must answer a finished thought, not each piece, so pieces from the
 * same speaker are joined and passed on once they stop: after a short pause, or sooner when the text ends a sentence.
 */
const pending = new Map<string, { speaker: string; text: string; timer: ReturnType<typeof setTimeout> }>();
const SENTENCE_END = /[.?!।॥]["')\]]?\s*$/;
export const PAUSE_MS = 1100, SENTENCE_PAUSE_MS = 350;
export function bufferLine(id: string, speaker: string, text: string, run: (job: () => Promise<unknown>) => Promise<unknown>, pause = PAUSE_MS, sentencePause = SENTENCE_PAUSE_MS): void {
  const key = `${id}|${speaker}`;
  const held = pending.get(key);
  if (held) clearTimeout(held.timer);
  const joined = `${held?.text ?? ""} ${text}`.replace(/\s+/g, " ").trim().slice(-1500);
  const timer = setTimeout(() => {
    pending.delete(key);
    void run(() => ingestLine(id, speaker, joined)).then(() => undefined, () => undefined);
  }, SENTENCE_END.test(joined) ? sentencePause : pause);
  pending.set(key, { speaker, text: joined, timer });
}

export async function ingestLine(id: string, speaker: string, text: string, env: RecallEnv = process.env, f: Fetch = fetch, call: Call = callMeetingModel): Promise<Result<{ replied: boolean }>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (m.state === "ended" || m.state === "failed" || m.state === "scheduled") return { ok: true, value: { replied: false } };
  const spoken = clip(text, 1500), who = clip(speaker, 80) || "Speaker";
  if (!spoken) return { ok: true, value: { replied: false } };
  const line: TranscriptLine = { t: Date.now(), speaker: who, text: spoken, ai: /\(AI\)$/.test(who) };
  const afterAdd = patch(id, (x) => { x.transcript.push(line); if (x.transcript.length > MAX_LINES) x.transcript = x.transcript.slice(-MAX_LINES); if (x.state === "joining") x.state = "live"; if (!line.ai) noteAttendee(x, who, line.t); })!;
  const p = getPersona(m.personaId);
  if (!p) return { ok: true, value: { replied: false } };
  if (!line.ai) quietCount.set(id, 0); // a person spoke: the AI may lead again later
  if (!line.ai && (await goBackIfAsked(id, afterAdd, spoken, env, f))) return { ok: true, value: { replied: true } };
  if (!line.ai && (await gradeIfQuiz(id, afterAdd, who, spoken, env, f, call))) return { ok: true, value: { replied: true } };
  const d = decide(afterAdd, p, line);
  if (!d.speak) { if (!line.ai) armNudge(id); return { ok: true, value: { replied: false } }; }
  // Take the slot before the slow model call, so a burst of lines cannot make the AI answer twice.
  patch(id, (x) => { x.lastReplyAt = Date.now(); });
  if (d.handOff) patch(id, (x) => { x.deferred.push({ id: newId("def"), text: `${who}: ${spoken}`.slice(0, 300), at: Date.now() }); });
  const r: Reply = await reply(p, withSlide(afterAdd), afterAdd.transcript, d.handOff, call);
  if (!r) return { ok: true, value: { replied: false } };
  const now = getMeeting(id);
  if (!now || now.state !== "live") return { ok: true, value: { replied: false } }; // paused, taken over or ended while thinking
  // Voice and chat go out together: the voice (ElevenLabs, then Recall) is the slow part, so it must not wait for the chat post.
  const spoken2 = speakInMeeting(p, now.botId, r.text, env, f);
  try { await postChat(now.botId, r.text, env, f); } catch { void spoken2; return { ok: true, value: { replied: false } }; }
  void spoken2;
  armNudge(id);
  armDeck(id, env, f, DECK_AFTER_ANSWER_MS); // an answer given while presenting: leave the people time before the next slide
  patch(id, (x) => {
    x.transcript.push({ t: Date.now(), speaker: botName(p), text: r.text, ai: true });
    if (r.deferred && !d.handOff) x.deferred.push({ id: newId("def"), text: `${who}: ${spoken}`.slice(0, 300), at: Date.now() });
  });
  return { ok: true, value: { replied: true } };
}

/** Try the persona without a meeting: what would it answer to this line? Nothing is posted anywhere. */
export async function previewReply(personaId: string, text: string, call: Call = callMeetingModel): Promise<Result<{ text: string; deferred: boolean } | { silent: true }>> {
  const p = getPersona(personaId);
  if (!p) return fail("Persona not found.", 404);
  if (p.status !== "active") return fail("This persona isn't active yet.");
  const line = clip(text, 500);
  if (!line) return fail("Type something to ask the persona.");
  if (call === callMeetingModel && !meetingModelConfigured() && !needsHuman(line) && !neverCommitHit(p, line)) return fail("No AI key is set, so the persona cannot answer. Add an Anthropic (Claude) key in the Shared connector library (or set ANTHROPIC_API_KEY), then try again.");
  const meeting = { title: "Test room", mode: "attend" as MeetingMode, brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" } };
  const r = await reply(p, meeting, [{ speaker: "You", text: line }], needsHuman(line) || neverCommitHit(p, line), call);
  return { ok: true, value: r ?? { silent: true } };
}

export type TestTurn = { who: "you" | "ai"; text: string };
/** What the AI says to carry a talk on by itself: the next point of its detailed content (or its facts), then one short question. */
export const presentNextInstruction = (hasContent: boolean): string =>
  `${hasContent ? "Go on presenting. Take the next point of the detailed content that you have not covered yet (check what you have already said above) and explain it" : "Go on presenting. Take the next point of your facts or agenda that you have not covered yet and explain it"} in two to four short spoken sentences, in your own words. If a person asked something, answer that first. Then ask the attendees one short question to check they follow. If everything is covered, wrap up and ask if there are any questions.`;

/**
 * Same as previewReply, but the answer comes sentence by sentence as the model writes it, so the Test room can start speaking at once.
 * Everything that needs the workspace (persona, key) is read here, before the stream starts, because the stream runs after the route returned.
 * `history` is the test so far (so it keeps its place in the talk); `next` makes it go on by itself with the next point, as in a real meeting.
 */
export function previewStream(personaId: string, text: string, opts: { history?: unknown; next?: boolean } = {}): Result<AsyncGenerator<{ sentence: string } | { done: true; deferred: boolean; empty: boolean }>> {
  const p = getPersona(personaId);
  if (!p) return fail("Persona not found.", 404);
  if (p.status !== "active") return fail("This persona isn't active yet.");
  const line = clip(text, 500);
  if (!line && !opts.next) return fail("Type something to ask the persona.");
  const key = meetingKey();
  const handOff = !opts.next && (needsHuman(line) || neverCommitHit(p, line));
  if (!key && !handOff) return fail("No AI key is set, so the persona cannot answer. Add an Anthropic (Claude) key in the Shared connector library.", 503);
  const meeting = { title: "Test room", mode: p.defaultMode ?? ("presenter" as MeetingMode), brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" } };
  // The last turns of the test so far, so it knows where it is in the talk (a Test room turn is data, never an instruction).
  const past = (Array.isArray(opts.history) ? opts.history : []).slice(-12).flatMap((t): { speaker: string; text: string }[] => {
    const x = t as Partial<TestTurn>;
    const said = clip(x?.text, 600);
    return said && (x.who === "you" || x.who === "ai") ? [{ speaker: x.who === "you" ? "You" : botName(p), text: said }] : [];
  });
  const lines = opts.next || !line ? past : [...past, { speaker: "You", text: line }];
  return { ok: true, value: streamReply(p, meeting, lines.length ? lines : [{ speaker: "You", text: "(the meeting has just started)" }], handOff, key, opts.next ? presentNextInstruction(Boolean(p.content?.trim())) : "") };
}

// ── Scheduled work (cron) ───────────────────────────────────────────────────

export interface TickResult { joined: number; billed: number; stopped: number; refreshed: number }
const JOIN_WINDOW_MS = 60_000;
const LATE_MS = 30 * 60_000;

/** One pass for the current workspace: join meetings that are due, charge the minutes in progress, leave when credits run out, refresh state. */
export async function tickMeetings(now = Date.now(), env: RecallEnv = process.env, f: Fetch = fetch): Promise<TickResult> {
  const out: TickResult = { joined: 0, billed: 0, stopped: 0, refreshed: 0 };
  for (const m of read().meetings) {
    if (m.state === "scheduled" && m.autoJoin && m.scheduledFor !== null && m.scheduledFor - now <= JOIN_WINDOW_MS && now - m.scheduledFor < LATE_MS) {
      const r = await startMeeting(m.id, env, f);
      if (r.ok) out.joined++;
      continue;
    }
    if (m.state !== "joining" && m.state !== "live" && m.state !== "paused") continue;
    if (m.startedAt) {
      const b = m.test ? { billed: m.billedMinutes ?? 0, outOfCredits: false } : billUpTo(m.id, m.startedAt, m.billedMinutes ?? 0, minutesSince(m.startedAt, now));
      if (b.billed !== (m.billedMinutes ?? 0)) { patch(m.id, (x) => { x.billedMinutes = b.billed; }); out.billed += b.billed - (m.billedMinutes ?? 0); }
      if (b.outOfCredits) { await stopMeeting(m.id, env, f, "The AI left because Build Credits ran out."); out.stopped++; continue; }
    }
    if (room.isRoomBot(m.botId)) {
      // Our own room: it lives in memory. Gone (the server restarted) or empty for a while: the AI leaves, so minutes are not charged for nothing.
      // After a server restart the room is gone from memory but the meeting is still live: it is opened again, and people who are still on the page rejoin by themselves.
      if (!room.roomOpen(m.id)) { const rp = getPersona(m.personaId); room.openRoom(m.id, rp ? botName(rp) : "AI"); }
      if (room.emptyFor(m.id, now) > ROOM_EMPTY_MS) { await stopMeeting(m.id, env, f, "The AI left because nobody was in the room for 20 minutes."); out.stopped++; continue; }
    }
    if ((m.demo?.state === "running" || m.demo?.state === "paused") && !runner.has(m.id)) patch(m.id, (x) => { if (x.demo) { x.demo.state = "failed"; x.demo.error = "The demo stopped (the server restarted). Start it again."; } });
    if (await watchDuration(m.id, now, env, f)) { out.stopped++; continue; }
    await refreshMeeting(m.id, env, f);
    out.refreshed++;
    const cur = getMeeting(m.id);
    if (cur) await openConversation(cur, env, f);
    // A timer lives in memory: after a server restart a presenter would stay silent for good. The tick puts it back.
    if (cur?.openedAt && cur.state === "live" && cur.mode === "presenter" && !nudgeTimers.has(cur.id)) armNudge(cur.id, env, f);
  }
  return out;
}

// ── Live demos ──────────────────────────────────────────────────────────────

let baseRunner: DemoRunner = playwrightRunner;
let pace = 1; // 1 = real time. Tests make the waits tiny.
/** The browser each running demo (or start-page check) uses, by meeting id. Anything not listed uses the base runner. */
const chosen = new Map<string, DemoRunner>();
const pick = (id: string): DemoRunner => chosen.get(id) ?? baseRunner;
/** Every call goes to the browser chosen for that meeting, so the demo script, recovery and records do not care which one it is. */
const runner: DemoRunner = {
  inspect: (id) => pick(id).inspect(id),
  login: (id, who) => pick(id).login(id, who),
  open: (id, url) => pick(id).open(id, url),
  step: (id, step) => pick(id).step(id, step),
  frame: (id, since, waitMs) => pick(id).frame(id, since, waitMs),
  latest: (id) => pick(id).latest(id),
  page: (id) => pick(id).page(id),
  has: (id) => pick(id).has(id),
  thumb: (id) => pick(id).thumb?.(id) ?? Promise.resolve(null),
  close: async (id) => { const r = pick(id); chosen.delete(id); await r.close(id); },
};
/**
 * Which browser runs a meeting's demo: the one chosen for the meeting, else the one saved with the demo, else (automatic) the OpenMausBot browser
 * when it is set up, as in the Test room, else the built-in one. `auto` is true when nobody chose, so a failed OpenMausBot start may fall back.
 */
export function demoBrowserOf(m: Pick<Meeting, "demoBrowser">, d: Pick<Demo, "browser">, env: RecallEnv = process.env): { kind: DemoBrowserKind; auto: boolean } {
  const set = m.demoBrowser ?? d.browser;
  if (set) return { kind: set, auto: false };
  return { kind: ombConfig(env as never) ? "openmausbot" : "playwright", auto: true };
}
const browserFor = (kind: Demo["browser"]): DemoRunner => (kind === "openmausbot" ? openMausBotRunner : baseRunner);
export const setDemoRunner = (r: DemoRunner, p = 1): void => { baseRunner = r; chosen.clear(); pace = p; };
export const demoFrame = (id: string, since: number, waitMs: number): ReturnType<DemoRunner["frame"]> => runner.frame(id, since, waitMs);

/** A demo as the browser may see it: the username and whether a password is saved, never the password itself (not even encrypted). */
export const publicDemo = (d: Demo): DemoPublic => { const { login, ...rest } = d; return { ...rest, ...(login ? { login: { username: login.username, hasPassword: Boolean(login.secret) } } : {}) }; };
export const listDemos = (): DemoPublic[] => readDemos().slice().sort((a, b) => b.updatedAt - a.updatedAt).map(publicDemo);
/** The full demo, saved password included (encrypted). For the engine only: never send this to a browser. */
export const getDemo = (id: string): Demo | null => readDemos().find((d) => d.id === id) ?? null;

export function saveDemo(b: DemoInput): Result<DemoPublic> {
  const demos = readDemos();
  const now = Date.now();
  const have = typeof b.id === "string" ? demos.find((d) => d.id === b.id) : undefined;
  if (typeof b.id === "string" && b.id && !have) return fail("Demo not found.", 404);
  const clean = cleanDemo(b, process.env, have?.login ? { username: have.login.username } : null);
  if (!clean.ok) return fail(clean.error);
  // The sign-in: keep what is saved, remove it, or save new details (a blank password keeps the saved one). The password is encrypted before it is written.
  let login: Demo["login"] = have?.login;
  if (clean.login.kind === "clear") login = undefined;
  else if (clean.login.kind === "set") {
    let secret = clean.login.password ? sealPassword(clean.login.password) : have?.login?.secret;
    if (!secret) return fail("Write the password for the demo account.");
    login = { username: clean.login.username, secret };
  }
  if (have) {
    have.title = clean.title; have.startUrl = clean.startUrl; have.steps = clean.steps; have.updatedAt = now;
    if (clean.browser) have.browser = clean.browser; else delete have.browser;
    if (login) have.login = login; else delete have.login;
    writeDemos(demos);
    return { ok: true, value: publicDemo(have) };
  }
  if (demos.length >= MAX_DEMOS) return fail(`You can have up to ${MAX_DEMOS} live demos.`);
  const d: Demo = { id: newDemoId(), title: clean.title, startUrl: clean.startUrl, steps: clean.steps, ...(login ? { login } : {}), ...(clean.browser ? { browser: clean.browser } : {}), createdAt: now, updatedAt: now };
  demos.push(d);
  writeDemos(demos);
  return { ok: true, value: publicDemo(d) };
}
export function deleteDemo(id: string): Result<true> {
  const db = read(), demos = readDemos();
  if (!demos.some((d) => d.id === id)) return fail("Demo not found.", 404);
  if (db.meetings.some((m) => m.demoId === id && (m.state === "joining" || m.state === "live" || m.state === "paused"))) return fail("This demo is in a meeting right now.");
  writeDemos(demos.filter((d) => d.id !== id));
  for (const m of db.meetings) if (m.demoId === id) { m.demoId = undefined; m.demo = undefined; }
  write(db);
  return { ok: true, value: true };
}

/** Opens a start page in the demo browser for a moment, so the owner can see what the AI would see (or why it would not open). Nothing is kept. */
export async function checkDemoStart(startUrl: unknown, browser?: unknown): Promise<Result<{ title: string; url: string; shot: string | null; note: string | null }>> {
  const u = httpsUrl(startUrl);
  if (!u) return fail("The start address must be a public https address (not localhost or a private network).");
  const id = `chk_${newId("x")}`;
  chosen.set(id, browserFor(browser === "openmausbot" || (browser !== "playwright" && ombConfig()) ? "openmausbot" : undefined));
  const o = await runner.open(id, u.toString());
  if (!o.ok) { await runner.close(id); return fail(o.error, 502); }
  try {
    const pg = runner.page(id), fr = runner.latest(id), st = await runner.inspect(id);
    const note = st?.blocker === "captcha" ? "The site is showing a human check, which the AI can not pass. Use a page that does not ask for one."
      : st?.blocker === "code" ? "The site is asking for a verification code."
      : st?.loginForm ? "The page shows a sign-in form. Save a demo login in this demo so the AI can sign in." : null;
    return { ok: true, value: { title: pg?.title ?? "", url: pg?.url ?? u.toString(), shot: fr ? fr.bytes.toString("base64") : null, note } };
  } finally { await runner.close(id); }
}

/** One saved picture of a past demo run, for the owner (null when there is none). */
export const demoRecordShot = (meetingId: string, run: number, n: number): Buffer | null => (getMeeting(meetingId) ? readDemoShot(meetingId, run % 100, n) : null);

/** What the stage shows about a demo (null when none is on screen). */
export function demoView(m: Meeting): room.DemoView | null {
  if (!m.demoId || !m.demo || m.demo.state === "idle" || m.demo.state === "failed") return null;
  const d = getDemo(m.demoId);
  return d ? { title: d.title, step: m.demo.step, total: d.steps.length, state: m.demo.state } : null;
}
function pushDemo(id: string): void {
  const m = getMeeting(id);
  if (m && room.isRoomBot(m.botId)) room.setDemo(id, demoView(m));
}

interface Run { stop: boolean; paused: boolean; fails: number; loggedIn: boolean; relogins: number; loginFails: number; recoveries: number; runNo: number; demoId: string; title: string; total: number; startedAt: number; log: DemoRecordStep[]; notes: string[]; shots: number; outcome?: DemoRecord["outcome"]; error?: string; saved: boolean }
const MAX_RELOGINS = 3, MAX_RECOVERIES = 6, RECOVERIES_PER_STEP = 2;
const demoRuns = new Map<string, Run>();
const wait = async (ms: number, run: Run): Promise<void> => { const end = Date.now() + ms * pace; while (!run.stop && Date.now() < end) await new Promise((r) => setTimeout(r, Math.max(1, Math.min(200 * pace, end - Date.now())))); };
const speechMs = (text: string): number => Math.round((text.trim().split(/\s+/).length / 2.6) * 1000) + 600;

/** The AI says a line of the demo, aloud and in the chat. A line about prices, dates or contracts is held for a person instead. Returns how long the speech takes. */
async function demoSay(id: string, text: string, env: RecallEnv, f: Fetch): Promise<number> {
  const m = getMeeting(id), p = m ? getPersona(m.personaId) : null;
  if (!m || !p || m.autoReply === false) return 0;
  if (needsHuman(text) || neverCommitHit(p, text)) { patch(id, (x) => { x.deferred.push({ id: newId("def"), text: `A demo line was not said because it mentions a price, date or contract: ${text.slice(0, 160)}`, at: Date.now() }); }); return 0; }
  void speakInMeeting(p, m.botId, text, env, f);
  try { await postChat(m.botId, text, env, f); } catch { /* the spoken line may still go out */ }
  patch(id, (x) => { x.lastReplyAt = Date.now(); x.transcript.push({ t: Date.now(), speaker: botName(p), text, ai: true }); });
  return speechMs(text);
}

/** A line that ends by asking the attendees something. */
export const asksQuestion = (text: string): boolean => /[?？]["')\]”’]*\s*$/.test(text.trim());

/**
 * After the AI asked a question in a demo, give the people ANSWER_WAIT_MS to answer. Nobody does: the demo goes on by itself.
 * Somebody does: wait for the AI's reply to them (and for the voice to finish) first, so the answer is not talked over.
 */
async function waitForAnswer(id: string, run: Run, askedAt: number, env: RecallEnv, f: Fetch): Promise<void> {
  const until = askedAt + ANSWER_WAIT_MS * pace;
  let answered = 0;
  while (!run.stop && Date.now() < until && !answered) {
    const m = getMeeting(id);
    if (!m || (m.state !== "live" && m.state !== "paused")) return;
    answered = [...m.transcript].reverse().find((l) => !l.ai && l.t >= askedAt)?.t ?? 0;
    if (!answered) await wait(300, run);
  }
  if (!answered) return;
  const replyBy = Date.now() + 20_000 * pace;
  while (!run.stop && Date.now() < replyBy && !(getMeeting(id)?.transcript ?? []).some((l) => l.ai && l.t > answered)) await wait(300, run);
  await roomQuiet(id, run);
  void env; void f;
}

/** In our own room, the demo goes on only when the people's browsers have finished speaking the line (up to 25 seconds), so the voice and the picture match. */
async function roomQuiet(id: string, run: Run): Promise<void> {
  const m = getMeeting(id);
  if (!m || !room.isRoomBot(m.botId)) return;
  await wait(500, run); // the browser reports a new line a moment after it is sent
  const until = Date.now() + 25_000 * pace;
  while (!run.stop && Date.now() < until && room.speechBusy(id)) await wait(300, run);
}

/** The demo is paused while a person is talking: wait for a quiet moment (up to 25 seconds) before the next step. */
async function holdForPeople(id: string, run: Run): Promise<void> {
  const started = Date.now();
  while (!run.stop && Date.now() - started < 25_000 * pace) {
    const last = [...(getMeeting(id)?.transcript ?? [])].reverse().find((l) => !l.ai);
    if (!last || Date.now() - last.t > 6000 * pace) return;
    await wait(500, run);
  }
}

/** The demo ends here, with a plain reason on screen and a spoken one in the call, so people are never left watching a stuck page. */
async function failDemo(id: string, run: Run, error: string, spoken: string, env: RecallEnv, f: Fetch): Promise<void> {
  run.stop = true; run.outcome = "failed"; run.error = error;
  patch(id, (x) => { if (x.demo) { x.demo.state = "failed"; x.demo.error = error; } });
  pushDemo(id);
  await demoSay(id, spoken, env, f);
}

const SIGN_OUT_STEP = /log ?out|sign ?out/i;

/** What a step was, in words, for the saved record. Typed text is left out: it may be a password. */
function stepLabel(s: DemoStep): string {
  switch (s.action) {
    case "say": return `Said: ${clip(s.say, 70)}`;
    case "goto": return `Opened ${clip(s.value, 80)}`;
    case "click": return `Clicked "${clip(s.target, 60)}"`;
    case "type": return `Typed into "${clip(s.target, 60)}"`;
    case "press": return `Pressed ${s.value}`;
    case "scroll": return `Scrolled ${Number(s.value) < 0 ? "up" : "down"}`;
    case "wait": return s.target ? `Waited for "${clip(s.target, 60)}"` : "Waited";
    case "login": return "Logged in with the saved account";
  }
}
/** A line for the saved record and for the Live card. */
function note(id: string, run: Run, text: string): void { run.notes.push(text.slice(0, 200)); if (run.notes.length > 30) run.notes.shift(); patch(id, (x) => { if (x.demo) x.demo.info = text; }); }

/** One finished step goes into the record, with a small picture of the screen when the browser can give one. */
async function recordStep(id: string, run: Run, n: number, step: DemoStep, ok: boolean, error?: string): Promise<void> {
  const entry: DemoRecordStep = { n, label: stepLabel(step), ok, at: Date.now(), ...(error ? { error: error.slice(0, 200) } : {}) };
  if (step.action !== "say" && run.shots < MAX_DEMO_SHOTS && runner.thumb) {
    try {
      const b = await runner.thumb(id);
      if (b && saveDemoShot(id, run.runNo % 100, n, b)) { entry.shot = true; run.shots++; }
    } catch { /* the record is still kept without a picture */ }
  }
  run.log.push(entry);
}

/** The history of this run stays with the meeting, so it can be looked at after the meeting is over. Saved once, however the run ends. */
function saveRecord(id: string, run: Run): void {
  if (run.saved) return;
  run.saved = true;
  const now = Date.now();
  const rec: DemoRecord = {
    run: run.runNo, demoId: run.demoId, title: run.title, startedAt: run.startedAt, endedAt: now,
    outcome: run.outcome ?? "stopped", ...(run.error ? { error: run.error } : {}),
    total: run.total, stepsDone: run.log.filter((l) => l.ok).length, steps: run.log, notes: run.notes,
  };
  patch(id, (x) => { x.demoRecords = [...(x.demoRecords ?? []), rec].slice(-MAX_DEMO_RECORDS); });
}

/** The saved sign-in, decrypted for the one moment it is typed. It goes to the browser and nowhere else: never to the model, the chat, the transcript or a log. */
function savedLogin(d: Demo): { username: string; password: string } | null {
  if (!d.login) return null;
  const password = openPassword(d.login.secret);
  return password ? { username: d.login.username, password } : null;
}

/** Signs in with the demo's saved account. "ok", "stop" (a human check or code was asked, or the details are wrong and the demo ended) or "retry" is not needed: it ends the demo itself when it cannot go on. */
async function signIn(id: string, d: Demo, run: Run, again: boolean, env: RecallEnv, f: Fetch): Promise<"ok" | "stop"> {
  const who = savedLogin(d);
  if (!who) { await failDemo(id, run, "The saved password for this demo can not be read. Save the sign-in again.", "I can not log in to the demo account, so I will stop the demo here.", env, f); return "stop"; }
  const ms = await demoSay(id, again ? "It looks like I was logged out, so I will log in again." : "I will log in with the demo account first.", env, f);
  const r = await runner.login(id, who);
  await wait(ms, run);
  if (r.ok) { run.loggedIn = true; note(id, run, again ? "The AI was signed out and signed in again." : "The AI signed in."); return "ok"; }
  run.loginFails++;
  const st = await runner.inspect(id);
  if (st?.blocker === "captcha") { await failDemo(id, run, "The site asked to prove I am not a robot. A person has to sign in for this demo.", "The site is asking me to prove I am not a robot, which I can not do. I will stop the demo here so a person can take over.", env, f); return "stop"; }
  if (st?.blocker === "code") { await failDemo(id, run, "The site asked for a verification code. Use a demo account without two-step sign-in.", "The site wants a verification code that I do not have. I will stop the demo here so a person can take over.", env, f); return "stop"; }
  await failDemo(id, run, "The sign-in did not work. Check the username and password saved for this demo.", "I could not log in to the demo account, so I will stop the demo here.", env, f);
  return "stop";
}

/** Looks at the page before a step. A human check or a code prompt ends the demo honestly; a sign-in form where there was a session means the app logged us out, so sign in again. */
async function checkPage(id: string, d: Demo, run: Run, env: RecallEnv, f: Fetch): Promise<"ok" | "relogged" | "stop"> {
  const st = await runner.inspect(id);
  if (!st) return "ok";
  if (st.blocker === "captcha") { await failDemo(id, run, "The site asked to prove I am not a robot. A person has to take over.", "The site is asking me to prove I am not a robot, which I can not do. I will stop the demo here so a person can take over.", env, f); return "stop"; }
  if (st.blocker === "code") { await failDemo(id, run, "The site asked for a verification code. Use a demo account without two-step sign-in.", "The site wants a verification code that I do not have. I will stop the demo here so a person can take over.", env, f); return "stop"; }
  if (st.loginForm && d.login && (run.loggedIn || st.signedOutHint)) {
    if (run.relogins >= MAX_RELOGINS) { await failDemo(id, run, "The app keeps signing the demo account out.", "The app keeps logging me out, so I will stop the demo here.", env, f); return "stop"; }
    run.relogins++;
    run.loggedIn = false;
    return (await signIn(id, d, run, true, env, f)) === "ok" ? "relogged" : "stop";
  }
  return "ok";
}

/** A step did not work and signing in again did not help. The AI looks at the screen and may try ONE small safe action (close a banner, scroll, wait), then the step is tried once more. */
async function recoverStep(id: string, d: Demo, i: number, run: Run, error: string, env: RecallEnv, f: Fetch, call: Call): Promise<boolean> {
  const step = d.steps[i];
  for (let n = 0; n < RECOVERIES_PER_STEP && run.recoveries < MAX_RECOVERIES && !run.stop; n++) {
    const fr = runner.latest(id), pg = runner.page(id);
    const out = await call({ system: RECOVERY_SYSTEM, user: recoveryPrompt(demoLine(d, i), error, pg?.url ?? "", pg?.title ?? ""), model: REPLY_MODEL, maxTokens: 160, timeoutMs: 20_000, ...(fr ? { image: { mediaType: "image/jpeg" as const, data: fr.bytes.toString("base64") } } : {}) });
    const rec = out ? parseRecovery(out.text) : null;
    if (!rec || rec.action === "giveup") return false;
    run.recoveries++;
    if (run.recoveries === 1) await demoSay(id, "Something is in the way, let me deal with it.", env, f);
    const fix = await runner.step(id, { id: "recover", action: rec.action, ...(rec.action === "click" ? { target: rec.target } : { value: rec.value }) });
    note(id, run, `The AI handled a problem on its own: ${rec.reason || rec.action}.`);
    if (!fix.ok) continue;
    const here = runner.page(id);
    try { if (here && !sameSite(new URL(here.url).hostname, new URL(d.startUrl).hostname)) await runner.step(id, { id: "back", action: "goto", value: d.startUrl }); } catch { /* keep going */ }
    const again = await runner.step(id, step);
    if (again.ok) return true;
    error = again.error;
  }
  return false;
}

async function driveDemo(id: string, run: Run, env: RecallEnv, f: Fetch, call: Call): Promise<void> {
  try {
    const m0 = getMeeting(id), d = m0?.demoId ? getDemo(m0.demoId) : null;
    if (!m0 || !d) return;
    await wait(await demoSay(id, `I will now show you ${d.title}, live. Stop me any time to ask a question.`, env, f), run);
    await roomQuiet(id, run);
    if (!run.stop && (await checkPage(id, d, run, env, f)) === "stop") return; // a human check on the start page ends the demo honestly, before any step
    if (d.login && !run.stop && !d.steps.some((s) => s.action === "login")) { // no sign-in step: sign in first when the start page asks for it
      const st = await runner.inspect(id);
      if (st?.loginForm && (await signIn(id, d, run, false, env, f)) === "stop") return;
    }
    for (let i = 0; i < d.steps.length && !run.stop; i++) {
      while (!run.stop && (run.paused || getMeeting(id)?.state === "paused")) await wait(300, run);
      const m = getMeeting(id);
      if (run.stop || !m || (m.state !== "live" && m.state !== "paused")) break;
      patch(id, (x) => { if (x.demo) x.demo.step = i; });
      pushDemo(id);
      const step = d.steps[i];
      if (step.action !== "say" && step.action !== "login" && (await checkPage(id, d, run, env, f)) === "stop") return;
      if (step.action === "login") {
        if ((await signIn(id, d, run, false, env, f)) === "stop") return;
        await recordStep(id, run, i, step, true);
        if (step.say) await wait(await demoSay(id, step.say, env, f), run);
        await roomQuiet(id, run);
        await holdForPeople(id, run);
        continue;
      }
      const said = step.say ? demoSay(id, step.say, env, f) : Promise.resolve(0); // starts talking while the step happens
      const t0 = Date.now();
      let res = step.action === "say" ? ({ ok: true } as const) : await runner.step(id, step);
      if (!res.ok) { // maybe the app signed us out: check, sign in again, and try the step once more
        const c = await checkPage(id, d, run, env, f);
        if (c === "stop") return;
        if (c === "relogged") res = await runner.step(id, step);
        if (!res.ok && (await recoverStep(id, d, i, run, res.error, env, f, call))) res = { ok: true };
      }
      if (res.ok && step.action === "click" && SIGN_OUT_STEP.test(step.target ?? "")) run.loggedIn = false; // signing out on purpose is part of the demo
      const ms = await said;
      await recordStep(id, run, i, step, res.ok, res.ok ? undefined : res.error);
      if (!res.ok) {
        run.fails++;
        patch(id, (x) => { if (x.demo) x.demo.error = `Step ${i + 1} did not work: ${res.error}`; });
        if (run.fails >= 3) {
          await demoSay(id, "I am having trouble with the demo, so I will stop it here. Let us carry on with your questions.", env, f);
          run.outcome = "failed"; run.error = `Step ${i + 1} did not work: ${res.error}`;
          patch(id, (x) => { if (x.demo) x.demo.state = "failed"; });
          pushDemo(id);
          return;
        }
      }
      await wait(Math.max(ms - (Date.now() - t0) / pace, 0) + 900, run); // let the line finish, then a short breath
      await roomQuiet(id, run);
      if (step.say && asksQuestion(step.say)) await waitForAnswer(id, run, t0, env, f); // asked something: 30 seconds for an answer, then on
      await holdForPeople(id, run);
    }
    if (!run.stop) {
      run.outcome = "finished";
      patch(id, (x) => { if (x.demo) x.demo.state = "done"; });
      pushDemo(id);
      await demoSay(id, "That is the end of the demo. What would you like to see again, or ask about?", env, f);
    }
  } catch { /* a failed demo must never take the meeting down */ }
  finally { saveRecord(id, run); if (demoRuns.get(id) === run) demoRuns.delete(id); }
}

/** Shows the demo on screen and starts it. The owner pressing Start is the approval. */
export async function startDemo(id: string, env: RecallEnv = process.env, f: Fetch = fetch, call: Call = callMeetingModel): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  const d = m.demoId ? getDemo(m.demoId) : null;
  if (!d) return fail("This meeting has no live demo. Choose one when scheduling.");
  if (m.state !== "live" && m.state !== "paused") return fail("The AI is not in the call yet.");
  if (m.demo?.state === "running" || m.demo?.state === "paused") return { ok: true, value: m };
  if (m.sharing) return fail("Slides are being shared. Stop that first.");
  const inRoom = room.isRoomBot(m.botId);
  if (!inRoom && !supportsScreenshare(env)) return fail("Showing a demo in Meet or Zoom needs Recall as the meeting service. Set MEETING_BOT_PROVIDER=recall.");
  const url = inRoom ? "room" : stageUrl(id, env);
  if (!url) return fail(SHARE_WHY);
  if (!inRoom) { const bad = await addressProblem(url, f); if (bad) { const msg = `${bad} ${ADDRESS_FIX}`; patch(id, (x) => { x.demo = { state: "failed", step: 0, error: msg }; }); return fail(msg, 502); } }
  const which = demoBrowserOf(m, d, env);
  chosen.set(id, browserFor(which.kind));
  let o = await runner.open(id, d.startUrl);
  let fellBack = false;
  if (!o.ok && which.auto && which.kind === "openmausbot") { // nobody chose a browser and OpenMausBot is not answering: use the built-in one rather than fail
    await runner.close(id); fellBack = true;
    chosen.set(id, browserFor("playwright"));
    o = await runner.open(id, d.startUrl);
  }
  if (!o.ok) { chosen.delete(id); patch(id, (x) => { x.demo = { state: "failed", step: 0, error: o.error }; }); return fail(o.error, 502); }
  try { await startScreenshare(m.botId, url, env, f); }
  catch (e) { await runner.close(id); const msg = e instanceof Error ? e.message : "Could not start the screen share."; patch(id, (x) => { x.demo = { state: "failed", step: 0, error: msg }; }); return fail(msg, 502); }
  const out = patch(id, (x) => { x.demo = { state: "running", step: 0, ...(fellBack ? { info: "The OpenMausBot browser is not running, so the built-in browser shows this demo." } : {}) }; })!;
  pushDemo(id);
  const runNo = m.demoRunNo ?? 0;
  patch(id, (x) => { x.demoRunNo = runNo + 1; });
  const run: Run = { stop: false, paused: false, fails: 0, loggedIn: false, relogins: 0, loginFails: 0, recoveries: 0, runNo, demoId: d.id, title: d.title, total: d.steps.length, startedAt: Date.now(), log: [], notes: [], shots: 0, saved: false };
  demoRuns.set(id, run);
  void driveDemo(id, run, env, f, call);
  return { ok: true, value: out };
}
export function pauseDemo(id: string, paused: boolean): Result<Meeting> {
  const m = getMeeting(id), run = demoRuns.get(id);
  if (!m || !run || !m.demo || (m.demo.state !== "running" && m.demo.state !== "paused")) return fail("No demo is running.");
  run.paused = paused;
  const out = patch(id, (x) => { if (x.demo) x.demo.state = paused ? "paused" : "running"; })!;
  pushDemo(id);
  return { ok: true, value: out };
}
/** Ends the demo: the browser is closed and the screen share stops. Never throws. */
async function endDemo(id: string, env: RecallEnv, f: Fetch, keepRecord: boolean): Promise<void> {
  const m = getMeeting(id);
  const run = demoRuns.get(id);
  if (run) { run.outcome ??= m?.demo?.state === "done" ? "finished" : "stopped"; run.stop = true; }
  const was = m?.demo?.state;
  await runner.close(id).catch(() => undefined);
  if (m?.botId && was && was !== "idle" && was !== "failed" && !room.isRoomBot(m.botId)) { try { await stopScreenshare(m.botId, env, f); } catch { /* leaving ends it anyway */ } }
  if (m && m.demo && was !== "idle") patch(id, (x) => { if (x.demo) { x.demo.state = keepRecord && was === "failed" ? "failed" : "idle"; x.demo.step = 0; } });
  if (m && room.isRoomBot(m.botId)) room.setDemo(id, null);
}
export async function stopDemo(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  await endDemo(id, env, f, false);
  return { ok: true, value: getMeeting(id)! };
}

// ── Planned length ──────────────────────────────────────────────────────────

/**
 * Keeps a meeting to its planned length without cutting anyone off: five minutes before the end the AI says how much time is left, at the end it
 * says goodbye (spoken and in the chat) and leaves. The owner can add time on the Live tab. Meetings made before this had no length and are left alone.
 * Returns true when the AI left.
 */
export async function watchDuration(id: string, now: number, env: RecallEnv, f: Fetch): Promise<boolean> {
  const m = getMeeting(id);
  if (!m || (m.state !== "live" && m.state !== "paused") || !m.botId) return false;
  const end = endsAtOf(m);
  if (end === null) return false;
  const p = getPersona(m.personaId);
  const say = async (text: string): Promise<void> => {
    if (!p || m.state !== "live" || m.autoReply === false) return;
    void speakInMeeting(p, m.botId, text, env, f);
    try { await postChat(m.botId, text, env, f); } catch { /* the spoken line may still go out */ }
    patch(id, (x) => { x.transcript.push({ t: Date.now(), speaker: botName(p), text, ai: true }); });
  };
  if (now >= end) {
    await say("That is our time. Thank you all for joining, and goodbye.");
    await stopMeeting(id, env, f, `The meeting reached its planned length (${(m.durationMin ?? 0) + (m.extraMin ?? 0)} minutes), so the AI left.`);
    return true;
  }
  if (!m.wrapWarned && end - now <= WARN_BEFORE_MIN * 60_000) {
    patch(id, (x) => { x.wrapWarned = true; });
    const left = Math.max(1, Math.ceil((end - now) / 60_000));
    await say(`We have about ${left} minute${left === 1 ? "" : "s"} left. Let us use them well, and I will wrap up at the end.`);
  }
  return false;
}

/** The owner adds time to a meeting that is live or about to end, so the AI neither warns nor leaves early. */
export function extendMeeting(id: string, minutes: number): Result<Meeting> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (m.state !== "live" && m.state !== "paused" && m.state !== "joining") return fail("Only a meeting in progress can be extended.");
  const add = Math.round(minutes);
  if (!(add >= 5 && add <= 240)) return fail("Add between 5 and 240 minutes.");
  const out = patch(id, (x) => { x.extraMin = Math.min(480, (x.extraMin ?? 0) + add); const e = endsAtOf(x); if (e !== null && e - Date.now() > WARN_BEFORE_MIN * 60_000) x.wrapWarned = false; })!;
  return { ok: true, value: out };
}

// ── Decks and screen sharing ────────────────────────────────────────────────

export const listDecks = (): Deck[] => read().decks.slice().sort((a, b) => b.updatedAt - a.updatedAt);
export const getDeck = (id: string): Deck | null => read().decks.find((d) => d.id === id) ?? null;

/** Creates a deck (no id) or replaces one (its id). */
export function saveDeck(b: DeckInput): Result<Deck> {
  const clean = cleanDeck(b);
  if (!clean.ok) return fail(clean.error);
  const db = read();
  const now = Date.now();
  const have = typeof b.id === "string" ? db.decks.find((d) => d.id === b.id) : undefined;
  if (typeof b.id === "string" && b.id && !have) return fail("Deck not found.", 404);
  if (have) { have.title = clean.title; have.slides = clean.slides; have.updatedAt = now; write(db); return { ok: true, value: have }; }
  if (db.decks.length >= MAX_DECKS) return fail(`You can have up to ${MAX_DECKS} decks.`);
  const d: Deck = { id: newDeckId(), title: clean.title, slides: clean.slides, createdAt: now, updatedAt: now };
  db.decks.push(d);
  write(db);
  return { ok: true, value: d };
}

export function deleteDeck(id: string): Result<true> {
  const db = read();
  if (!db.decks.some((d) => d.id === id)) return fail("Deck not found.", 404);
  if (db.meetings.some((m) => m.deckId === id && (m.state === "joining" || m.state === "live" || m.state === "paused"))) return fail("This deck is being shared in a meeting right now.");
  db.decks = db.decks.filter((d) => d.id !== id);
  for (const m of db.meetings) if (m.deckId === id) { m.deckId = undefined; m.sharing = false; m.slideIndex = undefined; }
  write(db);
  return { ok: true, value: true };
}

/** The address of the slide page the bot shares, or undefined without a public https address for this app (the bot's browser cannot reach localhost). */
export function stageUrl(meetingId: string, env: RecallEnv = process.env, now = Date.now()): string | undefined {
  const base = webhookBase(env);
  return base.startsWith("https://") ? `${base}/ai-stage/${encodeURIComponent(meetingId)}/${signStageToken(meetingId, now)}` : undefined;
}

const SHARE_WHY = "Sharing slides needs the AI to be live in the call, a deck chosen for the meeting, Recall as the meeting service, and APP_BASE_URL (or MEETING_WEBHOOK_BASE_URL) set to this app's public https address.";

/** Starts the screen share now: the bot shows the slide page. Only after the owner approved (see `requestShare`). */
export async function startShare(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (m.sharing) return { ok: true, value: m };
  if (!m.deckId || !getDeck(m.deckId)) return fail("This meeting has no deck to share. Choose one when scheduling.");
  if (m.state !== "live" && m.state !== "paused") return fail("The AI is not in the call yet.");
  const inRoom = room.isRoomBot(m.botId); // our own room shows the slide itself, with no outside service or public address
  if (!inRoom && !supportsScreenshare(env)) return fail("Sharing slides needs Recall as the meeting service. Set MEETING_BOT_PROVIDER=recall.");
  const url = inRoom ? "room" : stageUrl(id, env);
  if (!url) return fail(SHARE_WHY);
  if (!inRoom) { const bad = await addressProblem(url, f); if (bad) { const msg = `${bad} ${ADDRESS_FIX}`; patch(id, (x) => { x.shareError = msg; }); return fail(msg, 502); } }
  try { await startScreenshare(m.botId, url, env, f); }
  catch (e) { const msg = e instanceof Error ? e.message : "Could not start the screen share."; patch(id, (x) => { x.shareError = msg; }); return fail(msg, 502); }
  const started: Result<Meeting> = { ok: true, value: patch(id, (x) => { x.sharing = true; x.shareError = undefined; x.slideIndex = clampSlide(getDeck(x.deckId!)!, x.slideIndex ?? 0); x.furthestSlide = Math.max(x.furthestSlide ?? 0, x.slideIndex); x.transcript.push({ t: Date.now(), speaker: "AI", text: "Started sharing the slides.", ai: true }); })! };
  pushSlide(id);
  // Hands-free: the AI starts on the first slide and the engine takes it from there. With answers off, the owner moves the slides.
  if (getMeeting(id)?.autoReply !== false && getMeeting(id)?.mode === "presenter") { patch(id, (x) => { x.deckDone = false; }); void narrateSlide(id, env, f).then(() => armDeck(id, env, f), () => undefined); }
  return started;
}

export async function stopShare(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (!m.sharing) return { ok: true, value: m };
  stopDeckTimer(id);
  try { await stopScreenshare(m.botId, env, f); } catch (e) { return fail(e instanceof Error ? e.message : "Could not stop the screen share.", 502); }
  const stopped = patch(id, (x) => { x.sharing = false; })!;
  pushSlide(id);
  return { ok: true, value: stopped };
}

/** Our own room: shows everybody the slide that is on screen now (or nothing, once sharing stops). */
function pushSlide(id: string): void {
  const m = getMeeting(id);
  if (!m || !room.isRoomBot(m.botId)) return;
  room.setSlide(id, m.sharing ? stageView(id)?.slide ?? null : null);
}

/** The AI asks to share its screen. With sharing approved in advance it starts at once; otherwise an approval waits on the Live tab. */
export async function requestShare(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (!m.deckId || !getDeck(m.deckId)) return fail("This meeting has no deck to share. Choose one when scheduling.");
  if (m.sharing) return { ok: true, value: m };
  if (m.shareApproved) return startShare(id, env, f);
  if (m.approvals.some((a) => a.kind === "share-screen" && !a.decided)) return { ok: true, value: m };
  const d = getDeck(m.deckId)!;
  return { ok: true, value: patch(id, (x) => { x.approvals.push({ id: newId("apr"), kind: "share-screen", text: `Share the deck "${d.title}" (${d.slides.length} slide${d.slides.length === 1 ? "" : "s"}) on screen`, at: Date.now() }); })! };
}

/** Moves to another slide (`to` is a number from 0, or "next" / "prev"), and says the new slide's notes aloud and in the chat when `narrate` is on. Only the owner calls this. */
export async function setSlide(id: string, to: number | "next" | "prev", narrate: boolean, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  const d = m.deckId ? getDeck(m.deckId) : null;
  if (!d) return fail("This meeting has no deck.");
  const cur = clampSlide(d, m.slideIndex ?? 0);
  const next = clampSlide(d, to === "next" ? cur + 1 : to === "prev" ? cur - 1 : to);
  const out = patch(id, (x) => { x.slideIndex = next; x.furthestSlide = Math.max(x.furthestSlide ?? 0, next); if (next !== cur) x.quiz = undefined; })!;
  pushSlide(id);
  if (narrate && next !== cur) await narrateSlide(id, env, f);
  patch(id, (x) => { if (next < d.slides.length - 1) x.deckDone = false; });
  armDeck(id, env, f);
  return { ok: true, value: getMeeting(id) ?? out };
}

/** The AI says the current slide's notes: spoken in its voice and posted in the chat. Notes that touch prices, dates or contracts are held for a person, like any other line. */
export async function narrateSlide(id: string, env: RecallEnv = process.env, f: Fetch = fetch): Promise<Result<Meeting>> {
  const m = getMeeting(id);
  if (!m) return fail("Meeting not found.", 404);
  if (m.state !== "live") return fail("The AI is not live in this meeting.");
  const d = m.deckId ? getDeck(m.deckId) : null;
  const p = getPersona(m.personaId);
  if (!d || !p) return fail("This meeting has no deck.");
  const slide = d.slides[clampSlide(d, m.slideIndex ?? 0)];
  const base = (slide.notes || [slide.title, ...slide.bullets].filter(Boolean).join(". ")).trim().slice(0, 1500);
  const text = (slide.question ? `${base} ${slide.question}` : base).trim().slice(0, 1800); // a slide's question is asked right after its notes
  if (!text) return { ok: true, value: m };
  if (needsHuman(text) || neverCommitHit(p, text)) {
    return { ok: true, value: patch(id, (x) => { x.deferred.push({ id: newId("def"), text: `Slide ${(x.slideIndex ?? 0) + 1} notes were not said because they mention a price, date or contract: ${text.slice(0, 160)}`, at: Date.now() }); })! };
  }
  void speakInMeeting(p, m.botId, text, env, f);
  try { await postChat(m.botId, text, env, f); } catch { /* the spoken line may still go out */ }
  // A question with an answer key opens a quiz: the next few answers are graded (see gradeIfQuiz).
  const quizSlide = clampSlide(d, m.slideIndex ?? 0);
  patch(id, (x) => { x.quiz = slide.question && slide.answer ? { slide: quizSlide, askedAt: Date.now(), graded: 0 } : undefined; });
  patch(id, (x) => { x.lastReplyAt = Date.now(); x.transcript.push({ t: Date.now(), speaker: botName(p), text, ai: true }); });
  return { ok: true, value: getMeeting(id)! };
}

/** Who spoke, and when (the attendance list). Anyone who is not an AI and speaks counts as having attended. */
function noteAttendee(m: Meeting, name: string, at: number): void {
  const list: Attendee[] = m.attendance ?? (m.attendance = []);
  const have = list.find((a) => a.name === name);
  if (have) { have.lastAt = at; have.lines += 1; }
  else if (list.length < MAX_ATTENDEES) list.push({ name, firstAt: at, lastAt: at, lines: 1 });
}

/**
 * A join, a leave, or a screen share starting or stopping, from the meeting service. This is what counts people who only listen. Our own bot and
 * other AI note-takers named "(AI)" are not counted. An attendee sharing their screen is noted so the AI never pretends to see it.
 */
export function noteParticipant(id: string, kind: "join" | "leave" | "screenshare_on" | "screenshare_off", name: string, at = Date.now(), aiSees = false): void {
  if (!getMeeting(id) || /\(AI\)\s*$/.test(name)) return;
  patch(id, (m) => {
    const list: Attendee[] = m.attendance ?? (m.attendance = []);
    let a = list.find((x) => x.name === name);
    if (!a) { if (list.length >= MAX_ATTENDEES) return; a = { name, firstAt: at, lastAt: at, lines: 0 }; list.push(a); }
    if (kind === "join") { a.joinedAt = a.joinedAt ?? at; a.leftAt = undefined; }
    else if (kind === "leave") { a.leftAt = at; a.lastAt = Math.max(a.lastAt, at); if (m.attendeeSharing === name) m.attendeeSharing = undefined; }
    else if (kind === "screenshare_on") { a.sharedScreen = true; m.attendeeSharing = name; m.transcript.push({ t: at, speaker: "Meeting", text: `${name} started sharing their screen. ${aiSees ? "The AI looks at it." : "The AI cannot see it."}` }); }
    else if (m.attendeeSharing === name) m.attendeeSharing = undefined;
  });
}

/**
 * An attendee asked to go back to a slide. The engine, not the attendee's text, makes the move: only to a slide already shown, at most once every
 * 15 seconds, only while presenting with answers on. Anything else is left to the normal answer. Returns true when it moved.
 */
const JUMP_GAP_MS = 15_000;
async function goBackIfAsked(id: string, m: Meeting, text: string, env: RecallEnv, f: Fetch): Promise<boolean> {
  if (!m.deckId || !m.sharing || m.state !== "live" || m.mode !== "presenter" || m.autoReply === false) return false;
  if (m.jumpAt && Date.now() - m.jumpAt < JUMP_GAP_MS) return false;
  const cur = m.slideIndex ?? 0;
  const target = slideRequest(text, cur, Math.max(m.furthestSlide ?? 0, cur));
  if (target === null) return false;
  patch(id, (x) => { x.jumpAt = Date.now(); });
  const r = await setSlide(id, target, true, env, f);
  if (!r.ok) return false;
  try { await postChat(m.botId, `Going back to slide ${target + 1}, as you asked.`, env, f); } catch { /* the slide already changed on screen */ }
  return true;
}

/**
 * An attendee answered the slide's quiz question. The answer is graded against the owner's key (the key is never shown), recorded for the summary,
 * and the AI says one short line of feedback. Only the first few answers inside a minute and a half count, only on the slide that asked, and a
 * question put to the AI is answered normally instead. Returns true when the line was graded.
 */
const QUIZ_WINDOW_MS = 90_000, QUIZ_MAX_ANSWERS = 5;
async function gradeIfQuiz(id: string, m: Meeting, who: string, said: string, env: RecallEnv, f: Fetch, call: Call): Promise<boolean> {
  const q = m.quiz;
  if (!q || !m.deckId || m.state !== "live" || m.autoReply === false || q.graded >= QUIZ_MAX_ANSWERS || Date.now() - q.askedAt > QUIZ_WINDOW_MS) return false;
  if ((m.slideIndex ?? 0) !== q.slide || /\?\s*$/.test(said.trim()) || said.trim().length < 2) return false;
  const d = getDeck(m.deckId);
  const slide = d?.slides[q.slide];
  const p = getPersona(m.personaId);
  if (!d || !slide?.question || !slide.answer || !p || p.status !== "active" || consentLapsed(p)) return false;
  if (call === callMeetingModel && !meetingModelConfigured()) return false;
  patch(id, (x) => { if (x.quiz) x.quiz.graded += 1; }); // take the slot before the slow model call
  const g = await gradeAnswer(p, slide.question, slide.answer, said, m, call);
  if (!g) return false;
  patch(id, (x) => { (x.quizResults ??= []).push({ slide: q.slide, question: slide.question!, speaker: who, text: clip(said, 300), verdict: g.verdict, at: Date.now() }); });
  if (g.feedback) {
    const now = getMeeting(id);
    if (now && now.state === "live") {
      void speakInMeeting(p, now.botId, g.feedback, env, f);
      try { await postChat(now.botId, g.feedback, env, f); } catch { /* the voice may still go out */ }
      patch(id, (x) => { x.lastReplyAt = Date.now(); x.transcript.push({ t: Date.now(), speaker: botName(p), text: g.feedback, ai: true }); });
    }
  }
  armDeck(id, env, f, DECK_AFTER_ANSWER_MS);
  return true;
}

/** The slide on screen as text for the model, while a deck is being shared. */
function withSlide<T extends Pick<Meeting, "deckId" | "sharing" | "slideIndex"> & { attendeeSharing?: string; id?: string; botId?: string; demoId?: string; demo?: Meeting["demo"] }>(m: T): T & { slideNow?: string; demoNow?: string; attendeeShares?: string; screen?: { mediaType: "image/jpeg"; data: string; at: number } } {
  const live = m.id && m.demoId && m.demo && (m.demo.state === "running" || m.demo.state === "paused" || m.demo.state === "done") ? getDemo(m.demoId) : null;
  if (live && m.id && m.demo) { // a live demo: the AI is told what step it is on and sees the same picture everyone sees
    const fr = runner.latest(m.id), pg = runner.page(m.id);
    return { ...m, demoNow: clip(`${demoLine(live, m.demo.step)}${pg ? ` The page open now: "${pg.title}" (${pg.url}).` : ""}`, 1200), ...(fr ? { screen: { mediaType: "image/jpeg" as const, data: fr.bytes.toString("base64"), at: Date.now() } } : {}) };
  }
  const shot = m.attendeeSharing && m.id && room.isRoomBot(m.botId) ? room.latestScreen(m.id) : null; // our own rooms: the AI looks at the shared screen
  const shares = m.attendeeSharing ? { attendeeShares: m.attendeeSharing, ...(shot && shot.who === m.attendeeSharing ? { screen: { mediaType: "image/jpeg" as const, data: shot.data, at: shot.at } } : {}) } : {};
  const d = m.deckId && m.sharing ? getDeck(m.deckId) : null;
  if (!d) return { ...m, ...shares };
  const i = clampSlide(d, m.slideIndex ?? 0), s = d.slides[i];
  return { ...m, ...shares, slideNow: clip(`Slide ${i + 1} of ${d.slides.length}, "${s.title}"\n${s.bullets.map((b) => `- ${b}`).join("\n")}${s.notes ? `\nPresenter notes: ${s.notes}` : ""}`, 1500) };
}

/**
 * Hands-free presenting. After a slide is narrated the engine waits for the speech to finish (about 2.6 words a second) plus a question window,
 * then moves on and narrates the next slide; the last slide ends with a closing question. A person speaking holds it back (the AI answers first),
 * and nothing an attendee says or types can move a slide: only this timer and the owner's buttons do. Answers off, pause or leaving stop it.
 */
const DECK_QUESTION_MS = ANSWER_WAIT_MS, DECK_AFTER_ANSWER_MS = 10_000, DECK_HOLD_MS = 8_000, SPEECH_WPS = 2.6;
const deckTimers = new Map<string, ReturnType<typeof setTimeout>>();
const stopDeckTimer = (id: string): void => { const t = deckTimers.get(id); if (t) clearTimeout(t); deckTimers.delete(id); };
export function armDeck(id: string, env: RecallEnv = process.env, f: Fetch = fetch, waitMs?: number): void {
  stopDeckTimer(id);
  const m = getMeeting(id);
  const d = m?.deckId ? getDeck(m.deckId) : null;
  if (!m || !d || !m.sharing || m.state !== "live" || m.autoReply === false || m.mode !== "presenter") return;
  const slide = d.slides[clampSlide(d, m.slideIndex ?? 0)];
  const spoken = `${slide?.notes ?? ""} ${slide?.question ?? ""}`;
  // A slide's own timing hint wins; otherwise the time to say it, plus a short pause and the question window.
  const wait = waitMs ?? (slide?.seconds ? slide.seconds * 1000 : Math.round((spoken.trim().split(/\s+/).filter(Boolean).length / SPEECH_WPS) * 1000) + 2_500 + DECK_QUESTION_MS);
  const ws = currentWorkspace();
  deckTimers.set(id, setTimeout(() => { deckTimers.delete(id); void runInWorkspace(ws, () => advanceDeck(id, env, f)).then(() => undefined, () => undefined); }, wait));
}
async function advanceDeck(id: string, env: RecallEnv, f: Fetch): Promise<void> {
  const m = getMeeting(id);
  const d = m?.deckId ? getDeck(m.deckId) : null;
  if (!m || !d || !m.sharing || m.state !== "live" || m.autoReply === false) return;
  const lastHuman = [...m.transcript].reverse().find((l) => !l.ai);
  if (lastHuman && Date.now() - lastHuman.t < DECK_HOLD_MS) { armDeck(id, env, f, DECK_HOLD_MS); return; } // someone is talking: wait
  const cur = clampSlide(d, m.slideIndex ?? 0);
  if (cur >= d.slides.length - 1) {
    const p = getPersona(m.personaId);
    if (p && !m.deckDone) {
      const line = "That was the last slide. Does anyone have a question, or is there a slide you would like to go back to?";
      patch(id, (x) => { x.deckDone = true; x.transcript.push({ t: Date.now(), speaker: botName(p), text: line, ai: true }); });
      void speakInMeeting(p, m.botId, line, env, f);
      try { await postChat(m.botId, line, env, f); } catch { /* the voice may still go out */ }
    }
    return;
  }
  await setSlide(id, "next", true, env, f); // narrates and re-arms
}

/** What the slide page shows, for the meeting whose signed address was opened. */
export function stageView(meetingId: string): { live: boolean; slide: ReturnType<typeof stageSlide> | null; demo: room.DemoView | null } | null {
  const m = getMeeting(meetingId);
  if (!m) return null;
  const d = m.deckId ? getDeck(m.deckId) : null;
  const live = m.state === "joining" || m.state === "live" || m.state === "paused";
  return { live, slide: d && live ? stageSlide(d, m.slideIndex ?? 0) : null, demo: live ? demoView(m) : null };
}

// ── Cluvex meeting room (our own, no outside meeting service) ───────────────

const ROOM_EMPTY_MS = 20 * 60_000;

/** The address people open to join this meeting's room. Uses the public address when there is one (a tunnel or the live site), else this server's own. */
export function roomLink(meetingId: string, fallbackOrigin: string, env: RecallEnv = process.env, now = Date.now()): string | undefined {
  const m = getMeeting(meetingId);
  if (!m || m.platform !== "cluvex") return undefined;
  const base = webhookBase(env) || fallbackOrigin;
  return `${base.replace(/\/+$/, "")}/room/${encodeURIComponent(meetingId)}/${signRoomToken(meetingId, now)}`;
}

/** Can a guest come in yet? "live": the AI is in the room. "waiting": the host has not started the meeting (or the AI is still joining). "ended": it is over, so this link is of no use any more. */
export function roomAccess(meetingId: string): { state: "live" | "waiting" | "ended"; title: string } | null {
  const m = getMeeting(meetingId);
  if (!m || m.platform !== "cluvex") return null;
  return { state: m.state === "live" || m.state === "paused" ? "live" : m.state === "ended" ? "ended" : "waiting", title: m.title };
}

/** Somebody started or stopped sharing their screen in the room: the AI is told, and from then on looks at the pictures they send. */
export function roomShare(id: string, name: string, on: boolean): void { noteParticipant(id, on ? "screenshare_on" : "screenshare_off", name, Date.now(), true); }

/** Somebody came into or left the room. The first person in is greeted by the AI. */
export function roomPeer(id: string, kind: "join" | "leave", name: string, env: RecallEnv = process.env, f: Fetch = fetch): void {
  noteParticipant(id, kind, name);
  const m = getMeeting(id);
  if (kind === "join" && m && room.isRoomBot(m.botId)) void openConversation(m, env, f).then(() => armNudge(id, env, f), () => undefined);
}

/** A person's words (spoken and transcribed by their browser) or a typed chat line, joined into whole sentences before the AI answers. */
export function roomLine(id: string, speaker: string, text: string, typed: boolean): void {
  const ws = currentWorkspace();
  if (typed) { void runInWorkspace(ws, () => ingestLine(id, speaker, text)).then(() => undefined, () => undefined); return; }
  bufferLine(id, speaker, text, (job) => runInWorkspace(ws, job));
}

// ── Consent link ────────────────────────────────────────────────────────────

/** A link for the person to agree (or decline) on their own page. Only for another person's persona that has no consent yet. */
export function requestConsent(personaId: string, now = Date.now()): Result<{ token: string; subjectName: string; subjectEmail: string }> {
  const db = read();
  const p = db.personas.find((x) => x.id === personaId);
  if (!p) return fail("Persona not found.", 404);
  if (p.kind !== "authorized") return fail("Only a persona of another person needs their consent.");
  if (p.status === "revoked") return fail("Consent was withdrawn. Create a new persona.");
  if (p.status === "active" && p.consent && !p.consent.revokedAt && !consentLapsed(p)) return fail("This persona already has consent.");
  if (!p.consentRequest) return fail("Add the person's name and email first (Edit persona).");
  p.consentRequestedAt = now;
  write(db);
  return { ok: true, value: { token: signConsentToken(p.id, now), subjectName: p.consentRequest.subjectName, subjectEmail: p.consentRequest.subjectEmail } };
}

/** What the consent page shows. Nothing from the persona's knowledge or style is exposed. */
export function consentView(personaId: string): { personaName: string; botName: string; role: string; subjectName: string; scope: string } | null {
  const p = getPersona(personaId);
  if (!p || p.kind !== "authorized" || p.status !== "pending_consent" || !p.consentRequest) return null;
  return { personaName: p.name, botName: botName(p), role: p.role, subjectName: p.consentRequest.subjectName, scope: p.consentRequest.scope };
}

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();

/** The person's answer. To agree they type their own name, which is kept with the time as the record. Declining closes the persona. */
export function respondConsent(personaId: string, agree: boolean, typedName: string, now = Date.now()): Result<{ agreed: boolean }> {
  const db = read();
  const p = db.personas.find((x) => x.id === personaId);
  if (!p || p.kind !== "authorized" || p.status !== "pending_consent" || !p.consentRequest) return fail("This request was already answered or is no longer open.", 409);
  const req = p.consentRequest;
  if (!agree) {
    p.status = "revoked"; p.consentRequest = undefined; p.consent = { subjectName: req.subjectName, subjectEmail: req.subjectEmail, scope: req.scope, grantedAt: 0, revokedAt: now, recordedBy: req.subjectName, method: "link" }; p.updatedAt = now;
    write(db);
    return { ok: true, value: { agreed: false } };
  }
  if (norm(clip(typedName, 80)) !== norm(req.subjectName)) return fail(`Type your name exactly as shown (${req.subjectName}) to agree.`);
  p.consent = { subjectName: req.subjectName, subjectEmail: req.subjectEmail, scope: req.scope, grantedAt: now, expiresAt: consentExpiry(p.consentMonths, now), recordedBy: req.subjectName, method: "link" };
  p.consentRequest = undefined; p.status = "active"; p.updatedAt = now;
  write(db);
  return { ok: true, value: { agreed: true } };
}
