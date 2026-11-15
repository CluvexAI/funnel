"use client";

// Where Stripe / PayPal send the buyer back to. It confirms the payment with the server, then opens the download page.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

function Return() {
  const q = useSearchParams();
  const [message, setMessage] = useState("Confirming your payment…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const product = q.get("p") ?? "";
    const order = q.get("o") ?? "";
    const sessionId = q.get("session_id");
    const paypal = q.get("paypal") === "1" ? q.get("token") : null;
    if (q.get("cancelled") || !product || !order || (!sessionId && !paypal)) { setFailed(true); setMessage("The payment was cancelled. You were not charged."); return; }
    let live = true;
    fetch(`/api/dp/${encodeURIComponent(product)}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(sessionId ? { action: "confirm", orderId: order, sessionId } : { action: "paypal-confirm", orderId: order, paypalOrderId: paypal }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!live) return;
        if (d.ok && typeof d.downloadPath === "string") window.location.replace(d.downloadPath);
        else { setFailed(true); setMessage(String(d.error ?? "We couldn't confirm the payment. If you were charged, contact the seller.")); }
      })
      .catch(() => { if (live) { setFailed(true); setMessage("Couldn't reach the server. If you were charged, contact the seller."); } });
    return () => { live = false; };
  }, [q]);

  return (
    <div style={{ minHeight: "100vh", background: "radial-gradient(circle at 50% -10%,#1b1440,#07060f 60%)", color: "#f3f2ff", display: "grid", placeItems: "center", padding: 16, fontFamily: "system-ui,-apple-system,Segoe UI,sans-serif" }}>
      <div style={{ maxWidth: 440, textAlign: "center" }}>
        <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>{failed ? "Payment not completed" : "One moment…"}</h1>
        <p style={{ color: "#c9c8e0", margin: 0 }}>{message}</p>
        {failed ? <p style={{ marginTop: 14 }}><button type="button" onClick={() => window.history.go(-2)} style={{ background: "none", border: "1px solid rgba(255,255,255,.2)", color: "#f3f2ff", borderRadius: 10, padding: "9px 16px", cursor: "pointer" }}>Go back</button></p> : null}
      </div>
    </div>
  );
}

export default function DigitalReturnPage() {
  return <Suspense fallback={null}><Return /></Suspense>;
}
