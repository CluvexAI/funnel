"use client";

// My network: the connections the Cluvex extension read from a linked LinkedIn account's own connections page. It fills in by itself once an
// account is linked (the extension reads the list once, in a background tab) and again whenever "Sync my network" is pressed in the extension.

import { useCallback, useEffect, useState } from "react";
import { hint, post, row, type Act, type Snap } from "./api";

interface Row { id: string; accountId: string; account: string; name: string; headline: string; url: string; location: string; seenAt: number }
interface View { rows: Row[]; total: number; page: number; accounts: { id: string; name: string; count: number }[] }

const csvCell = (v: string): string => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

export function LiNetwork({ snap, goAccounts }: { snap: Snap; act: Act; goAccounts: () => void }) {
  const [accountId, setAccountId] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [view, setView] = useState<View | null>(null);
  const [msg, setMsg] = useState("");
  const linked = snap.liAccounts.filter((a) => a.connected);

  const load = useCallback(async () => {
    const r = await post({ action: "liNetwork", accountId, q, page });
    if (r.ok) { setView(r.data as unknown as View); setMsg(""); } else setMsg(r.error);
  }, [accountId, q, page]);
  useEffect(() => { void load(); }, [load]);
  // Fills in as the extension reads the list, so a refresh every few seconds while this page is open.
  useEffect(() => { const t = setInterval(() => void load(), 10_000); return () => clearInterval(t); }, [load]);

  const latest = view?.rows.reduce((m, r) => Math.max(m, r.seenAt), 0) ?? 0;
  const exportCsv = () => {
    const head = ["Name", "Headline", "Location", "LinkedIn account", "LinkedIn"];
    const lines = (view?.rows ?? []).map((r) => [r.name, r.headline, r.location, r.account, r.url].map(csvCell).join(","));
    const url = URL.createObjectURL(new Blob([[head.map(csvCell).join(","), ...lines].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "my-network.csv"; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <div>
      <h2 style={{ margin: "0 0 2px", fontSize: "1.4rem" }}>My network</h2>
      <p style={{ ...hint, marginTop: 0 }}>Manage connections you have on LinkedIn. They come in by themselves after you link a LinkedIn account.</p>

      <div className="card" style={{ ...row, marginBottom: 12, padding: 12 }}>
        <select className="input" aria-label="LinkedIn account" value={accountId} onChange={(e) => { setAccountId(e.target.value); setPage(0); }} style={{ minWidth: 220 }}>
          <option value="">All linked LinkedIn accounts</option>
          {snap.liAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}{view ? ` (${view.accounts.find((x) => x.id === a.id)?.count ?? 0})` : ""}</option>)}
        </select>
        <button className="btn btn-secondary" title="The extension reads your connections page. Open the extension and press Sync my network." onClick={() => setMsg("Open the Cluvex extension (the puzzle icon in Chrome) and press Open run page, then Sync my network. It reads your connections in a background tab and they appear here within a minute.")}>⟳ Update</button>
        <input className="input" aria-label="Search by name" placeholder="Search by name" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} style={{ flex: 1, minWidth: 160 }} />
        <button className="btn btn-secondary" disabled={!view?.rows.length} onClick={exportCsv}>Export</button>
      </div>
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}

      {!linked.length ? (
        <div className="card" style={{ display: "flex", gap: 16, alignItems: "center", padding: 18, marginBottom: 12, background: "linear-gradient(90deg, rgba(124,58,237,.12), rgba(124,58,237,.03))" }}>
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: "1.05rem" }}>Unlock LinkedIn automation</strong>
            <div style={hint}>Connect your LinkedIn account to automate outreach and engage more leads directly from Cluvex. Your network appears here after you link it.</div>
          </div>
          <button className="btn btn-primary" onClick={goAccounts}>Connect LinkedIn account</button>
        </div>
      ) : null}

      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>{["Connection", "Location", "LinkedIn account", "Added"].map((h, i) => <th key={h} style={{ padding: i ? "10px 8px" : "10px 12px", fontSize: "0.72rem", letterSpacing: ".05em", color: "var(--text-muted)" }}>{h.toUpperCase()}</th>)}</tr></thead>
          <tbody>
            {view?.rows.map((r) => (
              <tr key={r.id} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={{ padding: "10px 12px" }}><a href={r.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontWeight: 600 }}>{r.name}</a><div style={hint}>{r.headline || "—"}</div></td>
                <td>{r.location || "—"}</td>
                <td>{r.account}</td>
                <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>{new Date(r.seenAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</td>
              </tr>
            ))}
            {view && !view.rows.length ? (
              <tr><td colSpan={4} style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>
                {linked.length ? "No connections yet. The extension reads them once after you link an account; if you linked before this existed, open its run page and press Sync my network." : "Link a LinkedIn account to see your network here."}
              </td></tr>
            ) : null}
            {!view ? <tr><td colSpan={4} style={{ padding: 16 }} className="text-muted">Loading…</td></tr> : null}
          </tbody>
        </table>
      </div>
      <div style={{ ...row, justifyContent: "space-between", marginTop: 8 }}>
        <span style={hint}>{view ? `${view.total} connection${view.total === 1 ? "" : "s"}` : ""}{latest ? ` · last read ${new Date(latest).toLocaleString()}` : ""}</span>
        <span style={row}>
          <button className="btn btn-ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="btn btn-ghost" disabled={!view || (page + 1) * 50 >= view.total} onClick={() => setPage(page + 1)}>Next</button>
        </span>
      </div>
    </div>
  );
}
