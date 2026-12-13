"use client";

// Control → Offers (Admin only): Time-boxed dynamic reseller offers.
// Admins configure pricing, GST, credits grant, software access days, audience, seat limits,
// live schedule and page copy for time-boxed promotion campaigns (e.g. /offer/16-oct-batch).

import { useState } from "react";
import { DataTable, Metric, PageHead, StatusBadge, act, api, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { Modal, toast } from "@/components/pipeline/ui";
import Link from "next/link";
import type { ResellerOffer, EffectiveOfferStatus } from "@/lib/offers/types";
import { defaultContent } from "@/lib/offers/content";
import { defaultDesign } from "@/lib/offers/design";
import { promptDialog } from "@/components/ui/dialogs";

const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" };
const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", lineHeight: 1.5, margin: 0, fontWeight: 400 };
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

interface ExtendedOffer extends ResellerOffer {
  computedStatus: EffectiveOfferStatus;
  seatsTaken: number;
  claimCount: number;
}

export function OffersScreen() {
  const { data, error, reload, loading } = useApi<{ offers: ExtendedOffer[]; renewalOfferId?: string }>("/api/control/offers");
  const [editing, setEditing] = useState<ResellerOffer | null>(null);
  const [claimsOfferId, setClaimsOfferId] = useState<string | null>(null);

  const offers = data?.offers ?? [];
  const liveCount = offers.filter((o) => o.computedStatus === "live").length;
  const totalClaims = offers.reduce((sum, o) => sum + o.claimCount, 0);
  const totalRevenue = offers.reduce(
    (sum, o) => sum + o.claimCount * Math.round(o.pricing.basePriceInr * (1 + o.pricing.gstPercent / 100)),
    0,
  );

  const handleQuickAction = async (id: string, action: string, hours?: number) => {
    const res = await api(`/api/control/offers/${id}/action`, { action, ...(hours ? { hours } : {}) });
    if (res.ok) {
      toast(`Offer ${action} succeeded.`, "success");
      reload();
    } else {
      toast(String(res.error ?? "Action failed."), "error");
    }
  };

  // The offer whose price, term and credits resellers pay in "Renew your reseller account" (Renew Now on their dashboard).
  const renewalOfferId = data?.renewalOfferId ?? "";
  const renewalOffer = offers.find((o) => o.id === renewalOfferId);
  const setRenewal = async (offerId: string) => {
    const res = await api("/api/control/offers/renewal", { offerId });
    if (res.ok) { toast(offerId ? "This offer is now the renewal payment page." : "Renewals use the membership price again.", "success"); reload(); }
    else toast(String(res.error ?? "Could not change the renewal offer."), "error");
  };

  const copyLink = (slug: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/offer/${slug}`;
    void navigator.clipboard.writeText(url);
    toast("Copied offer URL to clipboard!", "success");
  };

  const createNewOffer = () => {
    const now = Date.now();
    const newOffer: ResellerOffer = {
      id: `offer_${Date.now()}`,
      slug: `batch-${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" }).toLowerCase().replace(/\s+/g, "-")}`,
      name: "Reseller Batch Special Offer",
      version: 1,
      enabled: true,
      manuallyPaused: false,
      startsAt: now,
      endsAt: now + 5 * 86_400_000,
      pricing: {
        basePriceInr: 75000,
        gstPercent: 18,
        creditsGrant: 75000,
        accessDays: 365,
      },
      audience: {
        type: "all",
        tags: [],
        accountIds: [],
      },
      limits: {
        totalSeats: 10,
        perAccountLimit: 1,
      },
      content: defaultContent(),
      design: defaultDesign(),
      createdAt: now,
      updatedAt: now,
    };
    setEditing(newOffer);
  };

  return (
    <>
      <PageHead
        title="Reseller Offers"
        subtitle="Time-boxed promotional offer pages for expired or selected resellers. Controlled entirely from here."
      >
        <button className="btn-primary" onClick={createNewOffer}>
          + New Offer
        </button>
      </PageHead>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
        <Metric label="Total Offers" value={offers.length} />
        <Metric label="Live Offers" value={liveCount} tone="var(--green-400)" />
        <Metric label="Total Claims" value={totalClaims} />
        <Metric label="Offer Revenue" value={inr(totalRevenue)} tone="var(--blue-400)" />
      </div>

      {error ? <div className="card" role="alert">{error}</div> : null}

      <div className="card" style={{ marginBottom: "1.25rem", display: "flex", gap: "1rem", alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>Renewal payment page</div>
          <p style={{ margin: "0.2rem 0 0", fontSize: "0.78rem", color: "var(--text-muted)" }}>
            The offer marked <b>Used for renewals</b> sets the price, term and bonus credits in <b>Renew your reseller account</b> (the Renew Now button on a reseller&apos;s dashboard).
            It is open to every reseller, early or late, as often as their term runs out, so its audience and one-claim limit are ignored. It must be live: not paused, started and not ended.
            With none marked, the membership price from Payments is used.
          </p>
          <p style={{ margin: "0.4rem 0 0", fontSize: "0.8rem" }}>
            {renewalOffer ? <>Now: <b>{renewalOffer.name}</b> — {inr(renewalOffer.pricing.basePriceInr)} + {renewalOffer.pricing.gstPercent}% GST, {renewalOffer.pricing.accessDays} days{renewalOffer.computedStatus !== "live" ? <span style={{ color: "var(--amber-400)" }}> · not live right now ({renewalOffer.computedStatus}), so resellers fall back to the membership price</span> : null}</> : "Now: none. Renewals use the membership price from Payments."}
          </p>
        </div>
        {renewalOffer ? <button className="btn-secondary" onClick={() => void setRenewal("")}>Stop using for renewals</button> : null}
      </div>

      <DataTable
        head={["Offer / Slug", "Window (IST)", "Pricing & Grant", "Seats & Claims", "Status", "Actions"]}
        empty={loading ? "Loading offers…" : "No reseller offers created yet. Click '+ New Offer' above."}
      >
        {offers.map((o) => {
          const totalInr = Math.round(o.pricing.basePriceInr * (1 + o.pricing.gstPercent / 100));
          return (
            <tr key={o.id}>
              <td style={tdStrong}>
                <div>{o.name}</div>
                <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", marginTop: 4 }}>
                  <code style={{ fontSize: "0.72rem", background: "var(--surface)", padding: "2px 6px", borderRadius: 4 }}>
                    /offer/{o.slug}
                  </code>
                  {o.id === renewalOfferId ? <span className="badge badge-success" style={{ fontSize: "0.62rem" }} title="Resellers pay this in Renew your reseller account">Used for renewals</span> : null}
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.68rem", padding: "2px 6px" }}
                    onClick={() => copyLink(o.slug)}
                    title="Copy Public Link"
                  >
                    Copy
                  </button>
                </div>
              </td>
              <td style={td}>
                <div style={{ fontSize: "0.76rem" }}>{fmtTime(o.startsAt)}</div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>to {fmtTime(o.endsAt)}</div>
              </td>
              <td style={td}>
                <div>
                  <b>{inr(o.pricing.basePriceInr)}</b>{" "}
                  <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    (+{o.pricing.gstPercent}% GST = {inr(totalInr)})
                  </span>
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)" }}>
                  {inr(o.pricing.creditsGrant)} credits · {o.pricing.accessDays}d access
                </div>
              </td>
              <td style={td}>
                <div style={{ fontWeight: 600 }}>
                  {o.limits.totalSeats ? `${o.seatsTaken} / ${o.limits.totalSeats} seats` : `${o.claimCount} claims`}
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                  {o.claimCount} paid claims
                </div>
              </td>
              <td style={td}>
                <StatusBadge value={o.computedStatus} />
              </td>
              <td style={td}>
                <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                  <a
                    href={`/offer/${o.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                    style={{ fontSize: "0.72rem", padding: "4px 8px" }}
                  >
                    Preview
                  </a>
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.72rem", padding: "4px 8px" }}
                    onClick={() => setClaimsOfferId(o.id)}
                  >
                    Claims ({o.claimCount})
                  </button>
                  <Link
                    href={`/control/offers/${o.id}/edit`}
                    className="btn-primary"
                    style={{ fontSize: "0.72rem", padding: "4px 8px", textDecoration: "none" }}
                  >
                    Edit page
                  </Link>
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.72rem", padding: "4px 8px" }}
                    onClick={() => setEditing(o)}
                  >
                    Settings
                  </button>
                  {o.id !== renewalOfferId ? (
                    <button
                      className="btn-secondary"
                      style={{ fontSize: "0.72rem", padding: "4px 8px", color: "var(--accent-light)" }}
                      onClick={() => void setRenewal(o.id)}
                      title="Make this the offer resellers pay in Renew your reseller account"
                    >
                      Use for renewals
                    </button>
                  ) : null}
                  {o.computedStatus === "paused" ? (
                    <button
                      className="btn-secondary"
                      style={{ fontSize: "0.72rem", padding: "4px 8px", color: "var(--green-400)" }}
                      onClick={() => void handleQuickAction(o.id, "resume")}
                    >
                      Resume
                    </button>
                  ) : (
                    <button
                      className="btn-secondary"
                      style={{ fontSize: "0.72rem", padding: "4px 8px", color: "var(--amber-400)" }}
                      onClick={() => void handleQuickAction(o.id, "pause")}
                    >
                      Pause
                    </button>
                  )}
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.72rem", padding: "4px 8px" }}
                    onClick={() => void handleQuickAction(o.id, "extend", 24)}
                    title="Extend offer deadline by 24 hours"
                  >
                    +24h
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </DataTable>

      {editing ? (
        <OfferEditorModal
          offer={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      {claimsOfferId ? (
        <OfferClaimsModal
          offerId={claimsOfferId}
          onClose={() => setClaimsOfferId(null)}
        />
      ) : null}
    </>
  );
}

// ─── Offer Editor Modal ──────────────────────────────────────────────────────

function OfferEditorModal({
  offer,
  onClose,
  onSaved,
}: {
  offer: ResellerOffer;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"basics" | "pricing" | "audience">("basics");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<ResellerOffer>({ ...offer });

  // Format timestamp for datetime-local input
  const toLocalIso = (ts: number) => {
    const d = new Date(ts);
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(ts - offset).toISOString().slice(0, 16);
  };

  const handleDateChange = (key: "startsAt" | "endsAt", value: string) => {
    const ts = new Date(value).getTime();
    if (!isNaN(ts)) setForm((f) => ({ ...f, [key]: ts }));
  };

  const basePrice = form.pricing.basePriceInr || 0;
  const gstPercent = form.pricing.gstPercent ?? 18;
  const gstAmount = Math.round(basePrice * (gstPercent / 100));
  const totalAmount = basePrice + gstAmount;

  const save = async () => {
    setBusy(true);
    const res = await api("/api/control/offers", form);
    setBusy(false);
    if (!res.ok) {
      toast(String(res.error ?? "Couldn't save offer."), "error");
      return;
    }
    const wasNew = !form.updatedAt;
    toast(wasNew ? "Offer created. Opening the page editor…" : "Offer saved successfully.", "success");
    onSaved();
    if (wasNew) window.location.assign(`/control/offers/${(res as { offer?: { id?: string } }).offer?.id ?? form.id}/edit`);
  };

  return (
    <Modal
      title={form.id.startsWith("offer_") && !form.updatedAt ? "New Reseller Offer" : `Edit Offer: ${form.name}`}
      onClose={onClose}
      width={720}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void save()} disabled={busy}>
            {busy ? "Saving…" : "Save Offer"}
          </button>
        </>
      }
    >
      <div style={{ display: "flex", gap: "0.5rem", borderBottom: "1px solid var(--border)", marginBottom: "1.2rem" }}>
        {[
          { id: "basics", label: "1. Basics & Window" },
          { id: "pricing", label: "2. Pricing & Grants" },
          { id: "audience", label: "3. Audience & Limits" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className="btn-secondary"
            style={{
              borderBottom: tab === t.id ? "2px solid var(--blue-500)" : "none",
              borderRadius: "4px 4px 0 0",
              fontWeight: tab === t.id ? 700 : 500,
            }}
            onClick={() => setTab(t.id as typeof tab)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "basics" ? (
        <div style={{ display: "grid", gap: "1rem" }}>
          <label style={lbl}>
            Offer Name
            <input
              className="input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. 16 Oct Batch Reseller Special"
            />
          </label>

          <label style={lbl}>
            URL Slug
            <input
              className="input"
              value={form.slug}
              onChange={(e) =>
                setForm({
                  ...form,
                  slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
                })
              }
              placeholder="e.g. 16-oct-batch"
            />
            <p style={hint}>The public link will be: /offer/{form.slug || "slug"}</p>
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
            <label style={lbl}>
              Starts At (Local Time)
              <input
                type="datetime-local"
                className="input"
                value={toLocalIso(form.startsAt)}
                onChange={(e) => handleDateChange("startsAt", e.target.value)}
              />
            </label>
            <label style={lbl}>
              Ends At (Local Time)
              <input
                type="datetime-local"
                className="input"
                value={toLocalIso(form.endsAt)}
                onChange={(e) => handleDateChange("endsAt", e.target.value)}
              />
            </label>
          </div>

          <div style={{ display: "flex", gap: "1.5rem", marginTop: "0.5rem" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.82rem", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              />
              Offer Enabled
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.82rem", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={form.manuallyPaused}
                onChange={(e) => setForm({ ...form, manuallyPaused: e.target.checked })}
              />
              Manually Paused
            </label>
          </div>
        </div>
      ) : null}

      {tab === "pricing" ? (
        <div style={{ display: "grid", gap: "1rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
            <label style={lbl}>
              Base Price (INR)
              <input
                type="number"
                className="input"
                value={form.pricing.basePriceInr}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pricing: { ...form.pricing, basePriceInr: Number(e.target.value) },
                  })
                }
              />
            </label>
            <label style={lbl}>
              GST Percentage (%)
              <input
                type="number"
                className="input"
                value={form.pricing.gstPercent}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pricing: { ...form.pricing, gstPercent: Number(e.target.value) },
                  })
                }
              />
            </label>
          </div>

          <div
            style={{
              padding: "0.85rem",
              background: "rgba(59, 130, 246, 0.08)",
              border: "1px solid rgba(59, 130, 246, 0.2)",
              borderRadius: "var(--radius-md)",
              fontSize: "0.82rem",
            }}
          >
            <b>Checkout Summary:</b> Base {inr(basePrice)} + {gstPercent}% GST ({inr(gstAmount)}) ={" "}
            <b style={{ color: "var(--green-400)", fontSize: "1rem" }}>{inr(totalAmount)} Total</b>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
            <label style={lbl}>
              Build Credits Granted
              <input
                type="number"
                className="input"
                value={form.pricing.creditsGrant}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pricing: { ...form.pricing, creditsGrant: Number(e.target.value) },
                  })
                }
              />
              <p style={hint}>Deposited directly to reseller balance upon payment.</p>
            </label>
            <label style={lbl}>
              Software Access Days
              <input
                type="number"
                className="input"
                value={form.pricing.accessDays}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pricing: { ...form.pricing, accessDays: Number(e.target.value) },
                  })
                }
              />
              <p style={hint}>e.g. 365 days for 1 full year access.</p>
            </label>
          </div>
        </div>
      ) : null}

      {tab === "audience" ? (
        <div style={{ display: "grid", gap: "1rem" }}>
          <label style={lbl}>
            Eligible Audience
            <select
              className="input"
              value={form.audience.type}
              onChange={(e) =>
                setForm({
                  ...form,
                  audience: { ...form.audience, type: e.target.value as any },
                })
              }
            >
              <option value="all">All resellers</option>
              <option value="all-expired">All Expired Trial Resellers</option>
              <option value="tags">Resellers with Specific Tags / Batch</option>
              <option value="ids">Specific Reseller IDs only</option>
            </select>
          </label>

          {form.audience.type === "tags" ? (
            <label style={lbl}>
              Audience Tags (comma-separated)
              <input
                className="input"
                value={(form.audience.tags || []).join(", ")}
                onChange={(e) =>
                  setForm({
                    ...form,
                    audience: {
                      ...form.audience,
                      tags: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                    },
                  })
                }
                placeholder="e.g. 16-oct, cohort-a"
              />
            </label>
          ) : null}

          {form.audience.type === "ids" ? (
            <label style={lbl}>
              Reseller Account IDs (comma-separated)
              <textarea
                className="input"
                rows={3}
                value={(form.audience.accountIds || []).join(", ")}
                onChange={(e) =>
                  setForm({
                    ...form,
                    audience: {
                      ...form.audience,
                      accountIds: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                    },
                  })
                }
                placeholder="e.g. rs-123, rs-456"
              />
            </label>
          ) : null}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
            <label style={lbl}>
              Total Seats Limit
              <input
                type="number"
                className="input"
                value={form.limits.totalSeats ?? ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    limits: {
                      ...form.limits,
                      totalSeats: e.target.value ? Number(e.target.value) : undefined,
                    },
                  })
                }
                placeholder="e.g. 10 (leave empty for unlimited)"
              />
              <p style={hint}>Once these seats are claimed, offer shows as ended.</p>
            </label>
            <label style={lbl}>
              Per-Account Claim Limit
              <input
                type="number"
                className="input"
                value={form.limits.perAccountLimit ?? 1}
                onChange={(e) =>
                  setForm({
                    ...form,
                    limits: { ...form.limits, perAccountLimit: Number(e.target.value) || 1 },
                  })
                }
              />
              <p style={hint}>Maximum times an individual reseller can claim this offer.</p>
            </label>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

// ─── Offer Claims Modal ──────────────────────────────────────────────────────

interface ClaimItem {
  orderId: string;
  resellerId: string;
  resellerName: string;
  resellerEmail: string;
  status: string;
  method: string;
  gateway: string;
  amountInr: number;
  creditsGranted: number;
  accessDaysGranted: number;
  appliedAt: string | null;
  applyError: string | null;
  createdAt: string;
  paidAt: string | null;
  reference: string | null;
  proofUrl?: string | null;
}

function OfferClaimsModal({
  offerId,
  onClose,
}: {
  offerId: string;
  onClose: () => void;
}) {
  const { data, loading, reload } = useApi<{
    offer: { id: string; slug: string; name: string };
    claims: ClaimItem[];
    totalClaims: number;
    paidClaims: number;
    totalRevenueInr: number;
  }>(`/api/control/offers/${offerId}/claims`);

  const claims = data?.claims ?? [];

  const handleReapply = async (orderId: string) => {
    const res = await api("/api/control/subscriptions", { action: "reapply", id: orderId });
    if (res.ok) {
      toast("Order re-applied successfully.", "success");
      reload();
    } else {
      toast(String(res.error ?? "Failed to re-apply order."), "error");
    }
  };

  const handleMarkPaid = async (orderId: string) => {
    const note = (await promptDialog("Enter verification note (e.g. Bank reference verified):"));
    if (!note) return;
    const res = await api("/api/control/subscriptions", { action: "mark-paid", id: orderId, note });
    if (res.ok) {
      toast("Order marked paid and activated.", "success");
      reload();
    } else {
      toast(String(res.error ?? "Failed to mark paid."), "error");
    }
  };

  return (
    <Modal
      title={`Claims: ${data?.offer.name || "Offer"}`}
      onClose={onClose}
      width={880}
      footer={
        <div style={{ display: "flex", justifyContent: "space-between", width: "100%", alignItems: "center" }}>
          <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
            Total: <b>{data?.totalClaims || 0}</b> · Paid: <b>{data?.paidClaims || 0}</b> · Revenue:{" "}
            <b>{inr(data?.totalRevenueInr || 0)}</b>
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <a
              href={`/api/control/offers/${offerId}/claims?format=csv`}
              download
              className="btn-secondary"
            >
              Export CSV
            </a>
            <button className="btn-primary" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      }
    >
      <DataTable
        head={["Buyer", "Order & Gateway", "Amount & Grant", "Status & Dates", "Actions"]}
        empty={loading ? "Loading claims…" : "No claims for this offer yet."}
      >
        {claims.map((c) => (
          <tr key={c.orderId}>
            <td style={tdStrong}>
              <div>{c.resellerName}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{c.resellerEmail}</div>
              <code style={{ fontSize: "0.68rem" }}>{c.resellerId}</code>
            </td>
            <td style={td}>
              <div>{c.orderId}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                {c.method} · {c.gateway} {c.reference ? `(Ref: ${c.reference})` : ""}{c.proofUrl ? <> · <a href={c.proofUrl} target="_blank" rel="noreferrer noopener">payment proof</a></> : null}
              </div>
            </td>
            <td style={td}>
              <b>{inr(c.amountInr)}</b>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                +{inr(c.creditsGranted)} cr · +{c.accessDaysGranted}d
              </div>
            </td>
            <td style={td}>
              <StatusBadge value={c.status} />
              {c.applyError ? (
                <div style={{ fontSize: "0.68rem", color: "var(--red-400)", marginTop: 2 }}>
                  ⚠ {c.applyError}
                </div>
              ) : c.appliedAt ? (
                <div style={{ fontSize: "0.68rem", color: "var(--green-400)", marginTop: 2 }}>
                  ✓ Activated
                </div>
              ) : null}
            </td>
            <td style={td}>
              <div style={{ display: "flex", gap: "0.3rem" }}>
                {c.status === "pending_review" ? (
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.7rem", padding: "2px 6px", color: "var(--green-400)" }}
                    onClick={() => void handleMarkPaid(c.orderId)}
                  >
                    Mark Paid
                  </button>
                ) : null}
                {c.status === "paid" && (!c.appliedAt || c.applyError) ? (
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.7rem", padding: "2px 6px" }}
                    onClick={() => void handleReapply(c.orderId)}
                  >
                    Re-apply
                  </button>
                ) : null}
              </div>
            </td>
          </tr>
        ))}
      </DataTable>
    </Modal>
  );
}
