"use client";

// "Membership" on the Reselling page: the reseller's plan, when it ends, and a Pay / Renew button that goes to the PLATFORM's checkout.
// Only a reseller sees it (an admin has nothing to pay). The price comes from the server; see components/billing/subscription-pay.tsx.

import { useState } from "react";
import { useMe } from "@/components/auth/use-me";
import { SubscriptionPay } from "@/components/billing/subscription-pay";

const day = (t: number | null | undefined) => (t ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");

export function MembershipCard() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [rev, setRev] = useState(0);
  if (!me || me.kind !== "reseller" || !me.resellerId) return null;

  const state = me.accountState ?? "trial";
  const ends = state === "paid" ? me.paidUntil ?? null : me.trialEndsAt ?? null;
  const label = state === "paid" ? "Active membership" : state === "expired" ? "Membership ended" : state === "suspended" ? "Suspended" : "Free trial";
  const urlHasReturn = typeof window !== "undefined" && /[?&](sub_session|sub_paypal|sub_cancelled)=/.test(window.location.search);

  return (
    <section className="card animate-fade-up" style={{ marginBottom: "1.5rem" }} aria-label="Membership">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>Membership</h2>
          <p style={{ margin: "0.25rem 0 0", fontSize: "0.8rem", color: "var(--text-muted)" }}>
            {label}{ends ? ` · ${state === "paid" ? "renews by" : "ends"} ${day(ends)}` : ""}. Your membership is paid to the platform, not to your own payment accounts.
          </p>
        </div>
        {state !== "suspended" ? <button className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={() => setOpen((o) => !o)}>{open ? "Close" : state === "paid" ? "Renew membership" : "Pay for membership"}</button> : null}
      </div>
      {open || urlHasReturn ? (
        <div style={{ marginTop: "1rem" }}>
          <SubscriptionPay key={rev} purpose="reseller" returnTo="reselling" onPaid={() => { setRev((r) => r + 1); window.setTimeout(() => window.location.reload(), 1600); }} />
        </div>
      ) : null}
    </section>
  );
}
