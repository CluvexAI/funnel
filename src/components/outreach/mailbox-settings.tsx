"use client";

// "Email account settings", like Snov.io's: From name and From email, an optional different login, the app password (with a link to get one and
// a show/hide eye), and Advanced settings for the server (host, port, SSL / TLS). "Check connection" saves the settings and logs in to the mailbox;
// "Add account" is enabled once that worked. A mailbox only sends campaign emails after its login has been checked and passed.

import { useState } from "react";
import type { Snap } from "./api";
import { hint, lab, row, type Act } from "./api";

export type Kind = "gmail" | "workspace" | "office365" | "other";
export interface Preset { name: string; host: string; port: string; help: string; getPassword?: string; twoFactor?: string }
export const PRESETS: Record<Kind, Preset> = {
  gmail: { name: "Gmail", host: "smtp.gmail.com", port: "465", help: "Use an app password, not your normal password.", getPassword: "https://myaccount.google.com/apppasswords", twoFactor: "https://myaccount.google.com/signinoptions/two-step-verification" },
  workspace: { name: "Google Workspace", host: "smtp.gmail.com", port: "465", help: "Use your Workspace address and an app password. Your Workspace admin must allow app passwords.", getPassword: "https://myaccount.google.com/apppasswords", twoFactor: "https://myaccount.google.com/signinoptions/two-step-verification" },
  office365: { name: "Office 365 / Outlook", host: "smtp.office365.com", port: "587", help: "Your admin must allow SMTP AUTH for this mailbox. If your account only allows modern sign-in (OAuth), a password login is refused: Cluvex does not support OAuth sign-in yet.", getPassword: "https://account.live.com/proofs/AppPassword" },
  other: { name: "IMAP / SMTP", host: "", port: "587", help: "Ask your email provider for the SMTP server and port. Cluvex sends over SMTP; it does not read the inbox over IMAP, so mark replies in the Replies tab." },
};
const HOSTS = ["smtp.gmail.com", "smtp.office365.com", "smtp-mail.outlook.com", "smtp.mail.yahoo.com", "smtp.zoho.com", "smtp.zoho.in", "smtp.sendgrid.net"];
const PORTS = ["465", "587", "25", "2525"];
type Sender = Snap["senders"][number];

export function MailboxSettings({ act, kind, initial, onDone, onBack }: { act: Act; kind: Kind; initial?: Sender | null; onDone: (email?: string) => void; onBack?: () => void }) {
  const preset = PRESETS[kind];
  const editing = !!initial;
  const [fromName, setFromName] = useState(initial?.fromName ?? "");
  const [fromEmail, setFromEmail] = useState(initial?.fromEmail ?? "");
  const [other, setOther] = useState(!!initial && initial.user !== initial.fromEmail);
  const [user, setUser] = useState(initial?.user ?? "");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [advanced, setAdvanced] = useState(editing || kind === "other");
  const [host, setHost] = useState(initial?.host ?? preset.host);
  const [customHost, setCustomHost] = useState(!!initial && !HOSTS.includes(initial.host) || (!initial && kind === "other"));
  const [port, setPort] = useState(String(initial?.port ?? preset.port));
  const [security, setSecurity] = useState<"ssl" | "tls">(initial ? (initial.secure ? "ssl" : "tls") : preset.port === "465" ? "ssl" : "tls");
  const [dailyLimit, setDailyLimit] = useState(String(initial?.dailyLimit ?? 30));
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [tagText, setTagText] = useState("");
  const [warm, setWarm] = useState(false);
  const [savedId, setSavedId] = useState(initial?.id ?? "");
  const [checked, setChecked] = useState(!!initial?.connected);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const changed = () => { setChecked(false); setMsg(""); setErr(""); };
  const pickPort = (p: string) => { setPort(p); setSecurity(p === "465" ? "ssl" : "tls"); changed(); };
  const required = !!(fromName.trim() && fromEmail.trim() && host.trim() && Number(port) > 0 && (pass.trim() || editing));

  async function check() {
    setBusy(true); setErr(""); setMsg("");
    const body = { label: initial?.label ?? "", fromEmail, fromName, host, port: Number(port), security, user: other && user.trim() ? user : fromEmail, ...(pass.trim() ? { pass } : {}), dailyLimit: Number(dailyLimit), tags };
    const saved = await act({ action: "saveSender", id: savedId || undefined, sender: body });
    if (!saved.ok) { setBusy(false); setErr(saved.error); return; }
    const id = String((saved.data.sender as { id?: string } | undefined)?.id ?? savedId);
    setSavedId(id);
    const tested = await act({ action: "testSender", id });
    setBusy(false);
    if (!tested.ok) { setChecked(false); setErr(`The login did not work: ${tested.error}`); return; }
    setChecked(true); setMsg("Connection works. The mailbox can send.");
    if (warm) await act({ action: "warmup", id, on: true });
  }

  const field: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
  return (
    <div>
      {onBack ? <button className="btn btn-ghost" onClick={onBack} style={{ padding: "0 4px" }}>← Back</button> : null}
      <div style={{ ...row, justifyContent: "space-between", margin: "4px 0 10px" }}>
        <h3 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>Email account settings</h3>
        <button className="btn btn-secondary" aria-expanded={tagsOpen} onClick={() => setTagsOpen(!tagsOpen)}>🏷 Add tags{tags.length ? ` (${tags.length})` : ""}</button>
      </div>
      {tagsOpen ? (
        <div style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 4 }}>{tags.map((t) => <span key={t} style={{ background: "var(--bg-hover, #eee)", borderRadius: 12, padding: "2px 8px", fontSize: "0.78rem" }}>{t} <button aria-label={`Remove ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))} style={{ border: 0, background: "none", cursor: "pointer" }}>×</button></span>)}</div>
          <input className="input" aria-label="Add a tag" placeholder="Type a tag and press Enter" value={tagText} onChange={(e) => setTagText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && tagText.trim()) { e.preventDefault(); if (tags.length < 10 && !tags.includes(tagText.trim())) setTags([...tags, tagText.trim()]); setTagText(""); } }} style={field} />
        </div>
      ) : null}

      <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
        <strong>SMTP (Sending emails)</strong>
        <p style={{ ...hint, margin: "4px 0 12px" }}>{preset.help}</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px 16px" }}>
          <label><span style={lab}>From name <b style={{ color: "#EF4444" }}>*</b></span><input className="input" autoComplete="off" aria-label="From name" placeholder="Enter your name" value={fromName} onChange={(e) => { setFromName(e.target.value); changed(); }} style={field} /></label>
          <div>
            <label><span style={lab}>From email <b style={{ color: "#EF4444" }}>*</b></span><input className="input" type="email" autoComplete="off" aria-label="From email" placeholder="Enter email address" value={fromEmail} onChange={(e) => { setFromEmail(e.target.value); changed(); }} style={field} /></label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: "0.84rem" }}>
              <input type="checkbox" checked={other} onChange={(e) => { setOther(e.target.checked); changed(); }} /> Use different account name <span title="Some providers log in with a name that is not the email address. Tick this to type that login." aria-label="About the account name" style={{ ...hint, margin: 0, cursor: "help" }}>ⓘ</span>
            </label>
            {other ? <input className="input" autoComplete="off" aria-label="Account name (login)" placeholder="Login" value={user} onChange={(e) => { setUser(e.target.value); changed(); }} style={{ ...field, marginTop: 6 }} /> : null}
          </div>
          <div>
            <div style={{ ...row, justifyContent: "space-between" }}>
              <span style={lab}>{kind === "gmail" || kind === "workspace" ? "App password" : "Password"} {editing ? null : <b style={{ color: "#EF4444" }}>*</b>}</span>
              {preset.getPassword ? <a href={preset.getPassword} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontSize: "0.8rem" }}>Get SMTP password</a> : null}
            </div>
            <div style={{ position: "relative" }}>
              <input className="input" type={show ? "text" : "password"} autoComplete="new-password" aria-label="App password" placeholder={editing ? "Leave blank to keep the saved password" : "Enter app password"} value={pass} onChange={(e) => { setPass(e.target.value); changed(); }} style={{ ...field, paddingRight: 38 }} />
              <button type="button" className="btn btn-ghost" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} style={{ position: "absolute", right: 2, top: 2, padding: "2px 8px" }}>{show ? "🙈" : "👁"}</button>
            </div>
            {preset.twoFactor ? <p style={{ ...hint, display: "flex", gap: 6 }}><span aria-hidden>ⓘ</span><span>To receive the code, you need to <a href={preset.twoFactor} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>enable</a> two-factor authentication.</span></p> : null}
          </div>
        </div>

        <button className="btn btn-ghost" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)} style={{ padding: 0, color: "var(--accent)", fontWeight: 600, marginTop: 8 }}>{advanced ? "⌄" : "›"} Advanced settings</button>
        {advanced ? (
          <div style={{ marginTop: 10, display: "grid", gap: 12 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px 16px" }}>
              <label><span style={lab}>Host <b style={{ color: "#EF4444" }}>*</b></span>
                {customHost ? <input className="input" aria-label="Host" placeholder="smtp.yourprovider.com" value={host} onChange={(e) => { setHost(e.target.value); changed(); }} style={field} /> : (
                  <select className="input" aria-label="Host" value={HOSTS.includes(host) ? host : "__other"} onChange={(e) => { if (e.target.value === "__other") { setCustomHost(true); setHost(""); } else setHost(e.target.value); changed(); }} style={field}>
                    {HOSTS.map((h) => <option key={h} value={h}>{h}</option>)}
                    <option value="__other">Other…</option>
                  </select>
                )}
              </label>
              <label><span style={lab}>Port</span>
                <select className="input" aria-label="Port" value={port} onChange={(e) => { pickPort(e.target.value); }} style={field}>{[...new Set([port, ...PORTS])].map((p) => <option key={p} value={p}>{p}</option>)}</select>
              </label>
            </div>
            <div style={{ ...row, gap: 18 }} role="radiogroup" aria-label="Security">
              <label><input type="radio" name="security" checked={security === "ssl"} onChange={() => { setSecurity("ssl"); changed(); }} /> SSL</label>
              <label><input type="radio" name="security" checked={security === "tls"} onChange={() => { setSecurity("tls"); changed(); }} /> TLS</label>
              <label title="Not allowed: your password would travel unencrypted." style={{ opacity: 0.5 }}><input type="radio" name="security" disabled /> None</label>
              <span title="SSL connects encrypted from the start (port 465). TLS starts plain and switches to encryption (port 587) and is refused if the server won't. None is not allowed." aria-label="About SSL and TLS" style={{ ...hint, margin: 0, cursor: "help" }}>ⓘ</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px 16px" }}>
              <label><span style={lab}>Emails per day (up to 150)</span><input className="input" inputMode="numeric" aria-label="Emails per day" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value.replace(/\D/g, ""))} style={field} /></label>
              {!editing ? <label style={{ alignSelf: "end", fontSize: "0.85rem" }}><input type="checkbox" checked={warm} onChange={(e) => setWarm(e.target.checked)} /> Start warm-up after connecting</label> : null}
            </div>
          </div>
        ) : null}

        <div style={{ ...row, marginTop: 14 }}>
          <button className="btn btn-primary" disabled={busy || !required} onClick={check}>{busy ? "Checking…" : "Check connection"}</button>
          {checked ? <span role="status" style={{ color: "#22C55E", fontSize: "0.85rem" }}>✓ {msg || "Connected"}</span> : null}
        </div>
        {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}{savedId ? " The settings are saved: fix them and check again." : ""}</p> : null}
      </div>

      <div style={{ ...row, justifyContent: "flex-end", marginTop: 14 }}>
        <button className="btn btn-secondary" onClick={() => onDone()}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !checked} title={checked ? undefined : "Check the connection first: a mailbox sends only after its login works"} onClick={() => onDone(fromEmail)}>{editing ? "Save" : "Add account"}</button>
      </div>
    </div>
  );
}
