"use client";

import { useEffect, useState } from "react";
import { AssistantWorkspace } from "@/components/assistant/assistant-workspace";
import { useMe } from "@/components/auth/use-me";
import { formatCredits, useCredits } from "@/components/credits/use-credits";
import { fmtMoney } from "@/components/pipeline/ui";
import type { DashboardData, LeaderboardRow } from "@/lib/reselling/dashboard";

// ─── Data ────────────────────────────────────────────────────────────────────

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: DashboardData };

/** The signed-in reseller's dashboard figures (GET /api/reselling/dashboard). */
export function useResellerDashboard(): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let alive = true;
    fetch("/api/reselling/dashboard", { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, body: (await r.json().catch(() => ({}))) as { data?: DashboardData; error?: string } }))
      .then(({ ok, body }) => {
        if (!alive) return;
        setState(ok && body.data ? { status: "ready", data: body.data } : { status: "error", message: body.error ?? "Could not load your dashboard." });
      })
      .catch(() => alive && setState({ status: "error", message: "Could not load your dashboard." }));
    return () => { alive = false; };
  }, []);
  return state;
}

const firstName = (n: string) => n.trim().split(/\s+/)[0] || "there";
const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
const dateLabel = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

// ─── Income Breakdown modal + sidebar chip ───────────────────────────────────

export function IncomeBreakdownModal({ open, onClose, income }: { open: boolean; onClose: () => void; income: DashboardData["income"] | null }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  const v = income ?? { reselling: 0, digitalAgency: 0, total: 0 };
  return (
    <div className="rd-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="rd-modal" role="dialog" aria-modal="true" aria-labelledby="rd-income-title">
        <div className="rd-modal-head">
          <span className="rd-ico rd-ico-green" aria-hidden="true">↗</span>
          <div style={{ flex: 1 }}>
            <div id="rd-income-title" className="rd-modal-title">Income Breakdown</div>
            <div className="rd-sub">All-time earnings by source</div>
          </div>
          <button type="button" className="rd-x" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="rd-src rd-src-violet">
          <span className="rd-ico rd-ico-violet" aria-hidden="true">👥</span>
          <div style={{ flex: 1 }}><div className="rd-src-name">Reselling</div><div className="rd-sub">Client plan sales</div></div>
          <div className="rd-amt" style={{ color: "var(--violet-400)" }}>{fmtMoney(v.reselling)}</div>
        </div>
        <div className="rd-src rd-src-orange">
          <span className="rd-ico rd-ico-orange" aria-hidden="true">◎</span>
          <div style={{ flex: 1 }}><div className="rd-src-name">Digital Agency</div><div className="rd-sub">Earning by digital services</div></div>
          <div className="rd-amt" style={{ color: "var(--orange-500)" }}>{fmtMoney(v.digitalAgency)}</div>
        </div>
        <div className="rd-src rd-src-green rd-total">
          <div className="rd-src-name" style={{ flex: 1 }}>Total Earned</div>
          <div className="rd-amt" style={{ color: "var(--green-400)" }}>{fmtMoney(v.total)}</div>
        </div>
      </div>
    </div>
  );
}

/** "TOTAL INCOME ₹X" chip for the sidebar; opens the Income Breakdown. Resellers only. */
export function TotalIncomeChip() {
  const me = useMe();
  const state = useResellerDashboard();
  const [open, setOpen] = useState(false);
  if (me?.kind !== "reseller") return null;
  const income = state.status === "ready" ? state.data.income : null;
  return (
    <>
      <style>{CSS}</style>
      <button type="button" className="rd-chip" onClick={() => setOpen(true)} aria-haspopup="dialog" title="Income breakdown">
        <span className="rd-ico rd-ico-gold" aria-hidden="true">₹</span>
        <span style={{ flex: 1, textAlign: "center" }}>
          <span className="rd-chip-label">TOTAL INCOME</span>
          <span className="rd-chip-amt">{fmtMoney(income?.total ?? 0)}</span>
        </span>
        <span aria-hidden="true" style={{ color: "var(--green-400)", fontSize: "0.7rem" }}>▸</span>
      </button>
      <IncomeBreakdownModal open={open} onClose={() => setOpen(false)} income={income} />
    </>
  );
}

// ─── Dashboard page ──────────────────────────────────────────────────────────

const MEDALS = ["🥇", "🥈", "🥉"];

function PerformanceWall({ wall }: { wall: DashboardData["leaderboard"] }) {
  const lead = wall.rows[0]?.accounts ?? 0;
  return (
    <section className="rd-card rd-wall" aria-labelledby="rd-wall-title">
      <div className="rd-wall-head">
        <span aria-hidden="true" style={{ fontSize: "1.1rem" }}>🏆</span>
        <div style={{ flex: 1 }}>
          <div id="rd-wall-title" className="rd-card-title">Performance Wall</div>
          <div className="rd-eyebrow-sm">{wall.monthLabel} · TOP 10 · ACCOUNTS CREATED</div>
        </div>
        {wall.top ? <span className="rd-avatar rd-avatar-lg rd-crown">{initials(wall.top.name)}</span> : null}
      </div>
      {wall.top ? <div className="rd-pill rd-pill-gold">🏅 Top: {wall.top.name.toUpperCase()} ({wall.top.accounts} accounts)</div> : null}
      <div className="rd-wall-list">
        {wall.rows.length === 0 ? <div className="rd-sub" style={{ padding: "1.5rem 0", textAlign: "center" }}>No accounts created yet this month — be the first on the wall.</div> : null}
        {wall.rows.map((r, i) => <WallRow key={r.resellerId} row={r} rank={i} lead={lead} />)}
      </div>
      <div className="rd-wall-foot">{wall.resetsLabel}</div>
    </section>
  );
}

function WallRow({ row, rank, lead }: { row: LeaderboardRow; rank: number; lead: number }) {
  const pct = lead > 0 ? Math.max(4, Math.round((row.accounts / lead) * 100)) : 0;
  return (
    <div className={`rd-row rd-row-${rank < 3 ? rank + 1 : "n"}${row.isMe ? " rd-row-me" : ""}`}>
      <div className="rd-rank">{rank < 3 ? MEDALS[rank] : `#${rank + 1}`}</div>
      <span className="rd-avatar">{initials(row.name)}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="rd-row-name">{row.name}{row.isMe ? <span className="rd-you">You</span> : null}</div>
        <div className="rd-bar"><div className="rd-bar-fill" style={{ width: `${pct}%` }} /></div>
        <div className="rd-hint">{rank === 0 ? "🔥 Reigning #1" : `+${row.behindLeader} more to reach #1`}</div>
      </div>
      <div style={{ textAlign: "right" }}><div className="rd-count">{row.accounts}</div><div className="rd-hint">accounts</div></div>
    </div>
  );
}

function ProfileCard({ data }: { data: DashboardData }) {
  const me = useMe();
  const { info: credits } = useCredits();
  const trial = data.trial;
  const planLabel = data.me.status === "trial" ? "Free Trial" : data.me.status === "active" ? "Active Member" : data.me.status === "pending" ? "Pending Approval" : "Plan ended";
  return (
    <section className="rd-card">
      <div className="rd-profile">
        <span className="rd-avatar rd-avatar-xl">{initials(data.me.name)}<i className="rd-online" /></span>
        <div style={{ minWidth: 0 }}>
          <div className="rd-card-title">{data.me.name}</div>
          {me?.email ? <div className="rd-sub">{me.email}</div> : null}
          {data.me.contact ? <div className="rd-phone">📞 {data.me.contact}</div> : null}
        </div>
      </div>
      <div className="rd-plan">
        <span className="rd-ico rd-ico-gold" aria-hidden="true">🎁</span>
        <div>
          <div className="rd-plan-name">{planLabel}{trial ? <span className="rd-pill rd-pill-gold">{trial.totalDays} days</span> : null}</div>
          <div className="rd-wallet">Build Credits: {formatCredits(credits)} remaining</div>
        </div>
      </div>
      {data.sponsor ? <div className="rd-pill rd-pill-sponsor">🤝 Referred by: {data.sponsor.name}{data.sponsor.contact ? ` · ${data.sponsor.contact}` : ""}</div> : null}
    </section>
  );
}

function TrialCard({ trial }: { trial: NonNullable<DashboardData["trial"]> }) {
  return (
    <section className="rd-card rd-trial">
      <div className="rd-trial-head">
        <span className="rd-ico rd-ico-green" aria-hidden="true">◷</span>
        <div style={{ flex: 1 }}>
          <div className="rd-card-title">Free Trial</div>
          <div className="rd-sub">Next Payment date: <strong style={{ color: "var(--text-primary)" }}>{trial.endsAt ? dateLabel(trial.endsAt) : "—"}</strong></div>
        </div>
        <span className="rd-pill rd-pill-green">{trial.active ? `${trial.daysLeft} days left` : "Trial ended"}</span>
      </div>
      <div className="rd-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={trial.elapsedPct}><div style={{ width: `${trial.elapsedPct}%` }} /></div>
      <div className="rd-trial-foot"><span>{Math.round((trial.elapsedPct / 100) * trial.totalDays)} days</span><span>{100 - trial.elapsedPct}% remaining</span><span>{trial.totalDays} days</span></div>
    </section>
  );
}

function DemoCard({ demo }: { demo?: DashboardData["demo"] }) {
  // The admin's upload (Control Center → Platform Demo); the old env variable still works until one is uploaded.
  const url = demo?.url || process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;
  return (
    <section className="rd-card">
      <div className="rd-card-title" style={{ marginBottom: "0.75rem" }}>🎬 Platform Demo</div>
      {url ? (
        <video className="rd-video" controls preload="metadata" src={url} />
      ) : (
        <div className="rd-video rd-video-empty">Demo video coming soon</div>
      )}
      <div className="rd-demo-label">Demo</div>
    </section>
  );
}

export default function ResellerDashboard() {
  const state = useResellerDashboard();
  const me = useMe();
  return (
    <div className="rd-page">
      <style>{CSS}</style>
      <div className="rd-eyebrow">DASHBOARD</div>
      <h1 className="rd-h1">Welcome back, {firstName(state.status === "ready" ? state.data.me.name : me?.name ?? "")} <span aria-hidden="true">👋</span></h1>
      <p className="rd-sub" style={{ marginBottom: "1.5rem" }}>Your digital income journey starts here.</p>
      {me?.kind === "reseller" ? <div style={{ marginBottom: "1.5rem" }}><AssistantWorkspace compact /></div> : null}
      {state.status === "loading" ? <div className="rd-sub">Loading your dashboard…</div> : null}
      {state.status === "error" ? <div className="rd-card" role="alert">{state.message}</div> : null}
      {state.status === "ready" ? (
        <div className="rd-grid">
          <div className="rd-col">
            <ProfileCard data={state.data} />
            {state.data.trial ? <TrialCard trial={state.data.trial} /> : null}
            <DemoCard demo={state.data.demo} />
          </div>
          <PerformanceWall wall={state.data.leaderboard} />
        </div>
      ) : null}
    </div>
  );
}

// ─── Styles (existing theme variables, so accents and themes keep working) ───

const CSS = `
.rd-page{padding:1.5rem 2rem;max-width:1200px}
.rd-eyebrow{font-size:.7rem;letter-spacing:.14em;font-weight:700;color:var(--accent-light);border-left:3px solid var(--accent);padding-left:.6rem;margin-bottom:.6rem}
.rd-eyebrow-sm{font-size:.62rem;letter-spacing:.12em;color:var(--accent-light);margin-top:.15rem}
.rd-h1{font-size:1.9rem;font-weight:800;color:var(--text-primary);margin:0 0 .25rem}
.rd-sub{font-size:.78rem;color:var(--text-muted)}
.rd-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:1.25rem;align-items:start}
@media(max-width:900px){.rd-grid{grid-template-columns:1fr}.rd-page{padding:1rem}}
.rd-col{display:flex;flex-direction:column;gap:1.1rem}
.rd-card{background:var(--bg-panel);border:1px solid var(--border-accent);border-radius:var(--radius-card);padding:1.1rem 1.25rem;box-shadow:var(--shadow-card)}
.rd-card-title{font-weight:700;color:var(--text-primary);font-size:.95rem}
.rd-profile{display:flex;gap:.9rem;align-items:center}
.rd-phone{font-size:.78rem;color:var(--accent-light);margin-top:.15rem}
.rd-avatar{display:inline-flex;align-items:center;justify-content:center;width:2.4rem;height:2.4rem;border-radius:50%;background:var(--bg-elevated);border:1px solid var(--border);color:var(--text-primary);font-size:.75rem;font-weight:700;position:relative;flex:none}
.rd-avatar-lg{width:3rem;height:3rem}
.rd-avatar-xl{width:3.4rem;height:3.4rem;border-radius:12px;font-size:1rem}
.rd-crown{border:2px solid var(--amber-400)}
.rd-online{position:absolute;right:-2px;bottom:-2px;width:.7rem;height:.7rem;border-radius:50%;background:var(--green-500);border:2px solid var(--bg-panel)}
.rd-plan{display:flex;gap:.75rem;align-items:center;margin-top:.9rem;padding:.7rem .9rem;border-radius:var(--radius-md);background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.35);width:fit-content;max-width:100%}
.rd-plan-name{font-weight:700;font-size:.85rem;color:var(--text-primary);display:flex;gap:.5rem;align-items:center}
.rd-wallet{font-size:.7rem;color:var(--amber-400)}
.rd-pill{display:inline-flex;align-items:center;gap:.35rem;border-radius:var(--radius-pill);font-size:.68rem;font-weight:700;padding:.2rem .6rem}
.rd-pill-gold{background:rgba(245,158,11,.14);color:var(--amber-400);border:1px solid rgba(245,158,11,.4)}
.rd-pill-green{background:rgba(34,197,94,.14);color:var(--green-400);border:1px solid rgba(34,197,94,.4)}
.rd-pill-sponsor{margin-top:.8rem;background:rgba(245,158,11,.06);color:var(--amber-300);border:1px solid rgba(245,158,11,.3);padding:.4rem .8rem}
.rd-ico{display:inline-flex;align-items:center;justify-content:center;width:2.2rem;height:2.2rem;border-radius:10px;flex:none;font-size:1rem}
.rd-ico-gold{background:rgba(245,158,11,.18);color:var(--amber-400)}
.rd-ico-green{background:rgba(34,197,94,.16);color:var(--green-400)}
.rd-ico-violet{background:rgba(139,92,246,.18);color:var(--violet-400)}
.rd-ico-orange{background:rgba(249,115,22,.18);color:var(--orange-500)}
.rd-trial{border-color:rgba(34,197,94,.35)}
.rd-trial-head{display:flex;gap:.75rem;align-items:center}
.rd-progress{height:6px;border-radius:99px;background:var(--bg-elevated);margin:.9rem 0 .4rem;overflow:hidden}
.rd-progress>div{height:100%;background:linear-gradient(90deg,var(--violet-500),var(--accent));border-radius:99px}
.rd-trial-foot{display:flex;justify-content:space-between;font-size:.66rem;color:var(--text-muted)}
.rd-video{width:100%;aspect-ratio:16/9;border-radius:var(--radius-md);background:var(--bg-base);display:block}
.rd-video-empty{display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:.8rem;border:1px dashed var(--border)}
.rd-demo-label{margin-top:.7rem;padding-top:.7rem;border-top:1px solid var(--border);color:var(--accent-light);font-weight:600;font-size:.85rem}
.rd-wall-head{display:flex;gap:.7rem;align-items:center}
.rd-wall .rd-pill{margin:.9rem 0 .8rem}
.rd-wall-list{display:flex;flex-direction:column;gap:.6rem;max-height:640px;overflow-y:auto;padding-right:.25rem}
.rd-wall-foot{margin-top:.8rem;padding-top:.6rem;border-top:1px solid var(--border);font-size:.65rem;color:var(--text-muted)}
.rd-row{display:flex;gap:.75rem;align-items:center;padding:.7rem .9rem;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border)}
.rd-row-1{border-color:rgba(250,204,21,.6);background:rgba(250,204,21,.07)}
.rd-row-2{border-color:rgba(156,163,175,.4)}
.rd-row-3{border-color:rgba(249,115,22,.4);background:rgba(249,115,22,.06)}
.rd-row-me{box-shadow:0 0 0 1px var(--accent)}
.rd-rank{width:1.8rem;text-align:center;font-weight:800;color:var(--text-muted);font-size:.8rem}
.rd-row-name{font-weight:700;color:var(--text-primary);font-size:.88rem;display:flex;gap:.4rem;align-items:center}
.rd-you{font-size:.58rem;background:var(--accent);color:#fff;border-radius:99px;padding:.05rem .4rem}
.rd-bar{height:4px;border-radius:99px;background:var(--bg-hover);margin:.4rem 0 .3rem;overflow:hidden}
.rd-bar-fill{height:100%;background:var(--accent);border-radius:99px}
.rd-row-1 .rd-bar-fill{background:var(--yellow-400)}
.rd-hint{font-size:.62rem;color:var(--text-muted)}
.rd-count{font-size:1.2rem;font-weight:800;color:var(--violet-400);line-height:1}
.rd-row-1 .rd-count{color:var(--yellow-400)}
.rd-chip{display:flex;align-items:center;gap:.6rem;width:calc(100% - 1.5rem);margin:.6rem .75rem;padding:.5rem .6rem;border-radius:var(--radius-md);background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.4);cursor:pointer;color:inherit}
.rd-chip .rd-ico{width:1.6rem;height:1.6rem;font-size:.85rem}
.rd-chip-label{display:block;font-size:.55rem;letter-spacing:.14em;color:var(--text-muted)}
.rd-chip-amt{display:block;font-size:.9rem;font-weight:800;color:var(--green-400)}
.rd-overlay{position:fixed;inset:0;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;z-index:1000;padding:1rem}
.rd-modal{width:100%;max-width:370px;background:var(--bg-panel);border:1px solid rgba(34,197,94,.35);border-radius:var(--radius-lg);padding:1.1rem;display:flex;flex-direction:column;gap:.7rem}
.rd-modal-head{display:flex;gap:.7rem;align-items:center;margin-bottom:.2rem}
.rd-modal-title{font-weight:800;color:var(--text-primary);font-size:1rem}
.rd-x{background:var(--bg-elevated);border:1px solid var(--border);color:var(--text-secondary);width:1.9rem;height:1.9rem;border-radius:8px;cursor:pointer}
.rd-src{display:flex;gap:.7rem;align-items:center;padding:.8rem .9rem;border-radius:var(--radius-md);border:1px solid var(--border)}
.rd-src-violet{background:rgba(99,102,241,.1);border-color:rgba(99,102,241,.35)}
.rd-src-orange{background:rgba(249,115,22,.08);border-color:rgba(249,115,22,.35)}
.rd-src-green{background:rgba(34,197,94,.08);border-color:rgba(34,197,94,.4)}
.rd-src-name{font-weight:700;color:var(--text-primary);font-size:.9rem}
.rd-amt{font-weight:800;font-size:1.05rem}
.rd-total{padding:1rem .9rem}
`;
