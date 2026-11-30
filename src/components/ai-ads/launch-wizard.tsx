// AI Ads Portal — guided launch wizard (plan §5.1 five steps, §5.3 LC-1..LC-7):
// goal & destination → account & assets → audience/budget → creative (+ Policy Guard)
// → review & approve. Draft state is saved and resumable; launches are idempotent.

"use client";

import { useMemo, useState } from "react";
import {
  CTA_OPTIONS,
  GOAL_META,
  LAUNCH_MODE_LABEL,
  PLATFORM_META,
  PRESETS,
  buildCampaignName,
  buildUtmTemplate,
  defaultPlan,
} from "./catalog";
import { applySuggestion, checkCreative, checkDestination, type PolicyFlag } from "./policy";
import { diffVsDefaults, estimateResults, estimateLabel, needsApproval, validatePlan, type Issue } from "./validation";
import { GuardrailError, orgGuardrail, saveDraft, launchDraft, useAdsState, uid } from "./store";
import { disconnectFacebook, fetchFacebookStatus, openFacebookAuthPopup } from "./fb-auth";
import { FbGateNoticeBanner, useFbReauthGate } from "./fb-gate";
import type { AdAccount, CampaignDraft, CampaignPlan, Goal, KeywordSpec, Platform } from "./types";
import type { PlanSeed } from "./niches";
import { Field, fmtMoney, toast } from "@/components/pipeline/ui";

const MAGNETS = [
  "Lead Magnet — Growth Checklist",
  "Lead Magnet — Ads Playbook",
  "Webinar registration page",
  "Book-a-call page",
];

const STEPS = ["Goal & destination", "Account & assets", "Audience & budget", "Creative", "Review & approve"];

function newDraft(presetId: string | undefined, accounts: AdAccount[], seed?: PlanSeed): CampaignDraft {
  const preset = PRESETS.find((p) => p.id === presetId);
  const base = defaultPlan();
  const plan: CampaignPlan = {
    ...base,
    ...(preset?.plan ?? {}),
    ...(seed ?? {}),
    // Sub-objects arrive as partials (preset / Instant Ad Builder seed) and
    // merge over the defaults.
    targeting: { ...base.targeting, ...(preset?.plan.targeting ?? {}), ...(seed?.targeting ?? {}) },
    budget: { ...base.budget, ...(preset?.plan.budget ?? {}), ...(seed?.budget ?? {}) },
    creative: { ...base.creative, ...(preset?.plan.creative ?? {}), ...(seed?.creative ?? {}) },
  };
  // A blank selection reads as a blocking "Select an ad account" error and
  // disables Launch — preselect every healthy connected account for the plan's
  // platforms (the checkboxes stay editable in "Account & assets").
  plan.accountIds = accounts
    .filter((a) => plan.platforms.includes(a.platform) && a.status === "active" && a.billingOk)
    .map((a) => a.id);
  plan.tracking = { utmTemplate: buildUtmTemplate(), autoTagging: true };
  const ready = withGoogleDefaults(plan);
  return {
    id: uid("draft"),
    name: buildCampaignName(ready),
    plan: ready,
    status: "draft",
    presetId,
    createdBy: "u_admin",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** Deterministic AI copy variants (plan §8.1 Creative agent) — one intentionally risky
 *  variant so the Policy Guard catches it before submission, as in a real draft. */
function generateCopy(plan: CampaignPlan): { headlines: string[]; primaryText: string; descriptions: string[] } {
  const goal = GOAL_META[plan.goal];
  const loc = plan.targeting.locations[0] ?? "your city";
  switch (plan.goal) {
    case "leads":
      return {
        headlines: [`Get more leads in ${loc}`, "Free strategy call with Cluvex", "Marketing systems that book calls"],
        primaryText:
          "Most businesses don't have a lead problem — they have a system problem. Cluvex builds the ads, landing pages and follow-up that turn clicks into booked calls. Get guaranteed results with our proven system — book a free strategy call.",
        descriptions: ["Free 30-minute consultation", "No lock-in contracts", `Trusted by businesses in ${loc}`],
      };
    case "traffic":
      return {
        headlines: ["See how Cluvex works", `Marketing insights for ${loc}`, "Free growth resources"],
        primaryText: `Looking for practical marketing ideas for your business? Explore free guides and case studies from the Cluvex team — written for owners who want ${goal.label.toLowerCase()} without the jargon.`,
        descriptions: ["Free guides and case studies", "Fresh ideas every week"],
      };
    case "calls":
      return {
        headlines: ["Talk to a growth advisor", "Call us for a free consult", "Advice in one call"],
        primaryText: `Prefer to talk? Call the Cluvex team for a free consultation about ads, funnels and follow-up. We'll map the fastest path to more enquiries for your business in ${loc}.`,
        descriptions: ["Free consultation", "Speak to a real advisor"],
      };
    default:
      return {
        headlines: ["Grow with Cluvex", "Start today", "Built for growing businesses"],
        primaryText: "Cluvex helps businesses turn marketing spend into revenue. Explore plans, see customer stories, and start with a free consultation.",
        descriptions: ["See plans and pricing", "Customer stories"],
      };
  }
}

function keywordIdeas(goal: Goal): KeywordSpec[] {
  const base: Record<Goal, string[]> = {
    leads: ["lead generation services", "digital marketing agency near me", "facebook ads management"],
    traffic: ["marketing tips for small business", "how to run facebook ads", "google ads guide"],
    calls: ["marketing consultant phone", "advertising agency contact", "free marketing consultation"],
    sales: ["buy marketing services", "marketing packages pricing", "hire growth agency"],
  };
  return base[goal].map((text, i) => ({ text, matchType: i === 1 ? "exact" : "phrase" }));
}

/**
 * Google Search's hard requirements surface as pre-flight warnings: at least one
 * keyword and ≥3 RSA headlines (≤30 chars each). When Google joins the plan,
 * fill the gaps from the deterministic goal copy — the same "AI keyword ideas"
 * the warnings suggest — so validation starts clean and the launch is useful.
 * Everything stays editable afterwards.
 */
function withGoogleDefaults(plan: CampaignPlan): CampaignPlan {
  if (!plan.platforms.includes("google")) return plan;
  const next: CampaignPlan = { ...plan };
  if (!next.targeting.keywords.some((k) => k.text.trim())) {
    next.targeting = { ...next.targeting, keywords: keywordIdeas(next.goal) };
  }
  const filled = next.creative.headlines.filter((h) => h.trim());
  if (filled.length < 3) {
    for (const suggestion of generateCopy(next).headlines) {
      if (filled.length >= 3) break;
      const candidate = suggestion.slice(0, 30); // Google caps RSA headlines at 30 chars
      if (!filled.some((h) => h.slice(0, 30) === candidate)) filled.push(candidate);
    }
    next.creative = { ...next.creative, headlines: filled };
  }
  return next;
}

/** Quick daily-budget amounts (chips) under ESTIMATED RESULTS / DAY. */
const QUICK_DAILY_AMOUNTS = [250, 500, 1000, 2000, 5000];

function quickAmountLabel(v: number): string {
  return v >= 1000 ? `₹${v / 1000}K` : `₹${v}`;
}

export function LaunchWizard({ presetId, seedPlan, onDone, onGoToHub }: { presetId?: string; seedPlan?: PlanSeed; onDone: () => void; onGoToHub: () => void }) {
  const state = useAdsState();
  const guard = orgGuardrail(state);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<CampaignDraft>(() => newDraft(presetId, state.accounts, seedPlan));
  const [flags, setFlags] = useState<PolicyFlag[]>([]);
  const [submitted, setSubmitted] = useState(false);
  // Inline budget editing in the ESTIMATED RESULTS rail — free text while typing
  // (so partial input survives), committed to plan.budget.daily on blur/Enter.
  const [dailyText, setDailyText] = useState<string | null>(null);
  const [monthlyText, setMonthlyText] = useState<string | null>(null);

  const plan = draft.plan;
  const setPlan = (fn: (p: CampaignPlan) => CampaignPlan) =>
    setDraft((d) => ({ ...d, plan: fn(d.plan), updatedAt: Date.now() }));

  const connectedPlatforms = new Set(state.connections.filter((c) => c.status !== "disconnected").map((c) => c.platform));
  const accounts = state.accounts.filter(
    (a) => plan.platforms.includes(a.platform) && connectedPlatforms.has(a.platform),
  );
  const issues = useMemo(
    () => validatePlan(plan, { accounts: state.accounts, dailyCap: guard.dailyCap, maxBudgetChangePct: guard.maxBudgetChangePct }),
    [plan, state.accounts, guard.dailyCap, guard.maxBudgetChangePct],
  );
  const creativeFlags = useMemo(() => checkCreative(plan.creative), [plan.creative]);
  const destFlags = useMemo(() => checkDestination(plan), [plan]);
  const allFlags = [...creativeFlags, ...destFlags];
  const estimate = useMemo(() => estimateResults(plan), [plan]);
  const preset = PRESETS.find((p) => p.id === draft.presetId) ?? null;
  const approval = useMemo(
    () =>
      needsApproval(plan, {
        firstLaunchOnAccount: !state.campaigns.some((c) => plan.accountIds.includes(c.accountId)),
        existingCampaignNames: state.campaigns.map((c) => c.name),
      }),
    [plan, state.campaigns],
  );

  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  const blocking = errors.length > 0 || allFlags.some((f) => f.severity === "block");

  // ── Facebook sign-in gate (shared hook): the entry button always opens the popup →
  // Facebook's own hosted dialog ("Continue as …", or Facebook's login form in the popup) —
  // we never collect a Facebook password ourselves. After sign-in the shared setup panel
  // ("the connected account and ad account selector") runs, then the launch continues.
  const gate = useFbReauthGate();
  const [fbSelected, setFbSelected] = useState<string[]>([]);

  // Creates the campaign structure on the Facebook Marketing API (real OAuth only), then
  // records the launch locally. On token death (Marketing API 190/102) it clears the token,
  // reopens the sign-in popup and resumes the interrupted launch automatically.
  const runLaunch = async (targetAccounts?: string[]) => {
    if (approval.required) setSubmitted(true);

    // Google Ads: conversion action ("campaign conversion ...") + search campaign
    // on each connected Google account of this plan (real OAuth only).
    const googleAccounts = state.accounts.filter(
      (a) => a.platform === "google" && plan.accountIds.includes(a.id),
    );
    for (const acc of googleAccounts) {
      const res = await fetch("/api/google/launch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: acc.externalId,
          name: draft.name,
          dailyBudget: plan.budget.daily,
          destinationUrl: plan.destination.url ?? "https://cluvex.com/strategy-call",
          headlines: plan.creative.headlines,
          descriptions: plan.creative.descriptions,
          locations: plan.targeting.locations,
          ageRange: plan.targeting.ageRange,
          keywords: plan.targeting.keywords,
          launchMode: plan.launchMode,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        created?: { warnings?: string[] };
      };
      if (!res.ok) {
        toast(body.error ?? `Google Ads rejected the launch on ${acc.name}.`, "error");
        return;
      }
      toast(
        `Google Ads: conversion action + campaign created on ${acc.name}` +
          `${body.created?.warnings?.length ? ` (${body.created.warnings.length} warning(s))` : ""}`,
        "success",
      );
    }

    // Meta: through the re-auth gate + Marketing API as before.
    const st = plan.platforms.includes("meta") ? await fetchFacebookStatus() : null;
    if (st?.configured && st.status === "ready") {
      const payload = {
        name: draft.name,
        goal: plan.goal,
        dailyBudget: plan.budget.daily,
        destinationUrl: plan.destination.url ?? "https://cluvex.com/strategy-call",
        headline: plan.creative.headlines.find((h) => h.trim()) ?? "Cluvex",
        primaryText: plan.creative.primaryText,
        cta: plan.creative.cta,
        locations: plan.targeting.locations,
        ageRange: plan.targeting.ageRange,
        accounts: targetAccounts?.length ? targetAccounts : fbSelected.length ? fbSelected : undefined,
      };
      const attempt = () =>
        fetch("/api/facebook/launch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      let res = await attempt();
      if (res.status === 401) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        if (body.code === "token_expired") {
          await disconnectFacebook();
          const again = await openFacebookAuthPopup();
          if (again.ok) res = await attempt();
          else {
            gate.setNotice({ kind: "error", message: "Facebook sign-in did not finish — the launch was paused." });
            return;
          }
        }
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        gate.setNotice({ kind: "error", message: body.error ?? "Facebook Marketing API rejected the launch." });
        return;
      }
      const body = (await res.json()) as { created?: unknown[] };
      if (body.created?.length) {
        toast(`Created ${body.created.length} campaign structure(s) on Facebook — all paused pending review`, "success");
      }
    }
    doLaunch();
  };

  const onLaunchClick = async () => {
    // The Facebook re-auth gate only applies to Meta launches; Google launches
    // use the stored Google grant (server-enforced in /api/google/launch).
    if (plan.platforms.includes("meta")) {
      const fresh = await gate.ensureFresh();
      if (!fresh.ok) return;
      const summary = fresh.summary;
      if (summary) {
        // The setup panel is the "ad account selector": take its choice and continue
        // launching the campaign (keep any Google accounts already on the plan).
        setFbSelected([summary.adAccountId]);
        setPlan((p) => ({
          ...p,
          accountIds: Array.from(new Set([...p.accountIds, ...summary.storeAccountIds])),
        }));
        toast("Facebook sign-in complete — continuing launch", "success");
        await runLaunch([summary.adAccountId]);
        return;
      }
    }
    // Already connected (setup ran once): launch on the connected Meta accounts.
    const meta = state.accounts.filter((a) => a.platform === "meta");
    await runLaunch(meta.length ? meta.map((a) => a.externalId) : undefined);
  };

  const runPolicy = () => {
    const f = [...checkCreative(plan.creative), ...checkDestination(plan)];
    setFlags(f);
    if (!f.length) toast("Policy Guard: no issues found", "success");
    else toast(`Policy Guard: ${f.filter((x) => x.severity === "block").length} blocking, ${f.filter((x) => x.severity === "warn").length} warnings`, "info");
  };

  const doLaunch = () => {
    saveDraft({ ...draft, status: approval.required ? "approved" : "draft", approvedBy: "u_admin" });
    try {
      const res = launchDraft(draft.id, { mode: plan.launchMode, approvedBy: "u_admin" });
      if (!res.ok) {
        toast(res.error ?? "Launch failed", "error");
        return;
      }
      toast(
        `Launched ${res.campaignIds.length} campaign(s) as ${plan.launchMode}${approval.required ? " · approval recorded" : ""}`,
        "success",
      );
      onDone();
    } catch (e) {
      toast(e instanceof GuardrailError ? e.message : "Launch failed", "error");
    }
  };

  const issueList = (list: Issue[], field: string) =>
    list.filter((i) => i.field === field).map((i) => (
      <div key={i.message} style={{ fontSize: "0.68rem", color: i.level === "error" ? "var(--red-400)" : "var(--yellow-400)", marginTop: "0.25rem" }}>
        {i.level === "error" ? "✕ " : "⚠ "}
        {i.message}
      </div>
    ));

  /** Commit the inline daily-budget input (₹/day) to the plan. */
  const commitDaily = () => {
    const raw = dailyText;
    setDailyText(null);
    if (raw == null) return;
    const stripped = raw.replace(/[^\d.]/g, "");
    if (!stripped) {
      // Cleared field → 0 (surfaces "Set a day budget."); garbage → keep the old value.
      if (!raw.trim()) setPlan((p) => ({ ...p, budget: { ...p.budget, daily: 0 } }));
      return;
    }
    const n = Number(stripped);
    if (Number.isFinite(n) && n >= 0) setPlan((p) => ({ ...p, budget: { ...p.budget, daily: Math.round(n) } }));
  };

  /** Commit the inline monthly-cap input (₹/month → ₹/day at ×30) to the plan. */
  const commitMonthly = () => {
    const raw = monthlyText;
    setMonthlyText(null);
    if (raw == null) return;
    const stripped = raw.replace(/[^\d.]/g, "");
    if (!stripped) {
      if (!raw.trim()) setPlan((p) => ({ ...p, budget: { ...p.budget, daily: 0 } }));
      return;
    }
    const n = Number(stripped);
    if (Number.isFinite(n) && n >= 0) setPlan((p) => ({ ...p, budget: { ...p.budget, daily: Math.round(n / 30) } }));
  };

  /** Instant budget set from the quick amount controls (chips / stepper) in the rail. */
  const setDaily = (value: number) => {
    setDailyText(null);
    setMonthlyText(null);
    setPlan((p) => ({ ...p, budget: { ...p.budget, daily: Math.round(value) } }));
  };

  /** Nudge the daily budget by ±₹100 — clamped to the ₹100 floor and the guardrail cap. */
  const stepDaily = (delta: number) => {
    const current = plan.budget.daily;
    const base = current > 0 ? current : 100;
    const next = Math.min(Math.max(100, base + delta), Math.max(guard.dailyCap, base));
    setDaily(next);
  };

  return (
    <div style={{ display: "flex", gap: "1.1rem", alignItems: "flex-start", flexWrap: "wrap" }}>
      {/* main column */}
      <div style={{ flex: "1 1 520px", minWidth: 0 }}>
        {/* step tracker */}
        <div className="card" style={{ padding: "0.95rem 1.15rem", display: "flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap" }}>
          {STEPS.map((label, i) => (
            <button
              key={label}
              type="button"
              id={`ads-wizard-step-${i + 1}`}
              onClick={() => setStep(i)}
              style={{
                display: "flex", alignItems: "center", gap: "0.45rem", background: "transparent", border: "none",
                cursor: "pointer", padding: "0.25rem 0.4rem",
              }}
            >
              <span className={`step-dot ${i < step ? "completed" : ""} ${i === step ? "active" : ""}`} style={{ width: 22, height: 22, fontSize: "0.66rem" }}>
                {i < step ? "✓" : i + 1}
              </span>
              <span style={{ fontSize: "0.72rem", fontWeight: 700, color: i === step ? "var(--text-primary)" : "var(--text-muted)" }}>{label}</span>
              {i < STEPS.length - 1 ? <span style={{ color: "var(--text-muted)", fontSize: "0.7rem" }}>›</span> : null}
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <button
            className="btn-ghost"
            style={{ fontSize: "0.7rem", padding: "0.3rem 0.7rem" }}
            id="ads-save-draft"
            onClick={() => {
              saveDraft({ ...draft, status: "draft" });
              toast("Draft saved — resume it any time from this step", "info");
            }}
          >
            Save draft
          </button>
          {state.drafts.length ? (
            <select
              className="input"
              style={{ width: 170, fontSize: "0.7rem", padding: "0.3rem 0.5rem" }}
              defaultValue=""
              onChange={(e) => {
                const d = state.drafts.find((x) => x.id === e.target.value);
                if (d) {
                  setDraft(d);
                  setStep(0);
                  toast(`Resumed draft “${d.name}”`, "info");
                }
              }}
            >
              <option value="" disabled>Resume draft…</option>
              {state.drafts.filter((d) => d.status !== "launched").map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          ) : null}
        </div>

        {/* step body */}
        <div className="card" style={{ padding: "1.25rem 1.35rem", marginTop: "1rem" }}>
          {step === 0 ? (
            <div>
              <h2 style={{ fontSize: "1.02rem", fontWeight: 800, color: "var(--text-primary)" }}>Goal & destination</h2>
              <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0.25rem 0 1rem" }}>
                What should this campaign achieve? AI suggests a goal from your page content and pipeline.
              </p>

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1.1rem" }}>
                {(Object.keys(GOAL_META) as Goal[]).map((g) => (
                  <button
                    key={g}
                    id={`ads-goal-${g}`}
                    onClick={() => setPlan((p) => ({ ...p, goal: g }))}
                    className="card"
                    style={{
                      padding: "0.7rem 0.95rem", cursor: "pointer", flex: "1 1 150px", textAlign: "left",
                      background: plan.goal === g ? "var(--accent-glow)" : "var(--bg-elevated)",
                      borderColor: plan.goal === g ? "var(--border-accent)" : "var(--border)",
                    }}
                  >
                    <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)" }}>{GOAL_META[g].label}</div>
                    <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>{GOAL_META[g].blurb}</div>
                  </button>
                ))}
              </div>

              <Field label="Platforms" hint="Facebook/Instagram, Google, or both">
                <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
                  {(["meta", "google"] as Platform[]).map((p) => {
                    const on = plan.platforms.includes(p);
                    const connected = connectedPlatforms.has(p);
                    return (
                      <button
                        key={p}
                        id={`ads-platform-${p}`}
                        className="card"
                        onClick={() =>
                          setPlan((prev) => {
                            const platforms = on ? prev.platforms.filter((x) => x !== p) : [...prev.platforms, p];
                            const accountIds = prev.accountIds.filter((id) => {
                              const acc = state.accounts.find((a) => a.id === id);
                              return acc ? platforms.includes(acc.platform) : false;
                            });
                            // Toggling a platform on: preselect its healthy connected
                            // accounts, so Launch is never blocked by an empty selection.
                            if (!on) {
                              for (const a of state.accounts) {
                                if (a.platform === p && a.status === "active" && a.billingOk && !accountIds.includes(a.id)) {
                                  accountIds.push(a.id);
                                }
                              }
                            }
                            return withGoogleDefaults({ ...prev, platforms, accountIds });
                          })
                        }
                        style={{
                          padding: "0.65rem 0.95rem", cursor: "pointer", display: "flex", gap: "0.55rem", alignItems: "center",
                          background: on ? "var(--accent-glow)" : "var(--bg-elevated)",
                          borderColor: on ? "var(--border-accent)" : "var(--border)",
                        }}
                      >
                        <span style={{ color: PLATFORM_META[p].color, fontWeight: 800 }}>{PLATFORM_META[p].glyph}</span>
                        <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>{PLATFORM_META[p].short}</span>
                        {!connected ? <span className="badge badge-warning" style={{ fontSize: "0.6rem" }}>Not connected</span> : null}
                      </button>
                    );
                  })}
                </div>
                {plan.platforms.some((p) => !connectedPlatforms.has(p)) ? (
                  <div style={{ fontSize: "0.68rem", color: "var(--yellow-400)", marginTop: "0.35rem" }}>
                    One or more platforms are not connected —{" "}
                    <button className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0 0.25rem", color: "var(--accent-light)" }} onClick={onGoToHub}>
                      connect in the hub
                    </button>
                  </div>
                ) : null}
                {issueList(issues, "platforms")}
              </Field>

              <Field label="Destination" hint="A Lead Magnet page from the builder, an instant form (Meta), or a custom URL">
                <select
                  className="input"
                  value={plan.destination.kind}
                  onChange={(e) =>
                    setPlan((p) => ({ ...p, destination: { ...p.destination, kind: e.target.value as CampaignPlan["destination"]["kind"] } }))
                  }
                >
                  <option value="lead_magnet">Lead Magnet page (from the builder)</option>
                  <option value="instant_form">Instant lead form (Meta)</option>
                  <option value="url">Custom URL</option>
                </select>
                {plan.destination.kind === "url" ? (
                  <input
                    className="input"
                    style={{ marginTop: "0.5rem" }}
                    placeholder="https://…"
                    value={plan.destination.url ?? ""}
                    onChange={(e) => setPlan((p) => ({ ...p, destination: { ...p.destination, url: e.target.value } }))}
                  />
                ) : (
                  <select
                    className="input"
                    style={{ marginTop: "0.5rem" }}
                    value={plan.destination.ref}
                    onChange={(e) => setPlan((p) => ({ ...p, destination: { ...p.destination, ref: e.target.value } }))}
                  >
                    {MAGNETS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                )}
                {issueList(issues, "destination.url")}
              </Field>

              {plan.goal === "leads" ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
                  <Field label="Consent text" hint="Shown on the lead form (DPDP/GDPR)">
                    <textarea
                      className="input"
                      rows={2}
                      value={plan.destination.consentText ?? ""}
                      onChange={(e) => setPlan((p) => ({ ...p, destination: { ...p.destination, consentText: e.target.value } }))}
                    />
                  </Field>
                  <Field label="Privacy policy URL" hint="Required on lead pages">
                    <input
                      className="input"
                      value={plan.destination.privacyUrl ?? ""}
                      onChange={(e) => setPlan((p) => ({ ...p, destination: { ...p.destination, privacyUrl: e.target.value } }))}
                    />
                  </Field>
                </div>
              ) : null}
            </div>
          ) : step === 1 ? (
            <div>
              <h2 style={{ fontSize: "1.02rem", fontWeight: 800, color: "var(--text-primary)" }}>Account & assets</h2>
              <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0.25rem 0 1rem" }}>
                Pick ad accounts and tracking. UTM and click-ID templates are applied automatically.
              </p>

              {accounts.length ? (
                <Field label="Ad accounts" hint="One campaign per selected account">
                  <div style={{ display: "grid", gap: "0.45rem" }}>
                    {accounts.map((a) => {
                      const on = plan.accountIds.includes(a.id);
                      return (
                        <label
                          key={a.id}
                          style={{
                            display: "flex", gap: "0.65rem", alignItems: "center", padding: "0.65rem 0.85rem", cursor: "pointer",
                            background: "var(--bg-elevated)", borderRadius: 10, border: `1px solid ${on ? "var(--border-accent)" : "var(--border)"}`,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() =>
                              setPlan((p) => ({
                                ...p,
                                accountIds: on ? p.accountIds.filter((x) => x !== a.id) : [...p.accountIds, a.id],
                              }))
                            }
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>{a.name}</div>
                            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                              {a.externalId} · {a.currency} · {a.timezone}
                              {a.managerExternalId ? ` · login-customer-id ${a.managerExternalId}` : ""}
                            </div>
                          </div>
                          <span className={`badge ${a.billingOk ? "badge-success" : "badge-danger"}`} style={{ fontSize: "0.6rem" }}>
                            {a.billingOk ? "Billing OK" : "Billing issue"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {issueList(issues, "accountIds")}
                </Field>
              ) : (
                <div style={{ padding: "1.25rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.8rem" }}>
                  No ad accounts available for the selected platforms.{" "}
                  <button className="btn-ghost" style={{ color: "var(--accent-light)" }} onClick={onGoToHub}>Connect an account →</button>
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem", marginTop: "0.4rem" }}>
                {plan.platforms.includes("meta") ? (
                  <>
                    <Field label="Facebook Page" hint="Ad identity">
                      <select className="input" value={plan.assets.pageId ?? ""} onChange={(e) => setPlan((p) => ({ ...p, assets: { ...p.assets, pageId: e.target.value } }))}>
                        <option value="">Select a Page…</option>
                        {state.assets.filter((a) => a.type === "page").map((a) => (
                          <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Pixel / dataset" hint="Conversion tracking">
                      <select className="input" value={plan.assets.pixelId ?? ""} onChange={(e) => setPlan((p) => ({ ...p, assets: { ...p.assets, pixelId: e.target.value } }))}>
                        <option value="">Select a pixel…</option>
                        {state.assets.filter((a) => a.type === "pixel").map((a) => (
                          <option key={a.id} value={a.id}>{a.name}{a.status !== "active" ? " ⚠ not firing" : ""}</option>
                        ))}
                      </select>
                    </Field>
                  </>
                ) : null}
                {plan.platforms.includes("google") ? (
                  <Field label="Conversion action" hint="Google Ads conversion tracking">
                    <select className="input" value={plan.assets.conversionActionId ?? ""} onChange={(e) => setPlan((p) => ({ ...p, assets: { ...p.assets, conversionActionId: e.target.value } }))}>
                      <option value="">Select a conversion action…</option>
                      {state.assets.filter((a) => a.type === "conversion_action").map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </Field>
                ) : null}
              </div>

              <Field label="Tracking template" hint="Auto-applied to every destination (plan §5.1 step 2)">
                <input className="input" value={plan.tracking.utmTemplate} onChange={(e) => setPlan((p) => ({ ...p, tracking: { ...p.tracking, utmTemplate: e.target.value } }))} />
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.45rem", fontSize: "0.68rem", color: "var(--green-400)" }}>
                  ✔ UTM template set · ✔ click IDs (fbclid / gclid / wbraid / gbraid) captured with the lead
                  {plan.platforms.includes("google") ? " · ✔ auto-tagging enabled" : ""}
                </div>
              </Field>
            </div>
          ) : step === 2 ? (
            <div>
              <h2 style={{ fontSize: "1.02rem", fontWeight: 800, color: "var(--text-primary)" }}>Audience, location & budget</h2>
              <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0.25rem 0 1rem" }}>
                AI suggests audiences and keywords and estimates reach before you spend.
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
                <Field label="Locations" hint="Comma separated">
                  <input
                    className="input"
                    value={plan.targeting.locations.join(", ")}
                    onChange={(e) => setPlan((p) => ({ ...p, targeting: { ...p.targeting, locations: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } }))}
                  />
                  {issueList(issues, "targeting.locations")}
                </Field>
                <Field label="Languages">
                  <input
                    className="input"
                    value={plan.targeting.languages.join(", ")}
                    onChange={(e) => setPlan((p) => ({ ...p, targeting: { ...p.targeting, languages: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } }))}
                  />
                </Field>
                <Field label="Interests / audiences" hint="Meta — use Advantage+ for broad">
                  <input
                    className="input"
                    value={plan.targeting.interests.join(", ")}
                    onChange={(e) => setPlan((p) => ({ ...p, targeting: { ...p.targeting, interests: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } }))}
                  />
                </Field>
                <Field label="Age range">
                  <div style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
                    <input
                      className="input"
                      type="number"
                      value={plan.targeting.ageRange[0]}
                      onChange={(e) => setPlan((p) => ({ ...p, targeting: { ...p.targeting, ageRange: [Number(e.target.value), p.targeting.ageRange[1]] } }))}
                    />
                    <span style={{ color: "var(--text-muted)" }}>–</span>
                    <input
                      className="input"
                      type="number"
                      value={plan.targeting.ageRange[1]}
                      onChange={(e) => setPlan((p) => ({ ...p, targeting: { ...p.targeting, ageRange: [p.targeting.ageRange[0], Number(e.target.value)] } }))}
                    />
                  </div>
                </Field>
              </div>

              {plan.platforms.includes("google") ? (
                <Field label="Keywords" hint="Google Search — match types respected">
                  <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", marginBottom: "0.45rem" }}>
                    {plan.targeting.keywords.map((k, i) => (
                      <span key={`${k.text}-${i}`} className="badge badge-neutral" style={{ display: "inline-flex", gap: "0.4rem", alignItems: "center" }}>
                        {k.text} · {k.matchType}
                        <button
                          style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}
                          onClick={() => setPlan((p) => ({ ...p, targeting: { ...p.targeting, keywords: p.targeting.keywords.filter((_, j) => j !== i) } }))}
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                  <button
                    className="btn-secondary"
                    style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem" }}
                    id="ads-keyword-ideas"
                    onClick={() => {
                      setPlan((p) => ({ ...p, targeting: { ...p.targeting, keywords: keywordIdeas(p.goal) } }));
                      toast("AI keyword ideas added — review before launch", "info");
                    }}
                  >
                    ✨ AI keyword ideas
                  </button>
                  {issueList(issues, "targeting.keywords")}
                </Field>
              ) : null}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.8rem" }}>
                <Field label="Daily budget (₹)" hint={`Guardrail cap ₹${guard.dailyCap.toLocaleString("en-IN")}`}>
                  <input
                    className="input"
                    type="number"
                    value={plan.budget.daily}
                    onChange={(e) => setPlan((p) => ({ ...p, budget: { ...p.budget, daily: Number(e.target.value) } }))}
                  />
                  {issueList(issues, "budget.daily")}
                </Field>
                <Field label="Start date">
                  <input
                    className="input"
                    type="date"
                    value={new Date(plan.budget.startAt).toISOString().slice(0, 10)}
                    onChange={(e) => setPlan((p) => ({ ...p, budget: { ...p.budget, startAt: new Date(e.target.value).getTime() } }))}
                  />
                </Field>
                <Field label="End date (optional)" hint="Leave empty for ongoing">
                  <input
                    className="input"
                    type="date"
                    value={plan.budget.endAt ? new Date(plan.budget.endAt).toISOString().slice(0, 10) : ""}
                    onChange={(e) => setPlan((p) => ({ ...p, budget: { ...p.budget, endAt: e.target.value ? new Date(e.target.value).getTime() : undefined } }))}
                  />
                  {issueList(issues, "budget.endAt")}
                </Field>
              </div>

              <Field label="Schedule">
                <select className="input" value={plan.budget.schedule} onChange={(e) => setPlan((p) => ({ ...p, budget: { ...p.budget, schedule: e.target.value as CampaignPlan["budget"]["schedule"] } }))}>
                  <option value="always">Run all day</option>
                  <option value="business_hours">Business hours only</option>
                </select>
              </Field>
            </div>
          ) : step === 3 ? (
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
                <h2 style={{ fontSize: "1.02rem", fontWeight: 800, color: "var(--text-primary)", margin: 0 }}>Creative</h2>
                <div style={{ flex: 1 }} />
                <button
                  className="btn-secondary"
                  id="ads-ai-copy"
                  style={{ fontSize: "0.74rem", padding: "0.42rem 0.95rem" }}
                  onClick={() => {
                    const copy = generateCopy(plan);
                    setPlan((p) => ({ ...p, creative: { ...p.creative, ...copy, aiGenerated: true } }));
                    toast("AI draft written — review and pass the Policy Guard before launching", "info");
                  }}
                >
                  ✨ AI generate variants
                </button>
                <button className="btn-primary" style={{ fontSize: "0.74rem", padding: "0.42rem 0.95rem" }} id="ads-policy-check" onClick={runPolicy}>
                  Run Policy Guard
                </button>
              </div>
              <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0.25rem 0 1rem" }}>
                Per-placement previews are generated on submit. The Policy Guard blocks income/guarantee claims before anything reaches the platform.
              </p>

              <Field label="Headlines" hint="Google RSA uses up to 15 · keep ≤ 30 characters">
                {plan.creative.headlines.map((h, i) => (
                  <div key={i} style={{ display: "flex", gap: "0.45rem", marginBottom: "0.45rem" }}>
                    <input
                      className="input"
                      value={h}
                      placeholder={`Headline ${i + 1}`}
                      onChange={(e) => {
                        const headlines = plan.creative.headlines.slice();
                        headlines[i] = e.target.value;
                        setPlan((p) => ({ ...p, creative: { ...p.creative, headlines } }));
                      }}
                    />
                    {plan.creative.headlines.length > 1 ? (
                      <button
                        className="btn-ghost"
                        onClick={() => setPlan((p) => ({ ...p, creative: { ...p.creative, headlines: p.creative.headlines.filter((_, j) => j !== i) } }))}
                      >
                        ✕
                      </button>
                    ) : null}
                  </div>
                ))}
                <button
                  className="btn-ghost"
                  style={{ fontSize: "0.72rem", padding: "0.3rem 0.7rem" }}
                  onClick={() => setPlan((p) => ({ ...p, creative: { ...p.creative, headlines: [...p.creative.headlines, ""] } }))}
                >
                  + Add headline
                </button>
                {issueList(issues, "creative.headlines")}
              </Field>

              <Field label="Primary text" hint="Meta primary text / Google description">
                <textarea
                  className="input"
                  rows={4}
                  value={plan.creative.primaryText}
                  onChange={(e) => setPlan((p) => ({ ...p, creative: { ...p.creative, primaryText: e.target.value } }))}
                />
                {issueList(issues, "creative.primaryText")}
              </Field>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
                <Field label="Call to action">
                  <select className="input" value={plan.creative.cta} onChange={(e) => setPlan((p) => ({ ...p, creative: { ...p.creative, cta: e.target.value } }))}>
                    {CTA_OPTIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Language">
                  <select className="input" value={plan.creative.language} onChange={(e) => setPlan((p) => ({ ...p, creative: { ...p.creative, language: e.target.value } }))}>
                    {["English", "Hindi", "Bengali", "Spanish"].map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </Field>
              </div>

              {/* policy flags */}
              {allFlags.length ? (
                <div style={{ marginTop: "1rem", display: "grid", gap: "0.5rem" }}>
                  {allFlags.map((f) => (
                    <div
                      key={`${f.ruleId}-${f.phrase}`}
                      style={{
                        padding: "0.75rem 0.95rem", borderRadius: 12, border: `1px solid ${f.severity === "block" ? "color-mix(in srgb, var(--red-500) 35%, transparent)" : "color-mix(in srgb, var(--yellow-500) 35%, transparent)"}`,
                        background: f.severity === "block" ? "color-mix(in srgb, var(--red-500) 8%, transparent)" : "color-mix(in srgb, var(--yellow-500) 8%, transparent)",
                      }}
                    >
                      <div style={{ display: "flex", gap: "0.55rem", alignItems: "center", flexWrap: "wrap" }}>
                        <span className={`badge ${f.severity === "block" ? "badge-danger" : "badge-warning"}`} style={{ fontSize: "0.6rem" }}>
                          {f.severity === "block" ? "BLOCK" : "WARN"}
                        </span>
                        <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-primary)" }}>{f.category}</span>
                        <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>triggered by</span>
                        <code style={{ fontSize: "0.72rem", color: "var(--red-400)", background: "color-mix(in srgb, var(--black) 25%, transparent)", padding: "0.1rem 0.35rem", borderRadius: 6 }}>{f.phrase}</code>
                      </div>
                      <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "0.35rem" }}>{f.message}</div>
                      <div style={{ display: "flex", gap: "0.55rem", alignItems: "center", marginTop: "0.45rem", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Suggested rewrite:</span>
                        <code style={{ fontSize: "0.72rem", color: "var(--green-400)", background: "color-mix(in srgb, var(--black) 25%, transparent)", padding: "0.1rem 0.35rem", borderRadius: 6 }}>{f.suggestion}</code>
                        {f.field !== "destination.url" && f.field !== "destination.consentText" && f.field !== "destination.privacyUrl" ? (
                          <button
                            className="btn-secondary"
                            style={{ fontSize: "0.68rem", padding: "0.25rem 0.65rem" }}
                            onClick={() => {
                              setPlan((p) => ({ ...p, creative: applySuggestion(p.creative, f) }));
                              setFlags((prev) => prev.filter((x) => x !== f));
                              toast("Compliant rewrite applied", "success");
                            }}
                          >
                            Apply rewrite
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : flags.length === 0 && submitted ? (
                <div style={{ marginTop: "1rem", fontSize: "0.76rem", color: "var(--green-400)" }}>✔ Policy Guard passed</div>
              ) : null}
            </div>
          ) : (
            /* step 4 — review & approve */
            <div>
              <h2 style={{ fontSize: "1.02rem", fontWeight: 800, color: "var(--text-primary)" }}>Review & approve</h2>
              <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0.25rem 0 1rem" }}>
                Full summary, estimated results and risk flags before anything is created on the platforms.
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem 1.4rem", fontSize: "0.78rem" }}>
                {[
                  ["Campaign name", buildCampaignName(plan)],
                  ["Goal", GOAL_META[plan.goal].label],
                  ["Platforms", plan.platforms.map((p) => PLATFORM_META[p].short).join(" + ") || "—"],
                  ["Accounts", plan.accountIds.map((id) => state.accounts.find((a) => a.id === id)?.name ?? id).join(", ") || "—"],
                  ["Destination", plan.destination.kind === "url" ? plan.destination.url ?? "—" : plan.destination.ref],
                  ["Locations", plan.targeting.locations.join(", ")],
                  ["Keywords", plan.targeting.keywords.map((k) => k.text).join(", ") || "— (Meta only)"],
                  ["Daily budget", fmtMoney(plan.budget.daily)],
                  ["Schedule", plan.budget.schedule === "always" ? "All day" : "Business hours"],
                  ["Tracking", "UTM template + click IDs"],
                  ["Creative", `${plan.creative.headlines.filter((h) => h.trim()).length} headline(s)${plan.creative.aiGenerated ? " · AI generated" : ""}`],
                  ["Policy Guard", allFlags.length ? `${allFlags.filter((f) => f.severity === "block").length} blocking · ${allFlags.filter((f) => f.severity === "warn").length} warnings` : "Passed"],
                ].map(([label, value]) => (
                  <div key={label}>
                    <div style={{ fontSize: "0.66rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div>
                    <div style={{ color: "var(--text-primary)", fontWeight: 600, marginTop: "0.15rem" }}>{value}</div>
                  </div>
                ))}
              </div>

              <div className="divider" />

              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.45rem" }}>DIFF VS DEFAULTS</div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                {diffVsDefaults(plan, preset).map((d) => (
                  <div key={d}>· {d}</div>
                ))}
              </div>

              {(errors.length > 0 || warnings.length > 0) && (
                <div style={{ marginTop: "0.95rem" }}>
                  <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.45rem" }}>VALIDATION</div>
                  {errors.map((i) => (
                    <div key={i.message} style={{ fontSize: "0.75rem", color: "var(--red-400)" }}>✕ {i.message}</div>
                  ))}
                  {warnings.map((i) => (
                    <div key={i.message} style={{ fontSize: "0.75rem", color: "var(--yellow-400)" }}>⚠ {i.message}</div>
                  ))}
                </div>
              )}

              {approval.required ? (
                <div style={{ marginTop: "0.95rem", padding: "0.85rem 1rem", borderRadius: 12, background: "color-mix(in srgb, var(--yellow-500) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--yellow-500) 30%, transparent)" }}>
                  <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--yellow-400)" }}>Approval required (plan §5.3 LC-4)</div>
                  {approval.reasons.map((r) => (
                    <div key={r} style={{ fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>· {r}</div>
                  ))}
                </div>
              ) : null}

              <div style={{ marginTop: "1rem" }}>
                <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.45rem" }}>LAUNCH AS</div>
                <div style={{ display: "grid", gap: "0.4rem" }}>
                  {(Object.keys(LAUNCH_MODE_LABEL) as CampaignPlan["launchMode"][]).map((m) => (
                    <label key={m} style={{ display: "flex", gap: "0.55rem", alignItems: "center", fontSize: "0.78rem", color: "var(--text-secondary)", cursor: "pointer" }}>
                      <input type="radio" checked={plan.launchMode === m} onChange={() => setPlan((p) => ({ ...p, launchMode: m }))} id={`ads-launch-mode-${m}`} />
                      {LAUNCH_MODE_LABEL[m]}
                    </label>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.65rem", marginTop: "1.25rem", flexWrap: "wrap" }}>
                <button
                  className="btn-primary"
                  id="ads-launch-final"
                  disabled={blocking || gate.phase !== "idle"}
                  onClick={onLaunchClick}
                >
                  {gate.phase === "checking"
                    ? "Checking Facebook…"
                    : gate.phase === "popup"
                      ? "Waiting for Facebook…"
                      : approval.required
                        ? "Approve & launch"
                        : "Launch campaign"}{" "}
                  {gate.phase === "idle" ? "→" : ""}
                </button>
                <button className="btn-secondary" onClick={() => { saveDraft({ ...draft, status: "draft" }); toast("Draft saved", "info"); }}>
                  Save as draft
                </button>
                <button className="btn-ghost" onClick={onDone}>Cancel</button>
              </div>

              {/* Facebook re-auth gate notices (popup blocked, denial, missing permission…) */}
              <FbGateNoticeBanner notice={gate.notice} onRetry={onLaunchClick} />
              {blocking ? (
                <div style={{ fontSize: "0.72rem", color: "var(--red-400)", marginTop: "0.65rem" }}>
                  Fix the blocking issues above before launching — nothing is created on the platforms.
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* nav */}
        <div style={{ display: "flex", gap: "0.65rem", marginTop: "1rem" }}>
          <button className="btn-secondary" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>← Back</button>
          {step < STEPS.length - 1 ? (
            <button className="btn-primary" id="ads-wizard-next" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
              Next →
            </button>
          ) : null}
        </div>
      </div>

      {/* live summary rail (plan §14) */}
      <div className="card" style={{ flex: "0 1 300px", padding: "1.15rem 1.25rem", position: "sticky", top: "1.25rem" }}>
        <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)" }}>{draft.name}</div>
        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
          {GOAL_META[plan.goal].label} · {plan.platforms.map((p) => PLATFORM_META[p].short).join(" + ")}
        </div>

        <div className="divider" style={{ margin: "0.9rem 0" }} />

        <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>ESTIMATED RESULTS / DAY</div>
        <div style={{ display: "grid", gap: "0.45rem", marginTop: "0.55rem", fontSize: "0.76rem" }}>
          {[
            ["Reach", `${estimateLabel(estimate.reach[0])} – ${estimateLabel(estimate.reach[1])}`],
            ["Impressions", `${estimateLabel(estimate.impressionsPerDay[0])} – ${estimateLabel(estimate.impressionsPerDay[1])}`],
            ["Clicks", `${estimateLabel(estimate.clicksPerDay[0])} – ${estimateLabel(estimate.clicksPerDay[1])}`],
            ["Leads / conversions", `${estimate.leadsPerDay[0]} – ${estimate.leadsPerDay[1]}`],
            ["Cost per lead", `₹${estimate.cpl[0]} – ₹${estimate.cpl[1]}`],
          ].map(([label, value]) => (
            <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: "0.6rem" }}>
              <span style={{ color: "var(--text-muted)" }}>{label}</span>
              <span style={{ color: "var(--text-primary)", fontWeight: 700 }}>{value}</span>
            </div>
          ))}

          {/* editable budget (amount) — every estimate above recomputes from it */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem" }}>
            <span style={{ color: "var(--text-muted)" }} title="What Facebook may spend per day">Daily budget</span>
            <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
              <button
                type="button"
                className="btn-ghost"
                id="ads-wizard-budget-minus"
                aria-label="Decrease daily budget by ₹100"
                title="− ₹100"
                onClick={() => stepDaily(-100)}
                style={{ padding: "0.12rem 0.42rem", borderRadius: "6px", fontSize: "0.85rem", lineHeight: 1.2, color: "var(--text-secondary)", fontWeight: 700 }}
              >
                −
              </button>
              <span style={{ color: "var(--text-muted)" }}>₹</span>
              <input
                className="input"
                id="ads-wizard-daily-budget"
                inputMode="numeric"
                aria-label="Daily budget in rupees"
                title="Daily budget (₹) — also editable in the Audience & budget step"
                style={{ width: 92, textAlign: "right", fontSize: "0.76rem", padding: "0.22rem 0.45rem", fontWeight: 700 }}
                value={dailyText ?? String(plan.budget.daily)}
                onChange={(e) => setDailyText(e.target.value)}
                onBlur={commitDaily}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setDailyText(null);
                }}
              />
              <button
                type="button"
                className="btn-ghost"
                id="ads-wizard-budget-plus"
                aria-label="Increase daily budget by ₹100"
                title="+ ₹100"
                onClick={() => stepDaily(100)}
                style={{ padding: "0.12rem 0.42rem", borderRadius: "6px", fontSize: "0.85rem", lineHeight: 1.2, color: "var(--text-secondary)", fontWeight: 700 }}
              >
                +
              </button>
            </span>
          </div>
          {/* quick amount (budget) presets — one tap, estimates above rescale instantly */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginTop: "0.15rem" }} role="group" aria-label="Quick daily budget amounts">
            {QUICK_DAILY_AMOUNTS.map((v) => {
              const disabled = guard.dailyCap > 0 && v > guard.dailyCap;
              const active = dailyText == null && monthlyText == null && plan.budget.daily === v;
              return (
                <button
                  key={v}
                  type="button"
                  id={`ads-wizard-chip-${v}`}
                  disabled={disabled}
                  aria-pressed={active}
                  title={
                    disabled
                      ? `Above the ₹${guard.dailyCap.toLocaleString("en-IN")}/day guardrail cap`
                      : `Set the daily budget to ₹${v.toLocaleString("en-IN")}`
                  }
                  onClick={() => setDaily(v)}
                  style={{
                    padding: "0.18rem 0.55rem",
                    borderRadius: "var(--radius-pill)",
                    fontSize: "0.66rem",
                    fontWeight: 700,
                    cursor: disabled ? "not-allowed" : "pointer",
                    border: `1px solid ${active ? "var(--border-accent)" : "var(--border)"}`,
                    background: active ? "var(--accent-glow)" : "transparent",
                    color: disabled ? "var(--text-muted)" : active ? "var(--accent-light)" : "var(--text-secondary)",
                    opacity: disabled ? 0.5 : 1,
                  }}
                >
                  {quickAmountLabel(v)}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem" }}>
            <span style={{ color: "var(--text-muted)" }} title="Daily budget × 30 days">Monthly spend (cap)</span>
            <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
              <span style={{ color: "var(--text-muted)" }}>₹</span>
              <input
                className="input"
                id="ads-wizard-monthly-budget"
                inputMode="numeric"
                aria-label="Monthly spend cap in rupees"
                title="Monthly spend cap (₹) — sets the daily budget at ÷30"
                style={{ width: 92, textAlign: "right", fontSize: "0.76rem", padding: "0.22rem 0.45rem", fontWeight: 700 }}
                value={monthlyText ?? String(estimate.monthlySpend)}
                onChange={(e) => setMonthlyText(e.target.value)}
                onBlur={commitMonthly}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setMonthlyText(null);
                }}
              />
            </span>
          </div>
          {issueList(issues, "budget.daily")}
        </div>

        <div className="divider" style={{ margin: "0.9rem 0" }} />

        <div style={{ display: "grid", gap: "0.4rem", fontSize: "0.72rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "var(--text-muted)" }}>Policy Guard</span>
            <span className={`badge ${allFlags.some((f) => f.severity === "block") ? "badge-danger" : allFlags.length ? "badge-warning" : "badge-success"}`}>
              {allFlags.length ? `${allFlags.length} flag(s)` : "Clean"}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "var(--text-muted)" }}>Validation</span>
            <span className={`badge ${errors.length ? "badge-danger" : warnings.length ? "badge-warning" : "badge-success"}`}>
              {errors.length ? `${errors.length} error(s)` : warnings.length ? `${warnings.length} warning(s)` : "Ready"}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "var(--text-muted)" }}>Kill switch</span>
            <span className={`badge ${state.killSwitch ? "badge-danger" : "badge-success"}`}>{state.killSwitch ? "ON — AI paused" : "Off"}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "var(--text-muted)" }}>Guardrail cap</span>
            <span style={{ color: "var(--text-primary)", fontWeight: 700 }}>{fmtMoney(guard.dailyCap)}/day</span>
          </div>
        </div>
      </div>

      {/* shared post-sign-in setup panel (account selector + campaigns to sync + Page) */}
      {gate.setupPanel}
    </div>
  );
}
