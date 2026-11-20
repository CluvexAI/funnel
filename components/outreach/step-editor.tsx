"use client";

import { useState } from "react";
import { CONDITIONS, GOALS, LINKEDIN_ACTIONS, type Step } from "@/lib/outreach/model";
import type { Report } from "@/lib/outreach/deliverability";
import { VARIABLES } from "@/lib/outreach/template";
import { hint, lab, row, type Act, type Snap } from "./api";

export const TYPE_LABEL: Record<Step["type"], string> = { email: "Email", linkedin: "LinkedIn task", delay: "Wait", condition: "If…", goal: "Goal" };
const ACTIONS: Record<string, string> = { "view-profile": "View profile", "like-post": "Like a recent post", follow: "Follow", connect: "Send connection request", message: "Send a message", endorse: "Endorse a skill" };
const CONDS: Record<string, string> = { opened: "opened the email", clicked: "clicked a link", replied: "replied", connected: "accepted the connection request" };
const STATUS_COLOR = { pass: "#16A34A", warn: "#EAB308", fail: "#EF4444", unknown: "#94A3B8" } as const;

export function ReportList({ report }: { report: Report }) {
  return (
    <div>
      <div style={{ fontWeight: 700, fontSize: "0.82rem" }}>Score {report.score}/100</div>
      {report.checks.map((c) => (
        <div key={c.id} style={{ fontSize: "0.78rem", margin: "3px 0" }}>
          <span aria-hidden style={{ display: "inline-block", width: 8, height: 8, borderRadius: 8, background: STATUS_COLOR[c.status], marginRight: 6 }} />
          <strong>{c.label}</strong> <span style={{ color: "var(--text-muted)" }}>{c.detail}{c.fix ? ` ${c.fix}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

/** Where a step goes next. Empty means "the following step"; the canvas writes real links. */
export function Targets({ cur, steps }: { cur: Step; steps: Step[] }) {
  return <><option value="">next step in the list</option><option value="end">end of sequence</option>{steps.filter((x) => x.id !== cur.id).map((x) => <option key={x.id} value={x.id}>{x.id} · {TYPE_LABEL[x.type]}</option>)}</>;
}

function Writer({ onUse, snap, act }: { onUse: (subject: string, body: string) => void; snap: Snap; act: Act }) {
  const [f, setF] = useState({ offer: "", audience: "", goal: "a short call next week", tone: "friendly", facts: "", useAi: true });
  const [draft, setDraft] = useState<{ subject: string; body: string; alternatives: string[]; engine: string; why: string; lint: Report } | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const sender = snap.senders[0]?.fromName ?? "";
  async function go() {
    setBusy(true); setMsg("");
    const r = await act({ action: "write", ...f, senderName: sender });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    setDraft(r.data.draft as NonNullable<typeof draft>);
  }
  return (
    <details style={{ border: "1px dashed var(--border)", borderRadius: 8, padding: 8 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.82rem" }}>Write this email for me</summary>
      <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
        <input className="input" aria-label="What you offer" placeholder="What you offer, in a sentence" value={f.offer} onChange={(e) => setF({ ...f, offer: e.target.value })} />
        <input className="input" aria-label="Who it is for" placeholder="Who it's for (for example, dental clinics in Pune)" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} />
        <input className="input" aria-label="What you want" placeholder="What you'd like them to do" value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })} />
        <textarea className="input" rows={3} aria-label="Facts" placeholder="Facts it may use, one per line (prices, results, years: only what is true)" value={f.facts} onChange={(e) => setF({ ...f, facts: e.target.value })} />
        <div style={row}>
          <select className="input" aria-label="Tone" value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value })}><option value="friendly">Friendly</option><option value="direct">Direct</option><option value="formal">Formal</option></select>
          <label><input type="checkbox" checked={f.useAi} onChange={(e) => setF({ ...f, useAi: e.target.checked })} /> Use AI (uses credits)</label>
          <button className="btn btn-secondary" disabled={busy || !f.offer.trim()} onClick={go}>{busy ? "Writing…" : "Write draft"}</button>
        </div>
        {msg ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{msg}</p> : null}
        {draft ? (
          <div className="card" style={{ padding: 10 }}>
            <p style={hint}>{draft.engine === "claude" ? "Written with AI from your facts." : "Built from your own words."}{draft.why ? ` ${draft.why}` : ""} Read it and edit it before you launch.</p>
            <div style={{ fontWeight: 700 }}>{draft.subject}</div>
            <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: "6px 0" }}>{draft.body}</pre>
            {draft.alternatives.length ? <p style={hint}>Other subjects: {draft.alternatives.join(" · ")}</p> : null}
            <ReportList report={draft.lint} />
            <button className="btn btn-primary" style={{ marginTop: 6 }} onClick={() => onUse(draft.subject, draft.body)}>Use this draft</button>
          </div>
        ) : null}
      </div>
    </details>
  );
}

function Check({ step, snap, act }: { step: Step; snap: Snap; act: Act }) {
  const [report, setReport] = useState<Report | null>(null);
  const [to, setTo] = useState("");
  const [from, setFrom] = useState(snap.senders[0]?.id ?? "");
  const [msg, setMsg] = useState("");
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={row}>
        <button className="btn btn-secondary" onClick={async () => { const r = await act({ action: "lint", subject: step.subject, body: step.body }); if (r.ok) setReport(r.data.report as Report); }}>Check this message</button>
        <input className="input" aria-label="Send a test to" placeholder="Send a test to (your own address)" value={to} onChange={(e) => setTo(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
        <select className="input" aria-label="Test from mailbox" value={from} onChange={(e) => setFrom(e.target.value)}>{snap.senders.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        <button className="btn btn-ghost" disabled={!from || !to} onClick={async () => { const r = await act({ action: "testSend", id: from, to, subject: step.subject, body: step.body }); setMsg(r.ok ? "Test sent. Check that it lands in your inbox, not spam." : r.error); }}>Send test</button>
      </div>
      {msg ? <p role="status" style={hint}>{msg}</p> : null}
      {report ? <ReportList report={report} /> : null}
      <p style={hint}>The check reads wording, links and length. It can't tell you whether an inbox will accept the email: send a test to a Gmail and an Outlook address of your own and look.</p>
    </div>
  );
}

export function StepEditor({ step: s, steps, patch, snap, act }: { step: Step; steps: Step[]; patch: (p: Partial<Step>) => void; snap: Snap; act: Act }) {
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <strong>{s.id} · {TYPE_LABEL[s.type]}</strong>
      {s.type === "email" ? (
        <>
          <Writer snap={snap} act={act} onUse={(subject, body) => patch({ subject, body })} />
          <input className="input" aria-label="Subject" placeholder="Subject" value={s.subject ?? ""} onChange={(e) => patch({ subject: e.target.value })} />
          <textarea className="input" rows={8} aria-label="Message" value={s.body ?? ""} onChange={(e) => patch({ body: e.target.value })} />
          <p style={hint}>Variables: {VARIABLES.map((v) => `{{${v}}}`).join(" ")}. Add a fallback like {"{{first_name|there}}"}. {"{{unsubscribe}}"} is required.</p>
          {s.variantB ? (
            <div style={{ display: "grid", gap: 6 }}>
              <strong style={{ fontSize: "0.8rem" }}>Version B (half of prospects get this one)</strong>
              <input className="input" aria-label="Subject B" value={s.variantB.subject} onChange={(e) => patch({ variantB: { ...s.variantB!, subject: e.target.value } })} />
              <textarea className="input" rows={5} aria-label="Message B" value={s.variantB.body} onChange={(e) => patch({ variantB: { ...s.variantB!, body: e.target.value } })} />
              <button className="btn btn-ghost" onClick={() => patch({ variantB: undefined })}>Remove version B</button>
            </div>
          ) : <button className="btn btn-ghost" onClick={() => patch({ variantB: { subject: s.subject ?? "", body: s.body ?? "" } })}>Add an A/B version</button>}
          <Check step={s} snap={snap} act={act} />
        </>
      ) : null}
      {s.type === "linkedin" ? (
        <div style={row}>
          <select className="input" aria-label="LinkedIn action" value={s.action ?? ""} onChange={(e) => patch({ action: (e.target.value || undefined) as Step["action"] })}><option value="">Select LinkedIn action…</option><option value="connect">{ACTIONS.connect}</option>{s.action && s.action !== "connect" ? <option value={s.action} disabled>{ACTIONS[s.action]} (no longer run)</option> : null}</select>
          {s.action === "connect" ? <textarea className="input" rows={3} aria-label="Note or message" placeholder="Note sent with the request (up to 280 characters)" value={s.note ?? ""} onChange={(e) => patch({ note: e.target.value })} style={{ flex: 1, minWidth: 200 }} /> : null}
          <p style={{ ...hint, width: "100%" }}>Connection requests are sent by the Cluvex extension in your own signed-in LinkedIn, within your daily number. Connect the account under LinkedIn accounts, then press Send connection requests in the extension.</p>
        </div>
      ) : null}
      {s.type === "delay" ? <div style={row}><input className="input" type="number" min={0} max={60} aria-label="Days" value={s.days ?? 0} onChange={(e) => patch({ days: Number(e.target.value) })} style={{ width: 80 }} /> days <input className="input" type="number" min={0} max={23} aria-label="Hours" value={s.hours ?? 0} onChange={(e) => patch({ hours: Number(e.target.value) })} style={{ width: 80 }} /> hours</div> : null}
      {s.type === "condition" ? (
        <div style={row}>
          After waiting <input className="input" type="number" min={1} max={30} aria-label="Wait days" value={s.waitDays ?? 3} onChange={(e) => patch({ waitDays: Number(e.target.value) })} style={{ width: 70 }} /> days, did they
          <select className="input" aria-label="Condition" value={s.condition ?? ""} onChange={(e) => patch({ condition: (e.target.value || undefined) as Step["condition"] })}><option value="">Set a condition…</option>{CONDITIONS.map((c) => <option key={c} value={c}>{CONDS[c]}</option>)}</select>?
          {s.condition === "opened" || s.condition === "clicked" ? <p style={{ ...hint, width: "100%" }}>Needs {s.condition === "opened" ? "open" : "click"} tracking turned on under Sending.</p> : null}
          <label style={lab}>Yes → <select className="input" aria-label="If yes" value={s.yes ?? ""} onChange={(e) => patch({ yes: e.target.value || undefined })}><Targets cur={s} steps={steps} /></select></label>
          <label style={lab}>No → <select className="input" aria-label="If no" value={s.no ?? ""} onChange={(e) => patch({ no: e.target.value || undefined })}><Targets cur={s} steps={steps} /></select></label>
        </div>
      ) : null}
      {s.type === "goal" ? <div style={row}>Mark them as <select className="input" aria-label="Goal" value={s.goal} onChange={(e) => patch({ goal: e.target.value as Step["goal"] })}>{GOALS.map((g) => <option key={g} value={g}>{g} lead</option>)}</select><p style={{ ...hint, width: "100%" }}>Hot and warm leads become deals automatically when the campaign has that switched on.</p></div> : null}
      {s.type !== "condition" && s.type !== "goal" ? <label style={lab}>Then go to <select className="input" aria-label="Next" value={s.next ?? ""} onChange={(e) => patch({ next: e.target.value || undefined })}><Targets cur={s} steps={steps} /></select></label> : null}
    </div>
  );
}
