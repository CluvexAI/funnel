"use client";

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";

async function post(body: object): Promise<{ ok: boolean; error?: string; message?: string }> {
  const res = await fetch("/api/auth/verify-email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ ok: false, error: "Something went wrong." }));
}

/** Shown to reseller and client accounts until they enter the 6-digit code we emailed. */
export function VerifyEmailCard({ email, onDone }: { email: string; onDone: () => void }) {
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    const r = await post({ action: "send" });
    setBusy(false);
    if (r.ok) { setSent(true); toast(r.message ?? "Code sent.", "success"); } else toast(r.error ?? "Could not send the code.", "error");
  };
  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await post({ action: "confirm", code });
    setBusy(false);
    if (r.ok) { toast("Email verified.", "success"); onDone(); } else toast(r.error ?? "That code isn't right.", "error");
  };

  return (
    <div className="card" role="alert" style={{ borderColor: "var(--border-accent)", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <div><b>Verify your email to continue.</b>
        <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: "0.25rem 0 0" }}>We’ll email a 6-digit code to {email}. Enter it here and the rest of your account unlocks.</p>
      </div>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button type="button" className="btn-secondary" style={{ fontSize: "0.8rem" }} disabled={busy} onClick={send}>{sent ? "Send a new code" : "Email me a code"}</button>
      </div>
      {sent ? (
        <form onSubmit={confirm} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)}
            style={{ width: 140, letterSpacing: "0.25em", fontFamily: "monospace" }} />
          <button className="btn-primary" style={{ fontSize: "0.85rem" }} disabled={busy || code.replace(/\s/g, "").length !== 6}>Verify</button>
        </form>
      ) : null}
    </div>
  );
}
