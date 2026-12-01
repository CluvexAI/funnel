"use client";

// Control Center → White Label: every client of every reseller. A client blocks itself when its free trial or paid year ends and the reseller has
// not paid; here an admin sees who is due or blocked, unblocks one, gives it more days (a trial extended after it ended), blocks one, or marks a
// year paid. The reseller cannot lift an admin block.

import { useMemo, useState } from "react";
import { DataTable, PageHead, StatusBadge, act, askNumber, askReason, fmtDate, td, tdStrong, useApi } from "./ui";
import { useNow } from "@/components/reselling/store";

interface Row {
  id: string; businessName: string; clientName: string; loginEmail: string; resellerWs: string; resellerName: string; status: string; daysLeft: number;
  trialEndsAt: number; termEnd: number | null; endsAt: number; adminBlocked?: boolean; adminUntil?: number; createdAt: number;
}

const DAY = 86_400_000;
const FILTERS = ["all", "needs attention", "blocked", "due soon", "trial", "paid"] as const;
const btn = { fontSize: "0.72rem", padding: "0.25rem 0.6rem" } as const;
const BLOCKED = (r: Row) => r.status === "frozen" || r.status === "blocked";

export function WhiteLabelAdminScreen() {
  const { data, error, reload } = useApi<{ clients: Row[] }>("/api/control/white-label");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("needs attention");
  const now = useNow() ?? 0;

  const rows = useMemo(() => (data?.clients ?? []).filter((r) => {
    const dueSoon = !BLOCKED(r) && r.status !== "paused" && r.status !== "archived" && r.endsAt > now && r.endsAt - now < 7 * DAY;
    if (filter === "blocked" ? !BLOCKED(r) : filter === "due soon" ? !dueSoon : filter === "needs attention" ? !(BLOCKED(r) || dueSoon) : filter === "trial" ? r.status !== "trial" : filter === "paid" ? !["paid", "renewal_soon"].includes(r.status) : false) return false;
    const s = q.trim().toLowerCase();
    return !s || [r.businessName, r.clientName, r.loginEmail, r.resellerName].some((v) => v.toLowerCase().includes(s));
  }), [data, q, filter, now]);

  const go = async (r: Row, action: string, body: object = {}) => {
    const reason = await askReason(`${action.replace("-", " ")}: ${r.businessName}`, false);
    if (reason !== null && (await act("/api/control/white-label", { id: r.id, action, reason, ...body }, "Done."))) reload();
  };
  const extend = async (r: Row, unblock = false) => {
    const d = await askNumber(unblock ? "Unblock" : "Give more days", unblock ? "Give this blocked client how many days? It works again at once." : "Extend this client by how many days from now (or from its end, if that is later)?", 7);
    if (d && d > 0) await go(r, unblock ? "unblock" : "extend", { days: d });
  };

  return (
    <>
      <PageHead title="White Label clients" subtitle="Every client of every reseller. A client blocks itself when its trial or paid year ends unpaid. Unblock it, give it more days, or block it here." />
      <div style={{ display: "flex", gap: "0.6rem", marginBottom: "1rem", flexWrap: "wrap" }}>
        <input className="input" placeholder="Search client, email or reseller…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} aria-label="Search clients" />
        <div className="cat-tabs" role="tablist">{FILTERS.map((f) => <button key={f} className={`cat-tab${filter === f ? " active" : ""}`} onClick={() => setFilter(f)}>{f}</button>)}</div>
      </div>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Client", "Reseller", "Status", "Access ends", ""]} empty={data && rows.length === 0 ? "No clients match." : undefined}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td style={tdStrong}>{r.businessName}<div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--text-muted)" }}>{r.clientName} · {r.loginEmail}</div></td>
            <td style={td}>{r.resellerName}</td>
            <td style={td}>
              <StatusBadge value={r.status === "frozen" ? "blocked" : r.status} />
              {r.status === "frozen" ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>unpaid, blocked automatically</div> : null}
              {r.adminBlocked ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>blocked by an admin</div> : null}
            </td>
            <td style={td}>{fmtDate(r.endsAt)}{r.adminUntil && r.adminUntil >= r.endsAt ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>extended by an admin</div> : null}</td>
            <td style={{ ...td, whiteSpace: "nowrap" }}>
              {BLOCKED(r) ? <button className="btn-primary" style={btn} onClick={() => void extend(r, true)}>Unblock</button> : null}
              <button className="btn-secondary" style={btn} onClick={() => void extend(r)}>Give more days</button>{" "}
              <button className="btn-secondary" style={btn} onClick={() => void go(r, "mark-paid")}>Mark paid</button>{" "}
              {!r.adminBlocked ? <button className="btn-ghost" style={{ ...btn, color: "var(--red-400)" }} onClick={() => void go(r, "block")}>Block</button> : null}
            </td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}
