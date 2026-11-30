"use client";

// Owner dashboard → Invoice ("InvoiceFlow"): Home · Invoices · Reminders ·
// Expenses · Summary · Setup, plus a New Invoice form. State lives on the
// server (/api/p/:slug/invoicing); summaries are computed here from it so
// "this month" is the owner's own month.

import { useCallback, useEffect, useMemo, useState } from "react";
import { confirmDialog, toast } from "@/components/pipeline/ui";
import { fetchInvoicing, invoicingAction, type InvoicingState } from "./api";
import {
  EXPENSE_CATEGORIES,
  GST_RATES,
  PAYMENT_MODES,
  UNITS,
  balanceOf,
  computeTotals,
  formatInvoiceNumber,
  gstBreakdown,
  inr,
  invoiceStatus,
  monthSummary,
  reminderMessage,
  trend,
  whatsappLink,
  type ReminderTone,
} from "@/lib/client-portals/invoicing";
import { downloadInvoicePdf, printInvoice } from "@/lib/client-portals/invoice-render";
import type { InvoiceSettings, InvoiceStatus, PortalInvoice } from "@/lib/client-portals/types";

type Section = "Home" | "Invoices" | "Reminders" | "Expenses" | "Summary" | "Setup";
const SECTIONS: { key: Section; label: string; icon: React.ReactNode }[] = [
  { key: "Home", label: "Home", icon: <path d="M6 20V10M12 20V4M18 20v-7" /> },
  { key: "Invoices", label: "Invoices", icon: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></> },
  { key: "Reminders", label: "Reminders", icon: <path d="M21 12a8 8 0 0 1-11.7 7L4 20l1.1-4.6A8 8 0 1 1 21 12z" /> },
  { key: "Expenses", label: "Expenses", icon: <path d="M12 2v20M17 6.5C17 4.6 14.8 3.5 12 3.5S7 4.9 7 7s2 3 5 3.5 5 1.4 5 3.5-2.2 3.5-5 3.5-5-1.1-5-3" /> },
  { key: "Summary", label: "Summary", icon: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></> },
  { key: "Setup", label: "Setup", icon: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></> },
];

const C = {
  cream: "#FDF5E0",
  ink: "#0F172A",
  sub: "#64748B",
  line: "#0F172A",
  orange: "#F59E0B",
  orangeDark: "#D97706",
  orangeSoft: "#FEF0D2",
  orangeBorder: "#FBD38D",
  red: "#F87171",
  green: "#34D399",
  blue: "#60A5FA",
  purple: "#A78BFA",
};

const STATUS_STYLE: Record<InvoiceStatus, { bg: string; fg: string; label: string }> = {
  unpaid: { bg: "#FEF0D2", fg: "#B45309", label: "Unpaid" },
  partial: { bg: "#EDE9FE", fg: "#6D28D9", label: "Partial" },
  overdue: { bg: "#FEE2E2", fg: "#B91C1C", label: "Overdue" },
  paid: { bg: "#D1FAE5", fg: "#047857", label: "Paid" },
};

const pill = (bg: string, fg: string): React.CSSProperties => ({
  background: bg,
  color: fg,
  border: "none",
  borderRadius: 999,
  padding: "0.4rem 0.9rem",
  fontSize: "0.74rem",
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
});

const card: React.CSSProperties = { background: "#fff", border: `1px solid #E7DFC9`, borderRadius: 16, padding: "1rem 1.1rem" };
const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: "none",
  outline: "none",
  background: "transparent",
  fontSize: "0.9rem",
  color: C.ink,
  fontFamily: "inherit",
  padding: 0,
  marginTop: 4,
};

function Icon({ children, size = 18 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

const fmtDate = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dayStr = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function InvoiceFlow({ slug, businessName }: { slug: string; businessName: string }) {
  const [state, setState] = useState<InvoicingState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("Home");
  const [newOpen, setNewOpen] = useState(false);
  const [editing, setEditing] = useState<PortalInvoice | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | InvoiceStatus>("all");
  const [, tick] = useState(0);

  const load = useCallback(() => {
    fetchInvoicing(slug)
      .then((s) => {
        setState(s);
        setLoadError(null);
      })
      .catch((e: Error) => setLoadError(e.message || "Could not load invoices."));
  }, [slug]);
  useEffect(load, [load]);

  async function act(body: Record<string, unknown>, okToast = true): Promise<boolean> {
    try {
      const res = await invoicingAction(slug, body);
      setState(res);
      if (okToast && res.message) toast(res.message, "success");
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong.", "error");
      return false;
    }
  }

  const now = Date.now();
  const invoices = useMemo(() => state?.invoices ?? [], [state]);
  const expenses = useMemo(() => state?.expenses ?? [], [state]);
  const settings = state?.settings;

  const counts = useMemo(() => {
    const c: Record<InvoiceStatus, number> = { unpaid: 0, partial: 0, overdue: 0, paid: 0 };
    for (const i of invoices) c[invoiceStatus(i, now)] += 1;
    return c;
  }, [invoices, now]);
  const outstanding = invoices.reduce((s, i) => s + balanceOf(i), 0);
  const overdueTotal = invoices.filter((i) => invoiceStatus(i, now) === "overdue").reduce((s, i) => s + balanceOf(i), 0);

  const today = new Date(now);
  const thisMonth = monthSummary(invoices, expenses, today.getFullYear(), today.getMonth());

  const shell = (children: React.ReactNode) => (
    <div style={{ background: C.cream, border: `1px solid ${C.line}`, borderRadius: 14, overflow: "hidden", color: C.ink }}>
      <style>{`
        .ifl-body { display: grid; grid-template-columns: 208px 1fr; min-height: 560px; }
        .ifl-nav { background: #fff; border-right: 1px solid ${C.line}; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
        .ifl-main { padding: 1.5rem 1.5rem 2rem; min-width: 0; }
        .ifl-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .ifl-grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
        @media (max-width: 760px) {
          .ifl-body { grid-template-columns: 1fr; }
          .ifl-nav { flex-direction: row; overflow-x: auto; border-right: none; border-bottom: 1px solid ${C.line}; }
          .ifl-nav button { flex-shrink: 0; }
          .ifl-main { padding: 1rem; }
          .ifl-grid4 { grid-template-columns: 1fr 1fr; }
        }
        @media (max-width: 460px) { .ifl-grid2 { grid-template-columns: 1fr; } }
        .ifl input:focus, .ifl select:focus, .ifl textarea:focus { outline: none; }
        .ifl .ifl-field:focus-within { border-color: ${C.orange}; box-shadow: 0 0 0 3px rgba(245,158,11,0.18); }
        .ifl button:focus-visible { outline: 2px solid ${C.orange}; outline-offset: 2px; }
      `}</style>
      {/* App bar */}
      <div style={{ background: "#fff", borderBottom: `1px solid ${C.line}`, padding: "0.8rem 1rem", display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>InvoiceFlow</div>
          <div style={{ fontSize: "0.68rem", color: C.sub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{settings?.businessName || businessName}</div>
        </div>
        <button type="button" onClick={() => { setEditing(null); setNewOpen(true); }} style={{ ...pill("linear-gradient(135deg,#F59E0B,#D97706)", C.ink), border: `1px solid ${C.ink}`, padding: "0.5rem 1rem", fontWeight: 800, boxShadow: "0 4px 12px rgba(217,119,6,0.3)" }}>
          <Icon size={15}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></Icon> New Invoice
        </button>
      </div>
      <div className="ifl-body ifl">
        <nav className="ifl-nav" aria-label="Invoice sections">
          {SECTIONS.map((s) => {
            const on = section === s.key;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => { setNewOpen(false); setEditing(null); setSection(s.key); }}
                aria-current={on ? "page" : undefined}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "0.7rem 0.9rem",
                  borderRadius: 12,
                  border: `1px solid ${on ? C.orangeBorder : "transparent"}`,
                  background: on ? C.orangeSoft : "transparent",
                  color: on ? C.orange : "#334155",
                  fontWeight: on ? 700 : 500,
                  fontSize: "0.9rem",
                  cursor: "pointer",
                  textAlign: "left",
                  fontFamily: "inherit",
                }}
              >
                <Icon>{s.icon}</Icon>
                {s.label}
              </button>
            );
          })}
        </nav>
        <div className="ifl-main">{children}</div>
      </div>
    </div>
  );

  if (loadError) return shell(<div style={{ color: "#B91C1C", fontSize: "0.9rem" }}>{loadError} <button type="button" onClick={load} style={pill(C.orangeSoft, C.orangeDark)}>Retry</button></div>);
  if (!state || !settings) return shell(<div style={{ color: C.sub, fontSize: "0.9rem" }}>Loading your invoices…</div>);

  const heading = (title: string, sub: string, right?: React.ReactNode) => (
    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: "1.1rem" }}>
      <div>
        <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 800 }}>{title}</h2>
        <div style={{ fontSize: "0.82rem", color: C.sub, marginTop: 3 }}>{sub}</div>
      </div>
      {right}
    </div>
  );

  const stat = (emoji: string, value: string, color: string, label: string, sub: string, bg: string) => (
    <div style={{ background: bg, border: "1px solid rgba(15,23,42,0.06)", borderRadius: 16, padding: "1rem 1.1rem" }}>
      <div style={{ fontSize: "1.35rem" }}>{emoji}</div>
      <div style={{ fontSize: "1.4rem", fontWeight: 800, color, marginTop: 4 }}>{value}</div>
      <div style={{ fontSize: "0.78rem", fontWeight: 600, marginTop: 2 }}>{label}</div>
      <div style={{ fontSize: "0.68rem", color: C.sub, marginTop: 1 }}>{sub}</div>
    </div>
  );

  // ── Home ──
  const home = (
    <>
      {heading("Dashboard", "Your business at a glance")}
      <div className="ifl-grid2">
        {stat("📈", inr(thisMonth.revenue), C.orange, "This Month Revenue", `GST: ${inr(thisMonth.gst)}`, "#FBEBCB")}
        {stat("⏳", inr(outstanding), C.blue, "Outstanding", `${counts.unpaid + counts.partial + counts.overdue} invoices`, "#F2EDE0")}
        {stat("🚨", String(counts.overdue), C.red, "Overdue", counts.overdue ? `${inr(overdueTotal)} needs attention` : "Need attention", "#FBE9DD")}
        {stat("📄", String(invoices.length), C.purple, "Total Invoices", "All time", "#F2EDE0")}
      </div>
      <div className="ifl-grid2" style={{ marginTop: 12 }}>
        <button type="button" onClick={() => { setEditing(null); setNewOpen(true); }} style={{ border: "none", borderRadius: 16, padding: "1.15rem", background: "linear-gradient(135deg,#F59E0B,#D97706)", color: C.ink, fontWeight: 800, fontSize: "0.95rem", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: "inherit" }}>
          <Icon size={18}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></Icon> Create New Invoice
        </button>
        <button type="button" onClick={() => setSection("Invoices")} style={{ border: `1px solid ${C.orangeBorder}`, borderRadius: 16, padding: "1.15rem", background: "#FBEBCB", color: C.orange, fontWeight: 800, fontSize: "0.95rem", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: "inherit" }}>
          <Icon size={18}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></Icon> View All ({invoices.length})
        </button>
      </div>
    </>
  );

  // ── Invoices ──
  const shown = invoices.filter((i) => filter === "all" || invoiceStatus(i, now) === filter);
  const invoicesView = (
    <>
      {heading(
        "Invoices",
        `${invoices.length} total · Outstanding: ${inr(outstanding)}`,
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => {
              tick((n) => n + 1);
              load();
              toast(counts.overdue ? `${counts.overdue} invoice${counts.overdue > 1 ? "s are" : " is"} overdue.` : "No overdue invoices.", counts.overdue ? "info" : "success");
            }}
            style={{ ...pill("#FEE2E2", "#B91C1C"), border: "1px solid #FCA5A5" }}
          >
            <Icon size={14}><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></Icon> Sync Overdue
          </button>
          <button type="button" onClick={() => { setEditing(null); setNewOpen(true); }} style={{ ...pill(C.orangeSoft, C.orangeDark), border: `1px solid ${C.orangeBorder}` }}>+ New Invoice</button>
        </div>,
      )}
      <div className="ifl-grid4">
        {([
          ["unpaid", "Unpaid", C.orange, "#FBEBCB"],
          ["partial", "Partial", C.purple, "#F2EDE0"],
          ["overdue", "Overdue", C.red, "#FBE9DD"],
          ["paid", "Paid", C.green, "#E4F3E0"],
        ] as [InvoiceStatus, string, string, string][]).map(([k, label, color, bg]) => (
          <div key={k} style={{ background: bg, border: "1px solid rgba(15,23,42,0.06)", borderRadius: 14, padding: "0.8rem", textAlign: "center" }}>
            <div style={{ fontSize: "1.25rem", fontWeight: 800, color }}>{counts[k]}</div>
            <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "#475569", marginTop: 2 }}>{label}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "1rem 0" }}>
        {([
          ["all", "All"],
          ["unpaid", `Unpaid (${counts.unpaid})`],
          ["partial", `Partial (${counts.partial})`],
          ["overdue", `Overdue (${counts.overdue})`],
          ["paid", `Paid (${counts.paid})`],
        ] as ["all" | InvoiceStatus, string][]).map(([k, label]) => {
          const on = filter === k;
          return (
            <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={on} style={{ ...pill(on ? C.orangeSoft : "#fff", on ? C.orange : "#334155"), border: `1px solid ${on ? C.orangeBorder : "#E7DFC9"}`, padding: "0.45rem 1rem" }}>
              {label}
            </button>
          );
        })}
      </div>
      {shown.length === 0 ? (
        <div style={{ background: "#fff", border: `1.5px dashed ${C.ink}`, borderRadius: 18, padding: "3rem 1rem", textAlign: "center" }}>
          <div style={{ fontSize: "2.4rem" }}>📄</div>
          <div style={{ fontWeight: 700, color: "#475569", marginTop: 8 }}>{invoices.length === 0 ? "No invoices yet" : "No invoices in this view"}</div>
          {invoices.length === 0 ? (
            <button type="button" onClick={() => { setEditing(null); setNewOpen(true); }} style={{ ...pill(C.orangeSoft, C.orange), marginTop: 12 }}>+ Create Invoice</button>
          ) : null}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((inv) => (
            <InvoiceRow key={inv.id} inv={inv} settings={settings} now={now} act={act} onEdit={() => { setEditing(inv); setNewOpen(true); }} />
          ))}
        </div>
      )}
    </>
  );

  // ── Reminders ──
  const tone = settings.reminderTone;
  const pending = invoices.filter((i) => invoiceStatus(i, now) !== "paid").sort((a, b) => a.dueDate - b.dueDate);
  const reminders = (
    <>
      {heading("WhatsApp Reminders", "Nudge customers with polite messages")}
      <div style={{ fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.08em", color: C.sub, textTransform: "uppercase", marginBottom: 8 }}>Message Tone</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
        {([
          ["friendly", "😊", "Friendly", "Warm & polite message", "#D5EBD0", "#16A34A"],
          ["formal", "📄", "Formal", "Professional tone", "#fff", "#334155"],
          ["urgent", "⚠️", "Urgent", "Firm payment reminder", "#fff", "#B91C1C"],
        ] as [ReminderTone, string, string, string, string, string][]).map(([k, emoji, label, desc, bg, fg]) => {
          const on = tone === k;
          return (
            <button
              key={k}
              type="button"
              onClick={() => void act({ action: "setReminderTone", tone: k }, false)}
              aria-pressed={on}
              style={{ textAlign: "left", background: on ? bg : "#fff", border: `1.5px solid ${on ? fg : "#E7DFC9"}`, borderRadius: 16, padding: "1rem", cursor: "pointer", fontFamily: "inherit" }}
            >
              <div style={{ fontSize: "1.3rem" }}>{emoji}</div>
              <div style={{ fontWeight: 800, color: on ? fg : C.ink, marginTop: 6 }}>{label}</div>
              <div style={{ fontSize: "0.72rem", color: C.sub, marginTop: 2 }}>{desc}</div>
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.08em", color: C.sub, textTransform: "uppercase", margin: "1.4rem 0 8px" }}>Pending invoices</div>
      {pending.length === 0 ? (
        <div style={{ background: "#fff", border: `1.5px dashed ${C.ink}`, borderRadius: 18, padding: "2.5rem 1rem", textAlign: "center" }}>
          <div style={{ fontSize: "2rem" }}>🎉</div>
          <div style={{ fontWeight: 700, color: "#475569", marginTop: 6 }}>No pending invoices — all caught up!</div>
          <div style={{ fontSize: "0.74rem", color: C.sub, marginTop: 4 }}>Unpaid and overdue invoices appear here with a ready-to-send WhatsApp message.</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {pending.map((inv) => {
            const msg = reminderMessage(tone, inv, settings.businessName, now);
            const st = STATUS_STYLE[invoiceStatus(inv, now)];
            return (
              <div key={inv.id} style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ fontWeight: 800 }}>{inv.customerName} <span style={{ fontWeight: 500, color: C.sub, fontSize: "0.78rem" }}>· {inv.number}</span></div>
                  <span style={{ background: st.bg, color: st.fg, borderRadius: 999, padding: "0.15rem 0.6rem", fontSize: "0.68rem", fontWeight: 800 }}>{st.label} · {inr(balanceOf(inv))}</span>
                </div>
                <div style={{ whiteSpace: "pre-wrap", fontSize: "0.78rem", color: "#475569", background: "#F8F5EA", borderRadius: 10, padding: "0.6rem 0.75rem", marginTop: 8, lineHeight: 1.5 }}>{msg}</div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  {inv.customerPhone ? (
                    <a href={whatsappLink(inv.customerPhone, msg)} target="_blank" rel="noopener noreferrer" style={{ ...pill("#25D366", "#fff"), textDecoration: "none" }}>Send on WhatsApp</a>
                  ) : (
                    <span style={{ fontSize: "0.72rem", color: C.sub }}>Add a phone number to this invoice to send on WhatsApp.</span>
                  )}
                  <button type="button" onClick={() => { void navigator.clipboard?.writeText(msg); toast("Message copied", "success"); }} style={pill("#F1F5F9", "#334155")}>Copy message</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  // ── Expenses ──
  const expenseTotal = expenses.reduce((s, e) => s + e.amount, 0);
  const expensesView = (
    <>
      {heading(
        "Expenses",
        `${expenses.length} entries · Total ${inr(expenseTotal)}`,
        <button type="button" onClick={() => setExpenseOpen(true)} style={{ ...pill(C.orangeSoft, C.orange), border: `1px solid ${C.orangeBorder}` }}>+ Add Expense</button>,
      )}
      <div style={{ background: "#FBE4D6", border: "1px solid rgba(15,23,42,0.06)", borderRadius: 16, padding: "1rem 1.2rem" }}>
        <div style={{ fontSize: "1.5rem", fontWeight: 800, color: C.red }}>{inr(expenseTotal)}</div>
        <div style={{ fontSize: "0.78rem", color: "#475569" }}>Total Expenses · {expenses.length} entries</div>
      </div>
      <div style={{ marginTop: 14 }}>
        {expenses.length === 0 ? (
          <div style={{ background: "#fff", border: `1.5px dashed ${C.ink}`, borderRadius: 18, padding: "3rem 1rem", textAlign: "center" }}>
            <div style={{ fontSize: "2.2rem" }}>💸</div>
            <div style={{ fontWeight: 700, color: "#475569", marginTop: 8 }}>No expenses logged yet</div>
            <button type="button" onClick={() => setExpenseOpen(true)} style={{ ...pill(C.orangeSoft, C.orange), marginTop: 12 }}>+ Add First Expense</button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {expenses.map((e) => (
              <div key={e.id} style={{ ...card, display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{e.title}</div>
                  <div style={{ fontSize: "0.72rem", color: C.sub }}>{e.category} · {fmtDate(e.date)}{e.note ? ` · ${e.note}` : ""}</div>
                </div>
                <div style={{ fontWeight: 800, color: C.red }}>{inr(e.amount)}</div>
                <button
                  type="button"
                  aria-label={`Delete ${e.title}`}
                  onClick={async () => {
                    if (await confirmDialog(`Delete the expense "${e.title}"?`, { title: "Delete expense", confirmLabel: "Delete" })) void act({ action: "deleteExpense", id: e.id });
                  }}
                  style={{ background: "none", border: "none", color: C.sub, cursor: "pointer", fontSize: "1rem" }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );

  return shell(
    <>
      {newOpen ? (
        <NewInvoicePage
          settings={settings}
          editing={editing}
          onClose={() => { setNewOpen(false); setEditing(null); }}
          onCreate={async (payload) => {
            const ok = await act(editing ? { action: "updateInvoice", id: editing.id, ...payload } : { action: "createInvoice", ...payload });
            if (ok) {
              setNewOpen(false);
              setEditing(null);
              setFilter("all");
              setSection("Invoices");
            }
            return ok;
          }}
        />
      ) : (
        <>
          {section === "Home" && home}
          {section === "Invoices" && invoicesView}
          {section === "Reminders" && reminders}
          {section === "Expenses" && expensesView}
          {section === "Summary" && <SummaryView invoices={invoices} expenses={expenses} now={now} heading={heading} stat={stat} />}
          {section === "Setup" && <SetupView settings={settings} heading={heading} onSave={(s) => act({ action: "saveSettings", settings: s })} />}
        </>
      )}
      {expenseOpen ? (
        <ExpenseModal
          onClose={() => setExpenseOpen(false)}
          onSave={async (payload) => {
            const ok = await act({ action: "addExpense", ...payload });
            if (ok) setExpenseOpen(false);
            return ok;
          }}
        />
      ) : null}
    </>,
  );
}

// ── Invoice row ──────────────────────────────────────────────────────────────

function InvoiceRow({ inv, settings, now, act, onEdit }: { inv: PortalInvoice; settings: InvoiceSettings; now: number; act: (b: Record<string, unknown>) => Promise<boolean>; onEdit: () => void }) {
  const status = invoiceStatus(inv, now);
  const st = STATUS_STYLE[status];
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState("");
  const bal = balanceOf(inv);

  function print() {
    try {
      if (!printInvoice(inv, settings)) toast("Allow pop-ups to print the invoice.", "error");
    } catch {
      toast("Couldn't prepare the invoice for printing.", "error");
    }
  }

  function download() {
    try {
      downloadInvoicePdf(inv, settings);
      toast("Invoice PDF downloaded.", "success");
    } catch {
      toast("Couldn't create the PDF in this browser.", "error");
    }
  }

  const small = (bg: string, fg: string): React.CSSProperties => ({ ...pill(bg, fg), padding: "0.3rem 0.7rem", fontSize: "0.7rem" });

  return (
    <div style={card}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800 }}>{inv.number} <span style={{ background: st.bg, color: st.fg, borderRadius: 999, padding: "0.12rem 0.55rem", fontSize: "0.66rem", marginLeft: 6 }}>{st.label}</span></div>
          <div style={{ fontSize: "0.82rem", marginTop: 3, overflowWrap: "anywhere" }}>{inv.customerName}{inv.customerPhone ? <span style={{ color: C.sub }}> · {inv.customerPhone}</span> : null}</div>
          <div style={{ fontSize: "0.7rem", color: C.sub, marginTop: 2 }}>Issued {fmtDate(inv.issueDate)} · Due {fmtDate(inv.dueDate)} · Pay by {inv.paymentMode === "online" ? "Online" : "Cash"}</div>
          {inv.customerAddress ? <div style={{ fontSize: "0.7rem", color: C.sub, marginTop: 2, overflowWrap: "anywhere" }}>📍 {inv.customerAddress}</div> : null}
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: "1.1rem", fontWeight: 800 }}>{inr(inv.total)}</div>
          {status !== "paid" ? <div style={{ fontSize: "0.7rem", color: C.sub }}>{inv.paidAmount > 0 ? `Paid ${inr(inv.paidAmount)} · ` : ""}Balance {inr(bal)}</div> : <div style={{ fontSize: "0.7rem", color: "#047857" }}>Fully paid</div>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
        {status !== "paid" ? (
          paying ? (
            <>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                inputMode="decimal"
                placeholder={`Amount (max ${inr(bal)})`}
                aria-label="Payment amount"
                style={{ border: "1px solid #CBD5E1", borderRadius: 999, padding: "0.3rem 0.8rem", fontSize: "0.75rem", width: 150 }}
              />
              <button type="button" style={small("#D1FAE5", "#047857")} onClick={async () => { if (await act({ action: "recordPayment", id: inv.id, amount: Number(amount) })) { setPaying(false); setAmount(""); } }}>Save</button>
              <button type="button" style={small("#F1F5F9", "#334155")} onClick={() => setPaying(false)}>Cancel</button>
            </>
          ) : (
            <>
              <button type="button" style={small("#D1FAE5", "#047857")} onClick={() => void act({ action: "recordPayment", id: inv.id, markPaid: true })}>✓ Mark paid</button>
              <button type="button" style={small("#EDE9FE", "#6D28D9")} onClick={() => setPaying(true)}>+ Part payment</button>
            </>
          )
        ) : null}
        {status !== "paid" && inv.customerPhone ? (
          <a href={whatsappLink(inv.customerPhone, reminderMessage(settings.reminderTone, inv, settings.businessName, now))} target="_blank" rel="noopener noreferrer" style={{ ...small("#25D366", "#fff"), textDecoration: "none" }}>WhatsApp</a>
        ) : null}
        <button type="button" style={small("#E0F2FE", "#0369A1")} onClick={onEdit}>✎ Edit</button>
        <button type="button" style={small("#FEF0D2", "#B45309")} onClick={download}>⬇ Download PDF</button>
        <button type="button" style={small("#F1F5F9", "#334155")} onClick={print}>🖨 Print</button>
        <button
          type="button"
          style={{ ...small("transparent", "#B91C1C"), marginLeft: "auto" }}
          onClick={async () => {
            if (await confirmDialog(`Delete invoice ${inv.number}? This can't be undone.`, { title: "Delete invoice", confirmLabel: "Delete" })) void act({ action: "deleteInvoice", id: inv.id });
          }}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

// ── Summary ──────────────────────────────────────────────────────────────────

function SummaryView({ invoices, expenses, now, heading, stat }: {
  invoices: PortalInvoice[];
  expenses: { amount: number; date: number }[] & Parameters<typeof monthSummary>[1];
  now: number;
  heading: (t: string, s: string, r?: React.ReactNode) => React.ReactNode;
  stat: (emoji: string, value: string, color: string, label: string, sub: string, bg: string) => React.ReactNode;
}) {
  const today = new Date(now);
  const [cursor, setCursor] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const s = monthSummary(invoices, expenses, cursor.y, cursor.m);
  const isCurrent = cursor.y === today.getFullYear() && cursor.m === today.getMonth();
  const label = new Date(cursor.y, cursor.m, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
  const t = trend(invoices, expenses, cursor.y, cursor.m);
  const max = Math.max(1, ...t.flatMap((x) => [x.revenue, x.expenses]));
  const monthInvoices = invoices.filter((i) => {
    const d = new Date(i.issueDate);
    return d.getFullYear() === cursor.y && d.getMonth() === cursor.m;
  });
  const step = (d: number) => {
    const n = new Date(cursor.y, cursor.m + d, 1);
    setCursor({ y: n.getFullYear(), m: n.getMonth() });
  };
  const nav: React.CSSProperties = { background: "none", border: "none", cursor: "pointer", color: C.ink, padding: "0.5rem 0.9rem", display: "grid", placeItems: "center" };
  const box: React.CSSProperties = { background: "#fff", border: `1px solid ${C.ink}`, borderRadius: 18, padding: "1rem 1.1rem" };
  const eyebrow: React.CSSProperties = { fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: "#475569" };

  return (
    <>
      {heading("Monthly Summary", "Financial performance & GST overview")}
      <div style={{ ...box, display: "flex", alignItems: "center", padding: "0.3rem" }}>
        <button type="button" aria-label="Previous month" onClick={() => step(-1)} style={nav}><Icon><path d="M15 6l-6 6 6 6" /></Icon></button>
        <div style={{ flex: 1, textAlign: "center" }}>
          <div style={{ fontWeight: 800 }}>{label}</div>
          {isCurrent ? <div style={{ fontSize: "0.68rem", color: C.orange, fontWeight: 700 }}>Current Month</div> : <button type="button" onClick={() => setCursor({ y: today.getFullYear(), m: today.getMonth() })} style={{ background: "none", border: "none", color: C.orange, fontSize: "0.68rem", fontWeight: 700, cursor: "pointer" }}>Jump to current</button>}
        </div>
        <button type="button" aria-label="Next month" onClick={() => step(1)} disabled={isCurrent} style={{ ...nav, opacity: isCurrent ? 0.3 : 1, cursor: isCurrent ? "default" : "pointer" }}><Icon><path d="M9 6l6 6-6 6" /></Icon></button>
      </div>

      <div className="ifl-grid2" style={{ marginTop: 12 }}>
        {stat("📈", inr(s.revenue), C.orange, "Total Revenue", `${s.invoiceCount} invoices`, "#FBEBCB")}
        {stat("🏛️", inr(s.gst), C.green, "GST Collected", s.igst > 0 && s.cgst + s.sgst === 0 ? "IGST" : s.igst > 0 ? "CGST + SGST + IGST" : "CGST + SGST", "#EEF3DF")}
        {stat("💸", inr(s.expenses), C.red, "Total Expenses", "Business costs", "#FBE9DD")}
        {stat("🎯", inr(s.profit), s.profit < 0 ? C.red : C.green, "Net Profit", "Profit", "#EEF3DF")}
      </div>

      <div style={{ ...box, marginTop: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={eyebrow}>6-Month Trend</div>
          <div style={{ display: "flex", gap: 12, fontSize: "0.68rem", color: C.sub }}>
            <span><span style={{ color: C.orange }}>●</span> Revenue</span>
            <span><span style={{ color: C.red }}>●</span> Expenses</span>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 8, alignItems: "end", height: 120, marginTop: 14 }} role="img" aria-label="Revenue and expenses for the last six months">
          {t.map((x, i) => (
            <div key={x.label + x.year} style={{ display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 3, flex: 1, width: "100%", justifyContent: "center" }}>
                <div title={`Revenue ${inr(x.revenue)}`} style={{ width: "34%", maxWidth: 22, height: `${(x.revenue / max) * 100}%`, minHeight: x.revenue ? 3 : 0, background: C.orange, borderRadius: "4px 4px 0 0" }} />
                <div title={`Expenses ${inr(x.expenses)}`} style={{ width: "34%", maxWidth: 22, height: `${(x.expenses / max) * 100}%`, minHeight: x.expenses ? 3 : 0, background: C.red, borderRadius: "4px 4px 0 0" }} />
              </div>
              <div style={{ fontSize: "0.68rem", fontWeight: 800, color: i === t.length - 1 ? C.orange : "#475569" }}>{x.label}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ ...box, marginTop: 12 }}>
        <div style={eyebrow}>Invoice Breakdown</div>
        {monthInvoices.length === 0 ? (
          <div style={{ textAlign: "center", color: "#475569", fontSize: "0.85rem", padding: "1.2rem 0 0.4rem" }}>No invoices this month</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
            {monthInvoices.map((i) => {
              const st = STATUS_STYLE[invoiceStatus(i, now)];
              return (
                <div key={i.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: "0.8rem", borderTop: "1px solid #F1EBD8", paddingTop: 6 }}>
                  <span style={{ overflowWrap: "anywhere" }}>{i.number} · {i.customerName}</span>
                  <span style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{inr(i.total)} <span style={{ background: st.bg, color: st.fg, borderRadius: 999, padding: "0.1rem 0.5rem", fontSize: "0.64rem" }}>{st.label}</span></span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ background: "#EEF3DF", border: "1px solid #DCE6C4", borderRadius: 18, padding: "1rem 1.1rem", marginTop: 12 }}>
        <div style={{ ...eyebrow, color: "#22C55E", display: "flex", alignItems: "center", gap: 6 }}>GST Filing Summary <span title="Approximate figures from your invoices. Verify with your CA before filing." style={{ cursor: "help" }}>ⓘ</span></div>
        <div className="ifl-grid2" style={{ marginTop: 10 }}>
          {([
            [inr(s.revenue), "Taxable Turnover", C.orange],
            [inr(s.gst), "Total GST Collected", C.green],
            [inr(s.cgst), "CGST (approx)", C.blue],
            [inr(s.sgst), "SGST (approx)", C.purple],
          ] as [string, string, string][]).map(([v, l, c]) => (
            <div key={l} style={{ background: "#fff", borderRadius: 12, padding: "0.7rem 0.9rem" }}>
              <div style={{ fontWeight: 800, color: c }}>{v}</div>
              <div style={{ fontSize: "0.72rem", color: "#475569" }}>{l}</div>
            </div>
          ))}
          {s.igst > 0 ? (
            <div style={{ background: "#fff", borderRadius: 12, padding: "0.7rem 0.9rem" }}>
              <div style={{ fontWeight: 800, color: C.blue }}>{inr(s.igst)}</div>
              <div style={{ fontSize: "0.72rem", color: "#475569" }}>IGST (inter-state)</div>
            </div>
          ) : null}
        </div>
        <div style={{ fontSize: "0.68rem", color: "#475569", marginTop: 10 }}>For GSTR-1 filing. Values are approximate based on a 50/50 CGST/SGST split. Verify with your CA.</div>
      </div>

      <div style={{ background: s.profit >= 0 ? "#E4F3E0" : "#FDE5E0", border: `1px solid ${s.profit >= 0 ? "#CFE6C9" : "#F6C7BE"}`, borderRadius: 18, padding: "1rem 1.1rem", marginTop: 12, display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontSize: "1.6rem" }}>{s.profit >= 0 ? "📈" : "📉"}</span>
        <div>
          <div style={{ fontWeight: 800, color: s.profit >= 0 ? "#22C55E" : C.red }}>{s.profit >= 0 ? "Profitable Month 🎉" : "Loss-making Month"}</div>
          <div style={{ fontSize: "0.82rem", color: "#334155" }}>Invoiced {inr(s.revenue)} (excl. GST), spent {inr(s.expenses)}</div>
        </div>
      </div>
    </>
  );
}

// ── Setup ────────────────────────────────────────────────────────────────────

function SetupView({ settings, heading, onSave }: {
  settings: InvoiceSettings;
  heading: (t: string, s: string, r?: React.ReactNode) => React.ReactNode;
  onSave: (s: InvoiceSettings) => Promise<boolean>;
}) {
  const [f, setF] = useState(settings);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof InvoiceSettings>(k: K, v: InvoiceSettings[K]) => setF((p) => ({ ...p, [k]: v }));
  const label: React.CSSProperties = { display: "flex", alignItems: "center", gap: 7, fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: C.orangeDark };
  const box: React.CSSProperties = { background: "#fff", border: `1px solid ${C.ink}`, borderRadius: 16, padding: "0.85rem 1.1rem", display: "block" };
  const field = (title: string, node: React.ReactNode, icon: React.ReactNode, hint?: string) => (
    <label className="ifl-field" style={{ ...box, transition: "box-shadow .15s" }}>
      <span style={label}><Icon size={15}>{icon}</Icon>{title}{hint ? <span style={{ marginLeft: "auto", fontWeight: 500, fontSize: "0.66rem", color: C.sub, textTransform: "none", letterSpacing: 0 }}>{hint}</span> : null}</span>
      {node}
    </label>
  );
  return (
    <div style={{ maxWidth: 520, margin: "0 auto" }}>
      {heading("Business Settings", "Update your business profile")}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {field("Business name *", <input style={inputStyle} value={f.businessName} onChange={(e) => set("businessName", e.target.value)} maxLength={120} />, <><path d="M4 21V4h10v17M14 9h6v12M8 8h2M8 12h2M8 16h2" /></>)}
        {field("GSTIN (optional)", <input style={{ ...inputStyle, fontFamily: "monospace" }} value={f.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={20} placeholder="22AAAAA0000A1Z5" />, <path d="M5 9h14M5 15h14M10 3 8 21M16 3l-2 18" />)}
        {field(
          "Default GST %",
          <select style={{ ...inputStyle, appearance: "auto" }} value={f.defaultGst} onChange={(e) => set("defaultGst", Number(e.target.value))}>
            {GST_RATES.map((r) => <option key={r} value={r}>{r === 0 ? "No GST" : `${r}% GST`}</option>)}
          </select>,
          <><path d="M19 5 5 19" /><circle cx="7" cy="7" r="2" /><circle cx="17" cy="17" r="2" /></>,
        )}
        <div style={box}>
          <span style={label}><Icon size={15}><path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6" /></Icon>GST format</span>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 8 }}>
            {([
              ["cgst_sgst", "CGST + SGST", "Same state as your client (intra-state)"],
              ["igst", "IGST", "Client in another state (inter-state)"],
            ] as ["cgst_sgst" | "igst", string, string][]).map(([k, t, d]) => {
              const on = f.gstFormat === k;
              return (
                <button key={k} type="button" onClick={() => set("gstFormat", k)} aria-pressed={on} style={{ textAlign: "left", background: on ? C.orangeSoft : "#fff", border: `1.5px solid ${on ? C.orangeBorder : C.ink}`, borderRadius: 12, padding: "0.65rem 0.8rem", cursor: "pointer", fontFamily: "inherit", color: on ? C.orange : C.ink }}>
                  <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>{t}</div>
                  <div style={{ fontSize: "0.64rem", color: C.sub, marginTop: 2 }}>{d}</div>
                </button>
              );
            })}
          </div>
        </div>
        {field("Invoice prefix", <input style={{ ...inputStyle, fontFamily: "monospace" }} value={f.prefix} onChange={(e) => set("prefix", e.target.value)} maxLength={20} />, <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>, "e.g. INV-001")}
        {field("Business address (optional)", <input style={inputStyle} value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={300} />, <><path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>)}
        {field("Phone (optional)", <input style={inputStyle} value={f.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" maxLength={30} placeholder="+91 9876543210" />, <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />)}
        {field("Email (optional)", <input style={inputStyle} value={f.email} onChange={(e) => set("email", e.target.value)} type="email" maxLength={120} />, <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>)}
        <button
          type="button"
          disabled={busy || !f.businessName.trim()}
          onClick={async () => {
            setBusy(true);
            await onSave(f);
            setBusy(false);
          }}
          style={{ marginTop: 4, border: "none", borderRadius: 16, padding: "1rem", background: "linear-gradient(135deg,#F59E0B,#D97706)", color: C.ink, fontWeight: 800, fontSize: "0.95rem", cursor: busy ? "wait" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, opacity: f.businessName.trim() ? 1 : 0.5, fontFamily: "inherit" }}
        >
          <Icon size={18}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></Icon> {busy ? "Saving…" : "Save Changes"}
        </button>
      </div>
    </div>
  );
}

// ── Modals ───────────────────────────────────────────────────────────────────

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(15,23,42,0.55)", display: "grid", placeItems: "center", padding: "1rem", overflowY: "auto" }}
    >
      <div role="dialog" aria-label={title} className="ifl" style={{ width: "100%", maxWidth: 520, background: C.cream, border: `1px solid ${C.ink}`, borderRadius: 18, padding: "1.2rem 1.3rem", boxShadow: "0 24px 60px rgba(15,23,42,0.35)", color: C.ink }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: "0.9rem" }}>
          <div style={{ fontWeight: 800, fontSize: "1.1rem", flex: 1 }}>{title}</div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: "none", border: "none", fontSize: "1.1rem", cursor: "pointer", color: C.sub }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

const mfield: React.CSSProperties = { background: "#fff", border: `1px solid ${C.ink}`, borderRadius: 12, padding: "0.5rem 0.8rem", display: "block" };
const mlabel: React.CSSProperties = { fontSize: "0.64rem", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: C.orangeDark };

function NewInvoicePage({ settings, editing, onClose, onCreate }: { settings: InvoiceSettings; editing: PortalInvoice | null; onClose: () => void; onCreate: (payload: Record<string, unknown>) => Promise<boolean> }) {
  type Item = { description: string; qty: string; unit: string; rate: string; gst: string; hsn: string };
  const blank = (): Item => ({ description: "", qty: "1", unit: "pcs", rate: "", gst: String(settings.defaultGst), hsn: "" });
  const e = editing;
  const [name, setName] = useState(e?.customerName ?? "");
  const [business, setBusiness] = useState(e?.customerBusiness ?? "");
  const [gstin, setGstin] = useState(e?.customerGstin ?? "");
  const [phone, setPhone] = useState(e?.customerPhone ?? "");
  const [email, setEmail] = useState(e?.customerEmail ?? "");
  const [address, setAddress] = useState(e?.customerAddress ?? "");
  const [items, setItems] = useState<Item[]>(
    e
      ? e.items.map((i) => ({
          description: i.description,
          qty: String(i.qty),
          unit: i.unit ?? "pcs",
          rate: String(i.rate),
          gst: String(typeof i.gstPercent === "number" ? i.gstPercent : e.gstPercent),
          hsn: i.hsn ?? "",
        }))
      : [blank()],
  );
  const [mode, setMode] = useState<"cgst_sgst" | "igst">(e?.gstMode ?? settings.gstFormat);
  const [payMode, setPayMode] = useState<"cash" | "online">(e?.paymentMode ?? "cash");
  const [payRef, setPayRef] = useState(e?.paymentRef ?? "");
  const [issue, setIssue] = useState(dayStr(e?.issueDate ?? Date.now()));
  const [due, setDue] = useState(dayStr(e?.dueDate ?? Date.now() + 15 * 86_400_000));
  const [notes, setNotes] = useState(e?.notes ?? "");
  const [busy, setBusy] = useState(false);

  const upd = (idx: number, patch: Partial<Item>) => setItems((p) => p.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  const parsed = items.map((i) => ({
    description: i.description.trim(),
    qty: Number(i.qty) || 0,
    unit: i.unit,
    rate: Number(i.rate) || 0,
    gstPercent: Number(i.gst) || 0,
    hsn: i.hsn.trim(),
  }));
  const real = parsed.filter((i) => i.description && i.qty > 0);
  const totals = computeTotals(real, settings.defaultGst);
  const rows = gstBreakdown(real, settings.defaultGst).filter((r) => r.rate > 0);
  const number = e ? e.number : formatInvoiceNumber(settings.prefix, settings.nextNumber);
  const valid = name.trim() !== "" && real.length > 0;

  const sec = (icon: React.ReactNode, title: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: 8, color: C.orange, fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", margin: "1.4rem 0 0.6rem" }}>
      <Icon size={15}>{icon}</Icon>
      {title}
    </div>
  );
  const f = (label: string, node: React.ReactNode, extra?: React.CSSProperties) => (
    <label className="ifl-field" style={{ ...mfield, ...extra }}>
      <span style={mlabel}>{label}</span>
      {node}
    </label>
  );

  return (
    <div className="ifl">
      <style>{`
        .ifl-new { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 400px); gap: 28px; align-items: start; }
        @media (max-width: 1180px) { .ifl-new { grid-template-columns: minmax(0, 1fr); } .ifl-preview { position: static !important; } }
        .ifl-row3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; }
        @media (max-width: 520px) { .ifl-row3 { grid-template-columns: 1fr 1fr; } }
      `}</style>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 6 }}>
        <button type="button" aria-label="Back" onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: C.ink, padding: 4 }}>
          <Icon size={22}><path d="M19 12H5M11 6l-6 6 6 6" /></Icon>
        </button>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.3rem", fontWeight: 800 }}>{e ? "Edit Invoice" : "New Invoice"}</h2>
          <div style={{ fontFamily: "monospace", fontSize: "0.78rem", color: C.orange }}>{number}</div>
        </div>
      </div>

      {e && e.paidAmount > 0 ? (
        <div style={{ background: "#FEF0D2", border: `1px solid ${C.orangeBorder}`, borderRadius: 12, padding: "0.55rem 0.8rem", fontSize: "0.76rem", color: "#92400E", margin: "0.6rem 0" }}>
          {inr(e.paidAmount)} has already been recorded against this invoice. It stays as paid; the balance updates to match the new total.
        </div>
      ) : null}
      <div className="ifl-new">
        <div>
          {sec(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 11h16" /></>, "Invoice details")}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {f("Invoice date", <input type="date" style={inputStyle} value={issue} onChange={(e) => setIssue(e.target.value)} />)}
            {f("Due date", <input type="date" style={inputStyle} value={due} min={issue} onChange={(e) => setDue(e.target.value)} />)}
          </div>
          <div style={{ ...mlabel, margin: "12px 0 6px", color: C.sub }}>GST type</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {([
              ["cgst_sgst", "CGST + SGST", "Same state as your client (intra-state)"],
              ["igst", "IGST", "Client in another state (inter-state)"],
            ] as ["cgst_sgst" | "igst", string, string][]).map(([k, t, d]) => {
              const on = mode === k;
              return (
                <button key={k} type="button" onClick={() => setMode(k)} aria-pressed={on} style={{ textAlign: "left", background: on ? C.orangeSoft : "#fff", border: `1.5px solid ${on ? C.orangeBorder : C.ink}`, borderRadius: 12, padding: "0.65rem 0.8rem", cursor: "pointer", fontFamily: "inherit", color: on ? C.orange : C.ink }}>
                  <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>{t}</div>
                  <div style={{ fontSize: "0.64rem", color: C.sub, marginTop: 2 }}>{d}</div>
                </button>
              );
            })}
          </div>

          {sec(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>, "Bill to")}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {f("Customer name *", <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Customer / contact name" />)}
            {f("Business name (optional)", <input style={inputStyle} value={business} onChange={(e) => setBusiness(e.target.value)} maxLength={120} />)}
            {f("Customer address", <textarea style={{ ...inputStyle, resize: "vertical", minHeight: 52 }} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} placeholder="House / street, city, state, PIN" />)}
            {f("Customer GSTIN (optional)", <input style={{ ...inputStyle, fontFamily: "monospace" }} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={20} placeholder="Leave blank if unregistered" />)}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {f("Phone (for WhatsApp)", <input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={30} placeholder="+91 98765 43210" />)}
              {f("Email (optional)", <input style={inputStyle} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />)}
            </div>
          </div>

          {sec(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>, "Products / services")}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {items.map((it, idx) => (
              <div key={idx} style={{ background: "#fff", border: `1px solid ${C.ink}`, borderRadius: 16, overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0.55rem 0.8rem", borderBottom: `1px solid ${C.ink}` }}>
                  <span style={{ width: 22, height: 22, borderRadius: "50%", background: C.orangeSoft, color: C.orange, display: "grid", placeItems: "center", fontSize: "0.7rem", fontWeight: 800, flexShrink: 0 }}>{idx + 1}</span>
                  <input aria-label="Item name" placeholder="Item / Service name *" value={it.description} onChange={(e) => upd(idx, { description: e.target.value })} maxLength={200} style={{ ...inputStyle, marginTop: 0, fontSize: "0.95rem", flex: 1 }} />
                  <button type="button" aria-label="Remove item" disabled={items.length === 1} onClick={() => setItems((p) => p.filter((_, i) => i !== idx))} style={{ background: "none", border: "none", color: C.sub, cursor: items.length === 1 ? "default" : "pointer", opacity: items.length === 1 ? 0.3 : 1 }}>✕</button>
                </div>
                <div style={{ padding: "0.7rem 0.9rem 0.9rem" }}>
                  <div className="ifl-row3">
                    <label><span style={{ ...mlabel, color: C.sub }}>Qty</span><input aria-label="Quantity" inputMode="decimal" value={it.qty} onChange={(e) => upd(idx, { qty: e.target.value.replace(/[^\d.]/g, "") })} style={{ ...inputStyle, borderBottom: "1px solid #CBD5E1", paddingBottom: 4 }} /></label>
                    <label><span style={{ ...mlabel, color: C.sub }}>Unit</span>
                      <select aria-label="Unit" value={it.unit} onChange={(e) => upd(idx, { unit: e.target.value })} style={{ ...inputStyle, borderBottom: "1px solid #CBD5E1", paddingBottom: 4, appearance: "auto" }}>
                        {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </label>
                    <label><span style={{ ...mlabel, color: C.sub }}>Rate (₹) per {it.unit}</span><input aria-label="Rate" inputMode="decimal" placeholder="0" value={it.rate} onChange={(e) => upd(idx, { rate: e.target.value.replace(/[^\d.]/g, "") })} style={{ ...inputStyle, borderBottom: "1px solid #CBD5E1", paddingBottom: 4 }} /></label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
                    <label><span style={{ ...mlabel, color: C.sub }}>GST %</span>
                      <select aria-label="GST percent" value={it.gst} onChange={(e) => upd(idx, { gst: e.target.value })} style={{ ...inputStyle, borderBottom: "1px solid #CBD5E1", paddingBottom: 4, appearance: "auto" }}>
                        {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                      </select>
                    </label>
                    <label><span style={{ ...mlabel, color: C.sub }}>HSN / SAC code (optional)</span><input aria-label="HSN or SAC code" placeholder="e.g. 998314" value={it.hsn} onChange={(e) => upd(idx, { hsn: e.target.value })} maxLength={12} style={{ ...inputStyle, fontFamily: "monospace", borderBottom: "1px solid #CBD5E1", paddingBottom: 4 }} /></label>
                  </div>
                  <div style={{ textAlign: "right", fontSize: "0.78rem", color: C.sub, marginTop: 8 }}>Amount: <b style={{ color: C.ink }}>{inr((Number(it.qty) || 0) * (Number(it.rate) || 0))}</b></div>
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setItems((p) => [...p, blank()])} style={{ background: "#FBEBCB", border: `1px dashed ${C.orangeBorder}`, color: C.orangeDark, borderRadius: 14, padding: "0.7rem", fontWeight: 800, fontSize: "0.85rem", cursor: "pointer", fontFamily: "inherit" }}>+ Add Another Item</button>
          </div>

          {sec(<><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /></>, "Payment by")}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {PAYMENT_MODES.map((m) => {
              const on = payMode === m.key;
              return (
                <button key={m.key} type="button" onClick={() => setPayMode(m.key)} aria-pressed={on} style={{ textAlign: "left", background: on ? C.orangeSoft : "#fff", border: `1.5px solid ${on ? C.orangeBorder : C.ink}`, borderRadius: 12, padding: "0.7rem 0.85rem", cursor: "pointer", fontFamily: "inherit", color: on ? C.orange : C.ink }}>
                  <div style={{ fontWeight: 800, fontSize: "0.92rem" }}>{m.key === "cash" ? "💵 Cash" : "📲 Online"}</div>
                  <div style={{ fontSize: "0.64rem", color: C.sub, marginTop: 2 }}>{m.key === "cash" ? "Customer pays in cash" : "UPI, card or bank transfer"}</div>
                </button>
              );
            })}
          </div>
          {payMode === "online" ? (
            <div style={{ marginTop: 10 }}>{f("Transaction / UPI reference (optional)", <input style={{ ...inputStyle, fontFamily: "monospace" }} value={payRef} onChange={(e) => setPayRef(e.target.value)} maxLength={80} placeholder="e.g. UPI Ref 4012…" />)}</div>
          ) : null}

          {sec(<path d="M5 9h14M5 15h14M10 3 8 21M16 3l-2 18" />, "Notes (optional)")}
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Payment terms, bank details, thank you note…"
            style={{ ...mfield, ...inputStyle, marginTop: 0, resize: "vertical", width: "100%", boxSizing: "border-box", padding: "0.7rem 0.85rem" }}
          />
        </div>

        {/* Live preview */}
        <div className="ifl-preview" style={{ position: "sticky", top: 12, marginTop: "1.4rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <span style={{ fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.1em", color: "#475569" }}>LIVE PREVIEW</span>
            <span style={{ fontSize: "0.62rem", fontWeight: 800, color: C.orange, background: C.orangeSoft, borderRadius: 999, padding: "0.15rem 0.6rem" }}>DRAFT</span>
          </div>
          <div style={{ background: "#fff", borderRadius: 18, overflow: "hidden", boxShadow: "0 18px 40px rgba(15,23,42,0.18)", border: "1px solid #E7DFC9", fontSize: "0.7rem" }}>
            <div style={{ background: "#111827", color: "#fff", padding: "1rem 1.1rem", display: "flex", justifyContent: "space-between", gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: "1rem", overflowWrap: "anywhere" }}>{settings.businessName}</div>
                {settings.gstin ? <div style={{ color: "#FBBF24", fontFamily: "monospace", fontSize: "0.6rem", marginTop: 4 }}>GSTIN: {settings.gstin}</div> : null}
                <div style={{ color: "#CBD5E1", fontSize: "0.62rem", marginTop: 4, lineHeight: 1.5 }}>{settings.address}<br />{[settings.phone, settings.email].filter(Boolean).join(" · ")}</div>
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div style={{ color: "#FBBF24", fontWeight: 800, fontSize: "1.1rem" }}>{number}</div>
                <div style={{ color: "#CBD5E1", fontSize: "0.62rem", marginTop: 3 }}>Date: {issue}</div>
                <div style={{ color: "#CBD5E1", fontSize: "0.62rem" }}>Due: {due}</div>
                <div style={{ display: "inline-block", marginTop: 6, border: "1px solid #FBBF24", color: "#FBBF24", borderRadius: 999, padding: "0.1rem 0.55rem", fontSize: "0.55rem", fontWeight: 800 }}>TAX INVOICE</div>
              </div>
            </div>
            <div style={{ padding: "0.8rem 1.1rem", background: "#FFFBEF", display: "flex", justifyContent: "space-between", gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ color: C.orange, fontWeight: 800, fontSize: "0.58rem", letterSpacing: "0.08em" }}>BILL TO</div>
                <div style={{ fontWeight: 800, fontSize: "0.82rem", marginTop: 3 }}>{name.trim() || "—"}</div>
                {business ? <div style={{ color: "#475569" }}>{business}</div> : null}
                {address ? <div style={{ color: "#475569", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{address}</div> : null}
                {gstin ? <div style={{ color: "#475569", fontFamily: "monospace" }}>GSTIN: {gstin}</div> : null}
                {phone || email ? <div style={{ color: "#475569" }}>{[phone, email].filter(Boolean).join(" · ")}</div> : null}
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div style={{ color: C.orange, fontWeight: 800, fontSize: "0.58rem", letterSpacing: "0.08em" }}>PAYMENT</div>
                <div style={{ fontWeight: 700, marginTop: 3 }}>{payMode === "cash" ? "Cash" : "Online"}</div>
                {payMode === "online" && payRef ? <div style={{ color: "#475569", fontFamily: "monospace", fontSize: "0.58rem" }}>Ref {payRef}</div> : null}
              </div>
            </div>
            <div style={{ padding: "0.5rem 1.1rem 0" }}>
              <div style={{ display: "grid", gridTemplateColumns: "16px 1fr 44px 52px 36px 62px", gap: 4, color: "#92400E", fontWeight: 800, fontSize: "0.52rem", letterSpacing: "0.04em", borderBottom: "1px solid #FBD38D", paddingBottom: 4 }}>
                <span>#</span><span>ITEM / SERVICE</span><span style={{ textAlign: "right" }}>QTY</span><span style={{ textAlign: "right" }}>RATE</span><span style={{ textAlign: "right" }}>GST</span><span style={{ textAlign: "right" }}>AMT</span>
              </div>
              {(real.length ? real : [{ description: "Item 1", qty: 1, unit: "pcs", rate: 0, gstPercent: settings.defaultGst, hsn: "" }]).map((i, n) => (
                <div key={n} style={{ display: "grid", gridTemplateColumns: "16px 1fr 44px 52px 36px 62px", gap: 4, padding: "5px 0", borderBottom: "1px solid #F5EFD9", alignItems: "baseline" }}>
                  <span style={{ color: C.sub }}>{n + 1}</span>
                  <span style={{ overflowWrap: "anywhere" }}>{i.description}{i.hsn ? <span style={{ color: C.sub, fontFamily: "monospace" }}> · {i.hsn}</span> : null}</span>
                  <span style={{ textAlign: "right" }}>{i.qty} {i.unit}</span>
                  <span style={{ textAlign: "right" }}>{inr(i.rate)}</span>
                  <span style={{ textAlign: "right", color: C.sub }}>{i.gstPercent}%</span>
                  <span style={{ textAlign: "right", fontWeight: 800 }}>{inr(i.qty * i.rate)}</span>
                </div>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: "0.8rem 1.1rem" }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: "0.56rem", letterSpacing: "0.08em", color: "#475569" }}>GST SUMMARY</div>
                {rows.length === 0 ? <div style={{ color: C.sub, marginTop: 4 }}>No GST</div> : rows.map((r) => (
                  <div key={r.rate} style={{ marginTop: 4, fontSize: "0.58rem" }}>
                    <b>GST @ {r.rate}%</b>
                    <div style={{ color: C.sub }}>Taxable {inr(r.taxable)}</div>
                    <div style={{ color: "#2563EB" }}>{mode === "igst" ? `IGST ${inr(r.gst)}` : `CGST ${inr(r.gst / 2)} · SGST ${inr(r.gst / 2)}`}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: "grid", gap: 3, alignContent: "start", fontSize: "0.64rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.sub }}>Subtotal (excl. GST)</span><b>{inr(totals.subtotal)}</b></div>
                {mode === "igst" ? (
                  <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.sub }}>Total IGST</span><b style={{ color: "#2563EB" }}>{inr(totals.gstAmount)}</b></div>
                ) : (
                  <>
                    <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.sub }}>Total CGST</span><b style={{ color: "#2563EB" }}>{inr(totals.gstAmount / 2)}</b></div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.sub }}>Total SGST</span><b style={{ color: "#7C3AED" }}>{inr(totals.gstAmount / 2)}</b></div>
                  </>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", borderTop: "2px solid #F59E0B", paddingTop: 5, marginTop: 3, fontSize: "0.85rem" }}><b>Grand Total</b><b style={{ color: C.orangeDark }}>{inr(totals.total)}</b></div>
              </div>
            </div>
            <div style={{ background: "#F8FAFC", color: C.sub, fontSize: "0.55rem", padding: "0.5rem 1.1rem", display: "flex", justifyContent: "space-between" }}>
              <span>This is a computer-generated invoice. No signature required.</span><span>InvoiceFlow</span>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky total bar */}
      <div style={{ position: "sticky", bottom: 0, marginTop: "1.6rem", background: C.cream, borderTop: `1px solid ${C.ink}`, padding: "0.8rem 0", display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <div><div style={{ fontSize: "0.6rem", color: C.sub, fontWeight: 700 }}>SUBTOTAL</div><div style={{ fontWeight: 800 }}>{inr(totals.subtotal)}</div></div>
          <div><div style={{ fontSize: "0.6rem", color: C.sub, fontWeight: 700 }}>GST</div><div style={{ fontWeight: 800, color: "#2563EB" }}>{inr(totals.gstAmount)}</div></div>
          <div><div style={{ fontSize: "0.6rem", color: C.sub, fontWeight: 700 }}>TOTAL</div><div style={{ fontWeight: 800, color: C.orangeDark, fontSize: "1.05rem" }}>{inr(totals.total)}</div></div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" onClick={onClose} style={{ ...pill("#fff", C.ink), border: `1px solid ${C.ink}`, padding: "0.7rem 1.1rem" }}>Cancel</button>
          <button
            type="button"
            disabled={busy || !valid}
            onClick={async () => {
              setBusy(true);
              const ok = await onCreate({
                customerName: name, customerBusiness: business, customerGstin: gstin, customerPhone: phone, customerEmail: email, customerAddress: address,
                items: parsed, gstPercent: settings.defaultGst, gstMode: mode, paymentMode: payMode, paymentRef: payRef, issueDate: issue, dueDate: due, notes,
              });
              if (!ok) setBusy(false);
            }}
            style={{ border: "none", borderRadius: 14, padding: "0.75rem 1.6rem", background: "linear-gradient(135deg,#F59E0B,#D97706)", color: C.ink, fontWeight: 800, fontSize: "0.95rem", cursor: valid ? "pointer" : "not-allowed", opacity: valid ? 1 : 0.5, fontFamily: "inherit", boxShadow: "0 6px 16px rgba(217,119,6,0.3)" }}
          >
            {busy ? (e ? "Saving…" : "Creating…") : e ? "✓ Save changes" : "✦ Create"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ExpenseModal({ onClose, onSave }: { onClose: () => void; onSave: (p: Record<string, unknown>) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [date, setDate] = useState(dayStr(Date.now()));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = title.trim() && Number(amount) > 0;
  return (
    <Modal title="Add Expense" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label className="ifl-field" style={mfield}><span style={mlabel}>What was it for? *</span><input style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus /></label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="ifl-field" style={mfield}><span style={mlabel}>Amount (₹) *</span><input style={inputStyle} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} /></label>
          <label className="ifl-field" style={mfield}><span style={mlabel}>Date</span><input type="date" style={inputStyle} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <label className="ifl-field" style={mfield}>
          <span style={mlabel}>Category</span>
          <select style={{ ...inputStyle, appearance: "auto" }} value={category} onChange={(e) => setCategory(e.target.value)}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="ifl-field" style={mfield}><span style={mlabel}>Note (optional)</span><input style={inputStyle} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></label>
        <button
          type="button"
          disabled={busy || !valid}
          onClick={async () => {
            setBusy(true);
            const ok = await onSave({ title, amount: Number(amount), category, date, note });
            if (!ok) setBusy(false);
          }}
          style={{ border: "none", borderRadius: 14, padding: "0.85rem", background: "linear-gradient(135deg,#F59E0B,#D97706)", color: C.ink, fontWeight: 800, fontSize: "0.92rem", cursor: "pointer", opacity: valid ? 1 : 0.5, fontFamily: "inherit" }}
        >
          {busy ? "Saving…" : "Add Expense"}
        </button>
      </div>
    </Modal>
  );
}
