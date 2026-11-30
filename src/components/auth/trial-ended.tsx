"use client";

/**
 * "Free Trial Ended" — the only screen a reseller sees once their trial (or paid year) has run out. The block is
 * automatic (lib/auth/account-state.ts); an admin lifts it from Control Center → Accounts → Extend trial / Mark paid,
 * after which this page sends the reseller straight back to the dashboard.
 */

import { useEffect, useState } from "react";
import { SubscriptionPay } from "@/components/billing/subscription-pay";
import { DEFAULT_COMMISSION_PLAN } from "@/components/reselling/store";

type Me = { user: { kind: string; accountState: string | null; trialEndsAt: number | null; paidUntil: number | null } | null };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const k = (n: number) => `₹${Math.round(n / 1000)}K`;

export function TrialEnded() {
  const [me, setMe] = useState<Me["user"] | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json() as Promise<Me>)
      .then((d) => {
        if (cancelled) return;
        const u = d.user;
        // Not signed in, not a reseller, or no longer expired (an admin extended it): nothing to show here.
        if (!u) window.location.replace("/reseller/login");
        else if (u.kind !== "reseller" || u.accountState !== "expired") window.location.replace("/");
        else setMe(u);
      })
      .catch(() => {
        if (!cancelled) setMe(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function signOut() {
    setLeaving(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    } finally {
      window.location.assign("/reseller/login");
    }
  }

  if (me === undefined) return <div style={{ minHeight: "100vh", background: "#07051A" }} />;
  if (me === null) {
    return (
      <Shell>
        <p style={{ color: "#94A3B8", textAlign: "center" }}>Couldn&apos;t check your account. Reload the page and try again.</p>
      </Shell>
    );
  }

  const plan = DEFAULT_COMMISSION_PLAN;
  const wasPaid = me.paidUntil != null;
  const title = wasPaid ? "Plan Expired" : "Free Trial Ended";
  const body = wasPaid
    ? `Your Premium Plan has expired. Renew the ${inr(plan.saleAmount)} Premium Plan to continue earning.`
    : `Your 15-day free trial has ended. Upgrade to the ${inr(plan.saleAmount)} Premium Plan to continue earning.`;
  const cta = `${wasPaid ? "Renew" : "Upgrade"} to ${inr(plan.saleAmount)} Premium`;

  return (
    <Shell>
      <div style={{ display: "grid", placeItems: "center", marginBottom: 22 }}>
        <div aria-hidden="true" style={{ width: 72, height: 72, borderRadius: 20, background: "linear-gradient(145deg, #2A1B1A, #1A1216)", border: "1px solid rgba(245,158,11,0.35)", display: "grid", placeItems: "center", fontSize: "2.2rem", boxShadow: "0 10px 30px rgba(0,0,0,0.4)" }}>
          🚀
        </div>
      </div>
      <h1 style={{ margin: 0, textAlign: "center", fontSize: "1.55rem", fontWeight: 900, color: "#FFFFFF", letterSpacing: "0.01em" }}>{title}</h1>
      <div style={{ display: "grid", placeItems: "center", margin: "14px 0 16px" }}>
        <span style={{ fontSize: "0.72rem", fontWeight: 800, color: "#FB7185", background: "rgba(244,63,94,0.12)", border: "1px solid rgba(244,63,94,0.35)", borderRadius: 9999, padding: "0.42rem 1rem" }}>{title}</span>
      </div>
      <p style={{ margin: "0 0 26px", textAlign: "center", fontSize: "0.86rem", color: "#64748B", lineHeight: 1.7 }}>{body}</p>

      <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(245,158,11,0.22)", borderRadius: 14, padding: "1.1rem 1.15rem", marginBottom: 22 }}>
        <div style={{ fontSize: "0.74rem", fontWeight: 800, letterSpacing: "0.04em", color: "#F59E0B", textTransform: "uppercase", marginBottom: 12 }}>{inr(plan.saleAmount)} Premium Plan includes</div>
        {[
          "365 days full access",
          `Earn ${inr(plan.resellerKeep)} commission per ${k(plan.saleAmount)} client`,
          "Complete reselling dashboard",
          "Priority support",
        ].map((line) => (
          <div key={line} style={{ display: "flex", gap: 10, fontSize: "0.82rem", color: "#CBD5E1", padding: "0.22rem 0" }}>
            <span aria-hidden="true" style={{ color: "#F59E0B", fontWeight: 800 }}>✓</span>
            {line}
          </div>
        ))}
      </div>

      {/* Pay the platform directly. Shown only once an admin has set the membership price (the server decides); the account unlocks as soon as the payment is verified. */}
      <div style={{ marginBottom: 14 }}>
        <SubscriptionPay purpose="reseller" returnTo="trial-ended" hideIfUnavailable title={wasPaid ? "Renew your membership" : "Upgrade your membership"} onPaid={() => window.setTimeout(() => window.location.replace("/"), 1600)} />
      </div>

      <a
        href="/support"
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, width: "100%", boxSizing: "border-box", textDecoration: "none", background: "linear-gradient(135deg, #F59E0B, #D97706)", color: "#FFFFFF", borderRadius: 12, padding: "0.95rem 1rem", fontSize: "0.92rem", fontWeight: 800, boxShadow: "0 8px 26px rgba(245,158,11,0.3)" }}
      >
        <span aria-hidden="true">☆</span> {cta}
      </a>
      <button
        type="button"
        onClick={() => void signOut()}
        disabled={leaving}
        style={{ display: "block", width: "100%", marginTop: 12, background: "rgba(244,63,94,0.08)", border: "1px solid rgba(244,63,94,0.28)", color: "#FB7185", borderRadius: 12, padding: "0.95rem 1rem", fontSize: "0.9rem", fontWeight: 800, cursor: leaving ? "default" : "pointer", opacity: leaving ? 0.7 : 1 }}
      >
        {leaving ? "Signing out…" : "Sign Out"}
      </button>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ minHeight: "100vh", background: "radial-gradient(120% 90% at 50% 0%, #120B33 0%, #07051A 55%, #050414 100%)", display: "grid", placeItems: "center", padding: "2rem 1.25rem", color: "#FFFFFF" }}>
      <div style={{ width: "100%", maxWidth: 420 }}>{children}</div>
    </main>
  );
}
