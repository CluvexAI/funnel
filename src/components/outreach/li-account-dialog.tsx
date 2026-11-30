"use client";

import { useState } from "react";
import { hint, row, type Act } from "./api";

/** Add a LinkedIn account: a name and the profile link. No password is asked for or kept; this only says whose LinkedIn takes the to-dos. */
export function LiAccountDialog({ act, onClose }: { act: Act; onClose: (added?: string) => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setErr("");
    const r = await act({ action: "saveLiAccount", account: { name, url } });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onClose(typeof r.data.id === "string" ? r.data.id : undefined);
  }
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Add LinkedIn account" style={{ background: "var(--bg-panel)", borderRadius: 14, width: "min(480px, 100%)", padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.35)" }}>
        <strong>Add LinkedIn account</strong>
        <p style={hint}>Paste the address of your LinkedIn profile page (for example linkedin.com/in/your-name). Campaigns hand their connection requests to the accounts you pick, in turn, within each account's daily number. The Cluvex extension sends them from your own signed-in browser. No password is asked for or kept.</p>
        <div style={{ display: "grid", gap: 8 }}>
          <input className="input" autoFocus aria-label="Account name" placeholder="Name (for example, Sam's LinkedIn)" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input" aria-label="LinkedIn profile link" placeholder="linkedin.com/in/your-name (paste your profile address)" value={url} onChange={(e) => setUrl(e.target.value)} />
        </div>
        {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
        <div style={{ ...row, justifyContent: "flex-end", marginTop: 12 }}>
          <button className="btn btn-ghost" onClick={() => onClose()}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !name.trim() || !url.trim()} onClick={save}>Add account</button>
        </div>
      </div>
    </div>
  );
}
