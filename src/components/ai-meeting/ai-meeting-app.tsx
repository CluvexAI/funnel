"use client";

// Tool Library > AI Meeting. Follows "AI Meeting Agent Wireframes": Personas (cards + 6-step wizard), Schedule, Live, Summaries, Test room.
// The consent page the other person opens is src/app/ai-consent/[token]. Colours come from the app's CSS variables.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { confirmDialog } from "@/components/ui/dialogs";
import { FaceCard, VoiceCard } from "@/components/ai-meeting/persona-media";
import { BlockedAlert } from "@/components/ai-meeting/blocked-alert";
import { DecksTab, SlideControls, useDecks } from "@/components/ai-meeting/decks-tab";
import { DemoControls, DemosTab, useDemos } from "@/components/ai-meeting/demos-tab";
import type { BlockedKind } from "@/lib/ai-meeting/browser";
import {
  ANSWER_WAIT_MS, DEFAULT_NEVER_COMMIT, DEFAULT_TONE, DURATIONS, LANGUAGES, MAX_KNOWLEDGE_CHARS, MAX_INTRO_CHARS, MAX_CONTENT_CHARS, endsAtOf, consentLapsed, MEETING_MODES, PERSONA_KINDS, botName, introLine, needsHuman, platformOf,
  type Meeting, type MeetingMode, type Persona,
} from "@/lib/ai-meeting/types";

type Tab = "personas" | "slides" | "demos" | "schedule" | "live" | "summaries" | "test";
const TABS: { key: Tab; label: string }[] = [
  { key: "personas", label: "Personas" }, { key: "slides", label: "Slides" }, { key: "demos", label: "Demos" }, { key: "schedule", label: "Schedule" }, { key: "live", label: "Live" }, { key: "summaries", label: "Summaries" }, { key: "test", label: "Test room" },
];

// ── Shared look ─────────────────────────────────────────────────────────────

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: "1.1rem 1.2rem", minWidth: 0 };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.8rem", lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "block", fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)", margin: "0.7rem 0 0.25rem" };
const h3: React.CSSProperties = { margin: 0, fontSize: "0.95rem", fontWeight: 700 };
const full: React.CSSProperties = { width: "100%" };
const dash: React.CSSProperties = { border: "1.5px dashed var(--border-strong, #8E8E88)", borderRadius: 8, display: "grid", placeItems: "center", textAlign: "center", fontSize: "0.78rem", fontWeight: 500, padding: 6, color: "var(--text-secondary)" };
const RED = "var(--red-400, #f87171)";
const GREEN = "#34D399";
const AMBER = "#FBBF24";
const BLUE = "var(--accent, #6366F1)";

type Tone = "neutral" | "good" | "warn" | "bad" | "info";
const TONES: Record<Tone, [string, string]> = {
  neutral: ["var(--bg-hover, rgba(127,127,127,.15))", "var(--text-secondary)"],
  good: ["rgba(52,211,153,.18)", GREEN],
  warn: ["rgba(251,191,36,.18)", AMBER],
  bad: ["rgba(248,113,113,.15)", RED],
  info: ["rgba(99,102,241,.16)", BLUE],
};
function Chip({ tone = "neutral", children, title }: { tone?: Tone; children: React.ReactNode; title?: string }) {
  const [bg, color] = TONES[tone];
  return <span title={title} style={{ background: bg, color, borderRadius: 999, padding: "0.15rem 0.65rem", fontSize: "0.72rem", fontWeight: 600, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", height: 24 }}>{children}</span>;
}
const Row = ({ children, gap = "0.4rem", wrap = true }: { children: React.ReactNode; gap?: string; wrap?: boolean }) => <div style={{ display: "flex", gap, flexWrap: wrap ? "wrap" : "nowrap", alignItems: "center" }}>{children}</div>;

async function api(path: string, method = "GET", body?: object): Promise<{ ok: boolean; error?: string } & Record<string, unknown>> {
  const r = await fetch(`/api/ai-meeting/${path}`, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const j = await r?.json().catch(() => null);
  return j ?? { ok: false, error: "Could not reach the server. Try again." };
}
const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
interface Credits { credits: number | null; perMinute: number; liveReplies: boolean; liveReason?: string }
const PLATFORM: Record<string, string> = { cluvex: "Cluvex room", meet: "Google Meet", zoom: "Zoom", teams: "Microsoft Teams", webex: "Webex", other: "Video call" };
const MODE_NOTE: Record<MeetingMode, string> = { attend: "Speaks when addressed", presenter: "Runs a script or deck", roleplay: "Plays a scenario, scores you", notetaker: "Speaks only when asked" };
const modeLabel = (m: MeetingMode) => MEETING_MODES.find((x) => x.key === m)?.label ?? m;
const shortMode = (m: MeetingMode) => modeLabel(m).replace(/ \(.*\)$/, "");

// ── App shell ───────────────────────────────────────────────────────────────

export function AiMeetingApp() {
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<Tab>("personas");
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [liveId, setLiveId] = useState("");
  const [connected, setConnected] = useState<boolean | null>(null);
  const [voiceCloning, setVoiceCloning] = useState(false);
  const [credits, setCredits] = useState<Credits>({ credits: null, perMinute: 0, liveReplies: false });
  const [note, setNote] = useState("");
  const [wizard, setWizard] = useState<{ persona: Persona | null; step: number } | null>(null);
  const [personaFor, setPersonaFor] = useState("");
  const [sumId, setSumId] = useState("");

  const load = useCallback(async () => {
    const [p, m] = await Promise.all([api("personas"), api("meetings")]);
    if (p.ok) setPersonas(p.personas as Persona[]);
    if (m.ok) setMeetings(m.meetings as Meeting[]);
  }, []);
  useEffect(() => {
    setMounted(true);
    void load();
    void api("status").then((s) => {
      setConnected(s.ok ? s.connected === true : false);
      setVoiceCloning(s.ok && s.voiceCloning === true);
      if (s.ok) setCredits({ credits: typeof s.credits === "number" ? s.credits : null, perMinute: Number(s.perMinute) || 0, liveReplies: s.liveReplies === true, liveReason: typeof s.liveReason === "string" ? s.liveReason : "" });
    });
  }, [load]);

  const upsert = useCallback((m: Meeting) => setMeetings((all) => (all.some((x) => x.id === m.id) ? all.map((x) => (x.id === m.id ? m : x)) : [m, ...all])), []);
  const open = (id: string) => { setLiveId(id); setTab("live"); };
  const live = meetings.find((m) => m.id === liveId) ?? meetings.find((m) => ["joining", "live", "paused"].includes(m.state)) ?? null;
  const go = (t: Tab, personaId = "") => { setPersonaFor(personaId); setWizard(null); setTab(t); };

  if (!mounted) return <div style={{ ...muted, padding: "1.5rem" }}>Loading…</div>;
  const persona = live ? personas.find((p) => p.id === live.personaId) : undefined;
  const active = Boolean(live && ["joining", "live", "paused"].includes(live.state));
  const inWizard = tab === "personas" && wizard;
  const finished = meetings.filter((x) => x.state === "ended" || x.state === "failed");
  const sumM = finished.find((x) => x.id === sumId) ?? finished[0];

  const title = inWizard ? "New persona" : tab === "live" ? `Live: ${live ? live.title : "[meeting name]"}` : tab === "schedule" ? "Schedule a meeting" : tab === "test" ? "Test room" : tab === "summaries" ? `Summary: ${sumM ? sumM.title : "[meeting name]"}` : "AI Meeting";
  const sub = inWizard ? (wizard.step >= 3 && wizard.step <= 5 ? `Step ${wizard.step} of 6: ${["voice", "face", "consent"][wizard.step - 3]}. A persona activates once its consent is in place.` : `Step ${wizard.step === 6 ? 6 : wizard.step} of 6: ${["type, identity and style", "what it knows", "", "", "", "check and save"][wizard.step - 1]}.`)
    : tab === "live" && live ? `${live.startedAt ? `${clock(Date.now() - live.startedAt)} · ` : ""}${persona ? `${persona.name}${persona.role ? `, ${persona.role}` : ""} · ` : ""}${PLATFORM[live.platform]}`
    : tab === "schedule" ? "Send a persona to a Meet, Zoom, Teams or Webex call."
    : tab === "test" ? "Talk to the persona in the browser before it joins a real meeting."
    : tab === "summaries" ? "Generated after the call. Nothing is sent without your approval."
    : "Personas that join business meetings and training sessions as a disclosed AI participant.";

  return (
    <div style={{ padding: "1.2rem 1.4rem", display: "grid", gap: "1rem" }}>
      <header style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ minWidth: 0 }}>
          <Link href="/tool-library" style={{ fontSize: "0.8rem", color: "var(--text-muted)", textDecoration: "none" }}>← Back to Tool Library</Link>
          <h1 className="page-title" style={{ margin: "0.3rem 0 0" }}>{title}</h1>
          <div style={muted}>{sub}</div>
        </div>
        <Row>
          <Chip title="Build Credits charged for each minute the AI is in a meeting">{credits.perMinute ? (credits.credits === null ? `${credits.perMinute} credits/min` : `Credits: ${credits.credits}`) : "Credits: not charged"}</Chip>
          <Chip tone={connected ? "good" : connected === null ? "neutral" : "bad"}>{connected === null ? "Checking…" : connected ? "Connected" : "Meeting service not connected"}</Chip>
          {tab === "personas" && !wizard ? <button type="button" className="btn-primary" onClick={() => setWizard({ persona: null, step: 1 })}>New persona</button> : null}
          {tab === "summaries" && sumM ? <button type="button" className="btn-primary" onClick={() => go("schedule", sumM.personaId)}>Schedule follow-up</button> : null}
          {tab === "test" && personas.some((x) => x.status === "active") ? <button type="button" className="btn-primary" onClick={() => go("schedule", personaFor || personas.find((x) => x.status === "active")?.id)}>Schedule this persona</button> : null}
        </Row>
      </header>

      <nav style={{ display: "flex", gap: "1.2rem", borderBottom: "1px solid var(--border)", overflowX: "auto" }} aria-label="AI Meeting sections">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => go(t.key)} aria-current={tab === t.key ? "page" : undefined}
            style={{ background: "none", border: 0, padding: "0.6rem 0.2rem", cursor: "pointer", fontWeight: tab === t.key ? 700 : 500, fontSize: "0.9rem", whiteSpace: "nowrap", color: tab === t.key ? "var(--text-primary, inherit)" : "var(--text-secondary)", borderBottom: tab === t.key ? "3px solid var(--accent)" : "3px solid transparent" }}>
            {t.label}
          </button>
        ))}
      </nav>
      {note ? <div role="status" style={{ ...card, fontSize: "0.82rem", display: "flex", justifyContent: "space-between", gap: "1rem" }}><span>{note}</span><button type="button" className="btn-secondary" onClick={() => setNote("")}>Dismiss</button></div> : null}

      {tab === "personas" && (wizard
        ? <Wizard voiceCloning={voiceCloning} start={wizard.persona} step={wizard.step} setStep={(s) => setWizard((w) => (w ? { ...w, step: s } : w))} close={() => setWizard(null)} reload={load} say={setNote} test={(id) => go("test", id)} />
        : <PersonasTab personas={personas} reload={load} say={setNote} edit={(p, st) => setWizard({ persona: p, step: st ?? 1 })} create={() => setWizard({ persona: null, step: 1 })} go={go} />)}
      {tab === "slides" && <DecksTab say={setNote} />}
      {tab === "demos" && <DemosTab say={setNote} />}
      {tab === "schedule" && <ScheduleTab personas={personas} meetings={meetings} upsert={upsert} open={open} say={setNote} connected={connected === true} credits={credits} preset={personaFor} />}
      {tab === "live" && (live ? <LiveTab key={live.id} meeting={live} persona={persona} active={active} upsert={upsert} say={setNote} credits={credits} /> : <><div role="status" style={{ ...card, fontSize: "0.84rem" }}><b>No meeting is live.</b> <span style={muted}>Schedule a meeting, then press Join now. This is how it looks once the AI is in the call.</span></div><LiveTab key="idle" meeting={NO_MEETING} active={false} upsert={upsert} say={setNote} credits={credits} /></>)}
      {tab === "summaries" && <SummariesTab m={sumM} list={finished} setSel={setSumId} personas={personas} open={open} />}
      {tab === "test" && <TestRoom personas={personas} id={personaFor} setId={setPersonaFor} upsert={upsert} />}
    </div>
  );
}

// ── Personas ────────────────────────────────────────────────────────────────

function consentChip(p: Persona): { text: string; tone: Tone } {
  if (p.status === "revoked") return { text: "Consent: withdrawn", tone: "bad" };
  if (p.kind !== "authorized") return { text: "Consent: not needed", tone: "neutral" };
  if (consentLapsed(p)) return { text: "Consent: expired", tone: "warn" };
  if (p.consent && !p.consent.revokedAt) return { text: "Consent: valid", tone: "good" };
  return { text: "Consent: pending", tone: "warn" };
}

function PersonasTab({ personas, reload, say, edit, create, go }: { personas: Persona[]; reload: () => Promise<void>; say: (s: string) => void; edit: (p: Persona, step?: number) => void; create: () => void; go: (t: Tab, personaId?: string) => void }) {
  const [link, setLink] = useState<{ id: string; url: string; email: string } | null>(null);
  const revoke = async (p: Persona) => { if (!(await confirmDialog(`Withdraw consent for ${p.name}? The persona stops working at once and leaves any meeting it is in.`))) return; const r = await api(`personas/${p.id}`, "POST", { action: "revoke" }); say(r.ok ? "Consent withdrawn." : r.error ?? "Failed."); await reload(); };
  const remove = async (p: Persona) => { if (!(await confirmDialog(`Delete ${p.name} and its meetings?`))) return; const r = await api(`personas/${p.id}`, "DELETE"); say(r.ok ? "Persona deleted." : r.error ?? "Failed."); await reload(); };
  const getLink = async (p: Persona) => {
    const r = await api(`personas/${p.id}`, "POST", { action: "request-consent" });
    if (!r.ok) { say(r.error ?? "Could not make the link."); return; }
    const raw = String(r.link ?? "");
    setLink({ id: p.id, url: raw.startsWith("/") ? `${window.location.origin}${raw}` : raw, email: String(r.subjectEmail ?? "") });
    await reload();
  };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); say("Link copied."); } catch { say("Select the link and copy it."); } };

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ ...card, display: "flex", gap: "0.8rem", alignItems: "center", padding: "0.8rem 1rem" }}>
        <Chip tone="info">Rules</Chip>
        <div style={{ fontSize: "0.86rem", flex: 1 }}>Personas use your own likeness, a person who has consented, or an original character. Public figures are blocked. Every meeting joins as “Name (AI)”.</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: "1rem" }}>
        {personas.map((p) => {
          const c = consentChip(p);
          const status: { text: string; tone: Tone } = p.status === "active" ? { text: "Active", tone: "good" } : p.status === "pending_consent" ? { text: "Pending consent", tone: "warn" } : p.status === "revoked" ? { text: "Consent withdrawn", tone: "bad" } : { text: "Draft", tone: "neutral" };
          return (
            <div key={p.id} style={{ ...card, display: "grid", gap: "0.7rem", alignContent: "start" }}>
              <Row gap="0.8rem" wrap={false}>
                <div aria-hidden style={{ width: 52, height: 52, borderRadius: "50%", background: "rgba(99,102,241,.16)", color: BLUE, display: "grid", placeItems: "center", fontWeight: 700, fontSize: "1.1rem", flex: "none" }}>{p.name.slice(0, 1).toUpperCase()}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                  <div style={muted}>{p.role || "No role set"} · {p.language}</div>
                </div>
              </Row>
              <Row><Chip tone={p.kind === "authorized" ? "warn" : p.kind === "self" ? "info" : "neutral"}>{p.kind === "fictional" ? "Fictional" : p.kind === "self" ? "Self" : "Authorized"}</Chip><Chip tone={status.tone}>{status.text}</Chip></Row>
              <Row><Chip title="Voice cloning needs the realtime voice service, which is not set up in this version">Voice: not set</Chip><Chip title="A live face needs the realtime avatar service, which is not set up in this version">Face: not set</Chip><Chip tone={c.tone}>{c.text}</Chip></Row>
              {link?.id === p.id ? (
                <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.6rem" }}>
                  <div style={muted}>Send this link to {link.email || "the person"}. It works once and expires in 14 days.</div>
                  <input className="input" aria-label="Consent link" readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} style={{ ...full, marginTop: "0.3rem", fontSize: "0.74rem" }} />
                  <button type="button" className="btn-secondary" style={{ marginTop: "0.4rem" }} onClick={() => void copy(link.url)}>Copy link</button>
                </div>
              ) : null}
              <Row wrap={false} gap="0.5rem">
                {p.status === "active" && consentLapsed(p) ? (
                  <button type="button" className="btn-primary" style={{ flex: 1 }} onClick={() => edit(p, 3)}>Renew consent</button>
                ) : p.status === "active" ? (<>
                  <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={() => go("test", p.id)}>Test</button>
                  <button type="button" className="btn-primary" style={{ flex: 1 }} onClick={() => go("schedule", p.id)}>Schedule</button>
                </>) : p.status === "pending_consent" ? (<>
                  <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={!p.consentRequest} title={p.consentRequest ? undefined : "Add the person's name and email first"} onClick={() => void getLink(p)}>{p.consentRequestedAt ? "Resend consent link" : "Get consent link"}</button>
                  <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={() => edit(p)}>Continue setup</button>
                </>) : p.status === "draft" ? (
                  <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={() => edit(p)}>Continue setup</button>
                ) : null}
              </Row>
              <Row gap="0.8rem">
                {p.status !== "revoked" && p.status !== "draft" ? <button type="button" className="btn-link" style={{ background: "none", border: 0, color: "var(--text-secondary)", cursor: "pointer", fontSize: "0.78rem", padding: 0 }} onClick={() => edit(p)}>Edit</button> : null}
                {p.kind === "authorized" && p.status === "active" ? <button type="button" style={{ background: "none", border: 0, color: "var(--text-secondary)", cursor: "pointer", fontSize: "0.78rem", padding: 0 }} onClick={() => void revoke(p)}>Withdraw consent</button> : null}
                <button type="button" style={{ background: "none", border: 0, color: RED, cursor: "pointer", fontSize: "0.78rem", padding: 0 }} onClick={() => void remove(p)}>Delete</button>
              </Row>
            </div>
          );
        })}
        <button type="button" onClick={create} style={{ ...card, border: "1.5px dashed var(--border)", display: "grid", placeItems: "center", gap: "0.5rem", cursor: "pointer", minHeight: 170, color: "inherit", textAlign: "center" }}>
          <span style={{ fontSize: "1.8rem", color: BLUE, lineHeight: 1 }}>+</span>
          <span className="btn-primary" style={{ pointerEvents: "none" }}>New persona</span>
          <span style={muted}>Self, authorized person or fictional character</span>
        </button>
      </div>
    </div>
  );
}

// ── New persona: 6 steps ────────────────────────────────────────────────────

const STEPS = ["Type & style", "Knowledge", "Voice", "Face", "Consent", "Test"];
const KIND_NOTE: Record<string, string> = {
  self: "Your own name and way of speaking. A live voice and face need the realtime service (not set up yet).",
  authorized: "Another real person. They get a consent link and can withdraw at any time.",
  fictional: "Original character or brand mascot. No real person involved.",
};
const KIND_TITLE: Record<string, string> = { self: "Self", authorized: "Authorized person", fictional: "Fictional character" };

function Wizard({ voiceCloning, start, step, setStep, close, reload, say, test }: { voiceCloning: boolean; start: Persona | null; step: number; setStep: (n: number) => void; close: () => void; reload: () => Promise<void>; say: (s: string) => void; test: (id: string) => void }) {
  const [id, setId] = useState(start?.id ?? "");
  const [persona, setPersona] = useState<Persona | null>(start);
  const [f, setF] = useState(() => ({
    kind: start?.kind ?? "self", name: start?.name ?? "", role: start?.role ?? "", language: start?.language ?? "English", defaultMode: (start?.defaultMode ?? "attend") as MeetingMode,
    style: start?.style ?? "", topics: start?.topics ?? "", knowledge: start?.knowledge ?? "", introText: start?.introText ?? "", content: start?.content ?? "",
    tone: start?.tone ?? { ...DEFAULT_TONE }, never: start?.neverCommit ?? [...DEFAULT_NEVER_COMMIT],
    months: start?.consentMonths ?? 12, faceTips: [false, false, false] as boolean[], scope: { voice: true, face: true, topics: true, platforms: true },
    confirmed: false, subjectName: start?.consentRequest?.subjectName ?? start?.consent?.subjectName ?? "", subjectEmail: start?.consentRequest?.subjectEmail ?? start?.consent?.subjectEmail ?? "",
  }));
  const [adding, setAdding] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const sample = { name: f.name || "Name", role: f.role, language: f.language, introText: f.introText };
  const subject = f.kind === "authorized" ? f.subjectName : f.name;
  const hadConsent = Boolean(start?.consent && !start.consent.revokedAt && !consentLapsed(start));
  const consentOk = f.kind !== "authorized" || f.confirmed || hadConsent;
  const scopeText = [f.scope.voice && "Voice", f.scope.face && "Face", f.scope.topics && "Topics as listed in the persona", f.scope.platforms && "Platforms: Meet, Zoom, Teams, Webex"].filter(Boolean).join("; ");

  const save = async (draft: boolean, then: "stay" | "close" | "test" | "next"): Promise<string | null> => {
    setBusy(true); setErr("");
    const body = {
      name: f.name, kind: f.kind, role: f.role, style: f.style, knowledge: f.knowledge, introText: f.introText, content: f.content, language: f.language, defaultMode: f.defaultMode, topics: f.topics, neverCommit: f.never, tone: f.tone, draft,
      consentMonths: f.months,
      consent: f.kind === "authorized" ? { subjectName: f.subjectName, subjectEmail: f.subjectEmail, scope: scopeText, confirmed: f.confirmed } : undefined,
    };
    const r = id ? await api(`personas/${id}`, "PATCH", body) : await api("personas", "POST", body);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return null; }
    const saved = r.persona as Persona;
    setId(saved.id);
    setPersona(saved);
    await reload();
    say(draft ? "Draft saved." : saved.status === "pending_consent" ? "Saved. Send the person their consent link from the persona card." : "Persona saved.");
    if (then === "close") close();
    if (then === "next") setStep(6);
    if (then === "test") { close(); test(saved.id); }
    return saved.id;
  };

  // Saves one text (the introduction or the detailed content) right where it is edited, without leaving the step or changing the persona's status.
  const introSaved = (persona?.introText ?? "") === f.introText.trim();
  const contentSaved = (persona?.content ?? "") === f.content.trim();
  const saveText = async (fields: { introText?: string; content?: string }, label: string) => {
    setErr("");
    if (!id) {
      if (!f.name.trim()) { setErr(`Give the persona a name first (step 1), then save the ${label}.`); return; }
      if (await save(true, "stay")) say(`${label[0].toUpperCase()}${label.slice(1)} saved.`);
      return;
    }
    setBusy(true);
    const r = await api(`personas/${id}`, "PATCH", { ...fields, draft: persona?.status === "draft" });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? `Could not save the ${label}.`); return; }
    setPersona(r.persona as Persona);
    await reload();
    say(`${label[0].toUpperCase()}${label.slice(1)} saved.`);
  };
  const saveIntro = () => saveText({ introText: f.introText }, "introduction");
  const saveContent = () => saveText({ content: f.content }, "meeting content");
  const [topic, setTopic] = useState("");
  const [gen, setGen] = useState(false);
  const generate = async () => {
    setErr("");
    if (!topic.trim()) { setErr("Say in a few words what the meeting is about, then generate."); return; }
    if (f.content.trim() && !(await confirmDialog("The text in the box will be replaced by a new draft. Your saved version stays until you press Save.", { title: "Replace the content?", confirmLabel: "Replace" }))) return;
    setGen(true);
    const r = await api("content", "POST", { topic, name: f.name, role: f.role, language: f.language, style: f.style, knowledge: f.knowledge, topics: f.topics, mode: f.defaultMode });
    setGen(false);
    if (!r.ok) { setErr(r.error ?? "Could not generate the content."); return; }
    set({ content: String(r.content ?? "") });
    say("Draft written. Read it, change what you like, then press Save content.");
  };

  // The recordings belong to a saved persona: a draft is saved the first time one is added, so the file has somewhere to live.
  const ensureId = async (): Promise<string | null> => (id ? id : f.name.trim() ? await save(true, "stay") : null);
  const mediaUi = { Chip, Row, muted, dash };

  const next = () => {
    if (step === 1 && !f.name.trim()) { setErr("Give the persona a name."); return; }
    setErr(""); setStep(step === 2 ? 3 : Math.min(6, step + 1));
  };
  const lockedKind = Boolean(id);

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ ...card, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))", gap: "0.5rem", padding: "0.8rem 1rem" }}>
        {STEPS.map((s, i) => (
          <button key={s} type="button" onClick={() => { if (i === 0 || f.name.trim()) setStep(i + 1); }} aria-current={step === i + 1 ? "step" : undefined} style={{ display: "flex", alignItems: "center", gap: "0.5rem", background: "none", border: 0, cursor: "pointer", color: "inherit", fontWeight: step === i + 1 ? 700 : 500, fontSize: "0.86rem", textAlign: "left" }}>
            <span style={{ width: 24, height: 24, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: "0.75rem", fontWeight: 700, background: step === i + 1 ? "var(--accent)" : step > i + 1 ? "rgba(52,211,153,.25)" : "transparent", color: step === i + 1 ? "#fff" : "inherit", border: step === i + 1 ? "0" : "1.5px solid var(--border)" }}>{i + 1}</span>{s}
          </button>
        ))}
      </div>

      {step === 1 ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: "1rem", alignItems: "start" }}>
          <div style={card}>
            <h3 style={h3}>1. Who is this persona?</h3>
            <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.7rem" }}>
              {PERSONA_KINDS.slice().sort((a, b) => ["self", "authorized", "fictional"].indexOf(a.key) - ["self", "authorized", "fictional"].indexOf(b.key)).map((k) => (
                <label key={k.key} style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start", border: `1.5px solid ${f.kind === k.key ? "var(--accent)" : "var(--border)"}`, background: f.kind === k.key ? "rgba(99,102,241,.1)" : "transparent", borderRadius: 10, padding: "0.65rem 0.8rem", cursor: lockedKind ? "default" : "pointer", opacity: lockedKind && f.kind !== k.key ? 0.5 : 1 }}>
                  <input type="radio" name="kind" disabled={lockedKind} checked={f.kind === k.key} onChange={() => set({ kind: k.key })} style={{ marginTop: 3 }} />
                  <span><b style={{ fontSize: "0.88rem" }}>{KIND_TITLE[k.key]}</b><br /><span style={muted}>{KIND_NOTE[k.key]}</span></span>
                </label>
              ))}
            </div>
            <div style={{ ...muted, color: AMBER, marginTop: "0.6rem" }}>Public figures, celebrities and anyone under 18 are not allowed.</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
              <div><span style={lab}>Name</span><input className="input" aria-label="Persona name" value={f.name} maxLength={60} placeholder="My digital twin" onChange={(e) => set({ name: e.target.value })} style={full} /></div>
              <div><span style={lab}>Role / title</span><input className="input" aria-label="Persona role" value={f.role} maxLength={80} placeholder="Founder" onChange={(e) => set({ role: e.target.value })} style={full} /></div>
              <div><span style={lab}>Language</span><select className="input" aria-label="Persona language" value={f.language} onChange={(e) => set({ language: e.target.value })} style={full}>{LANGUAGES.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select></div>
              <div><span style={lab}>Default mode</span><select className="input" aria-label="Default mode" value={f.defaultMode} onChange={(e) => set({ defaultMode: e.target.value as MeetingMode })} style={full}>{MEETING_MODES.map((m) => <option key={m.key} value={m.key}>{shortMode(m.key)}</option>)}</select></div>
            </div>
          </div>
          <div style={card}>
            <h3 style={h3}>2. Style and guardrails</h3>
            <span style={lab}>Style samples (emails, transcripts, posts)</span>
            <textarea className="input" aria-label="Persona style" rows={5} value={f.style} placeholder="Paste 20-50 samples of how this persona talks, or describe their tone and habits." onChange={(e) => set({ style: e.target.value })} style={full} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: "0.8rem", marginTop: "0.6rem" }}>
              {(["formality", "pace", "humour"] as const).map((k) => (
                <label key={k} style={{ fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)" }}>{k[0].toUpperCase() + k.slice(1)}
                  <input type="range" min={0} max={100} aria-label={k} value={f.tone[k]} onChange={(e) => set({ tone: { ...f.tone, [k]: Number(e.target.value) } })} style={{ width: "100%", accentColor: "var(--accent)" }} />
                </label>
              ))}
            </div>
            <span style={lab}>Allowed topics</span>
            <textarea className="input" aria-label="Allowed topics" rows={2} value={f.topics} placeholder="What this persona may talk about" onChange={(e) => set({ topics: e.target.value })} style={full} />
            <span style={lab}>Never commit to (hands off to a human)</span>
            <Row>
              {f.never.map((x) => <button key={x} type="button" title="Remove" onClick={() => set({ never: f.never.filter((y) => y !== x) })} style={{ background: "rgba(251,191,36,.18)", color: AMBER, border: 0, borderRadius: 999, padding: "0.2rem 0.7rem", fontSize: "0.74rem", fontWeight: 600, cursor: "pointer" }}>{x} ×</button>)}
              {adding === null ? <button type="button" onClick={() => setAdding("")} style={{ background: "var(--bg-hover, rgba(127,127,127,.15))", color: "var(--text-secondary)", border: 0, borderRadius: 999, padding: "0.2rem 0.7rem", fontSize: "0.74rem", fontWeight: 600, cursor: "pointer" }}>+ add</button>
                : <input className="input" aria-label="Add a subject" autoFocus value={adding} maxLength={40} onChange={(e) => setAdding(e.target.value)} onBlur={() => { const v = adding.trim(); if (v && !f.never.includes(v)) set({ never: [...f.never, v] }); setAdding(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setAdding(null); }} style={{ width: 150 }} />}
            </Row>
            <div style={{ ...muted, marginTop: "0.5rem" }}>Prices, discounts, dates and contract terms are always handed to a person, even if removed here.</div>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div style={card}>
          <h3 style={h3}>What this persona knows</h3>
          <div style={muted}>Paste the facts it may use: product details, FAQs, onboarding steps, policies. It says nothing beyond them; if it doesn&apos;t know, it says a person will follow up. Uploading files comes later.</div>
          <textarea className="input" aria-label="Persona knowledge" rows={14} value={f.knowledge} maxLength={MAX_KNOWLEDGE_CHARS} onChange={(e) => set({ knowledge: e.target.value })} style={{ ...full, marginTop: "0.6rem" }} />
          <div style={muted}>{(f.knowledge.trim() ? f.knowledge.trim().split(/\s+/).length : 0).toLocaleString()} words · {f.knowledge.length.toLocaleString()} / {MAX_KNOWLEDGE_CHARS.toLocaleString()} characters (about {Math.round(MAX_KNOWLEDGE_CHARS / 6).toLocaleString()} words)</div>
        </div>
      ) : null}

      {step >= 3 && step <= 5 ? (<>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 680px)", gap: 16, alignItems: "start" }}>
          {/* Voice */}
          {step === 3 ? <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Voice</div>
            <div style={muted}>Record or upload 1-3 minutes of clean speech. Longer samples give a better clone.</div>
            <VoiceCard persona={persona} ensureId={ensureId} onChange={(p) => { setPersona(p); void reload(); }} ui={mediaUi} voiceCloning={voiceCloning} subject={subject} language={f.language} />
          </div> : null}

          {/* Face and look */}
          {step === 4 ? <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Face and look</div>
            <div style={muted}>Upload one uncut 2-minute video, face to camera, good light.</div>
            <FaceCard persona={persona} ensureId={ensureId} onChange={(p) => { setPersona(p); void reload(); }} ui={mediaUi} tips={f.faceTips} onTips={(t) => set({ faceTips: t })} />
          </div> : null}

          {/* Consent */}
          {step === 5 ? <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Consent</div>
            <div style={{ border: "1.5px solid var(--border-strong, #8E8E88)", borderRadius: 8, padding: "10px 12px", fontSize: "0.82rem", lineHeight: 1.4, background: "var(--bg-hover, rgba(127,127,127,.08))" }}>“I, {subject || "[full name]"}, authorize this workspace to create and use an AI version of my {[f.scope.voice && "voice", f.scope.face && "face"].filter(Boolean).join(" and ") || "name and way of speaking"} for the purposes below.”</div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {([["voice", "Voice"], ["face", "Face"], ["topics", "Topics: as listed in persona"], ["platforms", "Platforms: Meet, Zoom, Teams, Webex"]] as const).map(([k, t]) => (
                <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 28, fontSize: "0.88rem" }}><input type="checkbox" checked={f.scope[k]} onChange={(e) => set({ scope: { ...f.scope, [k]: e.target.checked } })} style={{ width: 18, height: 18, accentColor: "var(--accent)", margin: 0 }} />{t}</label>
              ))}
            </div>
            {f.kind === "authorized" ? (<>
              <div style={{ display: "flex", gap: 8 }}>
                <FieldBox label="Their name"><input className="input" aria-label="Consent name" value={f.subjectName} onChange={(e) => set({ subjectName: e.target.value })} style={ctl} /></FieldBox>
                <FieldBox label="Their email"><input className="input" aria-label="Consent email" value={f.subjectEmail} onChange={(e) => set({ subjectEmail: e.target.value })} style={ctl} /></FieldBox>
              </div>
              <FieldBox label="Valid for"><select className="input" aria-label="Valid for" value={f.months} onChange={(e) => set({ months: Number(e.target.value) })} style={ctl}>{[12, 6, 3].map((m) => <option key={m} value={m}>{m} months</option>)}</select></FieldBox>
              <label style={{ display: "flex", gap: 8, fontSize: "0.8rem", alignItems: "flex-start" }}><input type="checkbox" checked={f.confirmed} onChange={(e) => set({ confirmed: e.target.checked })} style={{ marginTop: 2 }} />This person has agreed to this in writing and knows they can withdraw at any time.</label>
              <div style={muted}>Not agreed yet? Leave this unticked: you get a link they open to agree in their own words.</div>
            </>) : null}
            <Row>
              {f.kind !== "authorized" ? <Chip tone="good">{f.kind === "self" ? "Your own persona: no one else's consent needed" : "Original character: no consent needed"}</Chip>
                : consentOk ? <Chip tone="good">Consent recorded</Chip> : <Chip tone="warn">Consent pending</Chip>}
              <Chip title="A liveness check needs the realtime service, which is not connected in this version">Liveness check: not available</Chip>
            </Row>
          </div> : null}
        </div>

        {step === 5 ? <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: "14px 18px" }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Introduction in the meeting chat</div>
            <div style={{ ...muted, flex: 1, minWidth: 200 }}>Edit what it says when it joins. It always says it is an AI and that the meeting is recorded: if your text leaves that out, a short line is added.</div>
          </div>
          <textarea className="input" aria-label="Introduction text" rows={4} maxLength={MAX_INTRO_CHARS} value={f.introText} placeholder="Leave empty to use the standard introduction below." onChange={(e) => set({ introText: e.target.value })} style={full} />
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="btn-primary" disabled={busy || introSaved} style={{ opacity: introSaved ? 0.5 : 1 }} onClick={() => void saveIntro()}>{busy ? "Saving…" : "Save introduction"}</button>
            <button type="button" className="btn-secondary" onClick={() => set({ introText: introLine({ name: f.name || "Name", role: f.role, language: f.language }, true).slice(0, MAX_INTRO_CHARS) })}>Start from the standard text</button>
            <button type="button" className="btn-secondary" disabled={!f.introText} onClick={() => set({ introText: "" })}>Use the standard text</button>
            <span style={{ ...muted, marginLeft: "auto" }}>{introSaved ? <b style={{ color: "#34D399" }}>Saved</b> : <b style={{ color: "#FBBF24" }}>Not saved yet</b>} · {f.introText.length} of {MAX_INTRO_CHARS}</span>
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>
            <div style={{ ...dash, width: 150, height: 56 }}>Tile: {botName(sample)}</div>
            <div style={{ flex: 1, minWidth: 240, fontSize: "0.8rem", lineHeight: 1.4, border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px", whiteSpace: "pre-line" }}><b>What people will see:</b> “{introLine(sample, true)}”</div>
          </div>
        </div> : null}

        {step === 5 ? <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: "14px 18px" }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Detailed content of the meeting</div>
            <div style={{ ...muted, flex: 1, minWidth: 200 }}>What it covers, in order, apart from the introduction. It goes through the points one at a time, in its own words, and answers questions in between.</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input className="input" aria-label="What the meeting is about" value={topic} maxLength={500} placeholder="What is the meeting about? e.g. how to start a digital business in 30 days" onChange={(e) => setTopic(e.target.value)} style={{ flex: 1, minWidth: 240 }} />
            <button type="button" className="btn-primary" disabled={gen || busy} onClick={() => void generate()}>{gen ? "Writing…" : "Generate detailed content"}</button>
          </div>
          <textarea className="input" aria-label="Detailed content of the meeting" rows={12} maxLength={MAX_CONTENT_CHARS} value={f.content} placeholder="Write it yourself, or press Generate to get a first draft you can edit. The draft only uses the facts you gave in step 2 and marks the gaps as [add detail: …]." onChange={(e) => set({ content: e.target.value })} style={full} />
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="btn-primary" disabled={busy || gen || contentSaved} style={{ opacity: contentSaved ? 0.5 : 1 }} onClick={() => void saveContent()}>{busy ? "Saving…" : "Save content"}</button>
            <button type="button" className="btn-secondary" disabled={!f.content} onClick={() => set({ content: "" })}>Clear</button>
            <span style={{ ...muted, marginLeft: "auto" }}>{contentSaved ? <b style={{ color: "#34D399" }}>Saved</b> : <b style={{ color: "#FBBF24" }}>Not saved yet</b>} · {f.content.length} of {MAX_CONTENT_CHARS}</span>
          </div>
        </div> : null}
      </>) : null}

      {step === 6 ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: "1rem", alignItems: "start" }}>
          <div style={card}>
            <h3 style={h3}>{f.name || "Unnamed persona"}</h3>
            <div style={muted}>{KIND_TITLE[f.kind]}{f.role ? ` · ${f.role}` : ""} · {f.language} · default mode: {shortMode(f.defaultMode)}</div>
            <Row><Chip>Voice: not set</Chip><Chip>Face: not set</Chip><Chip tone={f.kind === "authorized" ? (f.confirmed ? "good" : "warn") : "neutral"}>{f.kind === "authorized" ? (f.confirmed ? "Consent: recorded" : "Consent: pending") : "Consent: not needed"}</Chip></Row>
            <div style={{ ...muted, marginTop: "0.6rem" }}>Joins as {botName(sample)}. Never commits to: {f.never.length ? f.never.join(", ") : "nothing extra"} (plus prices, dates and contract terms).</div>
            <div style={{ ...muted, marginTop: "0.4rem" }}>{f.knowledge.trim() ? `Knows ${f.knowledge.length.toLocaleString()} characters of facts.` : "No knowledge added yet: it will say a person will follow up on most questions."}</div>
          </div>
          <div style={card}>
            <h3 style={h3}>Test it</h3>
            <div style={muted}>Save the persona, then ask it questions in the Test room before sending it to a real meeting.</div>
            <Row gap="0.5rem"><button type="button" className="btn-primary" style={{ marginTop: "0.7rem" }} disabled={busy} onClick={() => void save(false, "test")}>Save and open Test room</button></Row>
          </div>
        </div>
      ) : null}

      {err ? <div role="alert" style={{ color: RED, fontSize: "0.82rem" }}>{err}</div> : null}
      {step >= 3 && step <= 5 ? (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn-secondary" onClick={() => setStep(step === 3 ? 2 : step - 1)}>Back</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="btn-secondary" disabled={busy || !f.name.trim()} onClick={() => void save(true, "close")}>Save draft</button>
          {step < 5 ? <button type="button" className="btn-primary" onClick={() => setStep(step + 1)}>Next: {STEPS[step]}</button>
          : consentOk
            ? <button type="button" className="btn-primary" disabled={busy || !f.name.trim()} onClick={() => void save(false, "next")}>{busy ? "Saving…" : "Activate persona"}</button>
            : <button type="button" className="btn-primary" disabled={busy || !f.name.trim() || !f.subjectName.trim() || !f.subjectEmail.trim()} title="Needs their name and email" onClick={() => void save(false, "next")}>{busy ? "Saving…" : "Save and get consent link"}</button>}
        </div>
      ) : (
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.6rem", flexWrap: "wrap" }}>
        <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
        <Row gap="0.5rem">
          {step > 1 ? <button type="button" className="btn-secondary" onClick={() => setStep(step === 6 ? 5 : step - 1)}>Back</button> : null}
          <button type="button" className="btn-secondary" disabled={busy || !f.name.trim()} onClick={() => void save(true, "close")}>Save draft</button>
          {step < 6 ? <button type="button" className="btn-primary" onClick={next}>Next: {STEPS[step === 2 ? 2 : step]}</button> : <button type="button" className="btn-primary" disabled={busy} onClick={() => void save(false, "close")}>{busy ? "Saving…" : "Save persona"}</button>}
        </Row>
      </div>
      )}
    </div>
  );
}

// ── Schedule ────────────────────────────────────────────────────────────────
// Follows "AI Meeting Agent Wireframes - 5 Schedule a meeting": Meeting | Brief | (Disclosure, approvals, Estimate), then Cancel / Save draft / Schedule agent.

const ctl: React.CSSProperties = { height: 44, border: "1.5px solid var(--border-strong, #8E8E88)", borderRadius: 8, padding: "0 12px", width: "100%", fontSize: "0.88rem" };
const FieldBox = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1, minWidth: 0 }}>
    <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" }}>{label}</span>
    {children}
  </label>
);

function ScheduleTab({ personas, meetings, upsert, open, say, connected, credits, preset }: { personas: Persona[]; meetings: Meeting[]; upsert: (m: Meeting) => void; open: (id: string) => void; say: (s: string) => void; connected: boolean; credits: Credits; preset: string }) {
  const ready = personas.filter((p) => p.status === "active");
  const blank = { personaId: "", title: "", url: "", inHouse: false, durationMin: 60, mode: "" as MeetingMode | "", date: "", time: "", purpose: "", agenda: "", mustSay: "", mustNotSay: "", allowed: "", autoReply: true, face: true, deckId: "", demoId: "", demoBrowser: "" as "" | "openmausbot" | "playwright", shareApproved: true };
  const { decks } = useDecks();
  const { demos } = useDemos();
  const [f, setF] = useState(blank);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const chosen = ready.find((p) => p.id === (f.personaId || preset)) ?? ready[0];
  const mode: MeetingMode = (f.mode || chosen?.defaultMode || "attend") as MeetingMode;
  const detected = f.url.trim() ? platformOf(f.url.trim()) : "other";
  const when = f.date ? new Date(`${f.date}T${f.time || "09:00"}`).getTime() : null;

  const save = async (schedule: boolean) => {
    setErr("");
    if (schedule && !f.date) { setErr("Pick the date and start time, or use Save draft to join later."); return; }
    if (schedule && when !== null && when < Date.now() - 60_000) { setErr("That time has already passed."); return; }
    setBusy(true);
    const r = await api("meetings", "POST", { personaId: chosen?.id, title: f.title, url: f.url, inHouse: f.inHouse, durationMin: f.durationMin, mode, scheduledFor: when, autoJoin: schedule && when !== null, autoReply: f.autoReply, face: !f.inHouse && f.face, deckId: mode === "presenter" ? f.deckId : "", demoId: mode === "presenter" && !f.deckId ? f.demoId : "", ...(mode === "presenter" && !f.deckId && f.demoId && f.demoBrowser ? { demoBrowser: f.demoBrowser } : {}), shareApproved: f.shareApproved, brief: { purpose: f.purpose, agenda: f.agenda, mustSay: f.mustSay, mustNotSay: f.mustNotSay, allowed: f.allowed } });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    upsert(r.meeting as Meeting);
    say(schedule ? "Scheduled. The AI joins by itself at the start time; you can also join earlier from the list below." : "Draft saved. Join it from the list below when you are ready.");
    setF(blank);
  };
  const join = async (m: Meeting) => { const j = await api(`meetings/${m.id}`, "POST", { action: "start" }); if (j.ok) { upsert(j.meeting as Meeting); open(m.id); } else say(j.error ?? "Could not join."); };
  const upcoming = meetings.filter((m) => m.state === "scheduled" || m.state === "failed");

  if (ready.length === 0) return <div style={card}><b>Create an active persona first.</b><div style={muted}>Open the Personas tab and add one. Personas waiting for consent or saved as drafts can&apos;t join meetings.</div></div>;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 14, alignItems: "start" }}>
        {/* Meeting */}
        <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
          <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Meeting</div>
          <FieldBox label="Persona">
            <select className="input" aria-label="Persona" value={chosen?.id ?? ""} onChange={(e) => set({ personaId: e.target.value, mode: "" })} style={ctl}>{ready.map((p) => <option key={p.id} value={p.id}>{p.name}{p.role ? `, ${p.role}` : ""}</option>)}</select>
          </FieldBox>
          <FieldBox label="Meeting name"><input className="input" aria-label="Meeting name" value={f.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} style={ctl} /></FieldBox>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.82rem" }}>
            <input type="checkbox" aria-label="Use a Cluvex meeting room" checked={f.inHouse} onChange={(e) => set({ inHouse: e.target.checked })} style={{ marginTop: 3 }} />
            <span><b>Use a Cluvex meeting room</b> (no Google Meet or Zoom link)<br /><span style={muted}>You get an invite link to share. People join in their browser, and the AI speaks, listens and shares slides there. Nothing outside Cluvex is needed.</span></span>
          </label>
          {f.inHouse ? null : <FieldBox label="Meeting link"><input className="input" aria-label="Meeting link" value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://meet.google.com/abc-defg-hij" style={ctl} /></FieldBox>}
          <Row>{(["meet", "zoom", "teams", "webex"] as const).map((k) => <Chip key={k} tone={f.url.trim() && detected === k ? "good" : "neutral"}>{k === "meet" ? (f.url.trim() && detected === k ? "Google Meet detected" : "Google Meet") : PLATFORM[k].replace("Microsoft ", "") + (f.url.trim() && detected === k ? " detected" : "")}</Chip>)}</Row>
          <div style={{ display: "flex", gap: 10 }}>
            <FieldBox label="Date"><input className="input" aria-label="Date" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} style={ctl} /></FieldBox>
            <FieldBox label="Start time"><input className="input" aria-label="Start time" type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} style={ctl} /></FieldBox>
          </div>
          <FieldBox label="How long should the meeting run?">
            <select className="input" aria-label="Meeting length" value={f.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })} style={ctl}>
              {DURATIONS.map((d) => <option key={d} value={d}>{d < 60 ? `${d} minutes` : d % 60 === 0 ? `${d / 60} hour${d === 60 ? "" : "s"}` : `${Math.floor(d / 60)} h ${d % 60} min`}</option>)}
            </select>
            <span style={{ ...muted, fontSize: "0.72rem" }}>The AI says when 5 minutes are left, wraps up at the end and leaves. You can add time from the Live tab.</span>
          </FieldBox>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" }}>Mode</div>
            <div role="radiogroup" aria-label="Mode" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
              {MEETING_MODES.map((m) => {
                const on = mode === m.key;
                return (
                  <button key={m.key} type="button" role="radio" aria-checked={on} onClick={() => set({ mode: m.key })} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 12, borderRadius: 10, textAlign: "left", cursor: "pointer", color: "inherit", border: `1.5px solid ${on ? "var(--accent)" : "var(--border-strong, #8E8E88)"}`, background: on ? "rgba(99,102,241,.12)" : "transparent" }}>
                    <span style={{ flex: "none", width: 16, height: 16, borderRadius: "50%", border: `2px solid ${on ? "var(--accent)" : "var(--border-strong, #8E8E88)"}`, background: on ? "var(--accent)" : "transparent", marginTop: 2 }} />
                    <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}><span style={{ fontSize: "0.88rem", fontWeight: 700 }}>{shortMode(m.key)}</span><span style={muted}>{MODE_NOTE[m.key]}</span></span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Brief */}
        <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
          <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Brief</div>
          <FieldBox label="Purpose"><input className="input" aria-label="Purpose" value={f.purpose} placeholder="What this meeting is for" onChange={(e) => set({ purpose: e.target.value })} style={ctl} /></FieldBox>
          <FieldBox label="Agenda"><textarea className="input" aria-label="Agenda" value={f.agenda} placeholder="One item per line" onChange={(e) => set({ agenda: e.target.value })} style={{ ...ctl, height: 84, padding: "10px 12px", resize: "none", lineHeight: 1.4 }} /></FieldBox>
          <FieldBox label="Must say"><input className="input" aria-label="Must say" value={f.mustSay} placeholder="Key messages" onChange={(e) => set({ mustSay: e.target.value })} style={ctl} /></FieldBox>
          <FieldBox label="Must not say"><input className="input" aria-label="Must not say" value={f.mustNotSay} placeholder="Topics to avoid" onChange={(e) => set({ mustNotSay: e.target.value })} style={ctl} /></FieldBox>
          <FieldBox label="Allowed commitments"><input className="input" aria-label="Allowed commitments" value={f.allowed} placeholder="None / only what is listed" onChange={(e) => set({ allowed: e.target.value })} style={ctl} /></FieldBox>
          <label style={{ display: "flex", gap: "0.5rem", fontSize: "0.8rem", alignItems: "flex-start" }}><input type="checkbox" checked={f.autoReply} onChange={(e) => set({ autoReply: e.target.checked })} style={{ marginTop: 2 }} />Answer questions in the meeting chat from the persona&apos;s knowledge</label>
          {f.inHouse ? null : (
            <label style={{ display: "flex", gap: "0.5rem", fontSize: "0.8rem", alignItems: "flex-start" }}><input type="checkbox" aria-label="Animated face on the camera" checked={f.face} onChange={(e) => set({ face: e.target.checked })} style={{ marginTop: 2 }} />
              <span>Show the persona&apos;s photo as an animated face on the camera, with the jaw moving as it speaks <span style={muted}>(Zoom, Meet and Teams through Recall; needs a face photo; uses Recall&apos;s larger bot, which costs more)</span></span></label>
          )}
          {mode === "presenter" ? (
            <>
              <label style={lab} htmlFor="mtg-deck">Slides to show on screen (optional)</label>
              <select id="mtg-deck" className="input" style={full} value={f.deckId} onChange={(e) => set({ deckId: e.target.value })}>
                <option value="">No slides</option>
                {decks.map((d) => <option key={d.id} value={d.id}>{d.title} ({d.slides.length})</option>)}
              </select>
              {!f.deckId ? (
                <>
                  <label style={lab} htmlFor="mtg-demo">Live demo of an app (optional, instead of slides)</label>
                  <select id="mtg-demo" className="input" style={full} value={f.demoId} onChange={(e) => set({ demoId: e.target.value })}>
                    <option value="">No live demo</option>
                    {demos.map((d) => <option key={d.id} value={d.id}>{d.title} ({d.steps.length} steps)</option>)}
                  </select>
                  {f.demoId ? (
                    <>
                      <label style={lab} htmlFor="mtg-demo-browser">Browser the demo runs in</label>
                      <select id="mtg-demo-browser" className="input" style={full} value={f.demoBrowser} onChange={(e) => set({ demoBrowser: e.target.value as typeof f.demoBrowser })}>
                        <option value="">Automatic (OpenMausBot when it is running)</option>
                        <option value="openmausbot">OpenMausBot browser</option>
                        <option value="playwright">Built-in browser</option>
                      </select>
                    </>
                  ) : null}
                </>
              ) : null}
              {f.deckId || f.demoId ? <label style={{ display: "flex", gap: "0.5rem", fontSize: "0.8rem", alignItems: "flex-start" }}><input type="checkbox" checked={f.shareApproved} onChange={(e) => set({ shareApproved: e.target.checked })} style={{ marginTop: 3 }} /><span>{f.deckId ? "I approve sharing this deck in advance, so the AI starts presenting it by itself after the introduction." : "I approve running this live demo in advance, so the AI starts it by itself after the introduction."} Otherwise the AI asks you first, in the Live tab.</span></label> : <div style={muted}>Build decks in the Slides tab. Sharing needs Recall and a public https address.</div>}
            </>
          ) : null}
          {f.autoReply && !credits.liveReplies ? <div style={muted}>{credits.liveReason || "Live answers in the meeting chat are not available."} The AI will still join, introduce itself and make notes.</div> : null}
        </div>

        {/* Disclosure, approvals, estimate */}
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Disclosure (always on)</div>
            <div style={{ border: "1.5px dashed var(--border-strong, #8E8E88)", borderRadius: 8, display: "grid", placeItems: "center", textAlign: "center", fontSize: "0.78rem", fontWeight: 500, height: 64, padding: 6 }}>Meeting tile: “{chosen ? botName(chosen) : "Name (AI)"}”</div>
            <div style={muted}>Introduction and recording notice posted in the meeting chat at join. It cannot be switched off.</div>
          </div>
          <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Needs your approval</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {([["Price, discount, date, contract", "Defer to human", "bad"], ["Share screen (slides or demo)", (f.deckId || f.demoId) && mode === "presenter" ? (f.shareApproved ? "Pre-approved" : "Ask me") : "No deck or demo", (f.deckId || f.demoId) && mode === "presenter" ? "info" : "neutral"], ["Send email or create task", "Not available yet", "neutral"], ["Answer from knowledge", f.autoReply ? "Auto" : "Off", f.autoReply ? "good" : "neutral"]] as [string, string, Tone][]).map(([a, b, t]) => (
                <div key={a} style={{ display: "flex", gap: 8, alignItems: "center" }}><div style={{ fontSize: "0.88rem", lineHeight: 1.4, flex: 1 }}>{a}</div><Chip tone={t}>{b}</Chip></div>
              ))}
            </div>
          </div>
          <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Estimate</div>
            <div style={{ fontSize: "0.88rem", lineHeight: 1.4 }}>{credits.perMinute ? `45 min x ${credits.perMinute} credits per minute = ${45 * credits.perMinute} credits` : "Not charged for this account."}</div>
            <div style={muted}>{credits.perMinute ? `Charged one minute at a time while the AI is in the meeting, so leaving early costs less.${credits.credits !== null ? ` You have ${credits.credits} credits.` : ""}` : ""}</div>
          </div>
        </div>
      </div>

      {err ? <div role="alert" style={{ color: RED, fontSize: "0.82rem" }}>{err}</div> : null}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setF(blank); setErr(""); }}>Cancel</button>
        <div style={{ flex: 1 }} />
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void save(false)}>Save draft</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save(true)}>{busy ? "Saving…" : "Schedule agent"}</button>
      </div>

      <div style={card}>
        <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Upcoming</div>
        {upcoming.length === 0 ? <div style={{ ...muted, marginTop: "0.4rem" }}>Nothing scheduled. Drafts and scheduled meetings are listed here, with a Join now button.</div> : upcoming.map((m) => (
          <div key={m.id} style={{ borderTop: "1px solid var(--border)", marginTop: "0.7rem", paddingTop: "0.7rem", display: "flex", gap: "0.8rem", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{m.title}</div>
              <div style={muted}>{PLATFORM[m.platform]} · {shortMode(m.mode)} · {m.scheduledFor ? new Date(m.scheduledFor).toLocaleString() : "draft, no time set"}{m.autoJoin ? " · joins by itself" : ""}{m.state === "failed" ? ` · failed: ${m.error ?? ""}` : ""}</div>
            </div>
            <button type="button" className="btn-secondary" disabled={!connected} title={connected ? undefined : "The meeting service is not connected"} onClick={() => void join(m)}>{m.state === "failed" ? "Try again" : "Join now"}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Live ────────────────────────────────────────────────────────────────────

function LiveTab({ meeting, persona, active, upsert, say, credits }: { meeting: Meeting; persona?: Persona; active: boolean; upsert: (m: Meeting) => void; say: (s: string) => void; credits: Credits }) {
  const [line, setLine] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => { setNow(Date.now()); const r = await api(`meetings/${meeting.id}`); if (r.ok) upsert(r.meeting as Meeting); }, 5000);
    return () => clearInterval(t);
  }, [active, meeting.id, upsert]);

  const act = async (body: object) => { const r = await api(`meetings/${meeting.id}`, "POST", body); if (r.ok) upsert(r.meeting as Meeting); else say(r.error ?? "Failed."); return r.ok; };
  const [leaving, setLeaving] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const over = meeting.state === "ended" || meeting.state === "failed";
  /** A meeting that is over: the AI joins it again (a Cluvex room opens in a new tab for you), and the slides or demo start again from the beginning. */
  const restart = async () => {
    if (restarting) return;
    setRestarting(true);
    const win = meeting.platform === "cluvex" && typeof window !== "undefined" ? window.open("", "_blank") : null; // opened now, while the click still counts
    try {
      if (!(await act({ action: "start" }))) { win?.close(); return; }
      if (meeting.platform === "cluvex") {
        const l = await api(`meetings/${meeting.id}`, "POST", { action: "roomlink", local: true });
        if (l.ok && typeof l.link === "string") { if (win) win.location.href = l.link; say("The room is open again. The AI starts when you arrive."); }
        else { win?.close(); say("The AI is back in the room. Open the room from the Live tab."); }
      } else say("The AI is joining the call again. The demo or slides start once it is in.");
    } finally { setRestarting(false); }
  };
  const leave = async () => {
    const sched = meeting.state === "scheduled";
    if (!(await confirmDialog(sched ? "Cancel this meeting? The AI will not join." : "Make the AI leave this meeting?"))) return;
    setLeaving(true);
    try { if (await act({ action: "stop" })) say(sched ? "Cancelled. The AI will not join." : "The AI left the meeting."); } finally { setLeaving(false); }
  };
  const send = async () => { if (!line.trim()) return; if (await act({ action: "say", text: line })) { say(needsHuman(line) ? "That line is about money, dates or terms, so the AI will not say it. It is on the follow-up list." : ""); setLine(""); } };
  const speakers = [...new Set(meeting.transcript.map((l) => l.speaker).filter((s) => s !== "Meeting"))];
  const here = (meeting.attendance ?? []).filter((a) => !a.leftAt).map((a) => a.name);
  const heard = speakers.filter((s) => s !== "AI" && !/\(AI\)$/.test(s));
  const people = meeting.attendance ? [...new Set([...here, ...heard.filter((s) => !(meeting.attendance ?? []).some((a) => a.name === s && a.leftAt))])] : heard;
  const attendees = persona ? [...people, botName(persona)] : speakers;
  const pending = meeting.approvals.filter((a) => !a.decided);
  const idle = !meeting.id;
  const stateLabel = idle ? "Not started" : meeting.state === "joining" ? "Joining…" : meeting.state === "live" ? "Listening" : meeting.state === "paused" ? "Agent muted" : meeting.state === "failed" ? "Failed" : meeting.state === "ended" ? "Ended" : "Not started";
  const elapsed = meeting.startedAt ? clock((meeting.endedAt ?? now) - meeting.startedAt) : "00:00:00";
  const used = (meeting.billedMinutes ?? 0) * credits.perMinute;
  const left = credits.credits;
  const share = left === null || used + left === 0 ? 0 : Math.min(100, Math.round((used / (used + left)) * 100));
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest" }); }, [meeting.transcript.length]);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,0.9fr) minmax(0,1.2fr) minmax(0,0.85fr)", gap: "0.9rem", alignItems: "start" }}>
      <div style={{ display: "grid", gap: "0.8rem" }}>
        <div style={card}>
          <div style={{ border: "1.5px dashed var(--border)", borderRadius: 10, height: 150, display: "grid", placeItems: "center", textAlign: "center", ...muted, padding: "0.5rem" }}>{persona ? <span><b style={{ color: "inherit" }}>{botName(persona)}</b><br />What attendees see: persona video<br /><span style={{ fontSize: "0.7rem" }}>Shown once the avatar service is connected</span></span> : "What attendees see: persona video"}</div>
          <div style={{ marginTop: "0.6rem" }}><Row><Chip tone={meeting.state === "live" ? "info" : meeting.state === "failed" ? "bad" : "neutral"}>{stateLabel}</Chip><Chip>{elapsed}</Chip>{active && endsAtOf(meeting) !== null ? <Chip tone={(endsAtOf(meeting) ?? 0) - now < 5 * 60_000 ? "bad" : "neutral"}>{`Ends in ${clock(Math.max(0, (endsAtOf(meeting) ?? 0) - now))}`}</Chip> : null}{persona ? <Chip>Mode: {shortMode(meeting.mode)}</Chip> : null}</Row></div>
          {meeting.slowTranscript && active ? <p role="status" style={{ ...muted, fontSize: "0.8rem", margin: "0.5rem 0 0" }}>Live listening is slow for {persona?.language ?? "this language"}: the meeting service only delivers it in chunks, so answers lag by minutes. For fast answers, switch the persona to English or add a Deepgram key in the Recall dashboard and set RECALL_TRANSCRIPT_PROVIDER=deepgram_streaming.</p> : null}
          {active && endsAtOf(meeting) !== null ? <ExtendTime id={meeting.id} /> : null}
          {meeting.platform === "cluvex" && active ? <RoomInvite id={meeting.id} /> : null}
          {meeting.deafNote && active ? <p role="alert" style={{ color: RED, fontSize: "0.8rem", margin: "0.5rem 0 0" }}>{meeting.deafNote}</p> : null}
          {meeting.face && !meeting.faceOn && meeting.faceNote && active ? <p style={{ ...muted, margin: "0.5rem 0 0" }}>Animated face is off: {meeting.faceNote}</p> : null}
          {meeting.faceOn && active ? <p style={{ ...muted, margin: "0.5rem 0 0" }}>Animated face is on the camera; the voice plays through it.</p> : null}
          {meeting.voiceError && active ? <p role="alert" style={{ color: RED, fontSize: "0.8rem", margin: "0.5rem 0 0" }}>{meeting.voiceError}{meeting.sharing ? " The screen is being shared, and the meeting service may not allow the AI's voice at the same time. The chat messages still go out." : ""}</p> : null}
        </div>
        <div style={card}><h3 style={{ ...h3, fontSize: "0.88rem" }}>Attendees ({attendees.length})</h3>{meeting.attendeeSharing ? <div role="status" style={{ ...muted, marginTop: "0.35rem" }}>{meeting.attendeeSharing} is sharing their screen. The AI cannot see it.</div> : null}{attendees.length ? attendees.map((a) => <div key={a} style={{ fontSize: "0.84rem", marginTop: "0.35rem" }}>{a}{meeting.attendance?.find((x) => x.name === a)?.lines === 0 ? <span style={muted}> · listening</span> : null}</div>) : <div style={{ ...muted, marginTop: "0.3rem" }}>Nobody has spoken yet.</div>}</div>
        {meeting.demoId ? <DemoControls meeting={meeting} act={act} active={active} restart={over ? () => void restart() : undefined} /> : meeting.deckId || meeting.mode !== "presenter" ? <SlideControls meeting={meeting} act={act} active={active} /> : <AttachShow meeting={meeting} act={act} />}
        <div style={card}><h3 style={{ ...h3, fontSize: "0.88rem" }}>Rolling summary</h3><div style={{ ...muted, marginTop: "0.4rem" }}>{meeting.transcript.length ? `${meeting.transcript.length} lines so far.` : "None yet."}</div></div>
      </div>

      <div style={{ ...card, display: "grid", gridTemplateRows: "auto 1fr auto", gap: "0.7rem", minHeight: 460, gridColumn: "span 1" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><h3 style={h3}>Live transcript</h3>{meeting.state === "live" ? <Chip tone="bad">Recording</Chip> : null}</div>
        <div style={{ display: "grid", gap: "0.6rem", alignContent: "start", maxHeight: 440, overflowY: "auto" }} aria-live="polite">
          {meeting.transcript.length === 0 ? <div style={muted}>{meeting.state === "failed" ? meeting.error : "The transcript appears here once people speak. It is saved with the meeting when it ends."}</div> : meeting.transcript.map((l, i) => (
            <div key={i} style={{ justifySelf: l.ai ? "end" : "start", maxWidth: "88%" }}>
              <div style={{ ...muted, fontSize: "0.68rem", textAlign: l.ai ? "right" : "left" }}>{l.ai ? `${persona ? persona.name : "AI"} (AI)` : l.speaker}</div>
              <div style={{ background: l.ai ? "rgba(99,102,241,.16)" : "var(--bg-hover, rgba(127,127,127,.12))", borderRadius: 10, padding: "0.5rem 0.75rem", fontSize: "0.84rem" }}>{l.text}</div>
            </div>
          ))}
          <div ref={bottom} />
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <input className="input" aria-label="Say this as the persona" value={line} maxLength={500} placeholder="Say this as the persona" disabled={meeting.state !== "live"} onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void send(); }} style={{ flex: 1 }} />
          <button type="button" className="btn-primary" disabled={meeting.state !== "live" || !line.trim()} onClick={() => void send()}>Send</button>
        </div>
      </div>

      <div style={{ display: "grid", gap: "1rem" }}>
        <div style={card}>
          <h3 style={{ ...h3, fontSize: "0.88rem" }}>Controls</h3>
          <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.6rem" }}>
            {meeting.state === "paused"
              ? <button type="button" className="btn-secondary" onClick={() => void act({ action: "resume" })}>Resume agent</button>
              : <button type="button" className="btn-secondary" disabled={meeting.state !== "live"} onClick={() => void act({ action: "pause" })}>Pause agent</button>}
            <button type="button" className="btn-secondary" disabled={meeting.state !== "live"} onClick={() => void act({ action: "pause" })}>Take over (mute agent)</button>
            <button type="button" className="btn-secondary" disabled={!active} onClick={() => void act({ action: "autoreply", on: !(meeting.autoReply !== false) })}>{meeting.autoReply === false ? "Turn answers on" : "Turn answers off"}</button>
            {over
              ? <button type="button" className="btn-primary" disabled={restarting} title="The meeting is over. The AI joins it again, and the slides or demo start from the beginning." onClick={() => void restart()}>{restarting ? "Starting…" : "Start the meeting again"}</button>
              : <button type="button" className="btn-secondary" disabled={leaving || !(active || meeting.state === "scheduled")} style={{ color: RED, borderColor: RED }} onClick={() => void leave()}>{leaving ? "Leaving…" : meeting.state === "scheduled" ? "Cancel scheduled join" : "Leave meeting"}</button>}
          </div>
        </div>
        <div style={card}>
          <h3 style={{ ...h3, fontSize: "0.88rem" }}>Approvals ({pending.length})</h3>
          {pending.length === 0 ? <div style={{ ...muted, marginTop: "0.3rem" }}>Nothing waiting.</div> : pending.map((a) => (
            <div key={a.id} style={{ marginTop: "0.6rem", fontSize: "0.82rem" }}>{a.kind === "share-screen" ? "Share screen" : "Post chat link"}: {a.text}
              <Row gap="0.4rem"><button type="button" className="btn-primary" onClick={() => void act({ action: "approve", approvalId: a.id })}>Approve</button><button type="button" className="btn-secondary" onClick={() => void act({ action: "deny", approvalId: a.id })}>Deny</button></Row>
            </div>
          ))}
        </div>
        <div style={card}>
          <h3 style={{ ...h3, fontSize: "0.88rem" }}>Deferred to human ({meeting.deferred.length})</h3>
          {meeting.deferred.length === 0 ? <div style={{ ...muted, marginTop: "0.3rem" }}>Prices, dates and terms are left to you. They are listed here.</div> : meeting.deferred.map((d) => <div key={d.id} style={{ fontSize: "0.82rem", marginTop: "0.4rem" }}>{d.text}</div>)}
          {meeting.deferred.length ? <div style={{ ...muted, fontSize: "0.7rem", marginTop: "0.4rem" }}>Added to follow-ups.</div> : null}
        </div>
        {credits.perMinute ? (
          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between" }}><h3 style={{ ...h3, fontSize: "0.88rem" }}>Credits</h3><Chip>{left === null ? "not charged" : `${left} left`}</Chip></div>
            <div style={{ height: 8, borderRadius: 4, background: "var(--bg-hover, rgba(127,127,127,.18))", marginTop: "0.6rem", overflow: "hidden" }}><div style={{ width: `${share}%`, height: "100%", background: "var(--accent)" }} /></div>
            <div style={{ ...muted, marginTop: "0.3rem" }}>{used} used this meeting · {credits.perMinute} per minute</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ── Summaries ───────────────────────────────────────────────────────────────

const DECISION = /\b(we (have )?decided|decision|agreed|let's go with|we'll go with|approved)\b/i;

function notesText(m: Meeting, p?: Persona, md = false): string {
  const H = (t: string) => (md ? `## ${t}` : t.toUpperCase());
  const B = (t: string) => (md ? `- ${t}` : `- ${t}`);
  return [
    md ? `# ${m.title}` : m.title, `${p ? `${botName(p)} · ` : ""}${PLATFORM[m.platform]} · ${m.minutes} min`, "",
    H("Summary"), m.summary || "(none)", "",
    H("Action items"), ...(m.actions.length ? m.actions.map(B) : ["(none found)"]), "",
    H("Left to a person"), ...(m.deferred.length ? m.deferred.map((d) => B(d.text)) : ["(nothing)"]), "",
    H("Transcript"), ...m.transcript.map((l) => `${l.speaker}: ${l.text}`),
  ].join("\n");
}

function saveText(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

/** Opens the browser's print dialog for the notes; "Save as PDF" is one of its choices. */
function printText(title: string, text: string) {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.appendChild(f);
  const d = f.contentDocument;
  if (!d) { f.remove(); return; }
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  d.open(); d.write(`<!doctype html><title>${esc(title)}</title><pre style="font:13px/1.5 system-ui,sans-serif;white-space:pre-wrap">${esc(text)}</pre>`); d.close();
  f.contentWindow?.focus(); f.contentWindow?.print();
  setTimeout(() => f.remove(), 2000);
}

/** Adds time to a meeting in progress, so the AI does not warn or leave at the planned end. */
function ExtendTime({ id }: { id: string }) {
  const [msg, setMsg] = useState("");
  const add = async (minutes: number) => { const r = await api(`meetings/${id}`, "POST", { action: "extend", minutes }); setMsg(r.ok ? `Added ${minutes} minutes.` : r.error ?? "Could not add time."); };
  return (
    <div style={{ marginTop: "0.5rem" }}>
      <Row><button type="button" className="btn-secondary" onClick={() => void add(15)}>Add 15 min</button><button type="button" className="btn-secondary" onClick={() => void add(30)}>Add 30 min</button></Row>
      {msg ? <p role="status" style={{ ...muted, fontSize: "0.78rem", margin: "0.3rem 0 0" }}>{msg}</p> : null}
    </div>
  );
}

/** The invite link of a Cluvex meeting room: copy it, send it to the people, or open the room yourself. A fresh signed link is made each time. */
function RoomInvite({ id }: { id: string }) {
  const [msg, setMsg] = useState("");
  const get = async (): Promise<string | null> => {
    const r = await api(`meetings/${id}`, "POST", { action: "roomlink" });
    if (!r.ok || typeof r.link !== "string") { setMsg(r.error ?? "Could not make the link."); return null; }
    return r.link;
  };
  const copy = async () => {
    const link = await get();
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setMsg("Invite link copied. Send it to the people who should join (valid for 12 hours)."); }
    catch { setMsg(link); }
  };
  const openRoom = async () => { const link = await get(); if (link) window.open(link, "_blank", "noopener"); };
  return (
    <div style={{ marginTop: "0.6rem", display: "grid", gap: 6 }}>
      <Row><button type="button" className="btn-primary" onClick={() => void copy()}>Copy invite link</button><button type="button" className="btn-secondary" onClick={() => void openRoom()}>Open the room</button></Row>
      {msg ? <p role="status" style={{ ...muted, fontSize: "0.8rem", margin: 0, overflowWrap: "anywhere" }}>{msg}</p> : null}
    </div>
  );
}

const NO_MEETING: Meeting = { id: "", personaId: "", title: "[meeting name]", url: "", platform: "other", mode: "attend", brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" }, scheduledFor: null, state: "ended", botId: "", transcript: [], approvals: [], deferred: [], summary: "", actions: [], minutes: 0, createdAt: 0 };

function SummariesTab({ m: found, list, setSel, personas, open }: { m: Meeting | undefined; list: Meeting[]; setSel: (id: string) => void; personas: Persona[]; open: (id: string) => void }) {
  const m = found ?? NO_MEETING;
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const p = personas.find((x) => x.id === m.personaId);
  const dur = !found ? "—" : m.startedAt && m.endedAt ? clock(m.endedAt - m.startedAt) : `${m.minutes} min`;
  const att: import("@/lib/ai-meeting/types").Attendee[] = m.attendance ?? [...new Set(m.transcript.filter((l) => !l.ai && !/\(AI\)$/.test(l.speaker)).map((l) => l.speaker))].map((name) => ({ name, firstAt: m.startedAt ?? m.createdAt, lastAt: m.endedAt ?? m.createdAt, lines: m.transcript.filter((l) => l.speaker === name).length }));
  const people = att.length;
  const listeners = att.filter((a) => a.lines === 0).length;
  const decisions = m.transcript.filter((l) => DECISION.test(l.text)).slice(0, 8);
  const t0 = m.startedAt ?? m.createdAt;
  const audit: { at: number; text: string }[] = [
    ...(m.botId && m.startedAt ? [{ at: m.startedAt, text: "Disclosure and recording notice posted" }] : []),
    ...m.deferred.map((d) => ({ at: d.at, text: `Commitment deferred: ${d.text.slice(0, 90)}` })),
    ...m.approvals.filter((a) => a.decided).map((a) => ({ at: a.at, text: `${a.kind === "share-screen" ? "Screen share" : "Chat link"} ${a.decided}` })),
    ...(m.endedAt ? [{ at: m.endedAt, text: "Agent left meeting" }] : []),
  ].sort((a, b) => a.at - b.at);
  const fileName = (ext: string) => `${m.title.replace(/[^\w-]+/g, "-").slice(0, 60) || "meeting"}.${ext}`;
  const rows: { key: string; text: string; owner: string; chip: "Draft" | "Deferred" }[] = [
    ...m.actions.map((a, i) => ({ key: `a${i}`, text: a, owner: "Owner not set", chip: "Draft" as const })),
    ...m.deferred.map((d) => ({ key: d.id, text: d.text, owner: "Human", chip: "Deferred" as const })),
  ];
  const chosen = rows.filter((r) => r.chip === "Draft" && ticked[r.key]);
  const mailItems = (chosen.length ? chosen : rows.filter((r) => r.chip === "Draft")).map((r) => `- ${r.text}`);
  const mail = `mailto:?subject=${encodeURIComponent(`Follow-up: ${m.title}`)}&body=${encodeURIComponent(`${m.summary ? `${m.summary}\n\n` : ""}Next steps:\n${mailItems.join("\n")}\n`)}`;
  const pick = (
    <select className="input" aria-label="Meeting" value={m.id} onChange={(e) => setSel(e.target.value)} style={{ maxWidth: 260, fontSize: "0.78rem", fontWeight: 600 }}>
      {list.map((x) => <option key={x.id} value={x.id}>{x.title} · {new Date(x.startedAt ?? x.createdAt).toLocaleDateString()}</option>)}
    </select>
  );

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {!found ? <div role="status" style={{ ...card, fontSize: "0.84rem" }}><b>No finished meetings yet.</b> <span style={muted}>This is how a summary looks. It fills in after a meeting ends.</span></div> : null}
      <Row>
        <Chip>Duration {dur}</Chip><Chip>Minutes billed: {found ? (m.billedMinutes ?? m.minutes) : "—"}</Chip><Chip>Attendees {found ? people : "—"}</Chip>
        {m.botId ? <Chip tone="good">Disclosure delivered</Chip> : null}{m.botId ? <Chip tone="good">Recording notice posted</Chip> : null}
        <div style={{ flex: 1 }} />{list.length > 1 ? pick : null}
      </Row>
      {m.state === "failed" ? <div style={{ color: RED, fontSize: "0.82rem" }}>{m.error}</div> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))", gap: "1rem", alignItems: "start" }}>
        <div style={{ display: "grid", gap: "1rem", minWidth: 0 }}>
          <div style={card}>
            <h3 style={h3}>Summary</h3>
            <div style={{ fontSize: "0.86rem", marginTop: "0.4rem", lineHeight: 1.5 }}>{m.summary || "The summary appears when the transcript is ready. Open the meeting to refresh."}</div>
          </div>
          <div style={card}>
            <Row>
              <h3 style={h3}>Action items</h3><div style={{ flex: 1 }} />
              {mailItems.length ? <a className="btn-primary" href={mail} style={{ textDecoration: "none" }}>Send follow-up email</a> : <button type="button" className="btn-primary" disabled>Send follow-up email</button>}
            </Row>
            {rows.length ? rows.map((r) => (
              <label key={r.key} style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.84rem", marginTop: "0.6rem" }}>
                <input type="checkbox" disabled={r.chip === "Deferred"} checked={Boolean(ticked[r.key])} onChange={(e) => setTicked((t) => ({ ...t, [r.key]: e.target.checked }))} />
                <span style={{ flex: 1, minWidth: 0 }}>{r.text}</span>
                <span style={{ ...muted, whiteSpace: "nowrap" }}>{r.owner}</span>
                <Chip tone={r.chip === "Deferred" ? "bad" : "warn"}>{r.chip}</Chip>
              </label>
            )) : <div style={{ ...muted, marginTop: "0.4rem" }}>None found.</div>}
            <div style={{ ...muted, fontSize: "0.72rem", marginTop: "0.7rem" }}>The button opens a draft in your email app. Nothing is sent from here and nothing is approved for you.</div>
          </div>
          <div style={card}>
            <h3 style={h3}>Decisions</h3>
            {decisions.length ? decisions.map((l, i) => <div key={i} style={{ fontSize: "0.84rem", marginTop: "0.4rem" }}><b>{l.speaker}:</b> {l.text}</div>) : <div style={{ ...muted, marginTop: "0.3rem" }}>No decisions were stated in the transcript.</div>}
          </div>
        </div>
        <div style={{ display: "grid", gap: "1rem", alignContent: "start", minWidth: 0 }}>
          <div style={card}>
            <h3 style={h3}>Attendance</h3>
            {att.length ? att.map((a) => <div key={a.name} style={{ display: "flex", gap: "0.7rem", alignItems: "center", fontSize: "0.82rem", marginTop: "0.5rem" }}><b style={{ flex: 1, minWidth: 0 }}>{a.name}</b><span style={muted}>{a.joinedAt ? `in ${clock(a.joinedAt - t0)}${a.leftAt ? ` to ${clock(a.leftAt - t0)}` : ""}` : `heard ${clock(a.firstAt - t0)} to ${clock(a.lastAt - t0)}`}</span>{a.sharedScreen ? <Chip>shared screen</Chip> : null}<Chip tone={a.lines === 0 ? "neutral" : "good"}>{a.lines === 0 ? "listened only" : `${a.lines} line${a.lines === 1 ? "" : "s"}`}</Chip></div>) : <div style={{ ...muted, marginTop: "0.3rem" }}>No one spoke, so nobody was counted.</div>}
            <div style={{ ...muted, fontSize: "0.72rem", marginTop: "0.6rem" }}>{listeners ? `${listeners} listened only. ` : ""}People are counted when the meeting service reports them joining, and when they speak.</div>
          </div>
          {m.demoRecords?.length ? (
            <div style={card}>
              <h3 style={h3}>Live demo</h3>
              {m.demoRecords.slice().reverse().map((r) => (
                <details key={r.run} open={r.run === m.demoRecords![m.demoRecords!.length - 1].run} style={{ marginTop: "0.7rem" }}>
                  <summary style={{ cursor: "pointer", fontSize: "0.84rem", display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
                    <b>{r.title}</b>
                    <Chip tone={r.outcome === "finished" ? "good" : r.outcome === "failed" ? "bad" : "neutral"}>{r.outcome === "finished" ? "Finished" : r.outcome === "failed" ? "Stopped by a problem" : "Stopped early"}</Chip>
                    <span style={muted}>{r.stepsDone} of {r.total} steps · {clock(r.endedAt - r.startedAt)} · {new Date(r.startedAt).toLocaleString()}</span>
                  </summary>
                  {r.error ? <div role="alert" style={{ color: RED, fontSize: "0.8rem", marginTop: "0.4rem" }}>{r.error}</div> : null}
                  {r.notes.map((t, i) => <div key={i} style={{ ...muted, marginTop: "0.3rem" }}>{t}</div>)}
                  {r.steps.map((st) => (
                    <div key={st.n} style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start", fontSize: "0.8rem", marginTop: "0.5rem" }}>
                      <span aria-label={st.ok ? "worked" : "did not work"} style={{ color: st.ok ? "#4ade80" : RED, fontWeight: 700, width: 14 }}>{st.ok ? "✓" : "✗"}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>{st.n + 1}. {st.label}{st.error ? <span style={{ color: RED }}> ({st.error})</span> : null}</span>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {st.shot ? <img loading="lazy" alt={`Screen after step ${st.n + 1}`} src={`/api/ai-meeting/meetings/${encodeURIComponent(m.id)}/demo-shot?run=${r.run}&n=${st.n}`} style={{ width: 160, borderRadius: 6, border: "1px solid var(--border)" }} /> : null}
                    </div>
                  ))}
                </details>
              ))}
              <div style={{ ...muted, fontSize: "0.72rem", marginTop: "0.6rem" }}>Saved with the meeting. The pictures are small and show only what the AI&apos;s browser showed. The demo itself stays in the Demos tab until you delete it.</div>
            </div>
          ) : null}
          {m.quizResults?.length ? (
            <div style={card}>
              <h3 style={h3}>Quiz results</h3>
              {[...new Set(m.quizResults.map((r) => r.slide))].map((s) => {
                const rs = m.quizResults!.filter((r) => r.slide === s);
                return (
                  <div key={s} style={{ marginTop: "0.6rem" }}>
                    <div style={{ fontSize: "0.82rem" }}><b>Slide {s + 1}:</b> {rs[0].question}</div>
                    {rs.map((r, i) => <div key={i} style={{ display: "flex", gap: "0.6rem", alignItems: "center", fontSize: "0.8rem", marginTop: "0.3rem" }}><span style={{ flex: 1, minWidth: 0 }}><b>{r.speaker}:</b> {r.text}</span><Chip tone={r.verdict === "correct" ? "good" : r.verdict === "partly" ? "warn" : "bad"}>{r.verdict === "partly" ? "partly right" : r.verdict}</Chip></div>)}
                  </div>
                );
              })}
              <div style={{ ...muted, fontSize: "0.72rem", marginTop: "0.6rem" }}>Graded by the AI against your answer key. Treat it as a guide, not a mark.</div>
            </div>
          ) : null}
          <div style={card}>
            <h3 style={h3}>Deferred commitments</h3>
            {m.deferred.length ? <>{m.deferred.map((d) => <div key={d.id} style={{ fontSize: "0.84rem", marginTop: "0.5rem" }}>{d.text}</div>)}<div style={{ ...muted, fontSize: "0.72rem", marginTop: "0.6rem" }}>Assign to a human before follow-up is sent.</div></> : <div style={{ ...muted, marginTop: "0.3rem" }}>Nothing was left to a person.</div>}
          </div>
          <div style={card}>
            <h3 style={h3}>Audit trail</h3>
            {audit.length ? audit.map((a, i) => <div key={i} style={{ display: "flex", gap: "0.7rem", alignItems: "center", fontSize: "0.82rem", marginTop: "0.5rem" }}><Chip>{clock(a.at - t0)}</Chip><span>{a.text}</span></div>) : <div style={{ ...muted, marginTop: "0.3rem" }}>No events recorded.</div>}
          </div>
          <div style={card}>
            <h3 style={h3}>Export</h3>
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.6rem" }}>
              <button type="button" className="btn-secondary" style={{ flex: 1 }} title="Opens the print dialog: choose Save as PDF" onClick={() => printText(m.title, notesText(m, p))}>PDF</button>
              <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={() => saveText(fileName("md"), notesText(m, p, true), "text/markdown")}>Markdown</button>
              <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={!m.transcript.length} onClick={() => saveText(fileName("txt"), m.transcript.map((l) => `${l.speaker}: ${l.text}`).join("\n"))}>Transcript</button>
            </div>
            <button type="button" className="btn-secondary" style={{ marginTop: "0.6rem" }} disabled={!found} onClick={() => open(m.id)}>Open in Live</button>
          </div>
        </div>
      </div>
      <div style={card}>
        <h3 style={h3}>Transcript ({m.transcript.length} lines)</h3>
        <div style={{ maxHeight: 280, overflowY: "auto", fontSize: "0.82rem", display: "grid", gap: "0.35rem", marginTop: "0.5rem" }}>{m.transcript.length ? m.transcript.map((l, i) => <div key={i}><b>{l.speaker}:</b> {l.text}</div>) : <span style={muted}>No transcript.</span>}</div>
      </div>
    </div>
  );
}

// ── Test room ───────────────────────────────────────────────────────────────

/** A Presenter meeting with nothing to show yet: pick a saved live demo or a slide deck now, instead of having to schedule the meeting again. */
function AttachShow({ meeting, act }: { meeting: Meeting; act: (b: object) => Promise<boolean> }) {
  const { demos } = useDemos();
  const { decks } = useDecks();
  const [pick, setPick] = useState("");
  const [approve, setApprove] = useState(false);
  const [browser, setBrowser] = useState<"" | "openmausbot" | "playwright">("");
  const [busy, setBusy] = useState(false);
  const over = meeting.state === "ended" || meeting.state === "failed";
  const attach = async () => {
    if (!pick) return;
    const [kind, id] = [pick.slice(0, 4), pick.slice(5)];
    setBusy(true);
    try { await act({ action: "attach", ...(kind === "demo" ? { demoId: id, ...(browser ? { demoBrowser: browser } : {}) } : { deckId: id }), shareApproved: approve }); } finally { setBusy(false); }
  };
  return (
    <div style={card}>
      <h3 style={{ margin: 0, fontSize: "0.88rem" }}>Show something in this meeting</h3>
      <div style={{ ...muted, marginTop: 6 }}>{over ? "This meeting is over. Schedule a new one with the demo or slides chosen." : "Nothing is chosen yet. Pick a saved live demo or a slide deck to show on screen."}</div>
      {over ? null : demos.length + decks.length === 0 ? <div style={{ ...muted, marginTop: 8 }}>You have no saved demos or slides yet. Create one in the Demos or Slides tab.</div> : (
        <>
          <select className="input" aria-label="Demo or slides to show" style={{ ...full, marginTop: 8 }} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose…</option>
            {demos.length ? <optgroup label="Live demos">{demos.map((d) => <option key={d.id} value={`demo:${d.id}`}>{d.title} ({d.steps.length} steps)</option>)}</optgroup> : null}
            {decks.length ? <optgroup label="Slides">{decks.map((d) => <option key={d.id} value={`deck:${d.id}`}>{d.title} ({d.slides.length})</option>)}</optgroup> : null}
          </select>
          {pick.startsWith("demo:") ? (
            <select className="input" aria-label="Browser the demo runs in" style={{ ...full, marginTop: 8 }} value={browser} onChange={(e) => setBrowser(e.target.value as typeof browser)}>
              <option value="">Automatic (OpenMausBot when it is running)</option>
              <option value="openmausbot">OpenMausBot browser</option>
              <option value="playwright">Built-in browser</option>
            </select>
          ) : null}
          <label style={{ display: "flex", gap: "0.5rem", fontSize: "0.8rem", alignItems: "flex-start", marginTop: 8 }}><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} style={{ marginTop: 3 }} />I approve sharing the screen in this meeting. Otherwise the AI asks me first.</label>
          <button type="button" className="btn-primary" style={{ marginTop: 10 }} disabled={!pick || busy} onClick={() => void attach()}>{busy ? "Adding…" : "Add to this meeting"}</button>
        </>
      )}
    </div>
  );
}


/**
 * Rehearse how slides or a live demo will look in a real meeting. It starts a short, free test meeting in a Cluvex room with the chosen
 * slides or demo, and opens the room in a new tab: you sit in it as the only attendee, and the AI greets you, presents and answers, exactly as it would live.
 */
function TestPresentation({ p, upsert }: { p: Persona; upsert: (m: Meeting) => void }) {
  const { demos } = useDemos();
  const { decks } = useDecks();
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [run, setRun] = useState<{ id: string; link: string; title: string } | null>(null);
  const [browser, setBrowser] = useState<"" | "openmausbot" | "playwright">(""); // "": the choice saved with the demo
  const [omb, setOmb] = useState<{ configured: boolean; reachable: boolean; message: string } | null>(null);
  const usable = p.status === "active" && !consentLapsed(p);
  useEffect(() => {
    let off = false;
    void api("status").then((r) => { if (!off && r.openMausBot) { const o = r.openMausBot as { configured: boolean; reachable: boolean; message: string }; setOmb(o); if (o.reachable) setBrowser((b) => b || "openmausbot"); } });
    return () => { off = true; };
  }, []);
  const none = demos.length + decks.length === 0;
  const label = (() => { const [k, id] = [pick.slice(0, 4), pick.slice(5)]; return k === "demo" ? demos.find((d) => d.id === id)?.title : decks.find((d) => d.id === id)?.title; })();
  const begin = async () => {
    if (!pick || busy) return;
    setErr(""); setBusy(true);
    const win = typeof window !== "undefined" ? window.open("", "_blank") : null; // opened now, while the click still counts, and sent to the room below
    try {
      const [k, id] = [pick.slice(0, 4), pick.slice(5)];
      const title = `Test: ${label ?? "presentation"}`;
      const made = await api("meetings", "POST", { personaId: p.id, title, inHouse: true, test: true, mode: "presenter", durationMin: 30, autoReply: true, ...(k === "demo" ? { demoId: id, ...(browser ? { demoBrowser: browser } : {}) } : { deckId: id }), shareApproved: true });
      if (!made.ok) { setErr(made.error ?? "Could not start the test."); win?.close(); return; }
      const mid = (made.meeting as Meeting).id;
      const started = await api(`meetings/${mid}`, "POST", { action: "start" });
      if (!started.ok) { setErr(started.error ?? "Could not start the test."); win?.close(); return; }
      upsert(started.meeting as Meeting);
      const l = await api(`meetings/${mid}`, "POST", { action: "roomlink", local: true });
      const link = typeof l.link === "string" ? l.link : "";
      if (!l.ok || !link) { setErr(l.error ?? "The test started but its room link could not be made. Open it from the Live tab."); win?.close(); return; }
      if (win) win.location.href = link;
      setRun({ id: mid, link, title });
    } finally { setBusy(false); }
  };
  const end = async () => {
    if (!run) return;
    const r = await api(`meetings/${run.id}`, "POST", { action: "stop" });
    if (r.ok) upsert(r.meeting as Meeting);
    setRun(null);
  };
  return (
    <div style={card}>
      <h3 style={h3}>Test a presentation</h3>
      <div style={{ ...muted, marginTop: 4 }}>Rehearse how slides or a live demo will look in a real meeting. This opens a short test meeting in a Cluvex room (free, closes by itself after 30 minutes). You are the only attendee: {p.name} greets you, presents, shares the screen and answers your questions, just as it would live.</div>
      {none ? <div style={{ ...muted, marginTop: 10 }}>You have no saved demos or slides yet. Create one in the Demos or Slides tab first.</div> : run ? (
        <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
          <div role="status"><b>{run.title}</b> is running. If its tab did not open, <a href={run.link} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>open the room</a>.</div>
          <div style={muted}>Watch it in the room tab. You can also follow or stop it from the Live tab.</div>
          <div><button type="button" className="btn-secondary" onClick={() => void end()}>End the test</button></div>
        </div>
      ) : (
        <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <select className="input" aria-label="Demo or slides to test" style={{ minWidth: 260, flex: "1 1 260px" }} value={pick} onChange={(e) => setPick(e.target.value)} disabled={busy}>
            <option value="">Choose a demo or slides…</option>
            {demos.length ? <optgroup label="Live demos">{demos.map((d) => <option key={d.id} value={`demo:${d.id}`}>{d.title} ({d.steps.length} steps)</option>)}</optgroup> : null}
            {decks.length ? <optgroup label="Slides">{decks.map((d) => <option key={d.id} value={`deck:${d.id}`}>{d.title} ({d.slides.length})</option>)}</optgroup> : null}
          </select>
          {pick.startsWith("demo:") ? (
            <select className="input" aria-label="Browser the demo runs in" style={{ minWidth: 200 }} value={browser} onChange={(e) => setBrowser(e.target.value as typeof browser)} disabled={busy}>
              <option value="">Automatic (OpenMausBot when it is running)</option>
              <option value="openmausbot">OpenMausBot browser{omb ? (omb.reachable ? "" : " (not running)") : ""}</option>
              <option value="playwright">Built-in browser</option>
            </select>
          ) : null}
          <button type="button" className="btn-primary" disabled={!pick || busy || !usable} onClick={() => void begin()}>{busy ? "Starting…" : "Start test presentation"}</button>
        </div>
      )}
      {pick.startsWith("demo:") && browser === "openmausbot" && omb && !omb.reachable ? <div role="status" style={{ color: "var(--amber-400, #fbbf24)", fontSize: "0.8rem", marginTop: 8 }}>{omb.message || "The OpenMausBot demo browser is not running."} Start it, or pick the built-in browser.</div> : null}
      {!usable ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.8rem", marginTop: 8 }}>This persona is not active, so it cannot present yet.</div> : null}
      {err ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.82rem", marginTop: 8 }}>{err}</div> : null}
    </div>
  );
}

// Follows TestRoom.dc.html: avatar + state + controls + latency on the left; conversation, expression cues and knowledge used on the right.

const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "is", "are", "was", "be", "do", "you", "your", "can", "what", "how", "i", "it", "this", "that", "me", "my", "we", "our", "please", "tell", "about"]);
const words = (t: string): string[] => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
/** The lines of the persona's own facts that share the most words with the question and the answer. */
function closestFacts(knowledge: string, question: string, answer: string, max = 2): string[] {
  const want = new Set([...words(question), ...words(answer)]);
  if (want.size === 0) return [];
  return knowledge.split(/\n+|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 8)
    .map((line) => ({ line, hits: new Set(words(line).filter((w) => want.has(w))).size }))
    .filter((x) => x.hits >= 2).sort((a, b) => b.hits - a.hits).slice(0, max).map((x) => x.line.slice(0, 140));
}

interface Turn { who: "you" | "ai" | "note"; text: string; handOff?: boolean; facts?: string[] }

interface SRResult { isFinal: boolean; 0: { transcript: string } }
interface SR {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<SRResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
const speechCtor = (): (new () => SR) | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const SPEECH_LANG: Record<string, string> = { English: "en-IN", Hinglish: "en-IN", Hindi: "hi-IN", Bengali: "bn-IN", Marathi: "mr-IN", Gujarati: "gu-IN", Tamil: "ta-IN", Telugu: "te-IN", Kannada: "kn-IN", Malayalam: "ml-IN", Punjabi: "pa-IN", Odia: "or-IN", Urdu: "ur-IN" };
type Phase = "idle" | "listening" | "thinking" | "speaking";

function TestRoom({ personas, id, setId, upsert }: { personas: Persona[]; id: string; setId: (id: string) => void; upsert: (m: Meeting) => void }) {
  const ready = personas.filter((x) => x.status === "active");
  const p = ready.find((x) => x.id === id) ?? ready[0] ?? personas[0];
  if (!p) return <div style={card}><b>Create a persona first.</b><div style={muted}>Open the Personas tab and add one. Then talk to it here before it joins a real meeting.</div></div>;
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <TestSession key={p.id} p={p} personas={personas} setId={setId} />
      <TestPresentation key={`pres-${p.id}`} p={p} upsert={upsert} />
    </div>
  );
}

const MAX_PRESENT = 10; // points it goes on with by itself in a test before it waits for a person
/** One live test conversation with one persona: speak or type, and it answers out loud (its cloned voice when it has one, else the browser's voice). */
function TestSession({ p, personas, setId }: { p: Persona; personas: Persona[]; setId: (id: string) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [ms, setMs] = useState<number | null>(null);
  const [ttsMs, setTtsMs] = useState<number | null>(null);
  const [chat, setChat] = useState<Turn[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [micOn, setMicOn] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [heard, setHeard] = useState("");
  const [voiceNote, setVoiceNote] = useState("");
  const [blocked, setBlocked] = useState<BlockedKind | null>(null);
  const [askMic, setAskMic] = useState(false);
  const [playVideo, setPlayVideo] = useState(false);
  const [lipOn, setLipOn] = useState(false);
  const [clip, setClip] = useState<string | null>(null);
  const clipEl = useRef<HTMLVideoElement>(null);
  const [level, setLevel] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const rec = useRef<SR | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const micRef = useRef(false);
  const mutedRef = useRef(false);
  const busyRef = useRef(false);
  const speakingRef = useRef(false);
  const gen = useRef(0);
  const micStream = useRef<MediaStream | null>(null);
  const clipBusy = useRef(false);
  const meterStop = useRef<(() => void) | null>(null);
  const utter = useRef<SpeechSynthesisUtterance | null>(null);
  const quiet = useRef(0);
  const chatRef = useRef<Turn[]>([]);
  const textRef = useRef("");
  const presentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const presentCount = useRef(0);
  const heardRef = useRef("");
  chatRef.current = chat; textRef.current = text; heardRef.current = heard;
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [chat.length]);
  // Warm the routes the first answer needs, so the first question does not wait for them to start up (a GET is refused with 405, but it loads the route).
  useEffect(() => { for (const u of ["/api/ai-meeting/test/stream", `/api/ai-meeting/personas/${p.id}/speak`]) void fetch(u, { cache: "no-store" }).catch(() => undefined); }, [p.id]);
  useEffect(() => { const v = vid.current; if (!v) return; if (phase === "speaking" && playVideo) void v.play().catch(() => setBlocked("video")); else v.pause(); }, [phase, playVideo]);
  useEffect(() => { const v = clipEl.current; if (clip && v) void v.play().catch(() => setBlocked("audio")); }, [clip]);
  useEffect(() => () => {
    gen.current++; micRef.current = false; if (presentTimer.current) clearTimeout(presentTimer.current); rec.current?.abort(); audio.current?.pause(); meterStop.current?.(); micStream.current?.getTracks().forEach((t) => t.stop());
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);
  const wantsEleven = p.voiceChoice?.mode === "library" || (p.voiceChoice?.mode !== "browser" && Boolean(p.voiceId));
  const usable = p.status === "active" && !consentLapsed(p);
  const lang = SPEECH_LANG[p.language] ?? "en-IN";
  const video = p.media?.video;
  const photo = p.media?.photo;
  const mediaSrc = (k: "video" | "photo", at: number) => `/api/ai-meeting/personas/${p.id}/media?kind=${k}&v=${at}`;

  const stopSpeech = () => {
    if (audio.current) { audio.current.pause(); audio.current = null; }
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    speakingRef.current = false;
  };
  const resting = (): Phase => (busyRef.current ? "thinking" : micRef.current && !mutedRef.current ? "listening" : "idle");

  const releaseStream = () => { meterStop.current?.(); meterStop.current = null; setLevel(0); micStream.current?.getTracks().forEach((t) => t.stop()); micStream.current = null; };
  /** A small live level bar from the open microphone, so you can see the page is hearing you. */
  const startMeter = () => {
    const stream = micStream.current;
    if (!stream || meterStop.current) return;
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    const t = setInterval(() => { an.getFloatTimeDomainData(buf); let sum = 0; for (const v of buf) sum += v * v; setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 6)); }, 100);
    meterStop.current = () => { clearInterval(t); void ctx.close(); };
  };
  const micFailed = (note: string, blockedMic = false) => {
    micRef.current = false; setMicOn(false); setHeard(""); releaseStream(); setPhase(resting());
    if (blockedMic) { setBlocked("mic"); setVoiceNote(""); } else setVoiceNote(note);
  };
  const micError = (e: unknown) => {
    const n = e instanceof DOMException ? e.name : "";
    if (n === "NotFoundError" || n === "OverconstrainedError") micFailed("No microphone was found. Connect one, or type below.");
    else if (n === "NotReadableError") micFailed("Another app is using the microphone. Close it and try again, or type below.");
    else micFailed("", true);
  };

  /** For browsers with no built-in speech recognition (Firefox): record a phrase, cut it at the pause, and turn it into text on the server. */
  const listenByRecording = async () => {
    if (clipBusy.current) return;
    clipBusy.current = true;
    let next = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { micFailed("This browser cannot record the microphone. Type below instead."); return; }
      let stream = micStream.current;
      if (!stream) { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); micStream.current = stream; }
      if (!micRef.current || mutedRef.current) return;
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      setPhase("listening");
      const spoke = await new Promise<boolean>((resolve) => {
        let said = false;
        const t0 = performance.now();
        let last = t0;
        mr.onstop = () => resolve(said && micRef.current && !mutedRef.current);
        mr.start();
        const tick = setInterval(() => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += v * v;
          const now = performance.now();
          if (Math.sqrt(sum / buf.length) > 0.02) { said = true; last = now; setHeard("Hearing you…"); }
          const stop = !micRef.current || mutedRef.current || speakingRef.current || busyRef.current || (said && now - last > 1200) || (!said && now - t0 > 8000) || now - t0 > 20000;
          if (stop) { clearInterval(tick); if (mr.state !== "inactive") mr.stop(); else resolve(false); }
        }, 100);
      });
      void ctx.close();
      setHeard("");
      if (spoke && chunks.length) {
        const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
        setPhase("thinking");
        const res = await fetch("/api/ai-meeting/transcribe", { method: "POST", headers: { "Content-Type": blob.type.split(";")[0] || "audio/webm" }, body: blob });
        const j = (await res.json().catch(() => ({}))) as { text?: unknown; error?: string };
        if (!res.ok) { next = false; micFailed(j.error ?? "Could not turn your speech into text. Type below instead."); return; }
        const said = typeof j.text === "string" ? j.text.trim() : "";
        if (said) { next = false; clipBusy.current = false; void ask(said); return; }
        setPhase(resting());
      }
    } catch (e) {
      next = false; micError(e);
    } finally {
      clipBusy.current = false;
    }
    if (next && micRef.current && !mutedRef.current && !speakingRef.current && !busyRef.current) setTimeout(listen, 150);
  };

  const listen = () => {
    if (!micRef.current || mutedRef.current || speakingRef.current || busyRef.current || rec.current) return;
    const C = speechCtor();
    if (!C) { void listenByRecording(); return; }
    const r = new C();
    r.lang = lang; r.continuous = false; r.interimResults = true;
    let finalText = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) finalText += x[0].transcript; else interim += x[0].transcript; }
      quiet.current = 0; setVoiceNote((n) => (n.startsWith("I am not hearing") ? "" : n)); setHeard((finalText + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") micFailed("", true);
      else if (e.error === "audio-capture") micFailed("No microphone was found. Connect one, or type below.");
      else if (e.error === "network") micFailed("Speech recognition needs an internet connection. Type below instead.");
      else if (e.error === "language-not-supported") micFailed(`This browser has no speech recognition for ${p.language}. Type below instead.`);
      else if (e.error === "no-speech") { quiet.current += 1; if (quiet.current === 3) setVoiceNote("I am not hearing anything. Check that the right microphone is selected in your system sound settings and the level bar moves when you speak."); }
    };
    r.onend = () => {
      if (rec.current === r) rec.current = null;
      const said = finalText.trim();
      setHeard("");
      if (said) void ask(said);
      else if (micRef.current && !mutedRef.current && !speakingRef.current && !busyRef.current) setTimeout(listen, 250);
    };
    rec.current = r;
    setPhase("listening");
    try { r.start(); } catch { rec.current = null; }
  };

  const speak = async (line: string) => {
    const my = gen.current;
    speakingRef.current = true; setPhase("speaking");
    const finish = () => {
      if (my !== gen.current) return;
      speakingRef.current = false; audio.current = null;
      setPhase(resting());
      if (micRef.current && !mutedRef.current) setTimeout(listen, 150);
    };
    const t0 = performance.now();
    if (wantsEleven) {
      try {
        const res = await fetch(`/api/ai-meeting/personas/${p.id}/speak`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: line }) });
        if (my !== gen.current) return;
        if (res.ok && (res.headers.get("content-type") ?? "").includes("audio")) {
          const url = URL.createObjectURL(await res.blob());
          if (my !== gen.current) { URL.revokeObjectURL(url); return; }
          const a = new Audio(url);
          audio.current = a;
          a.onplaying = () => setTtsMs(Math.round(performance.now() - t0));
          a.onended = () => { URL.revokeObjectURL(url); finish(); };
          a.onerror = () => { URL.revokeObjectURL(url); finish(); };
          await a.play();
          setVoiceNote(p.voiceChoice?.mode === "library" ? `Speaking in the ready-made voice ${p.voiceChoice.name ?? ""}.` : "Speaking in this persona's cloned voice.");
          return;
        }
        if (res.status !== 409) { const j = (await res.json().catch(() => ({}))) as { error?: string }; setVoiceNote(`The cloned voice could not play${j.error ? ` (${j.error})` : ""}. Using the browser's voice.`); }
      } catch (e) { if (e instanceof DOMException && e.name === "NotAllowedError") setBlocked("audio"); else setVoiceNote("The cloned voice could not play. Using the browser's voice."); }
      if (my !== gen.current) return;
    }
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth) { setVoiceNote("This browser cannot speak out loud. The answer is shown as text."); finish(); return; }
    const u = new SpeechSynthesisUtterance(line);
    utter.current = u; // keep a reference: some browsers drop the utterance (and its end event) if it is garbage collected
    u.lang = lang;
    const all = synth.getVoices();
    const voice = (p.voiceChoice?.mode === "browser" && p.voiceChoice.id ? all.find((v) => v.voiceURI === p.voiceChoice?.id) : undefined) ?? all.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    let started = false;
    const watchdog = setTimeout(() => { if (!started && my === gen.current) { synth.cancel(); setVoiceNote("The browser's voice did not start. Check the sound is not muted and that this browser has a voice installed for " + p.language + "."); finish(); } }, 5000);
    u.onstart = () => { started = true; clearTimeout(watchdog); setTtsMs(Math.round(performance.now() - t0)); };
    u.onend = () => { clearTimeout(watchdog); finish(); };
    u.onerror = () => { clearTimeout(watchdog); finish(); };
    if (synth.speaking || synth.pending) synth.cancel();
    setTimeout(() => { if (my !== gen.current) { clearTimeout(watchdog); return; } synth.resume(); synth.speak(u); }, 80); // Chrome drops a speak() sent right after cancel()
    if (!wantsEleven) setVoiceNote(p.voiceChoice?.mode === "browser" ? `Speaking with the browser voice${voice ? ` ${voice.name}` : ""}.` : "Speaking with the browser's voice. In the persona's Voice step you can choose your uploaded voice or a ready-made voice.");
  };

  const clipEnded = () => {
    setClip(null); speakingRef.current = false;
    setPhase(resting());
    if (micRef.current && !mutedRef.current) setTimeout(listen, 150);
  };
  /** A reply as a lip-synced video: the server speaks the line, then MuAPI re-lips the persona's saved video to it (about a minute). Falls back to plain speech. */
  const speakLipsynced = async (line: string) => {
    const my = gen.current;
    speakingRef.current = true; setPhase("thinking");
    const fallback = async (why: string) => {
      if (my !== gen.current) return;
      speakingRef.current = false;
      setVoiceNote(`${why} Speaking without lip-sync.`);
      await speak(line);
    };
    const t0 = performance.now();
    setVoiceNote("Making the lip-synced reply. This takes about a minute…");
    const start = await fetch(`/api/ai-meeting/personas/${p.id}/lipsync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: line }) }).then((r) => r.json()).catch(() => null) as { ok?: boolean; error?: string; jobId?: string } | null;
    if (my !== gen.current) return;
    if (!start?.ok || !start.jobId) { await fallback(start?.error ?? "Could not start lip-sync."); return; }
    const until = Date.now() + 4.5 * 60_000;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 3000));
      if (my !== gen.current) return;
      const j = await fetch(`/api/ai-meeting/personas/${p.id}/lipsync?job=${encodeURIComponent(start.jobId)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { ok?: boolean; status?: string; step?: string; url?: string; error?: string } | null;
      if (!j) continue;
      if (!j.ok) { await fallback(j.error ?? "Lip-sync stopped."); return; }
      if (j.step) setVoiceNote(`Making the lip-synced reply: ${j.step}…`);
      if (j.status === "failed") { await fallback(j.error ?? "Lip-sync failed."); return; }
      if (j.status === "done" && j.url) { setTtsMs(Math.round(performance.now() - t0)); setVoiceNote("Playing the lip-synced reply."); setClip(j.url); setPhase("speaking"); return; }
    }
    await fallback("Lip-sync took too long.");
  };

  /** One sentence as audio in the persona's ElevenLabs voice, as an object URL (null: not available, so the browser voice is used). */
  const clipFor = async (sentence: string, my: number): Promise<string | null> => {
    if (!wantsEleven) return null;
    try {
      const res = await fetch(`/api/ai-meeting/personas/${p.id}/speak`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: sentence }) });
      if (my !== gen.current || !res.ok || !(res.headers.get("content-type") ?? "").includes("audio")) return null;
      return URL.createObjectURL(await res.blob());
    } catch { return null; }
  };
  const playUrl = (url: string, my: number, onStart: () => void): Promise<void> => new Promise((resolve) => {
    if (my !== gen.current) { URL.revokeObjectURL(url); resolve(); return; }
    const a = new Audio(url);
    audio.current = a;
    const end = () => { URL.revokeObjectURL(url); resolve(); };
    a.onplaying = onStart; a.onended = end; a.onerror = end;
    a.play().catch((e) => { if (e instanceof DOMException && e.name === "NotAllowedError") setBlocked("audio"); end(); });
  });
  const sayBrowser = (sentence: string, my: number, onStart: () => void): Promise<void> => new Promise((resolve) => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth || my !== gen.current) { resolve(); return; }
    const u = new SpeechSynthesisUtterance(sentence);
    utter.current = u; u.lang = lang;
    const all = synth.getVoices();
    const voice = (p.voiceChoice?.mode === "browser" && p.voiceChoice.id ? all.find((v) => v.voiceURI === p.voiceChoice?.id) : undefined) ?? all.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    u.onstart = onStart; u.onend = () => resolve(); u.onerror = () => resolve();
    synth.resume(); synth.speak(u);
  });
  /** Streams the answer and speaks it sentence by sentence. Returns false (nothing shown) when the stream could not start, so the caller can use the one-shot path. */
  const askStreaming = async (line: string, my: number, t0: number, next = false): Promise<boolean> => {
    let res: Response;
    try { res = await fetch("/api/ai-meeting/test/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ personaId: p.id, text: line, next, history: chatRef.current.filter((c) => c.who === "you" || c.who === "ai").slice(-12).map((c) => ({ who: c.who, text: c.text })) }) }); }
    catch { return false; }
    if (!res.ok || !res.body || !(res.headers.get("content-type") ?? "").includes("ndjson")) return false;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "", shown = "", firstAt = 0, deferred = false, empty = true, audioNoted = false;
    let chain: Promise<void> = Promise.resolve();
    const speakOne = (sentence: string) => {
      const clip = clipFor(sentence, my); // the voice request starts now, while earlier sentences are still playing
      chain = chain.then(async () => {
        if (my !== gen.current) return;
        speakingRef.current = true; setPhase("speaking");
        const mark = () => { if (!audioNoted) { audioNoted = true; setTtsMs(Math.round(performance.now() - firstAt)); } };
        const url = await clip;
        if (my !== gen.current) { if (url) URL.revokeObjectURL(url); return; }
        if (url) await playUrl(url, my, mark); else await sayBrowser(sentence, my, mark);
      });
    };
    const addToBubble = (sentence: string) => {
      const first = shown === "";
      shown = shown ? `${shown} ${sentence}` : sentence;
      setChat((c) => (first ? [...c, { who: "ai", text: shown }] : [...c.slice(0, -1), { ...c[c.length - 1], text: shown } as (typeof c)[number]]));
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done || my !== gen.current) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const row = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!row) continue;
          let ev: { sentence?: string; done?: boolean; deferred?: boolean; empty?: boolean };
          try { ev = JSON.parse(row); } catch { continue; }
          if (typeof ev.sentence === "string" && ev.sentence) {
            if (empty) { empty = false; firstAt = performance.now(); setMs(Math.round(firstAt - t0)); }
            addToBubble(ev.sentence); speakOne(ev.sentence);
          } else if (ev.done) deferred = ev.deferred === true;
        }
      }
    } catch { /* a broken stream: what was said stands */ }
    if (my !== gen.current) { try { await reader.cancel(); } catch { /* already closed */ } return true; }
    if (empty) { setChat((c) => [...c, { who: "note", text: "The AI stayed silent. Check that an Anthropic key is set in the Shared connector library." }]); busyRef.current = false; setBusy(false); setPhase(resting()); if (micRef.current && !mutedRef.current) setTimeout(listen, 150); return true; }
    setChat((c) => [...c.slice(0, -1), { ...c[c.length - 1], handOff: deferred, facts: deferred ? [] : closestFacts(p.knowledge, line, shown) } as (typeof c)[number]]);
    busyRef.current = false; setBusy(false);
    await chain;
    if (my !== gen.current) return true;
    speakingRef.current = false; audio.current = null;
    setPhase(resting());
    if (micRef.current && !mutedRef.current) setTimeout(listen, 150);
    armPresent(ANSWER_WAIT_MS); // 30 seconds for someone to answer or ask, then it goes on with the next point
    return true;
  };
  /** A presenter goes on by itself, as in a real meeting: the next point of its detailed content (or facts), then a question. Stops after a few points with nobody answering. */
  const presentNext = async () => {
    presentTimer.current = null;
    if (busyRef.current || speakingRef.current) { armPresent(4000); return; }
    if (textRef.current.trim() || heardRef.current.trim()) { armPresent(4000); return; } // someone is typing or talking: wait
    if (!usable || presentCount.current >= MAX_PRESENT) return;
    const my = gen.current;
    presentCount.current += 1;
    busyRef.current = true; setBusy(true); setPhase("thinking"); setTtsMs(null);
    rec.current?.abort(); rec.current = null;
    const ok = await askStreaming("", my, performance.now(), true);
    if (!ok && my === gen.current) { busyRef.current = false; setBusy(false); setPhase(resting()); }
  };
  const armPresent = (ms: number) => {
    if (presentTimer.current) clearTimeout(presentTimer.current);
    presentTimer.current = null;
    if (!usable || (p.defaultMode ?? "presenter") !== "presenter" || presentCount.current >= MAX_PRESENT) return;
    presentTimer.current = setTimeout(() => void presentNext(), ms);
  };
  const ask = async (raw: string) => {
    const line = raw.trim().slice(0, 500);
    if (!line || busyRef.current || !usable) return;
    if (presentTimer.current) { clearTimeout(presentTimer.current); presentTimer.current = null; }
    presentCount.current = 0;
    const my = gen.current;
    setText(""); busyRef.current = true; setBusy(true); setPhase("thinking"); setTtsMs(null);
    stopSpeech(); rec.current?.abort(); rec.current = null;
    setChat((c) => [...c, { who: "you", text: line }]);
    const t0 = performance.now();
    // Fast path: the answer streams in sentence by sentence and each sentence is spoken as soon as it is ready. The lip-sync clip needs the
    // whole answer, so it, and any failure here, use the older one-shot path below.
    if (!(lipOn && video && wantsEleven) && (await askStreaming(line, my, t0))) return;
    if (my !== gen.current) return;
    const r = await api("test", "POST", { personaId: p.id, text: line });
    if (my !== gen.current) return;
    setMs(Math.round(performance.now() - t0));
    const res = r.result as { text?: string; deferred?: boolean } | undefined;
    setChat((c) => [...c, !r.ok ? { who: "note", text: r.error ?? "Could not ask." } : res?.text ? { who: "ai", text: res.text, handOff: res.deferred, facts: res.deferred ? [] : closestFacts(p.knowledge, line, res.text) } : { who: "note", text: "The AI did not answer. The key may have been refused or the model is unavailable: check the Anthropic key and credit in the Shared connector library." }]);
    busyRef.current = false; setBusy(false);
    if (r.ok && res?.text) await (lipOn && video && wantsEleven ? speakLipsynced(res.text) : speak(res.text));
    else { setPhase(resting()); if (micRef.current && !mutedRef.current) setTimeout(listen, 150); }
  };

  /** The persona speaks first: a fixed hello (no model call, so it starts at once), then the mic opens. Only the first time in a test. */
  const greet = async () => {
    const my = gen.current;
    const line = introLine(p, false);
    speakingRef.current = true; setPhase("speaking");
    setChat((c) => [...c, { who: "ai", text: line }]);
    const url = await clipFor(line, my);
    if (my !== gen.current) { if (url) URL.revokeObjectURL(url); return; }
    if (url) await playUrl(url, my, () => undefined); else await sayBrowser(line, my, () => undefined);
    if (my !== gen.current) return;
    speakingRef.current = false; audio.current = null; setPhase(resting());
    if (micRef.current && !mutedRef.current) setTimeout(listen, 150);
    armPresent(2000); // after the introduction it starts presenting, it does not wait to be asked
  };
  const beginListening = () => {
    micRef.current = true; mutedRef.current = false; quiet.current = 0; setMicMuted(false); setMicOn(true); setVoiceNote(""); setBlocked(null);
    startMeter();
    if (usable && !busyRef.current && chat.every((c) => c.who !== "ai")) void greet(); else listen();
  };
  /** The Allow button of the modal: asks the browser for the microphone (its own box appears once), then starts listening. */
  const allowMic = async () => {
    setAskMic(false);
    if (!navigator.mediaDevices?.getUserMedia) { beginListening(); return; }
    try {
      micStream.current?.getTracks().forEach((t) => t.stop());
      micStream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) { micError(e); return; }
    beginListening();
  };
  const toggleMic = async () => {
    if (micRef.current) {
      micRef.current = false; setMicOn(false); rec.current?.abort(); rec.current = null; setHeard(""); releaseStream();
      setPhase(speakingRef.current ? "speaking" : resting());
      return;
    }
    const state = await navigator.permissions?.query({ name: "microphone" as PermissionName }).then((r) => r.state as string).catch(() => "prompt");
    if (state === "denied") { setBlocked("mic"); return; }
    if (state === "granted") { await allowMic(); return; }
    setAskMic(true);
  };
  const toggleMute = () => {
    const m = !mutedRef.current;
    mutedRef.current = m; setMicMuted(m);
    if (m) { rec.current?.abort(); rec.current = null; setHeard(""); setPhase(speakingRef.current ? "speaking" : resting()); }
    else if (micRef.current) listen();
  };
  const interrupt = () => {
    if (clip) { clipEnded(); return; }
    stopSpeech();
    setPhase(resting());
    if (micRef.current && !mutedRef.current) setTimeout(listen, 100);
  };
  const endTest = () => {
    gen.current++; stopSpeech(); setClip(null);
    micRef.current = false; mutedRef.current = false; busyRef.current = false;
    rec.current?.abort(); rec.current = null; releaseStream();
    setMicOn(false); setMicMuted(false); setBlocked(null); setBusy(false); setPhase("idle"); setHeard(""); setVoiceNote("");
    setChat([]); setMs(null); setTtsMs(null); setText("");
  };

  const lastFacts = [...chat].reverse().find((c) => c.who === "ai")?.facts ?? [];
  const total = ms === null ? null : ms + (ttsMs ?? 0);
  const segs: { k: string; flex: number; color: string; val: number | null }[] = [
    { k: "Turn end", flex: 3, color: "#5B5B55", val: null }, { k: "STT", flex: 2, color: "#2B55D9", val: null },
    { k: "LLM", flex: 4, color: "#1E3FA8", val: ms }, { k: "TTS", flex: 2, color: "#4F46A5", val: ttsMs }, { k: "Avatar", flex: 3, color: "#3F7A4A", val: null },
  ];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))", gap: 16, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
        <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
          <div style={{ position: "relative", height: 288, borderRadius: 10, overflow: "hidden", background: "#0f1115", display: "grid", placeItems: "center", outline: phase === "speaking" ? "3px solid #3F7A4A" : phase === "listening" ? "3px solid #2B55D9" : "1px solid var(--border)" }}>
            {clip ? <video ref={clipEl} key={clip} src={clip} playsInline autoPlay onEnded={clipEnded} onError={() => { setBlocked("video"); clipEnded(); }} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : video ? <video ref={vid} key={video.at} src={mediaSrc("video", video.at)} muted loop playsInline preload="auto" onLoadedMetadata={(e) => { e.currentTarget.currentTime = 0.1; }} onError={() => setBlocked("video")} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : photo ? <img key={photo.at} alt={`${botName(p)}`} src={mediaSrc("photo", photo.at)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : <div aria-hidden style={{ width: 110, height: 110, borderRadius: "50%", background: "#2B55D9", color: "#fff", display: "grid", placeItems: "center", fontSize: "2.6rem", fontWeight: 700 }}>{(p.name.trim()[0] ?? "?").toUpperCase()}</div>}
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "8px 12px", background: "linear-gradient(transparent, rgba(0,0,0,.72))", color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <b>{botName(p)}</b>
              <span style={{ fontSize: "0.75rem", opacity: 0.9 }}>{phase === "speaking" ? "Speaking…" : phase === "thinking" ? "Thinking…" : phase === "listening" ? (heard ? `Hearing: ${heard.slice(-60)}` : "Listening…") : "Ready"}</span>
            </div>
          </div>
          <Row>
            <Chip tone={phase === "listening" ? "info" : "neutral"}>Listening</Chip><Chip tone={phase === "thinking" ? "info" : "neutral"}>Thinking</Chip><Chip tone={phase === "speaking" ? "info" : "neutral"}>Speaking</Chip>
            <div style={{ flex: 1 }} /><span style={muted}>{!micOn ? "Mic off: press Start talking, or type" : micMuted ? "Mic muted" : "Mic on"}</span>
          </Row>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn-primary" style={{ flex: 1 }} disabled={!usable} onClick={() => void toggleMic()}>{micOn ? "Stop talking" : "Start talking"}</button>
            <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={!micOn} onClick={toggleMute}>{micMuted ? "Unmute mic" : "Mute mic"}</button>
            <button type="button" className="btn-secondary" style={{ flex: 1 }} disabled={phase !== "speaking"} onClick={interrupt}>Interrupt test</button>
            <button type="button" className="btn-secondary" style={{ flex: 1, color: RED, borderColor: RED }} disabled={chat.length === 0 && ms === null && !micOn} onClick={endTest}>End test</button>
          </div>
          {askMic ? (
            <div role="dialog" aria-modal="true" aria-labelledby="mic-ask-title" style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,.55)", display: "grid", placeItems: "center", padding: 16 }}>
              <div style={{ ...card, maxWidth: 420, display: "flex", flexDirection: "column", gap: 12, padding: 22 }}>
                <div id="mic-ask-title" style={{ fontSize: "1.05rem", fontWeight: 700 }}>Allow your microphone</div>
                <div style={muted}>To talk to {botName(p)}, Cluvex needs your microphone. Press Allow, then choose “Allow while visiting the site” in the box your browser shows, so it does not ask again.</div>
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button type="button" className="btn-secondary" onClick={() => setAskMic(false)}>Not now</button>
                  <button type="button" className="btn-primary" autoFocus onClick={() => void allowMic()}>Allow microphone</button>
                </div>
              </div>
            </div>
          ) : null}
          {micOn && !micMuted ? <div aria-label="Microphone level" title="Microphone level: this moves when the page hears you" style={{ height: 6, borderRadius: 3, background: "var(--bg-hover, rgba(127,127,127,.18))", overflow: "hidden" }}><div style={{ width: `${Math.round(level * 100)}%`, height: "100%", background: level > 0.05 ? "#3F7A4A" : "#B45309", transition: "width .1s" }} /></div> : null}
          {blocked ? <BlockedAlert kind={blocked} onRetry={blocked === "mic" ? () => { setBlocked(null); if (!micRef.current) void toggleMic(); } : blocked === "video" ? () => { setBlocked(null); void vid.current?.play().catch(() => setBlocked("video")); } : () => { setBlocked(null); const last = chat.filter((c) => c.who === "ai").slice(-1)[0]?.text; if (last) void speak(last); }} onClose={() => setBlocked(null)} /> : null}
          {voiceNote ? <div role="status" style={muted}>{voiceNote}</div> : null}
          {video ? (
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.8rem" }} title={wantsEleven ? undefined : "Needs the cloned voice or a ready-made voice: the browser voice makes no audio file."}>
              <input type="checkbox" checked={lipOn && wantsEleven} disabled={!wantsEleven} onChange={(e) => setLipOn(e.target.checked)} />Lip-synced video reply (about a minute per answer)
            </label>
          ) : null}
          {video && !lipOn ? <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.8rem" }}><input type="checkbox" checked={playVideo} onChange={(e) => setPlayVideo(e.target.checked)} />Play my saved video while it speaks</label> : null}
          {video || photo ? <div style={{ ...muted, fontSize: "0.72rem" }}>{lipOn && wantsEleven ? "Each answer is made into a video with the lips matched to the voice. It takes about a minute and uses MuAPI credits." : video && playVideo ? "The saved video just loops, so the lips will not match the words. Turn on the lip-synced reply to match them." : "The saved picture stays still while it speaks. Turn on the lip-synced reply to see the lips match the voice."}</div> : null}
        </div>

        <div style={{ ...card, display: "flex", flexDirection: "column", gap: 10, padding: "14px 18px" }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Latency this turn</div>
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: "1.25rem", fontWeight: 700 }}>{total === null ? "—" : `${(total / 1000).toFixed(1)} s total`}</span>
            <span style={muted}>target under 1.5 s</span>
          </div>
          <div style={{ display: "flex", gap: 3 }}>
            {segs.map((sg) => (
              <div key={sg.k} title={sg.val !== null ? `Measured: ${sg.val} ms` : "Not measured in the browser test"} style={{ flex: sg.flex, height: 30, borderRadius: 5, background: sg.val !== null && total !== null ? (total <= 1500 ? sg.color : "#B45309") : "var(--bg-hover, rgba(127,127,127,.18))", color: sg.val !== null ? "#fff" : "var(--text-muted)", fontSize: 11, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center" }}>{sg.k}{sg.val !== null ? ` ${(sg.val / 1000).toFixed(1)}s` : ""}</div>
            ))}
          </div>
          <div style={muted}>{ms === null ? "Ask something to measure it." : `LLM is the time to the written answer; TTS is the time until the voice starts. Turn end, STT and Avatar aren't measured in this browser test.`}</div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
        <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Conversation</div>
            <div style={{ flex: 1 }} />
            <select className="input" aria-label="Test persona" value={p.id} onChange={(e) => { setId(e.target.value); setChat([]); setMs(null); }} style={{ maxWidth: 220, fontSize: "0.78rem", fontWeight: 600 }}>{personas.map((x) => <option key={x.id} value={x.id}>{x.name}{x.role ? `, ${x.role}` : ""}</option>)}</select>
          </div>
          {!usable ? <div role="status" style={muted}>{consentLapsed(p) ? "The person's consent has expired, so this persona can't answer. Renew it on the Personas tab." : "This persona is not active yet, so it can't answer."}</div> : <div style={muted}>Ask what a guest might ask. Prices, discounts, dates and contract terms are never answered: they are handed to a person.</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minHeight: 240, maxHeight: 400, overflowY: "auto" }} aria-live="polite">
            {chat.map((c, i) => c.who === "note"
              ? <div key={i} style={{ ...muted, textAlign: "center" }}>{c.text}</div>
              : (
                <div key={i} style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: c.who === "you" ? "flex-end" : "flex-start" }}>
                  <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" }}>{c.who === "you" ? "You" : botName(p)}</div>
                  <div style={{ maxWidth: "88%", padding: "10px 12px", borderRadius: 10, fontSize: "0.88rem", lineHeight: 1.4, border: "1px solid var(--border)", background: c.who === "you" ? "rgba(99,102,241,.16)" : "var(--bg-hover, rgba(127,127,127,.12))" }}>
                    {c.text}{c.handOff ? <div style={{ ...muted, fontSize: "0.7rem", marginTop: 2 }}>Left to a person. It goes on the follow-up list.</div> : null}
                  </div>
                </div>
              ))}
            {busy ? <div style={muted}>{botName(p)} is thinking…</div> : null}
            <div ref={end} />
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <input className="input" aria-label="Test line" value={text} maxLength={500} disabled={!usable} placeholder="Type instead of speaking" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void ask(text); }} style={{ ...ctl, flex: 1 }} />
            <button type="button" className="btn-primary" disabled={busy || !text.trim() || !usable} onClick={() => void ask(text)}>{busy ? "…" : "Send"}</button>
          </div>
          {text.trim() && needsHuman(text) ? <div role="status" style={{ fontSize: "0.8rem", color: RED }}>This one is about money, dates or terms, so the AI will hand it to a person.</div> : null}
        </div>

        <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12, padding: 18 }}>
          <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Expression cues</div>
          <Row>{["[smile]", "[nod]", "[concern]", "[look at slide]"].map((c) => <Chip key={c}>{c}</Chip>)}</Row>
          <div style={muted}>These move the avatar once the avatar service is connected.</div>
          <div style={{ fontSize: "0.95rem", fontWeight: 700 }}>Knowledge used</div>
          {lastFacts.length ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{lastFacts.map((fact) => <div key={fact} style={{ display: "flex", gap: 8, alignItems: "center" }}><Chip>Fact</Chip><div style={{ fontSize: "0.86rem", lineHeight: 1.4 }}>{fact}</div></div>)}</div>
          ) : <div style={muted}>{chat.some((c) => c.who === "ai") ? "No line of the persona's knowledge matched this answer." : "The closest lines of the persona's knowledge show here after it answers."}</div>}
        </div>
      </div>
    </div>
  );
}
