"use client";

// Control → Offers (Admin only): Time-boxed dynamic reseller offers.
// Admins configure pricing, GST, credits grant, software access days, audience, seat limits,
// live schedule and page copy for time-boxed promotion campaigns (e.g. /offer/16-oct-batch).

import { useState } from "react";
import { DataTable, Metric, PageHead, StatusBadge, act, api, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { Modal, toast } from "@/components/pipeline/ui";
import type { ResellerOffer, EffectiveOfferStatus } from "@/lib/offers/types";

const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" };
const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", lineHeight: 1.5, margin: 0, fontWeight: 400 };
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

interface ExtendedOffer extends ResellerOffer {
  computedStatus: EffectiveOfferStatus;
  seatsTaken: number;
  claimCount: number;
}

export function OffersScreen() {
  const { data, error, reload, loading } = useApi<{ offers: ExtendedOffer[] }>("/api/control/offers");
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
        type: "all-expired",
        tags: [],
        accountIds: [],
      },
      limits: {
        totalSeats: 10,
        perAccountLimit: 1,
      },
      content: {
        badgeText: "Reserve and only for our Resellers",
        topBannerText: "ONLY 10 SPOTS AVAILABLE FOR THIS BATCH",
        headline: "BUY ₹75,000 CREDITS. GET 1 YEAR FREE.",
        subheadline: "Secure ₹75,000 worth of client service credits and receive 12 full months of software access 100% free.",
        ticketDateText: "BATCH TICKET",
        ticketLabel: "RESELLER TICKET",
        ticketSubtitle: "Limited Enrollment Window",
        founderCommitment: {
          enabled: true,
          title: "Mr. Kalirl Will Work With You Personally Until Your First 3 Sales",
          subtitle: "Direct 1-on-1 access via WhatsApp & weekly strategy reviews to ensure you achieve positive ROI.",
          items: [
            { title: "Direct WhatsApp", description: "Personal support whenever you get stuck or need quick advice.", icon: "phone" },
            { title: "Pitch Review", description: "We review your client proposals before you send them out.", icon: "chat" },
            { title: "Spot 1-1 Review", description: "Bi-weekly strategy check-in to close high-ticket clients.", icon: "eye" },
          ],
        },
        calculator: {
          enabled: true,
          heading: "How Fast Do You Get Your Money Back?",
          defaultClients: 4,
          avgPricePerClient: 25000,
          subtext: "At 4 clients/mo charging an average of ₹25,000/mo you break even in Month 1 itself. Everything after is 100% pure profit.",
        },
        highlights: [
          "₹75,000 Credits — never expire, use for any client",
          "1 year software access (worth ₹1,50,000) — 100% free",
          "Unlimited client portals + White label domain",
          "Full Marketing Engine — Lead Finder, AI Creatives",
          "Keep 100% of client payments directly into your bank",
        ],
        urgencyNote: "Only 10 tickets exist for this cohort. First come, first served.",
        ctaText: "Claim This Offer",
      },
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
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.72rem", padding: "4px 8px" }}
                    onClick={() => setEditing(o)}
                  >
                    Edit
                  </button>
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
  const [tab, setTab] = useState<"basics" | "pricing" | "audience" | "content">("basics");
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
    toast("Offer saved successfully.", "success");
    onSaved();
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
          { id: "content", label: "4. Page Content" },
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

      {tab === "content" ? (
        <div style={{ display: "grid", gap: "1rem", maxHeight: "55vh", overflowY: "auto", paddingRight: 4 }}>
          <label style={lbl}>
            Top Neon Ribbon Text
            <input
              className="input"
              value={form.content.topBannerText}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: { ...form.content, topBannerText: e.target.value },
                })
              }
            />
          </label>

          <label style={lbl}>
            Audience Badge Text
            <input
              className="input"
              value={form.content.badgeText}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: { ...form.content, badgeText: e.target.value },
                })
              }
            />
          </label>

          <label style={lbl}>
            Headline
            <input
              className="input"
              value={form.content.headline}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: { ...form.content, headline: e.target.value },
                })
              }
            />
          </label>

          <label style={lbl}>
            Subheadline
            <textarea
              className="input"
              rows={2}
              value={form.content.subheadline}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: { ...form.content, subheadline: e.target.value },
                })
              }
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem" }}>
            <label style={lbl}>
              Ticket Badge Date
              <input
                className="input"
                value={form.content.ticketDateText}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: { ...form.content, ticketDateText: e.target.value },
                  })
                }
              />
            </label>
            <label style={lbl}>
              Ticket Label
              <input
                className="input"
                value={form.content.ticketLabel}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: { ...form.content, ticketLabel: e.target.value },
                  })
                }
              />
            </label>
            <label style={lbl}>
              Ticket Subtitle
              <input
                className="input"
                value={form.content.ticketSubtitle}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: { ...form.content, ticketSubtitle: e.target.value },
                  })
                }
              />
            </label>
          </div>

          <label style={lbl}>
            Key Highlights (one bullet per line)
            <textarea
              className="input"
              rows={5}
              value={(form.content.highlights || []).join("\n")}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: {
                    ...form.content,
                    highlights: e.target.value.split("\n").filter((s) => s.trim()),
                  },
                })
              }
            />
          </label>

          <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.8rem", display: "grid", gap: "0.6rem" }}>
            <b style={{ fontSize: "0.82rem" }}>Founder Commitment Section</b>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.8rem" }}>
              <input
                type="checkbox"
                checked={form.content.founderCommitment?.enabled}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: {
                      ...form.content,
                      founderCommitment: {
                        ...form.content.founderCommitment!,
                        enabled: e.target.checked,
                      },
                    },
                  })
                }
              />
              Show Founder Commitment block
            </label>
            <input
              className="input"
              placeholder="Title"
              value={form.content.founderCommitment?.title || ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: {
                    ...form.content,
                    founderCommitment: {
                      ...form.content.founderCommitment!,
                      title: e.target.value,
                    },
                  },
                })
              }
            />
            <textarea
              className="input"
              rows={2}
              placeholder="Subtitle / Description"
              value={form.content.founderCommitment?.subtitle || ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: {
                    ...form.content,
                    founderCommitment: {
                      ...form.content.founderCommitment!,
                      subtitle: e.target.value,
                    },
                  },
                })
              }
            />
          </div>

          <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.8rem", display: "grid", gap: "0.6rem" }}>
            <b style={{ fontSize: "0.82rem" }}>Interactive Income Calculator</b>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.8rem" }}>
              <input
                type="checkbox"
                checked={form.content.calculator?.enabled}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: {
                      ...form.content,
                      calculator: {
                        ...form.content.calculator!,
                        enabled: e.target.checked,
                      },
                    },
                  })
                }
              />
              Show Interactive Income Calculator
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <input
                type="number"
                className="input"
                placeholder="Default Clients"
                value={form.content.calculator?.defaultClients || 4}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: {
                      ...form.content,
                      calculator: {
                        ...form.content.calculator!,
                        defaultClients: Number(e.target.value),
                      },
                    },
                  })
                }
              />
              <input
                type="number"
                className="input"
                placeholder="Avg Price Per Client (INR)"
                value={form.content.calculator?.avgPricePerClient || 25000}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: {
                      ...form.content,
                      calculator: {
                        ...form.content.calculator!,
                        avgPricePerClient: Number(e.target.value),
                      },
                    },
                  })
                }
              />
            </div>
            <textarea
              className="input"
              rows={2}
              placeholder="Subtext explanation"
              value={form.content.calculator?.subtext || ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  content: {
                    ...form.content,
                    calculator: {
                      ...form.content.calculator!,
                      subtext: e.target.value,
                    },
                  },
                })
              }
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
            <label style={lbl}>
              Urgency Bottom Note
              <input
                className="input"
                value={form.content.urgencyNote}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: { ...form.content, urgencyNote: e.target.value },
                  })
                }
              />
            </label>
            <label style={lbl}>
              CTA Button Text
              <input
                className="input"
                value={form.content.ctaText}
                onChange={(e) =>
                  setForm({
                    ...form,
                    content: { ...form.content, ctaText: e.target.value },
                  })
                }
              />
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
    const note = prompt("Enter verification note (e.g. Bank reference verified):");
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
                {c.method} · {c.gateway} {c.reference ? `(Ref: ${c.reference})` : ""}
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
