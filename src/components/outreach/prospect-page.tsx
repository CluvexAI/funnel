"use client";

// One prospect's page, laid out like Snov.io's: details on the left (email, LinkedIn, phone, place, employment, tags, deals, people at the same
// company), and "Recent Activity" on the right with four tabs: Add note, Send email, Send LinkedIn message, Send LinkedIn InMail.
// Email is sent from here, one to one, from one of your own mailboxes. Cluvex does not send LinkedIn messages: that tab prepares the text, copies
// it and opens the profile so you paste it in LinkedIn yourself.

import { useCallback, useEffect, useState } from "react";
import { EMAIL_LIBRARY } from "@/lib/outreach/email-library";
import type { Prospect, ProspectActivity } from "@/lib/outreach/model";
import { render, variablesFor } from "@/lib/outreach/template";
import { BASIS_LABEL, STATUS_DOT, hint, post, row, type Act, type Snap } from "./api";
import { Menu, MenuItem } from "./menu";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";

interface Info { listName: string; activity: ProspectActivity[]; related: { id: string; name: string; title: string; email: string }[]; mailboxes: { id: string; label: string; fromEmail: string; paused: boolean; left: number }[]; phoneProvider: boolean }
type Tab = "note" | "email" | "linkedin" | "inmail";

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const slug = (url: string) => url.replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//i, "").replace(/\/$/, "");
const country = (loc?: string) => (loc ? loc.split(",").pop()!.trim() : "");

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div style={{ display: "grid", gridTemplateColumns: "92px 1fr", gap: 8, padding: "7px 0", fontSize: "0.84rem", alignItems: "start" }}><span style={{ color: "var(--text-muted)" }}>{label}:</span><span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</span></div>;
}

export function ProspectPage({ snap, prospect, act, back, open }: { snap: Snap; prospect: Prospect; act: Act; back: () => void; open: (id: string) => void }) {
  const p = snap.prospects.find((x) => x.id === prospect.id) ?? prospect;
  const [info, setInfo] = useState<Info | null>(null);
  const [tab, setTab] = useState<Tab>("note");
  const [side, setSide] = useState<"details" | "deals" | "related">("details");
  const [more, setMore] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [tagText, setTagText] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [senderId, setSenderId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [libCat, setLibCat] = useState("");
  const [source, setSource] = useState(false);
  const [liText, setLiText] = useState("");
  const [imSubject, setImSubject] = useState("");
  const [editLi, setEditLi] = useState(false);
  const [liUrl, setLiUrl] = useState("");

  const load = useCallback(async () => {
    const r = await post({ action: "prospectInfo", id: p.id });
    if (r.ok) setInfo(r.data as unknown as Info); else setMsg(r.error);
  }, [p.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!senderId && info?.mailboxes.length) setSenderId((info.mailboxes.find((m) => !m.paused) ?? info.mailboxes[0]).id); }, [info, senderId]);

  const name = `${p.firstName} ${p.lastName}`.trim() || p.email || "Prospect";
  const mailbox = info?.mailboxes.find((m) => m.id === senderId);
  const senderName = snap.senders.find((s) => s.id === senderId)?.fromName ?? "";
  const vars = variablesFor(p, senderName);
  const [dot, dotLabel] = STATUS_DOT[p.emailStatus] ?? STATUS_DOT.unknown;
  const deals = snap.deals.filter((d) => d.prospectId === p.id || (d.contactEmail && d.contactEmail === p.email));

  const run = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true); setMsg("");
    const r = await act(body);
    setBusy(false);
    setMsg(r.ok ? ok : r.error);
    if (r.ok) void load();
    return r;
  };

  const pickTemplate = (subjectText: string, bodyText: string) => { setSubject(subjectText); setBody(bodyText); setLibCat(""); };
  const finalText = render(body, vars).text;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, 360px) 1fr", gap: 20, alignItems: "start" }}>
      <aside className="card" style={{ padding: 16 }}>
        <button className="btn btn-ghost" onClick={back} style={{ marginBottom: 6 }}>← Back to {info?.listName || "list"}</button>
        <div style={{ ...row, justifyContent: "space-between", alignItems: "flex-start", flexWrap: "nowrap" }}>
          <h2 style={{ fontSize: "1.5rem", margin: 0, lineHeight: 1.2 }}>{name}</h2>
          <Menu ghost label="⋮" width={190}>{(close) => <>
            <MenuItem onClick={() => { close(); back(); }}>Back to the list</MenuItem>
            <MenuItem danger onClick={async () => { close(); if (!(await confirmDialog("Move this prospect to Trash?"))) return; const r = await act({ action: "update", ids: [p.id], trash: true }); if (r.ok) back(); else setMsg(r.error); }}>Move to Trash</MenuItem>
          </>}</Menu>
        </div>
        <div style={{ margin: "8px 0" }}>
          <button className="btn btn-ghost" style={{ padding: "0 4px", color: "var(--accent)" }} onClick={() => setTagsOpen(!tagsOpen)}>🏷 Manage tags</button>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>{p.tags.map((t) => <span key={t} style={{ background: "var(--bg-hover, #eee)", borderRadius: 12, padding: "2px 8px", fontSize: "0.76rem" }}>{t} {tagsOpen ? <button aria-label={`Remove ${t}`} style={{ border: 0, background: "none", cursor: "pointer" }} onClick={() => run({ action: "setTags", id: p.id, tags: p.tags.filter((x) => x !== t) }, "Tags saved.")}>×</button> : null}</span>)}</div>
          {tagsOpen ? <input className="input" aria-label="Add a tag" placeholder="Type a tag and press Enter" value={tagText} onChange={(e) => setTagText(e.target.value)} onKeyDown={async (e) => { if (e.key === "Enter" && tagText.trim()) { await run({ action: "setTags", id: p.id, tags: [...p.tags, tagText.trim()] }, "Tags saved."); setTagText(""); } }} style={{ width: "100%", boxSizing: "border-box", marginTop: 6 }} /> : null}
        </div>
        <div style={{ fontSize: "0.84rem", marginBottom: 8 }}>List: <button className="btn btn-ghost" style={{ padding: 0, color: "var(--accent)" }} onClick={back}>{info?.listName || "—"}</button></div>
        {!p.linkedin || editLi ? (
          <div style={{ ...row, marginBottom: 8, flexWrap: "nowrap" }}>
            <input className="input" aria-label="LinkedIn profile link" placeholder="linkedin.com/in/their-name" value={liUrl} onChange={(e) => setLiUrl(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button className="btn btn-secondary" disabled={busy || !liUrl.trim()} onClick={async () => { const r = await run({ action: "saveProspect", id: p.id, linkedin: liUrl }, "LinkedIn link saved."); if (r.ok) { setEditLi(false); setLiUrl(""); } }}>Save</button>
          </div>
        ) : null}

        <div role="tablist" style={{ display: "flex", gap: 14, borderBottom: "1px solid var(--border)", marginBottom: 6 }}>
          {([["details", "Details"], ["deals", `Deals${deals.length ? ` (${deals.length})` : ""}`], ["related", `Related companies${info?.related.length ? ` (${info.related.length})` : ""}`]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={side === k} onClick={() => setSide(k)} style={{ border: 0, borderBottom: side === k ? "2px solid var(--accent)" : "2px solid transparent", background: "none", padding: "8px 0", cursor: "pointer", fontWeight: 600, fontSize: "0.84rem", color: side === k ? "var(--accent)" : "var(--text-muted)" }}>{label}</button>
          ))}
        </div>

        {side === "details" ? (
          <div>
            <Field label="Email">{p.email ? <span title={`${dotLabel}${p.emailNote ? `: ${p.emailNote}` : ""}`}><span aria-hidden style={{ display: "inline-block", width: 9, height: 9, borderRadius: 9, background: dot, marginRight: 6 }} />{p.email}</span> : <span style={hint}>No email yet. Use Find emails in the list.</span>}</Field>
            <Field label="LinkedIn">{p.linkedin ? <><a href={p.linkedin} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>{slug(p.linkedin)}</a> <button className="btn btn-ghost" style={{ padding: "0 4px", fontSize: "0.72rem" }} onClick={() => { setEditLi(true); setLiUrl(p.linkedin); }}>edit</button></> : <span style={hint}>Not added</span>}</Field>
            <Field label="Phone">
              {p.phone ? p.phone : (
                <span>
                  {p.phoneTried ? <span style={hint}>Not found</span> : null}
                  {info?.phoneProvider || snap.phoneProvider ? <div><button className="btn btn-secondary" disabled={busy} onClick={() => run({ action: "prospectPhone", id: p.id }, "Looked up.").then((r) => { if (r.ok) setMsg(r.data.found ? "Phone number found." : String(r.data.note || "No phone number found.")); })}>⚡ Get number</button></div> : <div style={hint} title="Needs a phone data provider on this server (PHONE_PROVIDER_URL and PHONE_PROVIDER_KEY)">No phone provider set up</div>}
                </span>
              )}
            </Field>
            <Field label="Country">{country(p.location) || "—"}</Field>
            <Field label="Location">{p.location || "—"}</Field>
            <button className="btn btn-ghost" style={{ padding: 0, color: "var(--accent)", fontWeight: 600 }} onClick={() => setMore(!more)}>{more ? "View less" : "View more"}</button>
            {more ? (
              <div>
                <Field label="Industry">{p.industry || "—"}</Field>
                <Field label="Level">{p.managementLevel || "—"}</Field>
                <Field label="Department">{p.department || "—"}</Field>
                <Field label="Company size">{p.companySize || "—"}</Field>
                <Field label="Skills">{p.skills?.length ? p.skills.join(", ") : "—"}</Field>
                <Field label="Reason">{BASIS_LABEL[p.basis]}</Field>
              </div>
            ) : null}
            <h3 style={{ fontSize: "0.9rem", margin: "14px 0 2px", borderTop: "1px solid var(--border)", paddingTop: 10 }}>Employment</h3>
            <Field label="Company">{p.company || "—"}</Field>
            <Field label="Job position">{p.title || "—"}</Field>
            <Field label="Website">{p.domain ? <a href={`https://${p.domain}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>https://{p.domain}/</a> : "—"}</Field>
          </div>
        ) : null}
        {side === "deals" ? (
          <div style={{ fontSize: "0.84rem" }}>
            {deals.length ? deals.map((d) => <div key={d.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}><strong>{d.title}</strong><div style={hint}>{d.stage}{d.value ? ` · ${d.value}` : ""}</div></div>) : <p style={hint}>No deals for this person yet. Deals are made from the CRM, or automatically when someone replies to a campaign.</p>}
          </div>
        ) : null}
        {side === "related" ? (
          <div style={{ fontSize: "0.84rem" }}>
            {info?.related.length ? info.related.map((r) => <div key={r.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}><button className="btn btn-ghost" style={{ padding: 0, color: "var(--accent)", fontWeight: 600 }} onClick={() => open(r.id)}>{r.name}</button><div style={hint}>{r.title}</div></div>) : <p style={hint}>No one else from {p.company || "this company"} is in your lists.</p>}
          </div>
        ) : null}
      </aside>

      <section>
        <div style={{ ...row, marginBottom: 8 }}>
          <h2 style={{ fontSize: "1.25rem", margin: 0 }}>Recent Activity</h2>
          <button className="btn btn-ghost" aria-label="Refresh activity" onClick={() => void load()}>⟳</button>
        </div>
        <div className="card" style={{ padding: 0 }}>
          <div role="tablist" style={{ display: "flex", flexWrap: "wrap", borderBottom: "1px solid var(--border)" }}>
            {([["note", "📝 Add note"], ["email", "✉ Send email"], ["linkedin", "💬 Send LinkedIn message"], ["inmail", "👥 Send LinkedIn InMail"]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setMsg(""); }} style={{ border: 0, borderBottom: tab === k ? "2px solid var(--accent)" : "2px solid transparent", background: "none", padding: "12px 16px", cursor: "pointer", fontWeight: 600, fontSize: "0.86rem", color: tab === k ? "var(--accent)" : "var(--text-muted)" }}>{label}</button>
            ))}
          </div>

          {tab === "note" ? (
            <div style={{ padding: 12 }}>
              <textarea className="input" rows={3} aria-label="Note" placeholder="Click here to take notes…" value={noteText} onChange={(e) => setNoteText(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
              <div style={{ ...row, marginTop: 6 }}><button className="btn btn-primary" disabled={busy || !noteText.trim()} onClick={async () => { const r = await run({ action: "addNote", id: p.id, text: noteText }, "Note saved."); if (r.ok) setNoteText(""); }}>Save note</button></div>
            </div>
          ) : null}

          {tab === "email" ? (
            <div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", borderBottom: "1px solid var(--border)" }}>
                <label style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 12px", fontSize: "0.84rem", borderRight: "1px solid var(--border)" }}>From:
                  <select className="input" aria-label="From" value={senderId} onChange={(e) => setSenderId(e.target.value)} style={{ flex: 1, minWidth: 0, border: 0, background: "none" }}>
                    <option value="">Choose an email account</option>
                    {info?.mailboxes.map((m) => <option key={m.id} value={m.id} disabled={m.paused}>{m.label} ({m.fromEmail}){m.paused ? " · paused" : ` · ${m.left} left today`}</option>)}
                  </select>
                </label>
                <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 12px", fontSize: "0.84rem" }}>To: <span>{p.email || "no email yet"}</span></div>
              </div>
              <label style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 12px", fontSize: "0.84rem", borderBottom: "1px solid var(--border)" }}><b>Subject line: *</b>
                <input className="input" aria-label="Subject line" placeholder="Add a subject" value={subject} onChange={(e) => setSubject(e.target.value)} style={{ flex: 1, minWidth: 0, border: 0, background: "none" }} />
              </label>
              <div style={{ ...row, padding: "6px 8px", borderBottom: "1px solid var(--border)", gap: 4 }}>
                <Menu ghost label="🗂 Template ⌄" width={260}>{(close) => (
                  <>
                    <div style={{ ...hint, padding: "4px 8px" }}>Path: General{libCat ? ` - ${EMAIL_LIBRARY.find((c) => c.id === libCat)?.name}` : ""}</div>
                    {libCat ? <MenuItem onClick={() => setLibCat("")}>← Back</MenuItem> : null}
                    {!libCat ? EMAIL_LIBRARY.map((c) => <MenuItem key={c.id} onClick={() => setLibCat(c.id)}>{c.name}</MenuItem>) : EMAIL_LIBRARY.find((c) => c.id === libCat)!.templates.map((t) => <MenuItem key={t.id} onClick={() => { pickTemplate(t.subject, t.body); close(); }}>{t.name}</MenuItem>)}
                  </>
                )}</Menu>
                <Menu ghost label="✦ Writing tools ⌄" width={240}>{(close) => (
                  <>
                    <MenuItem disabled={busy} onClick={async () => {
                      close();
                      const offer = (await promptDialog("What do you offer? One sentence, in your own words."));
                      if (!offer?.trim()) return;
                      setBusy(true); setMsg("Writing…");
                      const r = await act({ action: "write", offer, audience: [p.title, p.company].filter(Boolean).join(" at "), goal: "a short call", tone: "friendly", senderName, useAi: true });
                      setBusy(false);
                      if (r.ok) { const d = r.data.draft as { subject: string; body: string; engine: string }; setSubject(d.subject); setBody(d.body); setMsg(d.engine === "claude" ? "Written by the AI Employee from your sentence. Read and edit it before sending." : "A plain draft from your own words. Edit it before sending."); } else setMsg(r.error);
                    }}>Write with AI</MenuItem>
                    <MenuItem onClick={() => { close(); if (!p.icebreaker) { setMsg("No opener saved for this person yet (list view, Enrich & AI tools, Write openers)."); return; } setBody(`${p.icebreaker}\n\n${body}`); }}>Add their opener</MenuItem>
                    <MenuItem onClick={() => { close(); setBody(`${body}${body ? "\n\n" : ""}{{icebreaker|}}`); }}>Insert opener variable</MenuItem>
                  </>
                )}</Menu>
                <button className={source ? "btn btn-secondary" : "btn btn-ghost"} aria-pressed={source} onClick={() => setSource(!source)}>&lt;&gt; Source code</button>
                <button className="btn btn-ghost" onClick={async () => { const u = (await promptDialog("Your scheduling link (https://…)")); if (u && /^https:\/\/\S+$/.test(u.trim())) setBody(`${body}${body ? "\n\n" : ""}Book a time: ${u.trim()}`); else if (u) setMsg("A scheduling link must start with https://"); }}>📅 Calendly link</button>
                <span className="btn btn-ghost" style={{ cursor: "default", opacity: 0.7 }} title="Emails from here are sent as plain text">Tx Plain text</span>
              </div>
              {source ? (
                <pre style={{ margin: 0, padding: 14, minHeight: 260, whiteSpace: "pre-wrap", fontSize: "0.82rem", background: "var(--bg-hover, rgba(127,127,127,.06))" }}>{`Subject: ${render(subject, vars).text}\n\n${finalText}\n\n[Unsubscribe link and your business name and address are added when it is sent]`}</pre>
              ) : (
                <textarea aria-label="Email body" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your email, or pick a Template. Use {{first_name|there}} to personalise." style={{ display: "block", width: "100%", boxSizing: "border-box", minHeight: 260, border: 0, padding: 14, background: "none", color: "inherit", font: "inherit", resize: "vertical" }} />
              )}
              <div style={{ ...row, padding: 10, borderTop: "1px solid var(--border)", justifyContent: "space-between" }}>
                <span style={hint}>{mailbox ? `${mailbox.left} sends left today on ${mailbox.fromEmail}.` : "Choose the mailbox to send from."} Replies come to that mailbox.</span>
                <button className="btn btn-primary" disabled={busy || !p.email || !senderId || !subject.trim() || !body.trim()} onClick={async () => { const r = await run({ action: "sendProspectEmail", id: p.id, senderId, subject, body }, "Email sent."); if (r.ok) { setSubject(""); setBody(""); } }}>Send</button>
              </div>
            </div>
          ) : null}

          {tab === "linkedin" || tab === "inmail" ? (
            <div style={{ padding: 12 }}>
              {tab === "inmail" ? <input className="input" aria-label="InMail subject" placeholder="Subject" value={imSubject} onChange={(e) => setImSubject(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginBottom: 6 }} /> : null}
              <textarea className="input" rows={7} aria-label={tab === "inmail" ? "InMail text" : "LinkedIn message"} placeholder={tab === "inmail" ? "Write the InMail. {{first_name|there}} is filled in for you." : "Write the message. {{first_name|there}} is filled in for you."} value={liText} onChange={(e) => setLiText(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
              <p style={hint}>Cluvex does not send LinkedIn messages itself. This copies the text and opens {p.linkedin ? "their profile" : "LinkedIn"}, and you paste and send it there. It is noted in the activity.</p>
              <button className="btn btn-primary" disabled={busy || !liText.trim()} onClick={async () => {
                const text = render(liText, vars).text;
                try { await navigator.clipboard.writeText(tab === "inmail" && imSubject.trim() ? `${render(imSubject, vars).text}\n\n${text}` : text); } catch { /* the text stays on screen to copy by hand */ }
                window.open(p.linkedin || "https://www.linkedin.com/messaging/", "_blank", "noopener,noreferrer");
                const r = await run({ action: "logLinkedin", id: p.id, kind: tab === "inmail" ? "inmail" : "message", text }, "Copied. Paste it in LinkedIn.");
                if (r.ok) { setLiText(""); setImSubject(""); }
              }}>Copy and open LinkedIn</button>
            </div>
          ) : null}
        </div>
        {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}

        <div style={{ marginTop: 18 }}>
          {info ? (
            info.activity.reduce<{ d: string; items: ProspectActivity[] }[]>((g, a) => { const d = day(a.at); const last = g[g.length - 1]; if (last && last.d === d) last.items.push(a); else g.push({ d, items: [a] }); return g; }, []).map((g) => (
              <div key={g.d} style={{ marginBottom: 14 }}>
                <div style={{ textAlign: "center", fontSize: "0.76rem", color: "var(--text-muted)", margin: "6px 0" }}>{g.d}</div>
                {g.items.map((a) => (
                  <div key={a.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0" }}>
                    <span aria-hidden style={{ width: 22, height: 22, borderRadius: 22, background: a.kind === "email" ? "#7C3AED" : a.kind === "note" ? "#F59E0B" : "#22C55E", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "0.8rem", flexShrink: 0 }}>{a.kind === "email" ? "✉" : a.kind === "note" ? "✎" : a.kind === "phone" ? "☎" : a.kind === "linkedin" || a.kind === "inmail" ? "in" : "+"}</span>
                    <div style={{ flex: 1, background: "var(--bg-hover, rgba(127,127,127,.08))", borderRadius: 8, padding: "8px 12px", fontSize: "0.84rem", overflowWrap: "anywhere" }}>{a.text}<div style={{ ...hint, margin: 0 }}>{new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div></div>
                  </div>
                ))}
              </div>
            ))
          ) : <p style={hint}>Loading…</p>}
        </div>
      </section>
    </div>
  );
}
