"use client";

// AI Ads Portal — Instant Ad Builder: campaign launch in 3 steps, exactly:
//   1. Select Niche (type of business — dropdown)  2. Create Offer  3. Publish
// The AI agent drafts the offer, the ad copy and the search keywords; Publish
// launches through the separate Meta and Google engines (their own parameter
// sets and endpoints). The 5-step wizard is only the advanced path.
// "Create a great ad campaign in minutes!"

import { useState } from "react";
import { Modal, toast } from "@/components/pipeline/ui";
import { useFbReauthGate } from "./fb-gate";
import { useAdsState } from "./store";
import {
  NICHE_CATEGORIES,
  nicheAdDraft,
  nichePlanSeed,
  offerFor,
  type NicheOffer,
  type PlanSeed,
} from "./niches";
import {
  instantPlan,
  publishGoogleAd,
  publishMetaAds,
  recordLocalLaunch,
  type InstantPublishInput,
  type PublishResult,
} from "./publish";
import { defaultPlan } from "./catalog";
import { formatCustomerId } from "@/lib/google/logic";

const STEPS = ["Select Niche", "Create Offer", "Publish"];

function StepDots({ step }: { step: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", margin: "0.9rem 0 1.15rem" }} aria-label={`Step ${step + 1} of ${STEPS.length}`}>
      {STEPS.map((label, i) => (
        <div key={label} style={{ display: "flex", alignItems: "center", gap: "0.35rem", flex: i < STEPS.length - 1 ? 1 : undefined }}>
          <div
            title={label}
            style={{
              width: 13,
              height: 13,
              borderRadius: "50%",
              background: i <= step ? "#2563EB" : "var(--border)",
              flexShrink: 0,
            }}
          />
          {i < STEPS.length - 1 ? (
            <div style={{ height: 3, flex: 1, borderRadius: 2, background: i < step ? "#2563EB" : "var(--border)" }} />
          ) : null}
        </div>
      ))}
    </div>
  );
}

const fieldStyle = {
  width: "100%",
  padding: "0.5rem 0.75rem",
  fontSize: "0.82rem",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
} as const;

/** The 3-step flow itself — usable inline (Launch tab) or inside a modal. */
export function InstantAdBuilderContent({
  onEditInWizard,
  showHeading = true,
}: {
  /** Advanced path: hand the AI draft to the 5-step wizard. */
  onEditInWizard: (seed: PlanSeed | null) => void;
  showHeading?: boolean;
}) {
  const state = useAdsState();
  const gate = useFbReauthGate();
  const [step, setStep] = useState(0);
  const [nicheLabel, setNicheLabel] = useState("");
  const [offerDraft, setOfferDraft] = useState<NicheOffer | null>(null);
  const [budget, setBudget] = useState<number>(500);
  const [launchMode, setLaunchMode] = useState<"paused" | "active">("paused");
  const [publishing, setPublishing] = useState(false);
  const [results, setResults] = useState<PublishResult[] | null>(null);

  // The AI agent's offer — editable, defaulted per niche (no effect needed).
  const offer = offerDraft ?? offerFor(nicheLabel);
  const draft = nicheLabel ? nicheAdDraft(nicheLabel, offer) : null;

  const connectedPlatforms = new Set(
    state.connections.filter((c) => c.status !== "disconnected").map((c) => c.platform),
  );
  const googleAccounts = state.accounts.filter(
    (a) => a.platform === "google" && connectedPlatforms.has(a.platform),
  );
  const metaAccounts = state.accounts.filter(
    (a) => a.platform === "meta" && connectedPlatforms.has(a.platform),
  );
  const accounts = [...googleAccounts, ...metaAccounts];

  // Target picker — publishing is per-account and defaults to ONE account,
  // never to everything at once. null = the default (first account).
  const [targetIds, setTargetIds] = useState<string[] | null>(null);
  const selectedIds = targetIds ?? (accounts.length ? [accounts[0].id] : []);
  const selectedAccounts = accounts.filter((a) => selectedIds.includes(a.id));
  const toggleTarget = (id: string) =>
    setTargetIds(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);

  const publish = async () => {
    if (!draft || publishing || !selectedAccounts.length) return;
    setPublishing(true);
    const targetsGoogle = selectedAccounts.filter((a) => a.platform === "google");
    const targetsMeta = selectedAccounts.filter((a) => a.platform === "meta");
    const input: InstantPublishInput = {
      name: `${nicheLabel} — Instant Ad`,
      goal: draft.goal,
      dailyBudget: budget,
      destinationUrl: defaultPlan().destination.url ?? "https://cluvex.com/strategy-call",
      headlines: draft.headlines,
      descriptions: draft.descriptions,
      primaryText: draft.primaryText,
      cta: offer.cta,
      keywords: draft.keywords,
      locations: defaultPlan().targeting.locations,
      ageRange: defaultPlan().targeting.ageRange,
      launchMode,
    };

    // Local bookkeeping first (Campaigns tab, approvals, guardrails).
    const plan = instantPlan(input, selectedAccounts.map((a) => a.id));
    const local = recordLocalLaunch(plan, launchMode);
    if (!local.ok) toast(local.error ?? "Local launch record failed", "warn");

    const out: PublishResult[] = [];
    // Google Ads — conversion action + search campaign (Google parameters).
    for (const acc of targetsGoogle) {
      out.push(await publishGoogleAd(acc.name, acc.externalId, input));
    }
    // Meta — campaign → ad set → creative → ad (Meta parameters), re-auth first.
    if (targetsMeta.length) {
      const fresh = await gate.ensureFresh();
      if (fresh.ok) {
        for (const acc of targetsMeta) {
          out.push(await publishMetaAds(acc.name, acc.externalId, input));
        }
      } else {
        out.push({
          platform: "meta",
          account: "Facebook",
          ok: false,
          message: "Facebook sign-in required before publishing to Meta.",
          warnings: [],
        });
      }
    }
    if (!out.length) {
      out.push({
        platform: "meta",
        account: "—",
        ok: false,
        message: "Select at least one ad account to publish to.",
        warnings: [],
      });
    }
    setResults(out);
    setPublishing(false);
  };

  return (
    <div>
      {showHeading ? (
        <div style={{ marginBottom: "0.35rem" }}>
          <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)" }}>⚡ Instant Ad Builder</div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
            Create a great ad campaign in minutes!
          </div>
        </div>
      ) : null}

      {!results ? <StepDots step={step} /> : null}
      {gate.setupPanel}

      {/* 1 — Select Niche: type of business, from the dropdown list */}
      {!results && step === 0 ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "1.15rem" }}>
          <label
            htmlFor="ads-instant-niche-select"
            style={{ fontSize: "0.78rem", fontWeight: 800, color: "var(--text-primary)", display: "block", marginBottom: "0.55rem" }}
          >
            Type of business
          </label>
          <select
            id="ads-instant-niche-select"
            className="input"
            aria-label="Select your business niche"
            value={nicheLabel}
            onChange={(e) => setNicheLabel(e.target.value)}
            style={{ ...fieldStyle, cursor: "pointer" }}
          >
            <option value="">Select your business type…</option>
            {NICHE_CATEGORIES.map((cat) => (
              <optgroup key={cat.id} label={cat.label}>
                {cat.niches.map((niche) => (
                  <option key={niche.id} value={niche.label}>{niche.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          {nicheLabel ? (
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.65rem" }}>
              Your AI agent will draft the offer and the ad for <strong style={{ color: "var(--text-secondary)" }}>{nicheLabel}</strong>.
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 2 — Create Offer (AI-drafted, editable) */}
      {!results && step === 1 ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "1.15rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "#2563EB", marginBottom: "0.3rem" }}>
            Create Offer
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
            Your AI agent drafted an offer that sells for {nicheLabel} — edit anything.
          </div>
          <div style={{ display: "grid", gap: "0.75rem" }}>
            <label style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)" }}>
              Offer title
              <input
                id="ads-offer-title"
                style={{ ...fieldStyle, marginTop: "0.3rem" }}
                value={offer.title}
                onChange={(e) => setOfferDraft({ ...offer, title: e.target.value })}
              />
            </label>
            <label style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)" }}>
              What&apos;s included
              <textarea
                id="ads-offer-includes"
                rows={3}
                style={{ ...fieldStyle, marginTop: "0.3rem", resize: "vertical" }}
                value={offer.includes}
                onChange={(e) => setOfferDraft({ ...offer, includes: e.target.value })}
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
              <label style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)" }}>
                Call to action
                <input
                  id="ads-offer-cta"
                  style={{ ...fieldStyle, marginTop: "0.3rem" }}
                  value={offer.cta}
                  onChange={(e) => setOfferDraft({ ...offer, cta: e.target.value })}
                />
              </label>
              <label style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)" }}>
                Urgency
                <input
                  id="ads-offer-urgency"
                  style={{ ...fieldStyle, marginTop: "0.3rem" }}
                  value={offer.urgency}
                  onChange={(e) => setOfferDraft({ ...offer, urgency: e.target.value })}
                />
              </label>
            </div>
          </div>
        </div>
      ) : null}

      {/* 3 — Publish (AI ad preview + one-click launch) */}
      {!results && step === 2 && draft ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "1.15rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "#2563EB", marginBottom: "0.3rem" }}>
            Publish Your Ad
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "0.9rem" }}>
            AI-generated for {nicheLabel} — {offer.title}
          </div>

          <div style={{ display: "grid", gap: "0.45rem", fontSize: "0.8rem", marginBottom: "0.9rem" }}>
            {draft.headlines.map((h) => (
              <div key={h} style={{ fontWeight: 700, color: "var(--text-primary)" }}>• {h}</div>
            ))}
            <div style={{ color: "var(--text-secondary)", lineHeight: 1.55 }}>
              {draft.primaryText.length > 170 ? `${draft.primaryText.slice(0, 170)}…` : draft.primaryText}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginTop: "0.25rem" }}>
              {draft.keywords.map((k) => (
                <span key={k.text} className="badge badge-neutral" style={{ fontSize: "0.64rem" }}>{k.text}</span>
              ))}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginBottom: "0.75rem" }}>
            <label style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)" }}>
              Daily budget (₹)
              <input
                id="ads-instant-budget"
                inputMode="numeric"
                style={{ ...fieldStyle, marginTop: "0.3rem" }}
                value={String(budget)}
                onChange={(e) => setBudget(Math.max(0, Number(e.target.value.replace(/[^\d]/g, "")) || 0))}
              />
            </label>
            <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)" }}>
              Publish as
              <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", marginTop: "0.4rem" }}>
                {(
                  [
                    { id: "paused" as const, label: "Paused (recommended)" },
                    { id: "active" as const, label: "Start immediately (Active)" },
                  ]
                ).map((m) => (
                  <label key={m.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.78rem", color: "var(--text-secondary)", fontWeight: 500 }}>
                    <input
                      type="radio"
                      name="ads-instant-mode"
                      checked={launchMode === m.id}
                      onChange={() => setLaunchMode(m.id)}
                      style={{ accentColor: "#2563EB" }}
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.4rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Publish to</span>
            <span style={{ display: "flex", gap: "0.35rem", fontWeight: 600 }}>
              <button
                type="button"
                className="btn-ghost"
                id="ads-instant-targets-all"
                style={{ fontSize: "0.68rem", padding: "0.15rem 0.5rem" }}
                onClick={() => setTargetIds(accounts.map((a) => a.id))}
              >
                All
              </button>
              <button
                type="button"
                className="btn-ghost"
                id="ads-instant-targets-none"
                style={{ fontSize: "0.68rem", padding: "0.15rem 0.5rem" }}
                onClick={() => setTargetIds([])}
              >
                None
              </button>
            </span>
          </div>
          <div role="group" aria-label="Ad accounts to publish to" style={{ display: "grid", gap: "0.45rem" }}>
            {accounts.map((a) => {
              const checked = selectedIds.includes(a.id);
              return (
                <label
                  key={a.id}
                  htmlFor={`ads-instant-target-${a.id}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.65rem",
                    padding: "0.55rem 0.75rem",
                    borderRadius: 10,
                    cursor: "pointer",
                    border: `1px solid ${checked ? "var(--border-accent)" : "var(--border)"}`,
                    background: checked ? "var(--accent-glow)" : "transparent",
                  }}
                >
                  <input
                    type="checkbox"
                    id={`ads-instant-target-${a.id}`}
                    checked={checked}
                    onChange={() => toggleTarget(a.id)}
                    style={{ accentColor: "#2563EB" }}
                  />
                  <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>
                    {a.platform === "google" ? "Ⓖ" : "ⓕ"} {a.name}
                  </span>
                  <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginLeft: "auto" }}>
                    {a.platform === "google" ? formatCustomerId(a.externalId) : a.externalId}
                  </span>
                </label>
              );
            })}
            {!accounts.length ? (
              <span style={{ fontSize: "0.72rem", color: "#F87171" }}>No ad accounts connected — use ⚙ Connect accounts first.</span>
            ) : null}
          </div>
          {accounts.length && !selectedAccounts.length ? (
            <div style={{ fontSize: "0.72rem", color: "#FACC15", marginTop: "0.55rem" }}>
              Select at least one ad account to publish to.
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Results */}
      {results ? (
        <div id="ads-instant-results" style={{ display: "grid", gap: "0.65rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "#2563EB" }}>Publish Report</div>
          {results.map((r, i) => (
            <div
              key={`${r.platform}-${r.account}-${i}`}
              style={{
                border: `1px solid ${r.ok ? "rgba(34,197,94,0.35)" : "rgba(248,113,113,0.35)"}`,
                borderRadius: 12,
                padding: "0.75rem 0.9rem",
                fontSize: "0.8rem",
              }}
            >
              <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                {r.ok ? "✓" : "✗"} {r.platform === "google" ? "Google Ads" : "Meta"} · {r.account}
              </div>
              <div style={{ color: "var(--text-secondary)", marginTop: "0.2rem" }}>{r.message}</div>
              {r.warnings.map((w) => (
                <div key={w} style={{ color: "#FACC15", fontSize: "0.72rem", marginTop: "0.2rem" }}>⚠ {w}</div>
              ))}
            </div>
          ))}
        </div>
      ) : null}

      {/* Actions */}
      <div style={{ display: "flex", gap: "0.65rem", justifyContent: "flex-end", marginTop: "1.15rem", flexWrap: "wrap" }}>
        {results ? (
          <button
            className="btn-primary"
            id="ads-instant-done"
            onClick={() => {
              setResults(null);
              setStep(0);
            }}
          >
            Done
          </button>
        ) : step === 0 ? (
          <button
            className="btn-primary"
            id="ads-instant-next"
            disabled={!nicheLabel}
            onClick={() => setStep(1)}
          >
            Next →
          </button>
        ) : step === 1 ? (
          <>
            <button className="btn-secondary" id="ads-instant-back" onClick={() => setStep(0)}>← Back</button>
            <button className="btn-primary" id="ads-instant-next" onClick={() => setStep(2)}>Next →</button>
          </>
        ) : (
          <>
            <button className="btn-secondary" id="ads-instant-back" onClick={() => setStep(1)}>← Back</button>
            <button
              className="btn-ghost"
              id="ads-instant-wizard"
              onClick={() => onEditInWizard(draft ? nichePlanSeed(draft) : null)}
            >
              Edit in wizard
            </button>
            <button
              className="btn-primary"
              id="ads-instant-publish"
              disabled={publishing || !selectedAccounts.length}
              onClick={() => void publish()}
            >
              {publishing ? "Publishing…" : `🚀 Publish${selectedAccounts.length ? ` (${selectedAccounts.length})` : ""}`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Modal presentation of the 3-step flow (hub's quick-launch entry). */
export function InstantAdBuilder({
  onClose,
  onEditInWizard,
}: {
  onClose: () => void;
  onEditInWizard: (seed: PlanSeed | null) => void;
}) {
  return (
    <Modal
      id="ads-instant-builder"
      title="Instant Ad Builder"
      subtitle="Create a great ad campaign in minutes!"
      onClose={onClose}
      width={560}
    >
      <InstantAdBuilderContent onEditInWizard={onEditInWizard} showHeading={false} />
    </Modal>
  );
}
