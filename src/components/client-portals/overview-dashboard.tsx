"use client";

// Owner dashboard → Overview. Welcome banner, Smart Insights, install card,
// headline numbers, payment/invoice status, order status, top customers,
// recent orders and quick links. Numbers come from the workspace (orders,
// customers) and the invoice book (collected / outstanding) — nothing invented.

import { useEffect, useMemo, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { appApkUrl, fetchInvoicing, type WorkspaceResponse } from "./api";
import { InstallGuide, promptInstall, useInstallState } from "./pwa-install";
import { balanceOf } from "@/lib/client-portals/invoicing";
import type { PortalInvoice } from "@/lib/client-portals/types";

type Workspace = WorkspaceResponse["workspace"];
export type OverviewGo = "Store" | "Customers" | "Paid Ads" | "Review" | "Invoice";

const INK = "#0F172A";
const SUB = "#64748B";
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

const soft: React.CSSProperties = {
  background: "#fff",
  border: `1.5px solid ${INK}`,
  borderRadius: 24,
  boxShadow: "0 14px 28px rgba(15,23,42,0.18)",
};

function Svg({ children, size = 20 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}
const P = {
  rupee: <path d="M7 5h10M7 9h10M9 5c5 0 6 8-3 8h-1l8 7" />,
  bag: <><path d="M5 8h14l-1 12H6z" /><path d="M9 8a3 3 0 0 1 6 0" /></>,
  spark: <path d="M12 3l1.800 4.700L18.500 9l-4.700 1.800L12 15.500l-1.800-4.700L5.500 9l4.700-1.300zM19 15l.8 2.200L22 18l-2.200.8L19 21l-.8-2.200L16 18l2.200-.8z" />,
  users: <><circle cx="9" cy="8" r="3.500" /><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 7M21.500 20a6.500 6.500 0 0 0-4-6" /></>,
  bell: <><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  wallet: <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M16 13h2M3 10h18M6 6l9-3" /></>,
  box: <><path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z" /><path d="M4 7.500 12 12l8-4.500M12 12v9" /></>,
  trend: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  bulb: <><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.500c.7.700 1 1.500 1 2.500h6c0-1 .3-1.800 1-2.500A6 6 0 0 0 12 3z" /></>,
  phone: <><rect x="7" y="2" width="10" height="20" rx="2.500" /><path d="M11 18h2" /></>,
  download: <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  mega: <><path d="M3 11v3a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M16 8a5 5 0 0 1 0 8" /></>,
  star: <path d="m12 3 2.800 5.800 6.200.9-4.500 4.400 1.100 6.200L12 17.300 6.400 20.300l1.100-6.200L3 9.700l6.200-.9z" />,
  doc: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
};

const STATUS: Record<string, { label: string; color: string }> = {
  new: { label: "New", color: "#FACC15" },
  confirmed: { label: "Confirmed", color: "#60A5FA" },
  preparing: { label: "Preparing", color: "#F97316" },
  ready: { label: "Ready", color: "#A78BFA" },
  delivered: { label: "Delivered", color: "#22C55E" },
  cancelled: { label: "Cancelled", color: "#F87171" },
};

export function OverviewDashboard({ workspace, go }: { workspace: Workspace; go: (t: OverviewGo) => void }) {
  const slug = workspace.portal.slug;
  const businessName = workspace.portal.businessName || "Your Store";
  const firstName = businessName.trim().split(/\s+/)[0].toUpperCase() || "THERE";
  const [invoices, setInvoices] = useState<PortalInvoice[]>([]);
  const [guide, setGuide] = useState(false);
  const install = useInstallState();

  useEffect(() => {
    let live = true;
    fetchInvoicing(slug)
      .then((s) => live && setInvoices(s.invoices))
      .catch(() => undefined); // overview still works without the invoice book
    return () => {
      live = false;
    };
  }, [slug]);

  const orders = workspace.orders;
  const live = orders.filter((o) => o.status !== "cancelled");
  const m = useMemo(() => {
    const collected = invoices.reduce((s, i) => s + Math.min(i.paidAmount, i.total), 0);
    const outstanding = invoices.reduce((s, i) => s + balanceOf(i), 0);
    const billed = collected + outstanding;
    const byStatus: Record<string, number> = {};
    for (const o of orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
    const spend = new Map<string, { name: string; orders: number; total: number }>();
    for (const o of live) {
      const key = o.customerId ?? `walk-${o.customerName}`;
      const cur = spend.get(key) ?? { name: o.customerName || "Customer", orders: 0, total: 0 };
      cur.orders += 1;
      cur.total += o.total;
      spend.set(key, cur);
    }
    return {
      collected,
      outstanding,
      pct: billed > 0 ? Math.round((collected / billed) * 100) : 0,
      byStatus,
      top: [...spend.values()].sort((a, b) => b.total - a.total).slice(0, 5),
      recent: [...orders].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5),
      approvals: live.filter((o) => o.paymentStatus === "pending" && o.paymentMethod !== "cod").length,
    };
  }, [invoices, orders, live]);

  async function onInstall() {
    if (install.installed) {
      toast("The dashboard is already installed on this device.", "info");
      return;
    }
    const r = await promptInstall();
    if (r === "accepted") toast("Installing app…", "success");
    else if (r === "unavailable") setGuide(true);
  }

  const totalSales = workspace.revenue.total;
  const R = 46;
  const C = 2 * Math.PI * R;

  const tile = (bg: string, fg: string, icon: React.ReactNode, value: string, label: string) => (
    <div style={{ background: bg, color: fg, border: `3px solid ${INK}`, boxShadow: `8px 8px 0 ${INK}`, padding: "1.2rem 1.3rem", minHeight: 150 }}>
      <span style={{ width: 44, height: 44, border: `2px solid ${fg}`, display: "grid", placeItems: "center", opacity: 0.95 }}><Svg size={22}>{icon}</Svg></span>
      <div style={{ fontSize: "2.1rem", fontWeight: 800, marginTop: 14, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: "0.74rem", fontWeight: 800, letterSpacing: "0.04em", marginTop: 4 }}>{label}</div>
    </div>
  );
  const mini = (bg: string, fg: string, icon: React.ReactNode, value: string, label: string) => (
    <div style={{ ...soft, borderRadius: 20, padding: "0.8rem 1rem", display: "flex", alignItems: "center", gap: 12, boxShadow: "0 8px 18px rgba(15,23,42,0.14)" }}>
      <span style={{ width: 40, height: 40, borderRadius: 12, background: bg, color: fg, display: "grid", placeItems: "center", flexShrink: 0 }}><Svg size={20}>{icon}</Svg></span>
      <div><div style={{ fontWeight: 800, fontSize: "1.05rem" }}>{value}</div><div style={{ fontSize: "0.72rem", color: SUB }}>{label}</div></div>
    </div>
  );
  const head = (bg: string, icon: React.ReactNode, title: string, link?: React.ReactNode) => (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <span style={{ width: 36, height: 36, borderRadius: 12, background: bg, color: "#fff", display: "grid", placeItems: "center" }}><Svg size={18}>{icon}</Svg></span>
      <div style={{ fontWeight: 700, flex: 1 }}>{title}</div>
      {link}
    </div>
  );
  const empty = (icon: React.ReactNode, tint: string, fg: string, title: string, sub: string) => (
    <div style={{ textAlign: "center", padding: "1.6rem 0 1rem" }}>
      <span style={{ width: 50, height: 50, borderRadius: 16, background: tint, color: fg, display: "inline-grid", placeItems: "center" }}><Svg size={24}>{icon}</Svg></span>
      <div style={{ fontWeight: 700, marginTop: 12 }}>{title}</div>
      <div style={{ fontSize: "0.78rem", color: SUB, marginTop: 4 }}>{sub}</div>
    </div>
  );
  const linkBtn = (text: string, to: OverviewGo) => (
    <button type="button" onClick={() => go(to)} style={{ background: "none", border: "none", color: "#2563EB", fontWeight: 700, fontSize: "0.78rem", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4, fontFamily: "inherit" }}>
      {text} <Svg size={13}>{P.arrow}</Svg>
    </button>
  );

  return (
    <div style={{ color: INK }}>
      <style>{`
        .ovw-4{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;padding-right:8px}
        .ovw-3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
        .ovw-2{display:grid;grid-template-columns:1fr 1fr;gap:20px}
        @media(max-width:980px){.ovw-4{grid-template-columns:1fr 1fr}.ovw-3{grid-template-columns:1fr}}
        @media(max-width:760px){.ovw-2{grid-template-columns:1fr}.ovw-q{grid-template-columns:1fr 1fr!important}}
      `}</style>

      {/* Welcome banner */}
      <div style={{ background: "linear-gradient(120deg,#2563EB,#1D4ED8)", border: `3px solid ${INK}`, boxShadow: `8px 8px 0 ${INK}`, color: "#fff", padding: "1.7rem 2rem", marginRight: 8 }}>
        <div style={{ fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.22em", color: "#BFDBFE" }}>DASHBOARD</div>
        <h2 style={{ margin: "10px 0 6px", fontSize: "clamp(1.6rem, 4vw, 2.2rem)", fontWeight: 800, letterSpacing: "-0.01em", textTransform: "uppercase", overflowWrap: "anywhere" }}>Welcome back, {firstName}! 👋</h2>
        <p style={{ margin: 0, color: "#DBEAFE", fontSize: "0.95rem" }}>Here&apos;s what&apos;s happening with {businessName} today.</p>
        <div style={{ border: "2px solid rgba(255,255,255,0.85)", background: "rgba(255,255,255,0.08)", padding: "1rem 1.3rem", marginTop: "1.7rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", fontSize: "0.88rem", fontWeight: 700 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Svg size={16}>{P.trend}</Svg> Payments collected</span>
            <span style={{ fontSize: "0.74rem", color: "#DBEAFE" }}>{invoices.length === 0 ? "No invoices yet" : `${invoices.length} invoice${invoices.length === 1 ? "" : "s"}`}</span>
          </div>
          <div style={{ height: 8, borderRadius: 99, background: "rgba(255,255,255,0.28)", margin: "14px 0 10px", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${m.pct}%`, background: "#fff", borderRadius: 99, transition: "width .4s ease" }} />
          </div>
          <div style={{ fontSize: "0.78rem", fontWeight: 700 }}>{inr(m.collected)} collected</div>
        </div>
      </div>

      {/* Smart insights */}
      <div style={{ ...soft, padding: "1.2rem 1.4rem", marginTop: 26 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 40, height: 40, borderRadius: 14, background: "#2563EB", color: "#fff", display: "grid", placeItems: "center" }}><Svg>{P.spark}</Svg></span>
          <div>
            <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>Smart Insights <span style={{ background: "#2563EB", color: "#fff", fontSize: "0.58rem", fontWeight: 800, padding: "2px 7px", borderRadius: 99, marginLeft: 4, verticalAlign: "middle" }}>AI</span></div>
            <div style={{ fontSize: "0.78rem", color: SUB }}>Personalized takeaways from your latest activity</div>
          </div>
        </div>
        <div style={{ background: "#FEF7E6", border: `1.5px solid ${INK}`, borderRadius: 18, padding: "1rem 1.2rem", marginTop: 14, display: "flex", gap: 14 }}>
          <span style={{ width: 38, height: 38, borderRadius: 12, background: "#2563EB", color: "#fff", display: "grid", placeItems: "center", flexShrink: 0 }}><Svg size={18}>{P.bulb}</Svg></span>
          <div>
            {(() => {
              const tip = insight(workspace, invoices, m.outstanding);
              return (
                <>
                  <div style={{ fontWeight: 700 }}>{tip.title}</div>
                  <div style={{ fontSize: "0.8rem", color: SUB, marginTop: 4, lineHeight: 1.5 }}>{tip.body}</div>
                  <button type="button" onClick={() => go(tip.to)} style={{ background: "none", border: "none", color: "#2563EB", fontWeight: 700, fontSize: "0.8rem", cursor: "pointer", padding: 0, marginTop: 8, fontFamily: "inherit" }}>{tip.cta} →</button>
                </>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Install */}
      <div style={{ ...soft, padding: "1.1rem 1.4rem", marginTop: 22, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <span style={{ width: 48, height: 48, borderRadius: 16, background: "#2563EB", color: "#fff", display: "grid", placeItems: "center", flexShrink: 0 }}><Svg size={24}>{P.phone}</Svg></span>
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>Install {businessName} on your phone</div>
          <div style={{ fontSize: "0.85rem", color: SUB, marginTop: 3 }}>Add this dashboard to your home screen for one-tap access — works like a real app, no app store needed.</div>
        </div>
        <button type="button" onClick={() => void onInstall()} style={{ background: "#2563EB", color: "#fff", border: "none", borderRadius: 999, padding: "0.7rem 1.4rem", fontWeight: 700, fontSize: "0.88rem", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8, fontFamily: "inherit", boxShadow: "0 8px 18px rgba(37,99,235,0.35)" }}>
          <Svg size={16}>{P.download}</Svg> {install.installed ? "Installed" : "Install App"}
        </button>
      </div>

      {/* Headline tiles */}
      <div className="ovw-4" style={{ marginTop: 22 }}>
        {tile("#E11D48", "#fff", P.rupee, inr(totalSales), "TOTAL SALES")}
        {tile("#2563EB", "#fff", P.bag, String(workspace.revenue.orders), "TOTAL ORDERS")}
        {tile("#FACC15", INK, P.spark, String(m.byStatus.new ?? 0), "NEW ORDERS")}
        {tile("#111111", "#FACC15", P.users, String(workspace.customers.length), "CUSTOMERS")}
      </div>

      <div className="ovw-3" style={{ marginTop: 18 }}>
        {mini("#FEF3C7", "#EAB308", P.bell, String(m.approvals), "Payment approvals")}
        {mini("#FFE4E6", "#E11D48", P.wallet, inr(m.outstanding), "Amount due")}
        {mini("#DBEAFE", "#2563EB", P.rupee, inr(m.collected), "Collected")}
      </div>

      {/* Order status + payments */}
      <div className="ovw-2" style={{ marginTop: 20 }}>
        <div style={{ ...soft, padding: "1.2rem 1.4rem", minHeight: 270 }}>
          {head("#7C6BF2", P.box, "Order status")}
          {orders.length === 0 ? empty(P.box, "#EEEBFF", "#7C6BF2", "No orders yet", "Order status will show here once orders arrive.") : (
            <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
              {Object.entries(STATUS).map(([k, s]) => {
                const n = m.byStatus[k] ?? 0;
                return (
                  <div key={k} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.82rem" }}>
                    <span style={{ width: 84, color: "#475569" }}>{s.label}</span>
                    <div style={{ flex: 1, height: 10, borderRadius: 99, background: "#F1F5F9", overflow: "hidden" }}><div style={{ width: `${(n / orders.length) * 100}%`, height: "100%", background: s.color }} /></div>
                    <b style={{ width: 24, textAlign: "right" }}>{n}</b>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div style={{ ...soft, padding: "1.2rem 1.4rem", minHeight: 270 }}>
          {head("#16A34A", P.wallet, "Payments collected")}
          <div style={{ display: "flex", alignItems: "center", gap: 26, flexWrap: "wrap", marginTop: 22, justifyContent: "center" }}>
            <div style={{ position: "relative", width: 120, height: 120 }} role="img" aria-label={`${m.pct}% of billed amount collected`}>
              <svg width="120" height="120" viewBox="0 0 120 120">
                <circle cx="60" cy="60" r={R} fill="none" stroke="#F5EBCF" strokeWidth="13" />
                <circle cx="60" cy="60" r={R} fill="none" stroke="#16A34A" strokeWidth="13" strokeLinecap="round" strokeDasharray={`${(m.pct / 100) * C} ${C}`} transform="rotate(-90 60 60)" />
              </svg>
              <div style={{ position: "absolute", inset: 0, display: "grid", placeContent: "center", textAlign: "center" }}>
                <div style={{ fontSize: "1.5rem", fontWeight: 800, lineHeight: 1 }}>{m.pct}%</div>
                <div style={{ fontSize: "0.56rem", letterSpacing: "0.1em", color: SUB, marginTop: 3 }}>COLLECTED</div>
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: "1.2rem", color: "#16A34A" }}>{inr(m.collected)}</div>
              <div style={{ fontSize: "0.74rem", color: SUB }}>Collected so far</div>
              <div style={{ fontWeight: 800, fontSize: "1.2rem", marginTop: 10 }}>{inr(m.outstanding)}</div>
              <div style={{ fontSize: "0.74rem", color: SUB }}>Still outstanding</div>
            </div>
          </div>
        </div>
      </div>

      {/* Top customers + recent orders */}
      <div className="ovw-2" style={{ marginTop: 20 }}>
        <div style={{ ...soft, padding: "1.2rem 1.4rem", minHeight: 260 }}>
          {head("#7C6BF2", P.users, "Top customers", linkBtn("View all", "Customers"))}
          {m.top.length === 0 ? empty(P.users, "#F1ECFF", "#7C6BF2", "No customers yet", "Customer data builds from your orders.") : (
            <div style={{ marginTop: 14 }}>
              {m.top.map((c, i) => (
                <div key={`${c.name}-${i}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "0.6rem 0", borderTop: i ? "1px solid #F1F5F9" : "none" }}>
                  <span style={{ width: 34, height: 34, borderRadius: "50%", background: "#EEEBFF", color: "#6D5BE3", display: "grid", placeItems: "center", fontWeight: 800, fontSize: "0.82rem", flexShrink: 0 }}>{c.name.charAt(0).toUpperCase()}</span>
                  <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700, fontSize: "0.88rem", overflowWrap: "anywhere" }}>{c.name}</div><div style={{ fontSize: "0.7rem", color: SUB }}>{c.orders} order{c.orders === 1 ? "" : "s"}</div></div>
                  <b>{inr(c.total)}</b>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ ...soft, padding: "1.2rem 1.4rem", minHeight: 260 }}>
          {head("#6366F1", P.bag, "Recent orders", linkBtn("View", "Customers"))}
          {m.recent.length === 0 ? empty(P.bag, "#EEF0FF", "#6366F1", "No orders yet", "New website orders will appear here.") : (
            <div style={{ marginTop: 14 }}>
              {m.recent.map((o, i) => {
                const st = STATUS[o.status] ?? STATUS.new;
                return (
                  <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "0.6rem 0", borderTop: i ? "1px solid #F1F5F9" : "none" }}>
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: st.color, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700, fontSize: "0.88rem", overflowWrap: "anywhere" }}>{o.customerName || "Customer"}</div><div style={{ fontSize: "0.7rem", color: SUB }}>{st.label} · {new Date(o.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</div></div>
                    <b>{inr(o.total)}</b>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Quick links */}
      <div className="ovw-4 ovw-q" style={{ marginTop: 20, paddingRight: 0, gap: 16 }}>
        {([
          ["Store", "#6366F1", P.globe, "Store"],
          ["Paid Ads", "#EC4899", P.mega, "Paid Ads"],
          ["Reviews", "#22C55E", P.star, "Review"],
          ["Invoices", "#F59E0B", P.doc, "Invoice"],
        ] as [string, string, React.ReactNode, OverviewGo][]).map(([label, c, ic, to]) => (
          <button key={label} type="button" onClick={() => go(to)} style={{ ...soft, borderRadius: 22, padding: "1.1rem 0.6rem 0.9rem", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, fontFamily: "inherit", fontWeight: 700, fontSize: "0.82rem", color: INK, boxShadow: "0 8px 18px rgba(15,23,42,0.14)" }}>
            <span style={{ width: 46, height: 46, borderRadius: 15, background: c, color: "#fff", display: "grid", placeItems: "center" }}><Svg size={22}>{ic}</Svg></span>
            {label}
          </button>
        ))}
      </div>

      {guide ? <InstallGuide name={businessName} apkUrl={appApkUrl(slug)} onClose={() => setGuide(false)} /> : null}
    </div>
  );
}

/** One honest, rule-based tip from real numbers (not a model call). */
function insight(ws: Workspace, invoices: PortalInvoice[], outstanding: number): { title: string; body: string; cta: string; to: OverviewGo } {
  const now = Date.now();
  const overdue = invoices.filter((i) => i.paidAmount < i.total && i.dueDate < now);
  if (overdue.length > 0) {
    const sum = overdue.reduce((s, i) => s + balanceOf(i), 0);
    return { title: `${overdue.length} overdue invoice${overdue.length === 1 ? "" : "s"} — ${inr(sum)} waiting`, body: "Send a friendly WhatsApp reminder today — most late payments come in within a day of a nudge.", cta: "Send reminders", to: "Invoice" };
  }
  const fresh = ws.orders.filter((o) => o.status === "new").length;
  if (fresh > 0) return { title: `${fresh} new order${fresh === 1 ? "" : "s"} waiting`, body: "Confirm new orders quickly — customers who hear back within minutes are far more likely to order again.", cta: "Open orders", to: "Customers" };
  if (outstanding > 0) return { title: `${inr(outstanding)} still to collect`, body: "Open your invoices to record payments as they arrive and keep your books accurate.", cta: "View invoices", to: "Invoice" };
  if (ws.orders.length === 0) return { title: "Your insights will appear here", body: "Share your shop link to get your first order — the more activity you get, the smarter your tips become.", cta: "Open your store", to: "Store" };
  return { title: "You're all caught up", body: "No pending orders or unpaid invoices. A good moment to share your shop link or run a new offer.", cta: "Open your store", to: "Store" };
}
