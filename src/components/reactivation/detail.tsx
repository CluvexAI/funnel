"use client";

// One reactivation's results: totals, the people, and each conversation with a way to take it over.

import { useCallback, useEffect, useState } from "react";
import type { PersonRow, Totals } from "@/lib/reactivation/people";
import type { Reactivation } from "@/lib/reactivation/types";
import { api, card, muted, row } from "./ui";

interface Talk { messages: { id: string; ours: boolean; auto: boolean; channel: string; text: string; at: number }[]; answers: Record<string, string>; handover: string; note: string; canReply: boolean }

const STATUS: Record<PersonRow["status"], string> = { waiting: "Waiting to start", active: "In progress", replied: "Replied", clicked: "Tapped a link", done: "No reply yet", opted_out: "Opted out", failed: "Failed", stopped: "Stopped" };
const when = (t: number | null) => (t ? new Date(t).toLocaleString() : "");

export function Detail({ item, close }: { item: Reactivation; close: () => void }) {
  const [data, setData] = useState<{ totals: Totals; people: PersonRow[] } | null>(null);
  const [open, setOpen] = useState("");
  const [talk, setTalk] = useState<Talk | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const j = await api(`/${item.id}/people`);
    if (j.ok) setData(j as unknown as { totals: Totals; people: PersonRow[] }); else setError(j.error ?? "Could not load.");
  }, [item.id]);
  useEffect(() => { void load(); }, [load]);

  async function show(id: string) {
    setOpen(id); setTalk(null); setText(""); setError("");
    const j = await api(`/${item.id}/people/${id}`);
    if (j.ok) setTalk(j as unknown as Talk); else setError(j.error ?? "Could not load.");
  }

  async function act(body: object) {
    setBusy(true); setError("");
    const j = await api(`/${item.id}/people/${open}`, "POST", body);
    setBusy(false);
    if (!j.ok) { setError(j.error ?? "That did not work."); return; }
    await show(open);
    await load();
  }

  const t = data?.totals;
  return (
    <div style={{ display: "grid", gap: "1rem", maxWidth: 900 }}>
      <div style={row}>
        <button type="button" className="btn-ghost" onClick={close}>← Back</button>
        <h1 style={{ margin: 0, fontSize: "1.2rem", flex: 1 }}>{item.name}</h1>
        <button type="button" className="btn-secondary" onClick={() => void load()}>Refresh</button>
      </div>
      {error ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{error}</p> : null}
      {!t ? <p style={muted}>Loading…</p> : (
        <>
          <dl style={{ ...card, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: "0.75rem", margin: 0 }}>
            {([["People", t.people], ["Contacted", t.contacted], ["Messages sent", t.messages], ["Replied", t.replied], ["Tapped a link", t.tapped], ["Booked", t.booked], ["Need you", t.needsYou], ["Opted out", t.optedOut], ["Failed", t.failed], ...Object.entries(t.outcomes)] as [string, number][]).map(([k, n]) => (
              <div key={k}><dt style={muted}>{k}</dt><dd style={{ margin: 0, fontSize: "1.2rem", fontWeight: 700 }}>{n}</dd></div>
            ))}
          </dl>
          {data.people.length === 0 ? <p style={muted}>Nobody has been added yet. Launch it to choose the people.</p> : data.people.map((p) => (
            <div key={p.id} style={{ ...card, padding: "0.75rem 1rem", display: "grid", gap: "0.5rem" }}>
              <button type="button" className="btn-ghost" aria-expanded={open === p.id} style={{ ...row, textAlign: "left", justifyContent: "space-between" }} onClick={() => (open === p.id ? setOpen("") : void show(p.id))}>
                <strong>{p.name}</strong>
                <span style={muted}>{p.handover ? "Needs you · " : ""}{STATUS[p.status]}{p.outcome ? ` · ${p.outcome}` : ""} · {p.sent} sent{p.lastContactedAt ? ` · ${when(p.lastContactedAt)}` : ""}</span>
              </button>
              {open !== p.id ? null : !talk ? <p style={muted}>Loading…</p> : (
                <div style={{ display: "grid", gap: "0.5rem" }}>
                  {talk.handover ? <p style={{ ...muted, color: "var(--accent)" }}>{talk.handover}</p> : null}
                  {talk.note ? <p style={muted}>{talk.note}</p> : null}
                  {Object.entries(talk.answers).map(([q, a]) => <p key={q} style={muted}><strong>{q}</strong> {a}</p>)}
                  {talk.messages.length === 0 ? <p style={muted}>No messages yet.</p> : talk.messages.map((m) => (
                    <div key={m.id} style={{ justifySelf: m.ours ? "end" : "start", maxWidth: "85%", border: "1px solid var(--border)", borderRadius: 10, padding: "0.5rem 0.75rem" }}>
                      <div style={muted}>{m.ours ? (m.auto ? "Assistant" : "You") : p.name} · {m.channel === "sms" ? "text" : "email"} · {when(m.at)}</div>
                      <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: "0.85rem" }}>{m.text}</div>
                    </div>
                  ))}
                  {talk.canReply ? (
                    <>
                      <textarea className="input" rows={3} aria-label={`Message to ${p.name}`} placeholder="Write a reply. The assistant stops once you send it." value={text} maxLength={640} onChange={(e) => setText(e.target.value)} />
                      <div style={row}>
                        <button type="button" className="btn-primary" disabled={busy || !text.trim()} onClick={() => void act({ action: "reply", text })}>{busy ? "Working…" : "Send"}</button>
                        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void act({ action: "takeover" })}>Take over without replying</button>
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
