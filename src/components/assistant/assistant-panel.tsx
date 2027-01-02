"use client";

// Cluvex AI Assistant: the chat. Type, or tap the mic for VOICE MODE: speak, and when you stop talking the message is sent by itself,
// the reply is read aloud, and it listens again until you tap the mic. Anything that spends credits still waits for a tap on a confirm card,
// so a misheard word can never spend anything. Replies can carry cards (leads, audits, a WhatsApp draft, the pipeline). Chats are saved.
// Browser-only choices (language, mute, the time of day) are read after mount so the first render matches the server.

import { useCallback, useEffect, useRef, useState } from "react";
import { useMe } from "@/components/auth/use-me";
import { LANGUAGES, type Language } from "@/lib/assistant/limits";
import type { Card, MonthStats } from "@/lib/assistant/store";
import { CardView } from "./cards";
import { FATAL_VOICE_ERRORS, useVoice } from "./use-voice";

interface Msg { id: string; role: "user" | "assistant"; body: string; cards: Card[] }
interface ThreadRow { id: string; title: string; updatedAt: number; messages: number }
interface Reply { ok?: boolean; error?: string; [k: string]: unknown }

const SEG: Record<Language, string> = { hi: "हिंदी", hinglish: "Hinglish", en: "English" };
const GREET: Record<Language, [string, string, string, string]> = {
  en: ["Good morning.", "Good afternoon.", "Good evening.", "Hello."],
  hi: ["सुप्रभात।", "नमस्कार।", "शुभ संध्या।", "नमस्ते।"],
  hinglish: ["Good morning.", "Good afternoon.", "Good evening.", "Namaste."],
};
const INTRO: Record<Language, string> = {
  en: "I can build funnels, find local leads, run AI audits, draft WhatsApp messages and keep an eye on your pipeline. Anything that costs credits waits for your tap.",
  hi: "मैं लोकल लीड ढूंढ सकता हूँ, AI ऑडिट चला सकता हूँ, WhatsApp मैसेज ड्राफ्ट कर सकता हूँ और आपकी पाइपलाइन देख सकता हूँ। जिसमें क्रेडिट लगते हैं, उसके लिए आपकी मंज़ूरी चाहिए।",
  hinglish: "Main local leads dhoondh sakta hoon, AI audit chala sakta hoon, WhatsApp message draft kar sakta hoon aur aapki pipeline dekh sakta hoon. Jisme credits lagte hain, uske liye aapka tap chahiye.",
};
const HINT: Record<Language, string> = { en: "Type, or tap the mic and speak…", hi: "बोलिए या लिखिए…", hinglish: "Bolo ya likho kya karna hai" };
const EXAMPLES: Record<Language, string[]> = {
  en: ["Build a lead magnet funnel for a dentist", "Find dentists in Pune", "Run a quick audit for Smile Dental", "Show my pipeline", "What happened today?"],
  hi: ["डेंटिस्ट के लिए लीड मैग्नेट फ़नल बनाओ", "पुणे में डेंटिस्ट ढूंढो", "Smile Dental का क्विक ऑडिट चलाओ", "मेरी पाइपलाइन दिखाओ", "आज क्या हुआ?"],
  hinglish: ["Dentist ke liye lead magnet funnel banao", "Pune me dentists dhundo", "Smile Dental ka quick audit chalao", "Mera pipeline dikhao", "Aaj kya hua?"],
};
const PREFS = "cluvex-assistant-prefs";
const MAX_SILENT_TURNS = 3;

async function api(path: string, init?: RequestInit): Promise<Reply> {
  try {
    const res = await fetch(path, { ...init, headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers } });
    const body = (await res.json().catch(() => ({}))) as Reply;
    return res.ok ? { ...body, ok: body.ok !== false } : { ...body, ok: false, error: typeof body.error === "string" ? body.error : "Something went wrong." };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

export function AssistantPanel({ compact = false }: { compact?: boolean }) {
  const me = useMe();
  const [language, setLanguage] = useState<Language>("en");
  const [muted, setMuted] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [error, setError] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [limit, setLimit] = useState(0);
  const [stats, setStats] = useState<MonthStats | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [now, setNow] = useState(0);
  const [voiceOn, setVoiceOn] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoice(language);

  // Voice mode runs from callbacks that outlive a render, so it reads the latest values through refs.
  const voiceOnRef = useRef(false);
  const silentTurns = useRef(0);
  const voiceRef = useRef(voice);
  const mutedRef = useRef(muted);
  const sendRef = useRef<(m: string) => Promise<boolean>>(async () => false);
  voiceRef.current = voice;
  mutedRef.current = muted;

  const refresh = useCallback(async () => {
    const r = await api("/api/assistant/threads");
    if (!r.ok) return;
    setThreads(r.threads as ThreadRow[]); setLeft(Number(r.left)); setLimit(Number(r.limit)); setEnabled(r.enabled !== false);
    setStats((r.stats as MonthStats | undefined) ?? null);
  }, []);

  useEffect(() => {
    try { const p = JSON.parse(localStorage.getItem(PREFS) ?? "{}") as { language?: Language; muted?: boolean }; if (p.language && LANGUAGES.includes(p.language)) setLanguage(p.language); if (typeof p.muted === "boolean") setMuted(p.muted); } catch { /* no saved choice */ }
    setNow(Date.now());
    // A link such as /assistant?ask=… fills the box; the reseller still presses send.
    const ask = new URLSearchParams(window.location.search).get("ask");
    if (ask) setText(ask.slice(0, 4000));
    void refresh();
  }, [refresh]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [msgs, busy]);

  const savePrefs = (l: Language, m: boolean) => { try { localStorage.setItem(PREFS, JSON.stringify({ language: l, muted: m })); } catch { /* private mode */ } };
  const pickLanguage = (l: Language) => { setLanguage(l); savePrefs(l, muted); };
  const toggleMute = () => { const m = !muted; setMuted(m); savePrefs(language, m); if (m) voice.hush(); };

  // ─── voice mode ─────────────────────────────────────────────────────────────────

  const stopVoice = useCallback((note = "") => {
    voiceOnRef.current = false; setVoiceOn(false);
    voiceRef.current.stop(); voiceRef.current.hush();
    if (note) setError(note);
  }, []);

  const listenOnce = useCallback(() => {
    if (!voiceOnRef.current) return;
    voiceRef.current.listen({
      onFinal: (t) => { silentTurns.current = 0; void sendRef.current(t).then((ok) => { if (!ok) stopVoice(); }); },
      onSilence: () => { if (!voiceOnRef.current) return; if (++silentTurns.current >= MAX_SILENT_TURNS) stopVoice("I did not hear anything, so voice mode stopped. Tap the mic to start again."); else listenOnce(); },
      onError: (code) => stopVoice(FATAL_VOICE_ERRORS.includes(code) || code === "unsupported" ? "The microphone is blocked or not available. Allow it in your browser, then tap the mic again." : "Voice mode stopped because the microphone had a problem."),
    });
  }, [stopVoice]);

  const toggleVoice = () => {
    if (voiceOnRef.current) { stopVoice(); return; }
    setError(""); silentTurns.current = 0; voiceOnRef.current = true; setVoiceOn(true);
    voiceRef.current.hush();
    listenOnce();
  };

  // ─── sending ────────────────────────────────────────────────────────────────────

  async function send(raw: string): Promise<boolean> {
    const message = raw.trim();
    if (!message || busy) return false;
    setBusy(true); setError(""); voice.hush();
    setMsgs((m) => [...m, { id: `l${Date.now()}`, role: "user", body: message, cards: [] }]);
    setText("");
    const r = await api("/api/assistant/chat", { method: "POST", body: JSON.stringify({ message, language, threadId }) });
    setBusy(false);
    if (!r.ok) { setMsgs((m) => m.slice(0, -1)); setText(message); setError(String(r.error ?? "The assistant could not answer.")); void refresh(); return false; }
    setThreadId(String(r.threadId));
    const reply = String(r.reply);
    setMsgs((m) => [...m, { id: `a${Date.now()}`, role: "assistant", body: reply, cards: (r.cards as Card[]) ?? [] }]);
    setLeft(Number(r.left)); setLimit(Number(r.limit));
    void refresh();
    if (voiceOnRef.current) {
      // In voice mode the reply is read aloud (unless replies are muted), then it listens for the next thing.
      if (!mutedRef.current && voiceRef.current.canSpeak) voiceRef.current.speak(reply, listenOnce); else listenOnce();
    }
    return true;
  }
  sendRef.current = send;

  async function decide(actionId: string, decision: "confirm" | "cancel") {
    setBusyAction(actionId); setError("");
    const r = await api(`/api/assistant/actions/${actionId}`, { method: "POST", body: JSON.stringify({ decision }) });
    setBusyAction("");
    if (!r.ok) { setError(String(r.error ?? "That did not work.")); if (threadId) await open(threadId); return; }
    const status = String(r.status);
    setMsgs((all) => [
      ...all.map((m) => ({ ...m, cards: m.cards.map((c) => (c.type === "confirm" && c.actionId === actionId ? { ...c, status, result: status === "failed" ? String(r.text) : "" } : c)) })),
      { id: `r${Date.now()}`, role: "assistant", body: String(r.text), cards: (r.cards as Card[]) ?? [] },
    ]);
    void refresh();
  }

  async function open(id: string) {
    setError("");
    const r = await api(`/api/assistant/threads/${id}`);
    if (!r.ok) { setError(String(r.error ?? "Could not open that chat.")); return; }
    setThreadId(id);
    setMsgs((r.messages as { id: string; role: "user" | "assistant"; body: string; cards: Card[] }[]).map((m) => ({ id: m.id, role: m.role, body: m.body, cards: m.cards })));
    setShowHistory(false);
  }
  async function remove(id: string) {
    await api(`/api/assistant/threads/${id}`, { method: "DELETE" });
    if (id === threadId) { setThreadId(null); setMsgs([]); }
    void refresh();
  }
  async function rename(t: ThreadRow) {
    const title = window.prompt("Name this chat", t.title);
    if (title && title.trim()) { await api(`/api/assistant/threads/${t.id}`, { method: "PATCH", body: JSON.stringify({ title }) }); void refresh(); }
  }
  const fresh = () => { stopVoice(); setThreadId(null); setMsgs([]); setError(""); setShowHistory(false); };

  if (!enabled) return <div className="ca-card" style={{ padding: 16, color: "var(--text-muted)", fontSize: 14 }}>The assistant is switched off.</div>;

  const hour = now ? new Date(now).getHours() : -1;
  const greeting = GREET[language][hour < 0 ? 3 : hour < 12 ? 0 : hour < 17 ? 1 : 2];
  const first = (me?.name ?? "").trim().split(/\s+/)[0];
  const live = voice.listening || voice.speaking || busy;
  const status = busy ? "Thinking…" : voice.listening ? "Listening… stop talking and I will answer" : voice.speaking ? "Speaking…" : voiceOn ? "Voice mode on" : "Online";

  return (
    <section className={`ca-card${compact ? " compact" : ""}`} aria-label="Cluvex AI Assistant">
      <header className="ca-head">
        {msgs.length > 0 && <span className={`ca-mini${live ? " live" : ""}`} aria-hidden />}
        {msgs.length > 0 && <div><div style={{ fontWeight: 700, fontSize: 15 }}>Cluvex AI Assistant</div><div style={{ fontSize: 12, color: "var(--text-muted)" }}>{status}</div></div>}
        <span className="ca-spacer" />
        <button className="ca-pill" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory} aria-label="History">🕘</button>
        {left !== null && limit > 0 && <span className="ca-pill" style={{ cursor: "default" }}>{left}/{limit} left today</span>}
        <div className="ca-seg" role="group" aria-label="Language">
          {(["hi", "hinglish", "en"] as Language[]).map((l) => <button key={l} aria-pressed={language === l} onClick={() => pickLanguage(l)}>{SEG[l]}</button>)}
        </div>
        {voice.canSpeak && <button className="ca-pill" onClick={toggleMute} aria-pressed={!muted} aria-label={muted ? "Spoken replies are off" : "Spoken replies are on"}>{muted ? "🔇" : "🔊"}</button>}
        <button className="ca-pill" onClick={fresh}>New chat</button>
      </header>

      {showHistory && (
        <div style={{ padding: "0 14px 10px", maxHeight: 200, overflowY: "auto" }}>
          {threads.length === 0 ? <div style={{ fontSize: 13, color: "var(--text-muted)" }}>No saved chats yet.</div> : threads.map((t) => (
            <div key={t.id} style={{ display: "flex", gap: 6, alignItems: "center", padding: "3px 0" }}>
              <button className="ca-pill" onClick={() => void open(t.id)} style={{ flex: 1, textAlign: "left", borderRadius: 10 }} aria-current={t.id === threadId}>
                {t.title} <span style={{ color: "var(--text-muted)" }}>· {t.messages} messages · {new Date(t.updatedAt).toLocaleDateString()}</span>
              </button>
              <button className="ca-pill" onClick={() => void rename(t)} aria-label={`Rename ${t.title}`}>Rename</button>
              <button className="ca-pill" onClick={() => void remove(t.id)} aria-label={`Delete ${t.title}`}>Delete</button>
            </div>
          ))}
        </div>
      )}

      <div className="ca-body" aria-live="polite">
        {msgs.length === 0 && (
          <div className="ca-hero">
            <div className={`ca-orb${live ? " live" : ""}`} aria-hidden><i /><i /><b /></div>
            <h2 className="ca-hello">{first ? greeting.replace(/[.।]$/, `, ${first}.`) : greeting}</h2>
            <p className="ca-intro">{INTRO[language]}</p>
            {stats && (
              <div className="ca-stats" aria-label="This month">
                <div className="ca-kicker">YOUR ASSISTANT THIS MONTH</div>
                <div className="ca-saved"><strong>{stats.minutesSaved}</strong><span style={{ fontSize: 13 }}>min of work saved <span style={{ color: "var(--text-muted)" }}>(estimate)</span></span></div>
                <div className="ca-tiles">
                  <div className="ca-tile"><b>{stats.leads}</b><span>Leads found</span></div>
                  <div className="ca-tile"><b>{stats.audits}</b><span>AI audits</span></div>
                  <div className="ca-tile"><b>{stats.whatsapps}</b><span>WhatsApp drafts</span></div>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 8 }}>Estimate: 15 min per lead search, 30 per audit, 5 per WhatsApp draft.</div>
              </div>
            )}
            <div className="ca-try"><div className="ca-kicker">TRY SAYING</div>
              <div className="ca-chips">{EXAMPLES[language].map((q) => <button key={q} className="ca-chip" onClick={() => void send(q)}>{q}</button>)}</div>
            </div>
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "94%" }}>
            <div className="ca-bubble" data-role={m.role}>{m.body}</div>
            {m.cards.map((c, i) => <CardView key={i} card={c} act={{ decide: (id, d) => void decide(id, d), ask: (t) => void send(t), busyAction, now }} />)}
          </div>
        ))}
        {busy && msgs.length > 0 && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>The assistant is thinking…</div>}
        <div ref={end} />
      </div>

      {error && <div role="alert" className="ca-note" style={{ color: "var(--red-400)" }}>{error}</div>}
      {voiceOn && !error && <div role="status" className="ca-note" style={{ color: "var(--text-muted)" }}>{status}. Tap the mic to stop.</div>}
      <form className="ca-input" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <textarea aria-label="Message" rows={1} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} disabled={busy || voiceOn}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }}
          placeholder={voiceOn ? "Voice mode is on" : HINT[language]} />
        {voice.canListen && <button type="button" className="ca-mic" aria-label={voiceOn ? "Stop voice mode" : "Start voice mode"} aria-pressed={voiceOn} onClick={toggleVoice}>🎤</button>}
        <button type="submit" className="ca-send" disabled={busy || voiceOn || !text.trim()}>Send</button>
      </form>
    </section>
  );
}
