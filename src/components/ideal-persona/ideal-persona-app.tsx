"use client";

// Ideal Customer Persona: an AI agent asks questions about ONE kind of customer, one at a time, and writes one persona with a thumbnail.
// For another persona, start a new session (the business details are kept). Saved per workspace in the ICP Library; a persona can be
// opened as a full profile, copied as a plain-text brief, or discussed with the customer analyst.

import { useCallback, useEffect, useMemo, useState } from "react";
import { personaBrief, type Persona, type PersonaSet } from "@/lib/ideal-persona/persona";
import type { CalendarInput, RewriteInput } from "@/lib/ideal-persona/calendar-shape";
import { checkFeedbackInput, startingAnswers, type FeedbackInput } from "@/lib/ideal-persona/feedback-shape";
import type { Answers } from "@/lib/ideal-persona/questions";
import { IcpAgent, type AgentInfo } from "./icp-agent";
import { IcpDashboard } from "./icp-dashboard";
import { IcpLibrary, type LibraryCard } from "./icp-library";
import { IcpQa } from "./icp-qa";
import { IP_CSS } from "./styles";

interface Summary { id: string; businessName: string; market: string; createdAt: number; personas: string[]; cards?: { name: string; tagline: string; role: string; age: string; summary?: string; channels?: string[] }[] }
interface Reply { ok: boolean; error?: string; [k: string]: unknown }

const call = async (path: string, init?: RequestInit): Promise<Reply> => {
  try {
    const res = await fetch(path, { ...init, headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers } });
    const body = (await res.json().catch(() => ({}))) as Reply;
    if (res.status === 401) return { ok: false, error: "Your sign-in has expired. Reload the page and sign in again, then try once more." }; // the session cookie is gone: say so, not a bare "Sign in required."
    return res.ok ? { ...body, ok: body.ok !== false } : { ...body, ok: false, error: typeof body.error === "string" ? body.error : "Something went wrong." };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
};

const small: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };
const pill = (primary = false): React.CSSProperties => ({ padding: "8px 16px", borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: "pointer", border: primary ? "none" : "1px solid var(--border)", background: primary ? "var(--accent)" : "transparent", color: primary ? "#fff" : "var(--text-primary)" });

export function IdealPersonaApp() {
  const [sets, setSets] = useState<Summary[]>([]);
  const [price, setPrice] = useState(0);
  const [analysisPrice, setAnalysisPrice] = useState(3);
  /** "setId:index" of the persona whose analysis is being written, or null. */
  const [analysingKey, setAnalysingKey] = useState<string | null>(null);
  const [feedbackPrice, setFeedbackPrice] = useState(3);
  /** "setId:index" of the persona whose feedback is being written, or null. */
  const [feedbackKey, setFeedbackKey] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<{ key: string; text: string } | null>(null);
  const [calendarPrice, setCalendarPrice] = useState(3);
  const [rewritePrice, setRewritePrice] = useState(1);
  const [rewriteKey, setRewriteKey] = useState<string | null>(null);
  const [rewriteError, setRewriteError] = useState<{ key: string; text: string } | null>(null);
  const [calendarKey, setCalendarKey] = useState<string | null>(null);
  const [calendarError, setCalendarError] = useState<{ key: string; text: string } | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [agent, setAgent] = useState<AgentInfo | null>(null);
  const [tab, setTab] = useState<"library" | "profile">("library");
  const [current, setCurrent] = useState<PersonaSet | null>(null);
  const [focus, setFocus] = useState(0);
  const [latest, setLatest] = useState<Persona | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    const r = await call("/api/ideal-persona");
    if (r.ok) { setSets(r.sets as Summary[]); setPrice(Number(r.price) || 0); setAnalysisPrice(Number(r.analysisPrice) || 0); setFeedbackPrice(Number(r.feedbackPrice) || 0); setCalendarPrice(Number(r.calendarPrice) || 0); setRewritePrice(Number(r.rewritePrice) || 0); setBalance(typeof r.balance === "number" ? r.balance : null); setAgent((r.agent as AgentInfo | undefined) ?? null); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const cards = useMemo<LibraryCard[]>(() => sets.flatMap((s) => (s.cards ?? s.personas.map((name) => ({ name, tagline: "", role: "", age: "", summary: "", channels: [] as string[] })))
    .map((c, index) => ({ setId: s.id, index, business: s.businessName, createdAt: s.createdAt, name: c.name, tagline: c.tagline, role: c.role, age: c.age, summary: c.summary ?? "", channels: c.channels ?? [] }))), [sets]);

  async function create(answers: Answers) {
    setBusy(true); setError(""); setNote("");
    const r = await call("/api/ideal-persona", { method: "POST", body: JSON.stringify(answers) });
    setBusy(false);
    if (!r.ok) return setError(String(r.error ?? "The persona could not be written."));
    const set = r.set as PersonaSet;
    setCurrent(set); setLatest(set.personas[0] ?? null); setConfirmDelete(false); setFocus(0);
    await load();
    setNote("Persona saved. Writing its market analysis now. It will be in the Profile View.");
    // Then the feedback, when everything it asks was answered
    const feedback = checkFeedbackInput(startingAnswers(set.input));
    if ((await analyse(set.id, 0, true)) && feedback.ok) await giveFeedback(set.id, 0, feedback.answers, true);
  }
  /** Write the deep analysis of one persona (credits are taken first and returned if it fails). */
  async function analyse(id: string, index: number, afterCreate = false) {
    setAnalysingKey(`${id}:${index}`); if (!afterCreate) { setError(""); setNote(""); }
    const r = await call(`/api/ideal-persona/${id}/analysis`, { method: "POST", body: JSON.stringify({ index }) });
    setAnalysingKey(null);
    if (!r.ok) { setError(`${String(r.error ?? "The analysis could not be written.")}${afterCreate ? " Your persona is saved: open it from the library to try again." : ""}`); setNote(""); return false; }
    const next = r.set as PersonaSet;
    setCurrent((c) => (c && c.id === next.id ? next : c));
    setNote(afterCreate ? "The market analysis is ready. Open the persona from the library to see it." : "The analysis is ready.");
    await load();
    return true;
  }
  /** Feedback on the business for one persona (credits are taken first and returned if it fails). */
  async function giveFeedback(id: string, index: number, answers: FeedbackInput, afterCreate = false) {
    const key = `${id}:${index}`;
    setFeedbackKey(key); setFeedbackError(null); setNote(afterCreate ? "The market analysis is ready. Writing your feedback analysis now." : "");
    const r = await call(`/api/ideal-persona/${id}/feedback`, { method: "POST", body: JSON.stringify({ index, answers }) });
    setFeedbackKey(null);
    if (!r.ok) {
      const text = String(r.error ?? "The feedback could not be written.");
      setFeedbackError({ key, text });
      if (afterCreate) { setNote(""); setError(`${text} Your persona is saved: open its Feedback analysis tab to try again.`); }
      return;
    }
    const next = r.set as PersonaSet;
    setCurrent((c) => (c && c.id === next.id ? next : c));
    setNote(afterCreate ? "Your feedback is ready. Open the persona and choose Feedback analysis." : "The feedback is ready.");
    await load();
  }
  /** The content calendar for one persona (credits are taken first and returned if it fails). */
  async function createCalendar(id: string, index: number, answers: CalendarInput) {
    const key = `${id}:${index}`;
    setCalendarKey(key); setCalendarError(null); setNote("");
    const r = await call(`/api/ideal-persona/${id}/calendar`, { method: "POST", body: JSON.stringify({ index, answers }) });
    setCalendarKey(null);
    if (!r.ok) return setCalendarError({ key, text: String(r.error ?? "The calendar could not be written.") });
    const next = r.set as PersonaSet;
    setCurrent((c) => (c && c.id === next.id ? next : c));
    setNote("The content calendar is ready.");
    await load();
  }
  /** One viral post rewritten in a copywriting framework (credits are taken first and returned if it fails). */
  async function rewritePost(id: string, index: number, answers: RewriteInput) {
    const key = `${id}:${index}`;
    setRewriteKey(key); setRewriteError(null); setNote("");
    const r = await call(`/api/ideal-persona/${id}/rewrite`, { method: "POST", body: JSON.stringify({ index, answers }) });
    setRewriteKey(null);
    if (!r.ok) return setRewriteError({ key, text: String(r.error ?? "The post could not be rewritten.") });
    const next = r.set as PersonaSet;
    setCurrent((c) => (c && c.id === next.id ? next : c));
    setNote("The rewritten post is ready.");
    await load();
  }
  async function openProfile(id: string, index = 0) {
    setError(""); setNote(""); setConfirmDelete(false);
    const r = await call(`/api/ideal-persona/${id}`);
    if (!r.ok) return setError(String(r.error ?? "Could not open that persona."));
    setCurrent(r.set as PersonaSet); setFocus(index); setTab("profile");
  }
  async function remove() {
    if (!current) return;
    const r = await call(`/api/ideal-persona/${current.id}`, { method: "DELETE" });
    if (!r.ok) return setError(String(r.error ?? "Could not delete it."));
    setCurrent(null); setLatest(null); setConfirmDelete(false); setNote("Deleted."); setTab("library");
    await load();
  }
  /** Remove a saved persona from the library (the whole session it was written in). */
  async function removeFromLibrary(id: string) {
    setError(""); setNote("");
    const r = await call(`/api/ideal-persona/${id}`, { method: "DELETE" });
    if (!r.ok) { setError(String(r.error ?? "Could not remove it.")); return; }
    if (current?.id === id) { setCurrent(null); setConfirmDelete(false); }
    setNote("Removed from the library.");
    await load();
  }
  async function copy() {
    if (!current) return;
    try { await navigator.clipboard.writeText(personaBrief(current)); setNote("Copied. Paste it into your ad brief, document or message."); }
    catch { setNote("Your browser did not allow copying. Select the text on the page instead."); }
  }
  /** A new session with the agent: the business questions are not asked again. */
  function newPersona() { setTab("library"); setLatest(null); setError(""); setNote(""); setResetKey((k) => k + 1); }

  return (
    <div className="ip-wrap">
      <style>{IP_CSS}</style>
      <header className="ip-top">
        <div>
          <h1>Ideal Customer Persona</h1>
          <p className="ip-sub">The AI agent asks a few questions about one kind of customer and writes one clear persona with a thumbnail: what they want, what holds them back, where to reach them and what to say. For another persona, start a new session.</p>
        </div>
        <nav className="ip-tabs" role="tablist" aria-label="Views">
          <button role="tab" className="ip-tab" aria-selected={tab === "library"} onClick={() => setTab("library")}>ICP Library</button>
          <button role="tab" className="ip-tab" aria-selected={tab === "profile"} onClick={() => setTab("profile")}>Profile View</button>
          <button className="ip-btn" onClick={newPersona}>✦ Create ICP via AI</button>
        </nav>
      </header>
      {note && <div role="status" style={small}>{note}</div>}

      {tab === "library" ? (
        <>
          <IcpQa price={price} analysisPrice={analysisPrice} feedbackPrice={feedbackPrice} balance={balance} busy={busy} error={error} latest={latest} onCreate={(a) => void create(a)} resetKey={resetKey} />
          <IcpLibrary cards={cards} onOpen={(c) => void openProfile(c.setId, c.index)} onRemove={(c) => removeFromLibrary(c.setId)} />
          <IcpAgent sets={sets} currentId={current?.id ?? null} agent={agent} balance={balance} />
        </>
      ) : current ? (
        <>
          {error && <div role="alert" style={{ fontSize: 13, color: "var(--red-400)" }}>{error}</div>}
          <IcpDashboard
            set={current} index={Math.min(focus, current.personas.length - 1)} cards={cards}
            onSelect={(c) => void openProfile(c.setId, c.index)}
            analysing={analysingKey === `${current.id}:${Math.min(focus, current.personas.length - 1)}`} analysisPrice={analysisPrice} balance={balance}
            onAnalyse={() => void analyse(current.id, Math.min(focus, current.personas.length - 1))}
            feedbackBusy={feedbackKey === `${current.id}:${Math.min(focus, current.personas.length - 1)}`} feedbackPrice={feedbackPrice}
            feedbackError={feedbackError?.key === `${current.id}:${Math.min(focus, current.personas.length - 1)}` ? feedbackError.text : ""}
            onFeedback={(answers) => void giveFeedback(current.id, Math.min(focus, current.personas.length - 1), answers)}
            calendar={{
              busy: calendarKey === `${current.id}:${Math.min(focus, current.personas.length - 1)}`, price: calendarPrice,
              error: calendarError?.key === `${current.id}:${Math.min(focus, current.personas.length - 1)}` ? calendarError.text : "",
              onSubmit: (answers) => void createCalendar(current.id, Math.min(focus, current.personas.length - 1), answers),
            }}
            rewrite={{
              busy: rewriteKey === `${current.id}:${Math.min(focus, current.personas.length - 1)}`, price: rewritePrice,
              error: rewriteError?.key === `${current.id}:${Math.min(focus, current.personas.length - 1)}` ? rewriteError.text : "",
              onSubmit: (answers) => void rewritePost(current.id, Math.min(focus, current.personas.length - 1), answers),
            }}
            actions={<>
              <button style={pill(true)} onClick={newPersona}>+ New persona</button>
              <button style={pill()} onClick={() => void copy()}>Copy as text</button>
              {confirmDelete
                ? <><button style={pill(true)} onClick={() => void remove()}>Delete for good</button><button style={pill()} onClick={() => setConfirmDelete(false)}>Keep it</button></>
                : <button style={pill()} onClick={() => setConfirmDelete(true)}>Delete</button>}
            </>}
          />
        </>
      ) : (
        <div className="ip-empty">Open a persona from the ICP Library to see its full profile here.<br /><button className="ip-ghost" style={{ marginTop: 12 }} onClick={() => setTab("library")}>Go to the ICP Library</button></div>
      )}
    </div>
  );
}
