"use client";

import { AddMailboxDialog } from "./add-mailbox-dialog";
import { MailboxSettings, type Kind } from "./mailbox-settings";
import { useState } from "react";
import type { Report } from "@/lib/outreach/deliverability";
import { hint, lab, row, type Act, type Snap } from "./api";
import { LiAccountDialog } from "./li-account-dialog";
import { ReportList } from "./step-editor";
import { confirmDialog } from "@/components/ui/dialogs";

export function Mailboxes({ snap, act }: { snap: Snap; act: Act }) {
  const blank = { label: "", fromEmail: "", fromName: "", host: "smtp.gmail.com", port: "465", user: "", pass: "", dailyLimit: "30" };
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState("");
  const [company, setCompany] = useState(snap.identity.company);
  const [address, setAddress] = useState(snap.identity.address);
  const [liDialog, setLiDialog] = useState(false);
  const [addMail, setAddMail] = useState(false);
  const [editBox, setEditBox] = useState<Snap["senders"][number] | null>(null);
  const [reports, setReports] = useState<Record<string, { domain: string; report: Report }>>({});
  const set = (k: keyof typeof blank, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card">
        <div style={{ ...row, justifyContent: "space-between" }}><strong>Connect a mailbox</strong><button className="btn btn-primary" onClick={() => setAddMail(true)}>+ Add email account</button></div>
        {addMail ? <AddMailboxDialog act={act} onClose={(added) => { setAddMail(false); if (added) setMsg(`${added} is connected and its login works.`); }} /> : null}
        <p style={hint}>Emails go out from your own mailbox over SMTP. Add it, set it up and check the connection: a campaign sends only from a mailbox whose login works, and only inside the campaign&apos;s schedule. The password is saved on the server and never shown again.</p>
        {msg ? <span role="status" style={hint}>{msg}</span> : null}
        <p style={hint}>Press "Check domain" on a saved mailbox to see its SPF, DKIM and DMARC. Warm-up is a gentle ramp plus a few messages between your own mailboxes; it is not a network of other people's inboxes and does not read replies, so it builds sending history, not engagement.</p>
      </div>

      {editBox ? (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget) setEditBox(null); }}>
          <div role="dialog" aria-label="Email account settings" style={{ background: "var(--bg-panel, #fff)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: 14, width: "min(640px, 100%)", maxHeight: "94vh", overflowY: "auto", padding: 22 }}>
            <MailboxSettings act={act} kind={(editBox.host === "smtp.gmail.com" ? "gmail" : editBox.host.includes("office365") || editBox.host.includes("outlook") ? "office365" : "other") as Kind} initial={editBox} onDone={(email) => { setEditBox(null); if (email) setMsg(`${email}: settings saved and connected.`); }} />
          </div>
        </div>
      ) : null}
      {snap.senders.map((s) => (
        <div key={s.id} className="card">
          <div style={{ ...row, justifyContent: "space-between" }}>
            <div>
              <strong>{s.label}</strong> <span style={{ color: "var(--text-muted)" }}>{s.fromEmail} · {s.host}:{s.port} · {s.dailyLimit}/day</span>
              {s.paused ? <span style={{ color: "#EAB308" }}> · paused</span> : null}
              <span style={{ marginLeft: 8, fontSize: "0.74rem", fontWeight: 700, color: s.connected ? "#22C55E" : "#EAB308" }}>{s.connected ? "● Connected" : "● Not connected"}</span>
              {!s.connected ? <div style={{ color: "#EAB308", fontSize: "0.78rem" }}>Press Check connection: campaigns send only from a mailbox whose login works.</div> : null}
              {s.tags?.length ? <div style={{ marginTop: 2 }}>{s.tags.map((t) => <span key={t} style={{ background: "var(--bg-hover, #eee)", borderRadius: 10, padding: "1px 8px", fontSize: "0.72rem", marginRight: 4 }}>{t}</span>)}</div> : null}
              {s.lastError ? <div style={{ color: "#EF4444", fontSize: "0.78rem" }}>{s.lastError}</div> : null}
            </div>
            <div style={row}>
              <button className="btn btn-secondary" onClick={() => setEditBox(s)}>Settings</button>
              <button className="btn btn-secondary" onClick={async () => { const r = await act({ action: "testSender", id: s.id }); setMsg(r.ok ? `${s.label}: connected. The login works.` : `${s.label}: ${r.error}`); }}>Check connection</button>
              <button className="btn btn-secondary" onClick={async () => { const r = await act({ action: "domainCheck", id: s.id }); if (r.ok) setReports((x) => ({ ...x, [s.id]: { domain: String(r.data.domain), report: r.data.report as Report } })); else setMsg(r.error); }}>Check domain</button>
              <button className="btn btn-ghost" onClick={() => act({ action: "saveSender", id: s.id, sender: { paused: !s.paused } })}>{s.paused ? "Resume" : "Pause"}</button>
              <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => (await confirmDialog(`Remove ${s.label}?`)) && act({ action: "deleteSender", id: s.id })}>Remove</button>
            </div>
          </div>
          <div style={{ ...row, marginTop: 8 }}>
            <label><input type="checkbox" checked={Boolean(s.warmup?.on)} onChange={(e) => act({ action: "warmup", id: s.id, on: e.target.checked })} /> Warm up this mailbox</label>
            {s.warmup?.on ? <span style={hint}>Day {s.ramp.day + 1}: may send {s.ramp.allowed} a day{s.ramp.done ? " (warm-up complete: at its own limit)" : `, growing to ${s.dailyLimit}`}. With two or more warming mailboxes they also exchange a few short messages a day.</span> : <span style={hint}>New mailbox? Warm-up keeps it to a few emails a day at first and raises that every day.</span>}
          </div>
          {reports[s.id] ? <div style={{ marginTop: 8 }}><div style={{ ...lab, marginBottom: 4 }}>DNS for {reports[s.id].domain}</div><ReportList report={reports[s.id].report} /></div> : null}
        </div>
      ))}

      <div className="card">
        <div style={{ ...row, justifyContent: "space-between" }}><strong>LinkedIn accounts</strong><button className="btn btn-secondary" onClick={() => setLiDialog(true)}>+ Add LinkedIn account</button></div>
        <p style={hint}>Whose LinkedIn takes a campaign's to-dos. A name and profile link only: no password is kept and nothing is done in LinkedIn for you.</p>
        {snap.liAccounts.map((a) => (
          <div key={a.id} style={{ ...row, justifyContent: "space-between", marginTop: 6 }}>
            <span><a href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a> <span style={hint}>{a.open} open to-dos{a.paused ? " · paused" : ""}</span></span>
            <span style={row}>
              <button className="btn btn-ghost" onClick={() => act({ action: "saveLiAccount", id: a.id, account: { paused: !a.paused } })}>{a.paused ? "Resume" : "Pause"}</button>
              <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => (await confirmDialog(`Remove ${a.name}?`)) && act({ action: "deleteLiAccount", id: a.id }).then((r) => !r.ok && setMsg(r.error))}>Remove</button>
            </span>
          </div>
        ))}
        {!snap.liAccounts.length ? <p style={hint}>No LinkedIn accounts yet.</p> : null}
      </div>
      {liDialog ? <LiAccountDialog act={act} onClose={() => setLiDialog(false)} /> : null}

      <div className="card">
        <strong>Sender identity in every email</strong>
        <p style={hint}>Anti-spam laws (CAN-SPAM and similar) expect a real business name and postal address in the footer.</p>
        <div style={row}>
          <input className="input" aria-label="Business name" placeholder="Business name" value={company} onChange={(e) => setCompany(e.target.value)} />
          <input className="input" aria-label="Postal address" placeholder="Postal address" value={address} onChange={(e) => setAddress(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
          <button className="btn btn-secondary" onClick={() => act({ action: "identity", company, address })}>Save</button>
        </div>
      </div>
    </div>
  );
}

export function Replies({ snap, act }: { snap: Snap; act: Act }) {
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card">
        <strong>Replies stop the sequence</strong>
        <p style={hint}>Replies aren't read from your mailbox automatically yet. When someone replies in your own inbox, mark them here and their sequence (and, if the campaign says so, others at the same company) stops.</p>
      </div>
      <div>
        <div style={{ ...lab, marginBottom: 6 }}>Waiting for a reply ({snap.threads.length})</div>
        {snap.threads.map((t) => (
          <div key={t.id} className="card" style={{ ...row, justifyContent: "space-between", marginBottom: 6 }}>
            <span>{t.prospect?.name} <span style={{ color: "var(--text-muted)" }}>{t.prospect?.email} · {t.campaign}</span></span>
            <button className="btn btn-secondary" onClick={() => act({ action: "reply", id: t.id })}>They replied</button>
          </div>
        ))}
        {!snap.threads.length ? <p style={hint}>No one has been emailed yet.</p> : null}
      </div>
      <div>
        <div style={{ ...lab, marginBottom: 6 }}>Replied ({snap.replies.length})</div>
        {snap.replies.map((t) => <div key={t.id} className="card" style={{ marginBottom: 6 }}>{t.prospect?.name} <span style={{ color: "var(--text-muted)" }}>{t.prospect?.email} · {t.campaign}</span></div>)}
      </div>
    </div>
  );
}

export { DoNotContact as Suppressions } from "./dnc";
