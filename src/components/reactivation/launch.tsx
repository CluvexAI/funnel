"use client";

// Launching (business name and the consent confirmation) and sending a test message to yourself.

import { useState } from "react";
import type { Reactivation, Step } from "@/lib/reactivation/types";
import { api, label, muted, row } from "./ui";

export interface Prices { balance: number | null; message: number; reply: number }

export function Launch({ item, prices, close, done }: { item: Reactivation; prices: Prices | null; close: () => void; done: () => void }) {
  const [senderName, setSenderName] = useState(item.senderName ?? "");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function go() {
    setBusy(true); setError("");
    const j = await api(`/${item.id}/status`, "POST", { action: "launch", senderName, consent });
    setBusy(false);
    if (j.ok) done(); else setError(j.error ?? "Could not launch.");
  }

  return (
    <div style={{ display: "grid", gap: "0.6rem", borderTop: "1px solid var(--border)", paddingTop: "0.75rem" }}>
      <label style={label}>Business name to sign the messages with
        <input className="input" value={senderName} maxLength={60} onChange={(e) => setSenderName(e.target.value)} />
      </label>
      <p style={muted}>Follow-ups stop when someone replies or taps a link. An AI assistant then answers their replies for you, and hands over to you when it is unsure.{item.smsFrom ? ` Launching points incoming texts on ${item.smsFrom} to Cluvex, replacing any address set before.` : ""}</p>
      {prices && prices.balance !== null ? <p style={muted}>Each text or email costs {prices.message} Build Credit{prices.message === 1 ? "" : "s"}, and each AI answer {prices.reply}. You have {prices.balance}. It pauses if they run out.</p> : null}
      <label style={row}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> These people agreed to be contacted by us.</label>
      {error ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{error}</p> : null}
      <div style={row}>
        <button type="button" className="btn-primary" disabled={busy || !consent || !senderName.trim()} onClick={() => void go()}>{busy ? "Starting…" : "Start sending"}</button>
        <button type="button" className="btn-ghost" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

export function TestSend({ id, steps, unsaved }: { id: string | null; steps: Step[]; unsaved: boolean }) {
  const [step, setStep] = useState(0);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const chosen = Math.min(step, steps.length - 1);
  const sms = steps[chosen]?.channel === "sms";

  async function send() {
    setBusy(true); setMsg("");
    const j = await api(`/${id}/test`, "POST", { step: chosen, to });
    setBusy(false);
    setMsg(j.ok ? "Test sent." : j.error ?? "Could not send the test.");
  }

  return (
    <div style={{ display: "grid", gap: "0.35rem" }}>
      <div style={row}>
        <select className="input" aria-label="Message to test" value={chosen} style={{ width: "auto" }} onChange={(e) => { setStep(Number(e.target.value)); setMsg(""); }}>
          {steps.map((s, i) => <option key={s.id} value={i}>Test message {i + 1} ({s.channel === "sms" ? "text" : "email"})</option>)}
        </select>
        <input className="input" aria-label="Send the test to" placeholder={sms ? "Your number, with country code" : "Your email address"} value={to} style={{ width: 260 }} onChange={(e) => setTo(e.target.value)} />
        <button type="button" className="btn-secondary" disabled={busy || unsaved || !id || !to.trim()} onClick={() => void send()}>{busy ? "Sending…" : "Send test"}</button>
      </div>
      <p role="status" style={muted}>{unsaved ? "Save first, then send a test." : msg}</p>
    </div>
  );
}
