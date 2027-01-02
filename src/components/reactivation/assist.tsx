"use client";

// The two helpers in the editor: write the messages from a website, and see who matches.

import { useState } from "react";
import type { Preview } from "@/lib/reactivation/preview";
import type { Draft, Step } from "@/lib/reactivation/types";
import { api, card, label, muted, row } from "./ui";

export function SiteWriter({ steps, onWritten }: { steps: Step[]; onWritten: (messages: { subject: string; body: string }[]) => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function write() {
    if (!window.confirm("Replace the current messages with new ones from your website?")) return;
    setBusy(true); setMsg("");
    const j = await api("/write", "POST", { url, steps: steps.map(({ channel, delayMin }) => ({ channel, delayMin })) });
    setBusy(false);
    if (!j.ok) { setMsg(j.error ?? "Could not write the messages."); return; }
    onWritten(j.messages as { subject: string; body: string }[]);
    setMsg("Messages written. Read them below and edit anything before saving.");
  }

  return (
    <div style={card}>
      <label style={label}>Write it from my website
        <span style={muted}>We read your home page and write the messages in your voice. This uses Build Credits.</span>
      </label>
      <div style={{ ...row, marginTop: "0.5rem" }}>
        <input className="input" type="url" aria-label="Website address" placeholder="https://yourbusiness.com" value={url} style={{ flex: 1, minWidth: 220 }} onChange={(e) => setUrl(e.target.value)} />
        <button type="button" className="btn-secondary" disabled={busy || !url.trim()} onClick={() => void write()}>{busy ? "Writing…" : "Write messages"}</button>
      </div>
      <p role="status" style={muted}>{msg}</p>
    </div>
  );
}

const REASONS: [keyof Preview["skipped"], string][] = [
  ["do_not_contact", "marked do not contact"], ["opted_out", "opted out"], ["no_address", "no usable number (with country code) or email"], ["recently_contacted", "contacted recently"],
];

export function AudiencePreview({ draft, id }: { draft: Draft; id: string | null }) {
  const [answer, setAnswer] = useState<{ key: string; result: Preview | null; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify([draft.audience, draft.smsFrom, draft.emailSenderId]);
  // A count belongs to the filter it was made for: change the filter and the old one is no longer shown.
  const { result, error } = answer?.key === key ? answer : { result: null, error: "" };

  async function check() {
    setBusy(true); setAnswer(null);
    const j = await api("/preview", "POST", { id, audience: draft.audience, smsFrom: draft.smsFrom, emailSenderId: draft.emailSenderId });
    setBusy(false);
    setAnswer(j.ok ? { key, result: j.preview as Preview, error: "" } : { key, result: null, error: j.error ?? "Could not count." });
  }

  return (
    <div style={{ display: "grid", gap: "0.35rem" }}>
      <div><button type="button" className="btn-secondary" disabled={busy} onClick={() => void check()}>{busy ? "Counting…" : "See who matches"}</button></div>
      {error ? <p role="alert" style={muted}>{error}</p> : null}
      {result ? (
        <div role="status" style={{ display: "grid", gap: "0.25rem" }}>
          <strong>{result.total} {result.total === 1 ? "person" : "people"} would be contacted</strong>
          <span style={muted}>{result.sms} by text · {result.email} by email{result.assumedBoth ? " (no sender chosen yet, so both are counted)" : ""}</span>
          {REASONS.filter(([k]) => result.skipped[k] > 0).map(([k, why]) => <span key={k} style={muted}>Left out: {result.skipped[k]} {why}</span>)}
          {result.sample.length ? <span style={muted}>For example: {result.sample.map((s) => s.name).join(", ")}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
