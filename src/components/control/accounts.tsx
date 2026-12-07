"use client";

import { useMemo, useState } from "react";
import { DataTable, PageHead, StatusBadge, act, api, askNumber, askReason, daysLeft, fmtDate, fmtTime, td, tdStrong, useApi, type Json } from "./ui";
import { useNow } from "@/components/reselling/store";

interface Account {
  resellerId: string; userId: string | null; name: string; email: string; contact: string; accountState: string | null; resellerStatus: string | null;
  loginStatus: string; hold: { kind: "paused" | "blocked"; reason: string; at: number; by: string } | null; preset: string; trialEndsAt: number | null; paidUntil: number | null;
  sponsor: string; sponsorEmail: string; credits: number; lastLoginAt: number | null; createdAt: number; usageToday: Record<string, number>;
}
interface Quota { tool: string; limit: number; period: "day" | "month" | "total" }
interface Detail {
  account: Account;
  access: { tools: Record<string, boolean>; quotas: Quota[]; hold: unknown; preset: "trial" | "active"; startingCredits: number };
  tools: { key: string; label: string }[];
  usage: Record<string, { day: number; month: number; total: number }>;
  credits: { balance: number; ledger: { id: string; at: number; type: string; amount: number; balanceAfter: number; reason: string }[] };
  activity: { id: string; at: number; actorEmail: string; action: string; reason: string }[];
}

const STATES = ["all", "trial", "paid", "expired", "suspended", "held"] as const;
const DAY = 86_400_000;
/** When the period that decides this account's access ends (the paid year, else the trial). */
const endOf = (a: Pick<Account, "paidUntil" | "trialEndsAt">): number | null => a.paidUntil ?? a.trialEndsAt ?? null;

export function AccountsScreen() {
  const { data, error, reload } = useApi<{ accounts: Account[] }>("/api/control/accounts");
  const [q, setQ] = useState("");
  const [state, setState] = useState<(typeof STATES)[number]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const now = useNow() ?? 0;

  const rows = useMemo(() => (data?.accounts ?? []).filter((a) => {
    if (state === "held" ? !a.hold : state !== "all" && a.accountState !== state) return false;
    const s = q.trim().toLowerCase();
    return !s || [a.name, a.email, a.contact, a.resellerId, a.sponsor, a.sponsorEmail ?? ""].some((v) => v.toLowerCase().includes(s));
  }), [data, q, state]);

  return (
    <>
      <PageHead title="Accounts" subtitle="Every reseller in one table. Open one to switch tools, set limits, give credits, pause or block." />
      <div style={{ display: "flex", gap: "0.6rem", marginBottom: "1rem", flexWrap: "wrap" }}>
        <input className="input" placeholder="Search name, email, host…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} aria-label="Search accounts" />
        <div className="cat-tabs" role="tablist">{STATES.map((s) => <button key={s} className={`cat-tab${state === s ? " active" : ""}`} onClick={() => setState(s)}>{s}</button>)}</div>
      </div>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Reseller", "State", "Plan", "Ends", "Invited by (host reseller)", "Credits", "Last sign-in", "Actions"]} empty={data && rows.length === 0 ? "No resellers match." : undefined}>
        {rows.map((a) => (
          <tr key={a.resellerId} style={{ cursor: "pointer" }} onClick={() => setOpen(a.resellerId)}>
            <td style={tdStrong}>{a.name}<div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--text-muted)" }}>{a.email}</div></td>
            <td style={td}>{a.hold ? <StatusBadge value={a.hold.kind} /> : <StatusBadge value={a.accountState} />}</td>
            <td style={td}>{a.preset}</td>
            <td style={td}>{a.accountState === "expired" ? <span style={{ color: "var(--red-400)" }}>Ended {fmtDate(endOf(a))}</span> : a.accountState === "trial" ? daysLeft(a.trialEndsAt, now) : fmtDate(a.paidUntil)}{a.accountState !== "expired" && endOf(a) && endOf(a)! - now < 7 * DAY && endOf(a)! > now ? <div style={{ fontSize: "0.7rem", color: "var(--amber-400)" }}>due soon</div> : null}</td>
            <td style={td}>{a.sponsor || a.sponsorEmail ? <>{a.sponsor || "—"}<div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{a.sponsorEmail}</div></> : "Direct (no host)"}</td>
            <td style={td}>{a.credits}</td>
            <td style={td}>{fmtDate(a.lastLoginAt)}</td>
            <td style={td} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.25rem 0.6rem" }} onClick={() => setOpen(a.resellerId)}>Open</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.25rem 0.6rem" }} onClick={async () => { if (await quickAction(a.resellerId, "extend", a.accountState === "expired")) reload(); }}>Extend trial</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.25rem 0.6rem" }} onClick={async () => { if (await quickAction(a.resellerId, "paid", false)) reload(); }}>Mark paid</button>
              </div>
            </td>
          </tr>
        ))}
      </DataTable>
      {open ? <AccountPanel id={open} initial={data?.accounts.find((x) => x.resellerId === open)} onClose={() => setOpen(null)} onChanged={reload} /> : null}
    </>
  );
}

/** Extend trial / Mark as paid straight from the table: ask the days and the reason, then apply. Returns true when it was applied. */
async function quickAction(id: string, kind: "extend" | "paid", expired: boolean): Promise<boolean> {
  if (kind === "extend") {
    const d = await askNumber(expired ? "Unblock: extend the trial" : "Extend trial", expired ? "Give this blocked account how many more trial days? It is unblocked at once." : "Extend the trial by how many days?", 7);
    if (!d || d <= 0) return false;
    const reason = await askReason(`Extend trial by ${d} days`);
    if (reason === null) return false;
    return act(`/api/control/accounts/${id}`, { action: "extend-trial", days: d, reason }, "Trial extended. They can sign in again.");
  }
  const reason = await askReason("Mark as paid (1 year)");
  if (reason === null) return false;
  return act(`/api/control/accounts/${id}`, { action: "mark-paid", days: 365, reason }, "Marked as paid for one year.");
}

function AccountPanel({ id, initial, onClose, onChanged }: { id: string; initial?: Account; onClose: () => void; onChanged: () => void }) {
  const { data, error, reload } = useApi<Detail>(`/api/control/accounts/${id}`);
  const [tab, setTab] = useState<"access" | "credits" | "activity">("access");
  const [tools, setTools] = useState<Record<string, boolean> | null>(null);
  const [quotas, setQuotas] = useState<Quota[] | null>(null);
  const [amount, setAmount] = useState("");
  // Until the detail loads (or if it fails) the table row stands in, so the account actions are always reachable.
  const a = data?.account ?? initial;
  const now = useNow() ?? 0;

  const run = async (body: object, text: string, needReason = true, what = "") => {
    const reason = needReason ? await askReason(what || text) : "";
    if (reason === null) return;
    if (await act(`/api/control/accounts/${id}`, { ...body, reason }, text)) { reload(); onChanged(); }
  };

  const curTools = tools ?? data?.access.tools ?? {};
  const curQuotas = quotas ?? data?.access.quotas ?? [];

  const saveAccess = async () => {
    const reason = await askReason("Save this reseller's tool switches and limits");
    if (reason === null) return;
    if (await act(`/api/control/accounts/${id}`, { action: "set-access", tools, quotas, reason }, "Access saved. It applies on their next request.")) { setTools(null); setQuotas(null); reload(); }
  };

  return (
    <div role="dialog" aria-label="Account detail" style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", justifyContent: "flex-end", background: "color-mix(in srgb, var(--black) 55%, transparent)" }} onClick={onClose}>
      <div className="card" style={{ width: "min(640px, 100%)", height: "100%", overflowY: "auto", borderRadius: 0 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", alignItems: "flex-start" }}>
          <div>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 700 }}>{a?.name ?? "…"}</h2>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: 0 }}>{a?.email} · {a?.resellerId}</p>
            {a ? <div style={{ marginTop: "0.4rem", display: "flex", gap: "0.4rem", flexWrap: "wrap" }}><StatusBadge value={a.accountState} />{a.hold ? <StatusBadge value={a.hold.kind} /> : null}<span className="badge badge-neutral">{a.preset} plan</span></div> : null}
          </div>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {error ? <p role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem" }}>{error} <button className="btn-ghost" style={{ fontSize: "0.75rem" }} onClick={reload}>Retry</button></p> : null}
        {a?.accountState === "expired" && !a.hold ? (
          <p className="card" role="status" style={{ marginTop: "0.75rem", fontSize: "0.8rem", borderColor: "var(--red-400)" }}>
            <b>Blocked automatically.</b> {a.paidUntil ? "The paid year" : "The free trial"} ended on {fmtDate(endOf(a))} and was not renewed, so sign-in and the tools are off and their clients&apos; pages follow the account. Extend the trial or mark the account paid to unblock it at once.
          </p>
        ) : null}
        {a?.hold ? <p className="card" style={{ marginTop: "0.75rem", fontSize: "0.8rem" }}><b>{a.hold.kind === "blocked" ? "Blocked" : "Paused"}</b> by {a.hold.by} on {fmtDate(a.hold.at)}: {a.hold.reason}</p> : null}

        {a ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", margin: "1rem 0" }}>
            {a.hold ? <button className="btn-primary" style={{ fontSize: "0.78rem" }} onClick={() => run({ action: "release" }, "Released.", false)}>Release</button> : (
              <>
                <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => run({ action: "pause" }, "Paused. Sign-in is off; their clients' pages stay live.", true, "Pause this account (tools locked, clients' pages stay live)")}>Pause</button>
                <button className="btn-secondary" style={{ fontSize: "0.78rem", color: "var(--red-400)" }} onClick={() => run({ action: "block" }, "Blocked. Sign-in is off and their public pages are unavailable.", true, "Block this account (tools locked, public pages switched off)")}>Block</button>
              </>
            )}
            <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={async () => { const d = await askNumber(a.accountState === "expired" ? "Unblock: extend the trial" : "Extend trial", a.accountState === "expired" ? "Give this blocked account how many more trial days? It is unblocked at once." : "Extend the trial by how many days?", 7); if (d && d > 0) void run({ action: "extend-trial", days: d }, "Trial extended.", true, `Extend trial by ${d} days`); }}>Extend trial</button>
            <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => run({ action: "mark-paid", days: 365 }, "Marked as paid for one year.", true, "Mark as paid (1 year)")}>Mark as paid</button>
            <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => run({ action: "reset-signin" }, "Sign-in reset. Open sessions ended.", true, "Reset sign-in (ends sessions, turns off two-step)")}>Reset sign-in</button>
            <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={async () => { const r: Json = await api(`/api/control/accounts/${id}`, { action: "resend-invite" }); if (r.ok) { void reload(); } }}>Resend invite</button>
          </div>
        ) : null}

        <div className="cat-tabs" role="tablist" style={{ marginBottom: "1rem" }}>
          {(["access", "credits", "activity"] as const).map((t) => <button key={t} className={`cat-tab${tab === t ? " active" : ""}`} onClick={() => setTab(t)}>{t}</button>)}
        </div>

        {data && tab === "access" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div>
              <b style={{ fontSize: "0.85rem" }}>Tools</b>
              <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.2rem 0 0.6rem" }}>Switched off tools are refused on the page and on the server.</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "0.4rem" }}>
                {data.tools.map((t) => (
                  <label key={t.key} style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                    <input type="checkbox" checked={curTools[t.key] !== false} onChange={(e) => setTools({ ...curTools, [t.key]: e.target.checked })} /> {t.label}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <b style={{ fontSize: "0.85rem" }}>Limits</b>
              {curQuotas.map((r, i) => (
                <div key={i} style={{ display: "flex", gap: "0.4rem", margin: "0.4rem 0", alignItems: "center" }}>
                  <select className="input" value={r.tool} onChange={(e) => setQuotas(curQuotas.map((x, j) => (j === i ? { ...x, tool: e.target.value } : x)))} style={{ flex: 2 }}>{data.tools.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
                  <input className="input" type="number" min={0} value={r.limit} onChange={(e) => setQuotas(curQuotas.map((x, j) => (j === i ? { ...x, limit: Number(e.target.value) } : x)))} style={{ width: 90 }} aria-label="Limit" />
                  <select className="input" value={r.period} onChange={(e) => setQuotas(curQuotas.map((x, j) => (j === i ? { ...x, period: e.target.value as Quota["period"] } : x)))} style={{ width: 100 }}><option value="day">per day</option><option value="month">per month</option><option value="total">in total</option></select>
                  <button className="btn-ghost" onClick={() => setQuotas(curQuotas.filter((_, j) => j !== i))} aria-label="Remove limit">✕</button>
                </div>
              ))}
              <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => setQuotas([...curQuotas, { tool: "ai-audit", limit: 10, period: "day" }])}>+ Add limit</button>
            </div>
            {tools || quotas ? <button className="btn-primary" style={{ fontSize: "0.8rem", alignSelf: "flex-start" }} onClick={saveAccess}>Save access</button> : null}
            <div>
              <b style={{ fontSize: "0.85rem" }}>Used so far</b>
              {Object.keys(data.usage).length === 0 ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Nothing yet.</p> : Object.entries(data.usage).map(([t, u]) => (
                <div key={t} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", padding: "0.25rem 0", color: "var(--text-secondary)" }}><span>{t}</span><span>today {u.day} · month {u.month} · total {u.total}</span></div>
              ))}
            </div>
          </div>
        ) : null}

        {data && tab === "credits" ? (
          <div>
            <p style={{ fontSize: "1.6rem", fontWeight: 700, margin: "0 0 0.5rem" }}>{data.credits.balance} <span style={{ fontSize: "0.8rem", fontWeight: 400, color: "var(--text-muted)" }}>credits</span></p>
            <div style={{ display: "flex", gap: "0.4rem", marginBottom: "1rem" }}>
              <input className="input" type="number" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 120 }} aria-label="Credits" />
              <button className="btn-primary" style={{ fontSize: "0.78rem" }} disabled={!Number(amount)} onClick={() => run({ action: "grant-credits", amount: Number(amount) }, "Credits granted.", true, `Grant ${amount} credits`).then(() => setAmount(""))}>Grant</button>
              <button className="btn-secondary" style={{ fontSize: "0.78rem" }} disabled={!Number(amount)} onClick={() => run({ action: "adjust-credits", amount: -Math.abs(Number(amount)) }, "Credits removed.", true, `Remove ${amount} credits`).then(() => setAmount(""))}>Remove</button>
            </div>
            {data.credits.ledger.map((e) => (
              <div key={e.id} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", padding: "0.4rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.78rem" }}>
                <span style={{ color: "var(--text-secondary)" }}>{fmtTime(e.at)} · {e.reason}</span><b style={{ color: e.amount < 0 ? "var(--red-400)" : "var(--green-400)" }}>{e.amount > 0 ? "+" : ""}{e.amount}</b>
              </div>
            ))}
            {data.credits.ledger.length === 0 ? <p style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No entries yet.</p> : null}
          </div>
        ) : null}

        {data && tab === "activity" ? (
          <div>
            {data.activity.length === 0 ? <p style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No admin actions on this account yet.</p> : data.activity.map((e) => (
              <div key={e.id} style={{ padding: "0.45rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                <b style={{ color: "var(--text-primary)" }}>{e.action}</b> · {fmtTime(e.at)} · {e.actorEmail}<div>{e.reason}</div>
              </div>
            ))}
          </div>
        ) : null}
        <span hidden>{now}</span>
      </div>
    </div>
  );
}
