"use client";

// The seller's digital product orders: who bought what, and Resend link / Mark refunded.
import { useCallback, useEffect, useState } from "react";
import { CURRENCY_SYMBOL } from "@/lib/payments/shared";
import type { SellerOrder } from "@/lib/digital-products/shared";
import { confirmDialog } from "@/components/ui/dialogs";

const money = (n: number, c: string) => `${CURRENCY_SYMBOL[c] ?? `${c} `}${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const BADGE: Record<string, string> = { paid: "badge-success", pending: "badge-warning", refunded: "badge-neutral", failed: "badge-danger" };

export function OrdersTable() {
  const [orders, setOrders] = useState<SellerOrder[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    fetch("/api/digital-products/orders", { cache: "no-store" }).then((r) => r.json())
      .then((d) => { if (d.ok) setOrders(d.orders); else setError(String(d.error ?? "Could not load orders.")); })
      .catch(() => setError("Could not load orders."));
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (id: string, action: "refund" | "resend" | "mark-paid" | "reject") => {
    if (action === "reject" && !(await confirmDialog("Reject this UPI order? Do this only if the money never arrived."))) return;
    if (action === "mark-paid" && !(await confirmDialog("Confirm that you received this payment in your UPI account? The buyer's download link is emailed straight away."))) return;
    if (action === "refund" && !(await confirmDialog("Mark this order refunded? The buyer's download link stops working. Refund the money in your payment gateway too."))) return;
    setNote("");
    const r = await fetch(`/api/digital-products/orders/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) }).then((x) => x.json()).catch(() => ({ ok: false, error: "Couldn't reach the server." }));
    setNote(r.ok ? (action === "resend" ? "Link emailed to the buyer." : action === "mark-paid" ? (r.emailed === false ? "Marked paid. The email couldn't be sent: use Resend link." : "Marked paid. The download link was emailed to the buyer.") : action === "reject" ? "Order rejected." : "Marked refunded.") : String(r.error ?? "Something went wrong."));
    load();
  };

  if (error) return <div className="card" role="alert">{error}</div>;
  if (orders === null) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;
  const paid = orders.filter((o) => o.status === "paid");
  if (!orders.length) return <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}><h2 style={{ fontSize: "1rem", fontWeight: 700 }}>No orders yet</h2><p style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>Orders appear here when a visitor buys a product from one of your landing pages.</p></div>;
  const revenue = paid.reduce<Record<string, number>>((m, o) => ({ ...m, [o.currency]: (m[o.currency] ?? 0) + o.amount }), {});

  return (
    <div style={{ display: "grid", gap: "0.8rem" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "0.75rem" }}>
        <div className="metric-card"><div className="metric-value" style={{ fontSize: "1.4rem" }}>{paid.length}</div><div className="metric-label">Paid orders</div></div>
        <div className="metric-card"><div className="metric-value" style={{ fontSize: "1.4rem" }}>{Object.entries(revenue).map(([c, n]) => money(n, c)).join(" · ") || money(0, "INR")}</div><div className="metric-label">Sales</div></div>
      </div>
      {note ? <div className="card" role="status" style={{ fontSize: "0.82rem" }}>{note}</div> : null}
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
          <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}>{["Date", "Buyer", "Product", "Amount", "Status", "Downloads", ""].map((h) => <th key={h} style={{ padding: "10px 12px", fontWeight: 600 }}>{h}</th>)}</tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{new Date(o.createdAt).toLocaleDateString("en-IN")}</td>
                <td style={{ padding: "10px 12px" }}>{o.buyerName}<div style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>{o.buyerEmail}</div>{o.buyerPhone ? <div style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>{o.buyerPhone}</div> : null}</td>
                <td style={{ padding: "10px 12px" }}>{o.titleSnapshot}{o.buyerRef ? <div style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>UPI ref: {o.buyerRef}</div> : null}{o.pageKey ? <div style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>from /f/{o.pageKey}</div> : null}</td>
                <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{money(o.amount, o.currency)}<div style={{ color: "var(--text-muted)", fontSize: "0.7rem", textTransform: "uppercase" }}>{o.gateway}</div></td>
                <td style={{ padding: "10px 12px" }}><span className={`badge ${BADGE[o.status] ?? "badge-neutral"}`} style={{ fontSize: "0.66rem" }}>{o.status}</span></td>
                <td style={{ padding: "10px 12px" }}>{o.downloads}</td>
                <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                  {o.status === "pending" && o.gateway === "upi" ? <>
                    <button type="button" className="btn-primary" style={{ fontSize: "0.74rem" }} onClick={() => void act(o.id, "mark-paid")}>Mark paid</button>
                    <button type="button" className="btn-ghost" style={{ fontSize: "0.74rem", color: "var(--red-400)" }} onClick={() => void act(o.id, "reject")}>Reject</button>
                  </> : null}
                  {o.status === "paid" ? <>
                    <button type="button" className="btn-ghost" style={{ fontSize: "0.74rem" }} onClick={() => void act(o.id, "resend")}>Resend link</button>
                    <button type="button" className="btn-ghost" style={{ fontSize: "0.74rem", color: "var(--red-400)" }} onClick={() => void act(o.id, "refund")}>Mark refunded</button>
                  </> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
