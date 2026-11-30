"use client";

// Social Media > Strategy > Trends and Suggestions. Trends: the ranked ideas, honestly labelled (live or not, how fresh, where from). Suggestions: the drafts the AI employee wrote, to edit, rewrite,
// send to the Approval queue or reject. Nothing is published from here.

import { useCallback, useEffect, useState } from "react";
import { FRESHNESS_LABEL, HOOK_LABEL } from "@/lib/social-ai/rules";
import type { Candidate, Opportunity } from "@/lib/social-ai/store";
import { platformInfo } from "@/lib/social/shared";
import { api } from "./api";
import { ERR } from "./strategy-audience";
import { card, input, muted } from "./ui";

const CONFIDENCE = { low: "Low confidence", medium: "Medium confidence", high: "High confidence" } as const;
const FRESH_COLOR = { week: "#22C55E", month: "#EAB308", evergreen: "#94A3B8" } as const;
const SIGNAL_LABEL: Record<string, string> = { painFit: "Pain fit", momentum: "Momentum", hook: "Hook strength", share: "Shareability", brandFit: "Brand fit", saturation: "Room to stand out" };
const pill = (c: string): React.CSSProperties => ({ fontSize: "0.68rem", fontWeight: 600, padding: "2px 9px", borderRadius: 999, color: c, background: `color-mix(in srgb, ${c} 16%, transparent)`, whiteSpace: "nowrap" });
const mini: React.CSSProperties = { padding: "2px 10px", fontSize: "0.76rem" };

export function TrendsArea({ brandId, onDrafted }: { brandId: string; onDrafted: () => void }) {
  const [opps, setOpps] = useState<Opportunity[]>([]);
  const [live, setLive] = useState<boolean | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");

  const load = useCallback(async () => {
    const [t, o] = await Promise.all([api.trends(brandId), api.opportunities(brandId, "new")]);
    if (t.ok) { setLive(t.data.liveAvailable); setLast(t.data.lastScanAt); }
    if (o.ok) setOpps(o.data.opportunities);
  }, [brandId]);
  useEffect(() => { void load(); }, [load]);

  const scan = async (force: boolean) => {
    setBusy("scan"); setError(""); setNotice("");
    const r = await api.scanTrends(brandId, force);
    setBusy("");
    if (!r.ok) { setError(r.error); return; }
    setNotice(r.data.fromCache ? "Showing the scan from a few hours ago (no charge). Use Scan again for a new one." : r.data.notice);
    setLast(r.data.lastScanAt); setOpps(r.data.opportunities);
  };
  const draft = async (o: Opportunity) => {
    setBusy(o.id); setError("");
    const r = await api.draftOpportunity(brandId, o.id);
    setBusy("");
    if (!r.ok) { setError(r.error); return; }
    setNotice(`Wrote ${r.data.candidates.length} draft${r.data.candidates.length === 1 ? "" : "s"}. Open Suggestions to review them.`);
    await load(); onDrafted();
  };
  const dismiss = async (o: Opportunity) => { const r = await api.dismissOpportunity(brandId, o.id); if (r.ok) setOpps((x) => x.filter((y) => y.id !== o.id)); else setError(r.error); };

  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="btn-primary" disabled={busy === "scan"} onClick={() => void scan(opps.length > 0)}>{busy === "scan" ? "Scanning…" : opps.length ? "Scan again" : "Scan for ideas"}</button>
        <span style={muted}>{last ? `Last scan ${new Date(last).toLocaleString()}` : "Not scanned yet"}</span>
      </div>
      {live === false ? (
        <div role="note" style={{ ...card, padding: "0.7rem 1rem", borderColor: "#EAB308" }}>
          <b style={{ fontSize: "0.86rem" }}>Live trend data unavailable</b>
          <div style={muted}>Ideas below come from your audience&apos;s pain points, not from what is trending right now, so they are not called trending and carry a low confidence label.</div>
        </div>
      ) : null}
      {notice ? <p role="status" style={{ ...muted, margin: 0 }}>{notice}</p> : null}
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
      {opps.length === 0 ? <p style={muted}>No ideas yet. Add your company and a profile in Audience, then scan.</p> : null}
      {opps.map((o, i) => (
        <article key={o.id} style={{ ...card, padding: "0.9rem 1.1rem", display: "grid", gap: 8 }} aria-label={o.title}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div style={{ minWidth: 0 }}>
              <span style={{ ...muted, fontSize: "0.72rem" }}>#{i + 1}</span> <b>{o.title}</b>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                <span style={pill(FRESH_COLOR[o.freshness])}>{o.live ? FRESHNESS_LABEL[o.freshness] : "Not a trend"}</span>
                <span style={pill("#38BDF8")}>{CONFIDENCE[o.confidence]}</span>
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, lineHeight: 1 }} aria-label={`Predicted engagement potential ${o.potential} out of 100`}>{o.potential}</div>
              <div style={{ ...muted, fontSize: "0.7rem" }}>Predicted engagement potential</div>
            </div>
          </div>
          <div><b style={{ fontSize: "0.8rem" }}>Why this can work</b><div style={muted}>{o.why}</div></div>
          {open === o.id ? (
            <div style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
              {Object.entries(o.signals).map(([k, v]) => <div key={k} style={{ ...muted, fontSize: "0.76rem" }}>{SIGNAL_LABEL[k] ?? k}: <b>{Math.round(v as number)}</b>/100</div>)}
            </div>
          ) : null}
          {o.sourceUrls.length ? <div style={{ ...muted, fontSize: "0.76rem" }}>Sources: {o.sourceUrls.slice(0, 3).map((u) => { let h = u; try { h = new URL(u).hostname; } catch { /* keep as is */ } return <a key={u} href={u} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", marginRight: 8 }}>{h}</a>; })}</div> : <div style={{ ...muted, fontSize: "0.76rem" }}>No outside source: built from your audience&apos;s pain points.</div>}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="btn-primary" style={mini} disabled={busy === o.id} onClick={() => void draft(o)}>{busy === o.id ? "Writing…" : "Write drafts"}</button>
            <button type="button" className="btn-secondary" style={mini} onClick={() => setOpen(open === o.id ? "" : o.id)}>{open === o.id ? "Hide score" : "How it is scored"}</button>
            <button type="button" className="btn-secondary" style={mini} onClick={() => void dismiss(o)}>Dismiss</button>
          </div>
        </article>
      ))}
    </div>
  );
}

function CandidateCard({ brandId, c, onChange }: { brandId: string; c: Candidate; onChange: (message?: string) => void }) {
  const [text, setText] = useState(c.text);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [showWhy, setShowWhy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const done = c.status !== "draft";
  const act = async (p: Promise<{ ok: true } | { ok: false; error: string }>, ok?: string) => {
    setBusy(true); setError(""); setMsg("");
    const r = await p;
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    if (ok) setMsg(ok);
    onChange(ok);
  };
  const platform = platformInfo(c.platform)?.label ?? c.platform;
  return (
    <article style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 8, alignContent: "start" }} aria-label={`${platform} draft`}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <b>{platform}</b>
        <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <span style={pill("#A78BFA")}>{HOOK_LABEL[c.hookType] ?? c.hookType}</span>
          {c.status === "sent" ? <span style={pill("#22C55E")}>Sent to approval</span> : null}
          {c.status === "rejected" ? <span style={pill("#64748B")}>Rejected</span> : null}
        </span>
      </div>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
        <span style={muted}>Predicted engagement potential <b>{c.potential}</b></span>
        <span style={muted}>Tone match <b>{c.toneScore}%</b></span>
        <span style={muted}>Quality <b>{c.total}</b>/100</span>
      </div>
      {c.blocked.length ? (
        <div role="alert" style={{ border: "1px solid #EF4444", borderRadius: 10, padding: "6px 10px" }}>
          <b style={{ color: "#EF4444", fontSize: "0.82rem" }}>Cannot be sent</b>
          <ul style={{ margin: "2px 0 0", paddingLeft: 18, ...muted }}>{c.blocked.map((b) => <li key={b.code + b.detail}>{b.detail}</li>)}</ul>
        </div>
      ) : null}
      <textarea aria-label={`${platform} post text`} rows={7} value={text} disabled={done} onChange={(e) => setText(e.target.value)} style={{ ...input, resize: "vertical" }} />
      {c.hashtags.length ? <div style={{ ...muted, fontSize: "0.78rem" }}>{c.hashtags.join(" ")}</div> : null}
      {c.visualBrief ? <div style={{ ...muted, fontSize: "0.78rem" }}><b>Picture idea:</b> {c.visualBrief}</div> : null}
      {showWhy ? (
        <div style={{ ...muted, fontSize: "0.78rem", display: "grid", gap: 3 }}>
          <b>Why this draft</b>
          {c.critique?.notes ? <div>{c.critique.notes}</div> : <div>No critic notes: the model was not available, so the draft was only checked against the rules.</div>}
          {c.critique ? <div>{Object.entries(c.critique.rubric).map(([k, v]) => `${k} ${Math.round(v as number)}`).join(" · ")}</div> : null}
          <div>Improved {c.loops} time{c.loops === 1 ? "" : "s"} by the critic.</div>
        </div>
      ) : null}
      {!done ? (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="btn-primary" style={mini} disabled={busy || c.blocked.length > 0} onClick={() => void act(text !== c.text ? api.editCandidate(brandId, c.id, { text }).then(async (r) => (r.ok && r.data.candidate.blocked.length ? { ok: false as const, error: "That edit breaks a rule. Fix it first." } : api.sendCandidate(brandId, c.id))) : api.sendCandidate(brandId, c.id), "Sent to the Approval queue. Nothing is published until you approve it.")}>Send to approval</button>
            <button type="button" className="btn-secondary" style={mini} disabled={busy || text === c.text} onClick={() => void act(api.editCandidate(brandId, c.id, { text }), "Saved. The rules were checked again.")}>Save edit</button>
            <button type="button" className="btn-secondary" style={mini} onClick={() => setShowWhy(!showWhy)}>{showWhy ? "Hide" : "Why this draft"}</button>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input aria-label="What to change" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Ask for a change, e.g. shorter, warmer" style={input} />
            <button type="button" className="btn-secondary" style={mini} disabled={busy || !note.trim()} onClick={() => void act(api.rewriteCandidate(brandId, c.id, note), "Rewritten.")}>Rewrite</button>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input aria-label="Reason for rejecting" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why not? (kept as a lesson)" style={input} />
            <button type="button" className="btn-secondary" style={mini} disabled={busy} onClick={() => void act(api.rejectCandidate(brandId, c.id, reason))}>Reject</button>
          </div>
        </>
      ) : null}
      {msg ? <p role="status" style={{ ...muted, margin: 0 }}>{msg}</p> : null}
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
    </article>
  );
}

export function SuggestionsArea({ brandId, version }: { brandId: string; version: number }) {
  const [items, setItems] = useState<Candidate[]>([]);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const [flash, setFlash] = useState("");
  const load = useCallback(async () => { const r = await api.candidates(brandId); if (r.ok) setItems(r.data.candidates); else setError(r.error); }, [brandId]);
  useEffect(() => { void load(); }, [load, version]);
  const shown = items.filter((c) => all || c.status === "draft");
  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <label style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show sent and rejected drafts too</label>
      {flash ? <p role="status" style={{ ...muted, margin: 0 }}>{flash}</p> : null}
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
      {shown.length === 0 ? <p style={muted}>No drafts waiting. Pick an idea in Trends and choose Write drafts.</p> : null}
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill,minmax(320px,1fr))" }}>
        {shown.map((c) => <CandidateCard key={`${c.id}:${c.text}`} brandId={brandId} c={c} onChange={(m) => { if (m) setFlash(m); void load(); }} />)}
      </div>
    </div>
  );
}
