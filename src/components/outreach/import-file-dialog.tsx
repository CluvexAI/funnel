"use client";

import { useState } from "react";
import { BASES } from "@/lib/outreach/model";
import { BASIS_LABEL, hint, row, type Act } from "./api";

/** Turn a saved file (a CSV exported from the LinkedIn database search, or any CSV of people) into a list the campaign can start from. */
export function ImportFileDialog({ act, onClose }: { act: Act; onClose: (listId?: string) => void }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState("");
  const [basis, setBasis] = useState<string>("legitimate-interest");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true); setMsg("");
    const made = await act({ action: "createList", name: name.trim() || file.replace(/\.[a-z]+$/i, "") || "Imported file" });
    if (!made.ok || typeof made.data.id !== "string") { setMsg(made.error || "Couldn't create the list (the name may already be used)."); setBusy(false); return; }
    const r = await act({ action: "import", listId: made.data.id, csv: text, basis });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    if (Number(r.data.added) === 0) { setMsg(`Nothing was added: ${r.data.duplicates} duplicates, ${r.data.rejected} rows had no email, LinkedIn link or company website.`); return; }
    onClose(made.data.id);
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Import a file" style={{ background: "var(--bg-panel)", borderRadius: 14, width: "min(520px, 100%)", padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.35)" }}>
        <strong>Import a saved file as a list</strong>
        <p style={hint}>Use the file you saved from LinkedIn search (Export CSV on the LinkedIn database results) or any CSV with people. Columns are recognised by their header: LinkedIn URL, Full name or First/Last name, Title, Company, Company domain, Location, Industry, Seniority, Email.</p>
        <div style={{ display: "grid", gap: 8 }}>
          <input type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Choose a CSV file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setText(await f.text()); setFile(f.name); } }} />
          <input className="input" aria-label="List name" placeholder={file ? file.replace(/\.[a-z]+$/i, "") : "List name"} value={name} onChange={(e) => setName(e.target.value)} />
          <label style={{ fontSize: "0.8rem" }}>Why you may contact them
            <select className="input" value={basis} onChange={(e) => setBasis(e.target.value)} style={{ display: "block", marginTop: 4 }}>{BASES.filter((b) => b !== "unknown").map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}</select>
          </label>
          <p style={hint}>Required by GDPR, India's DPDP Act and similar laws. People without a reason can't enter a campaign.</p>
        </div>
        {msg ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{msg}</p> : null}
        <div style={{ ...row, justifyContent: "flex-end", marginTop: 12 }}>
          <button className="btn btn-ghost" onClick={() => onClose()}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={go}>Import and use this list</button>
        </div>
      </div>
    </div>
  );
}
