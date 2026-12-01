"use client";

// Settings → Billing: everything a reseller pays the PLATFORM, in one place. (Settings → Payments is the opposite direction: the money the reseller's own
// customers pay them.) Four cards:
//   1. Reseller membership         renew it (the price and the Razorpay window come from the server: components/billing)
//   2. Client Portals              each portal's yearly subscription, with credits or card / UPI
//   3. White Label                 the yearly fee for each white-label client, from Build Credits (with a top-up when short)
//   4. Top up credits              one Build Credits balance for LinkedIn Outreach, AI Voice Agent and AI Video Creation
// Only a reseller sees it. Prices, balances and who may pay are all decided on the server.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useMe } from "@/components/auth/use-me";
import { RenewMembershipModal } from "@/components/billing/renew-modal";
import { SubscriptionPay } from "@/components/billing/subscription-pay";
import { listPortals, payPortal } from "@/components/client-portals/api";
import { BuyCreditsButtons, TopUpButton } from "@/components/credits/buy-credits";
import { CREDITS_CHANGED_EVENT, useCredits, type CreditsInfo } from "@/components/credits/use-credits";
import { Modal, toast } from "@/components/pipeline/ui";
import type { PortalCard } from "@/lib/client-portals/types";
import { OUTREACH_MIN_CREDITS } from "@/lib/credits/limits";

const DAY = 86_400_000;
const day = (t: number | null | undefined) => (t ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
const num = (n: number) => n.toLocaleString("en-IN");
const head: React.CSSProperties = { fontSize: "0.95rem", fontWeight: 700, margin: 0 };
const sub: React.CSSProperties = { margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--text-muted)" };
const row: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", padding: "0.6rem 0", borderTop: "1px solid var(--border)" };
const card: React.CSSProperties = { display: "grid", gap: "0.5rem" };

interface WlClient { id: string; businessName: string; clientName: string; status: string; daysLeft: number; termEnd: number | null; trialEndsAt: number }
interface WlOverview { credits: number; yearCredits: number }

const STATUS_LABEL: Record<string, string> = { trial: "Free trial", paid: "Paid", renewal_soon: "Renewal soon", frozen: "Frozen: not paid", blocked: "Blocked by the platform", paused: "Paused", archived: "Archived" };

export function BillingHub() {
  const me = useMe();
  const { info, refresh } = useCredits();
  if (!me || me.kind !== "reseller" || !me.resellerId || me.clientOf) return null;
  return (
    <div style={{ display: "grid", gap: "1.25rem", maxWidth: 860 }}>
      <MembershipPanel />
      <PortalsPanel info={info} onChanged={refresh} />
      <WhiteLabelPanel info={info} onChanged={refresh} />
      <TopUpPanel info={info} />
    </div>
  );
}

// ─── 1. Membership ───────────────────────────────────────────────────────────

function MembershipPanel() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  if (!me) return null;
  const state = me.accountState ?? "trial";
  const ends = state === "paid" ? me.paidUntil ?? null : me.trialEndsAt ?? null;
  const left = ends ? Math.ceil((ends - Date.now()) / DAY) : null;
  const label = state === "paid" ? "Active membership" : state === "expired" ? "Membership ended" : state === "suspended" ? "Suspended" : "Free trial";
  return (
    <section className="card animate-fade-up" style={card} aria-label="Reseller membership">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h2 style={head}>Reseller membership</h2>
          <p style={sub}>
            {label}{ends ? ` · ${state === "paid" ? "renews by" : "ends"} ${day(ends)}${left != null && left > 0 ? ` (${left} day${left === 1 ? "" : "s"} left)` : ""}` : ""}. Paid to the platform, not to your own payment accounts.
          </p>
        </div>
        {state !== "suspended" ? <button type="button" className="btn-primary" style={{ fontSize: "0.8rem" }} id="billing-renew-membership" onClick={() => setOpen(true)}>{state === "paid" ? "Renew membership" : "Pay for membership"}</button> : <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Contact support to reactivate.</span>}
      </div>
      {open ? <RenewMembershipModal onClose={() => setOpen(false)} /> : null}
    </section>
  );
}

// ─── 2. Client Portals ───────────────────────────────────────────────────────

function PortalsPanel({ info, onChanged }: { info: CreditsInfo | null | undefined; onChanged: () => void }) {
  const [portals, setPortals] = useState<PortalCard[] | null>(null);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState<PortalCard | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    listPortals().then((r) => { setPortals(r.portals.filter((p) => !p.storeOnly && p.displayState !== "deleted" && p.displayState !== "archived")); setError(""); })
      .catch(() => setError("Your client portals couldn't be loaded."));
  }, []);
  useEffect(() => { load(); }, [load]);

  const withCredits = async (p: PortalCard) => {
    setBusy(p.id);
    try { await payPortal(p.id); toast(`${p.businessName}: paid for another year.`, "success"); window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT)); onChanged(); load(); }
    catch (e) { toast(e instanceof Error ? e.message : "The payment didn't go through.", "error"); }
    setBusy("");
  };

  return (
    <section className="card animate-fade-up" style={card} aria-label="Client Portals payments">
      <div>
        <h2 style={head}>Client Portals</h2>
        <p style={sub}>The yearly subscription for each client portal. Pay with your Build Credits, or online by card / UPI.</p>
      </div>
      {error ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.8rem", margin: 0 }}>{error}</p> : null}
      {portals === null && !error ? <p style={sub}>Loading…</p> : null}
      {portals && portals.length === 0 ? <p style={sub}>You have no client portals yet. <Link href="/client-portals" style={{ color: "var(--accent-light)" }}>Open Client Portals</Link></p> : null}
      {(portals ?? []).map((p) => {
        const due = p.displayState === "due" || p.displayState === "frozen";
        const state = p.displayState === "due" ? "Payment due" : p.displayState === "frozen" ? "Frozen: pay to switch it on" : p.displayState === "paused" ? "Paused" : "Active";
        return (
          <div key={p.id} style={row}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{p.businessName}</div>
              <div style={{ fontSize: "0.74rem", color: due ? "var(--warning, #EAB308)" : "var(--text-muted)" }}>
                {state}{p.billing?.termEnd ? ` · ${due ? "was due" : "runs to"} ${day(p.billing.termEnd)}` : ""}{p.billing ? ` · ${num(p.billing.creditsAmount)} credits a year` : ""}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className={due ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.74rem" }} disabled={busy === p.id || !p.billing || (info?.credits != null && p.billing.creditsAmount > info.credits)} title={info?.credits != null && p.billing && p.billing.creditsAmount > info.credits ? "You don't have enough credits: top up below" : undefined} onClick={() => void withCredits(p)}>
                {busy === p.id ? "Paying…" : `Pay ${p.billing ? num(p.billing.creditsAmount) : ""} credits`}
              </button>
              <button type="button" className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => setPaying(p)}>Pay by card / UPI</button>
            </div>
          </div>
        );
      })}
      {paying ? (
        <Modal title="Pay with card / UPI" subtitle={paying.businessName} onClose={() => setPaying(null)} width={460}>
          <SubscriptionPay purpose="portal" portalId={paying.id} returnTo="portals" title={`${paying.businessName} subscription`} onPaid={() => { window.setTimeout(() => { setPaying(null); load(); }, 1600); }} />
        </Modal>
      ) : null}
    </section>
  );
}

// ─── 3. White Label ──────────────────────────────────────────────────────────

function WhiteLabelPanel({ info, onChanged }: { info: CreditsInfo | null | undefined; onChanged: () => void }) {
  const [state, setState] = useState<"loading" | "locked" | "ready" | "error">("loading");
  const [ov, setOv] = useState<WlOverview | null>(null);
  const [clients, setClients] = useState<WlClient[]>([]);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const o = (await (await fetch("/api/white-label/overview", { cache: "no-store" })).json()) as { ok?: boolean; enabled?: boolean; overview?: WlOverview };
      if (!o.ok || !o.enabled) { setState("locked"); return; }
      setOv(o.overview ?? null);
      const c = (await (await fetch("/api/white-label/clients", { cache: "no-store" })).json()) as { clients?: WlClient[] };
      setClients((c.clients ?? []).filter((x) => x.status !== "archived"));
      setState("ready");
    } catch { setState("error"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const fee = ov?.yearCredits ?? 1500;
  const balance = info?.credits ?? ov?.credits ?? 0;
  const pay = async (c: WlClient) => {
    setBusy(c.id);
    try {
      const res = await fetch(`/api/white-label/clients/${encodeURIComponent(c.id)}/pay`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || j.ok === false) toast(j.error ?? "The payment didn't go through.", "error");
      else { toast(`${c.businessName}: paid for a year.`, "success"); window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT)); onChanged(); await load(); }
    } catch { toast("The payment didn't go through.", "error"); }
    setBusy("");
  };

  return (
    <section className="card animate-fade-up" style={card} aria-label="White Label payments">
      <div>
        <h2 style={head}>White Label</h2>
        <p style={sub}>The yearly fee for each client account: {num(fee)} credits from your Build Credits. A new client is free for 30 days.</p>
      </div>
      {state === "loading" ? <p style={sub}>Loading…</p> : null}
      {state === "error" ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.8rem", margin: 0 }}>Your white-label clients couldn&apos;t be loaded.</p> : null}
      {state === "locked" ? <p style={sub}>Client Accounts (White Label) isn&apos;t switched on for your account. Ask support to turn it on.</p> : null}
      {state === "ready" ? (
        <>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", fontSize: "0.8rem" }}>
            <span>Your credits: <b>{num(balance)}</b>{balance < fee ? <span style={{ color: "var(--warning, #EAB308)" }}> · not enough for one client year</span> : null}</span>
            {balance < fee ? <BuyCreditsButtons info={info} /> : null}
          </div>
          {clients.length === 0 ? <p style={sub}>No clients yet. <Link href="/tool-library?tab=clients" style={{ color: "var(--accent-light)" }}>Add a client</Link></p> : null}
          {clients.map((c) => {
            const due = c.status === "trial" || c.status === "frozen" || c.status === "renewal_soon";
            return (
              <div key={c.id} style={row}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{c.businessName}</div>
                  <div style={{ fontSize: "0.74rem", color: c.status === "frozen" ? "var(--danger, #EF4444)" : "var(--text-muted)" }}>
                    {STATUS_LABEL[c.status] ?? c.status} · {c.status === "paid" || c.status === "renewal_soon" ? `runs to ${day(c.termEnd)}` : c.status === "trial" ? `trial ends ${day(c.trialEndsAt)}` : c.clientName}
                  </div>
                </div>
                {c.status === "paused" || c.status === "blocked" ? <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{c.status === "blocked" ? "Contact support" : "Paused"}</span> : (
                  <button type="button" className={due ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.74rem" }} disabled={busy === c.id || balance < fee} title={balance < fee ? "You don't have enough credits: top up first" : undefined} onClick={() => void pay(c)}>
                    {busy === c.id ? "Paying…" : `Pay ${num(fee)} credits · 1 year`}
                  </button>
                )}
              </div>
            );
          })}
        </>
      ) : null}
    </section>
  );
}

// ─── 4. Top up credits ───────────────────────────────────────────────────────

function TopUpPanel({ info }: { info: CreditsInfo | null | undefined }) {
  const credits = info?.credits ?? null;
  const short = credits === null ? 0 : Math.max(0, OUTREACH_MIN_CREDITS - credits);
  const tools: { key: string; name: string; note: React.ReactNode; href: string }[] = [
    {
      key: "outreach", name: "LinkedIn Outreach", href: "/outreach",
      note: credits === null ? "Open." : short === 0 ? <>Open: you have the {num(OUTREACH_MIN_CREDITS)} credits it needs.</> : <>Needs at least <b>{num(OUTREACH_MIN_CREDITS)}</b> credits to open. You need <b style={{ color: "var(--warning, #EAB308)" }}>{num(short)}</b> more.</>,
    },
    { key: "voice", name: "AI Voice Agent", href: "/ai-voice-assistant", note: "Runs on the platform's voice service and doesn't spend credits yet. Credits you add stay in your balance for the tools that do." },
    { key: "video", name: "AI Video Creation", href: "/ai-video", note: "Runs on the platform's video studio and doesn't spend credits yet. Credits you add stay in your balance for the tools that do." },
  ];
  return (
    <section className="card animate-fade-up" style={card} aria-label="Top up credits">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h2 style={head}>Top up credits</h2>
          <p style={sub}>One Build Credits balance covers every tool. Pay online (Razorpay) or by UPI / bank transfer; online credits arrive as soon as the payment is verified.</p>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Your balance</div>
          <div style={{ fontSize: "1.4rem", fontWeight: 800 }}>{credits === null && info !== undefined ? "∞" : info === undefined ? "…" : num(credits ?? 0)}</div>
        </div>
      </div>
      {info && !info.canBuy ? <p style={sub}>Credits can&apos;t be bought on this account.</p> : null}
      {tools.map((t) => (
        <div key={t.key} style={row}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{t.name}</div>
            <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>{t.note}</div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Link href={t.href} className="btn-secondary" style={{ fontSize: "0.74rem", textDecoration: "none" }}>Open</Link>
            <TopUpButton info={info} label={`+ Top up for ${t.name}`} primary={t.key === "outreach" && short > 0} />
          </div>
        </div>
      ))}
    </section>
  );
}
