"use client";

// AI Ads Portal — Instant Ad Builder: campaign launch in 4 short steps:
//   1. Select Niche (+ optional discount)  2. What Will This Ad Promote?  3. Target platform(s)  4. Bring Your Ad to Life
// (Generate With AI / Start With Blank) → Create Ad → the ad screen: edit the copy, then Publish.
// The AI agent drafts the offer, the ad copy and the search keywords; Publish
// launches through the separate Meta and Google engines (their own parameter
// sets and endpoints). The 5-step wizard is only the advanced path.
// "Create a great ad campaign in minutes!"

import { useState } from "react";
import { Modal, toast } from "@/components/pipeline/ui";
import { useFbReauthGate } from "./fb-gate";
import { useAdsState } from "./store";
import { NichePicker, useAdsAccount } from "./account-gate";
import { BUSINESS_NICHES } from "./business-niches";
import { builtinOffers } from "@/lib/ai-ads/promote";
import { builtinAd, type CreatedAd } from "@/lib/ai-ads/create-ad";
import { AdStudio, BuildingAd, type StudioValue } from "./ad-studio";
import { GoogleGLogo } from "./google-connect-panel";
import { renderAdSvg, svgToPngDataUrl } from "./ad-image";
import {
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

const STEPS = ["Select Niche", "What To Promote", "Platforms", "Create Ad"];

/** Prompt shown under the suggestions; {{Category Niche}} is replaced by the chosen niche when you press Generate. */
const promptFor = (topic: string): string =>
  `Provide me with the top 5 high converting ad offers to generate new business for the {{${topic || "Category Niche"}}} business niche.`;

/** The topic inside the {{ }} of the prompt. "Category Niche" (the untouched placeholder) means: use the chosen niche. */
function promptTopic(prompt: string, niche: string): string {
  const m = prompt.match(/\{\{\s*([^{}]+?)\s*\}\}/);
  const typed = m ? m[1].trim() : "";
  return !typed || /^category niche$/i.test(typed) ? niche : typed;
}

const ALL_NICHES = new Set(BUSINESS_NICHES.flatMap((g) => g.niches));

/** Discount choices on step 1 ("Include a discount offer?"). */
/** Picking "No" means the ad goes out without a discount. */
const NO_DISCOUNT = "none";
const DISCOUNTS = ["10% off", "20% off", "30% off", "50% off", "Buy 1 Get 1 free", "Free consultation", "Free trial"];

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
              background: i <= step ? "var(--blue-600)" : "var(--border)",
              flexShrink: 0,
            }}
          />
          {i < STEPS.length - 1 ? (
            <div style={{ height: 3, flex: 1, borderRadius: 2, background: i < step ? "var(--blue-600)" : "var(--border)" }} />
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
  // The business niche from the sign-up profile (stored on the server) is the default pick when it is one the builder knows.
  const accountNiche = useAdsAccount()?.business?.niche;
  const defaultNiche = accountNiche && ALL_NICHES.has(accountNiche) ? accountNiche : "";
  // null = untouched (use the sign-up niche); "" = the user cleared it.
  const [pickedNiche, setNicheLabel] = useState<string | null>(null);
  const nicheLabel = pickedNiche ?? defaultNiche;
  const [discount, setDiscount] = useState("");
  // Step 4 — "Bring Your Ad to Life": the AI writes the copy, or you start from a blank ad.
  const [creativeMode, setCreativeMode] = useState<"ai" | "blank">("ai");
  // The ad built by the Claude AI Employee (or started blank) — everything on the Ad Studio screen. null until "Create Ad".
  const [studio, setStudio] = useState<StudioValue | null>(null);
  const [creativeFrom, setCreativeFrom] = useState<"ai" | "blank" | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildPhase, setBuildPhase] = useState(0);
  const [engineNoteAd, setEngineNoteAd] = useState<string | null>(null);
  const [destination, setDestination] = useState<string>(defaultPlan().destination.url ?? "https://cluvex.com/strategy-call");
  const businessName = useAdsAccount()?.business?.name ?? "";
  // Step 3 — "Confirm Your Target Ad Platform(s)": nothing is pre-ticked.
  const [platforms, setPlatforms] = useState<{ meta: boolean; google: boolean }>({ meta: false, google: false });
  // Step 2 — "What Will This Ad Promote?"
  const [promoteMode, setPromoteMode] = useState<"ai" | "own">("ai");
  const [round, setRound] = useState(0);
  const [pickedSuggestion, setPickedSuggestion] = useState<number | null>(null);
  const [suggestionEdits, setSuggestionEdits] = useState<Record<number, string>>({});
  const [editingSuggestion, setEditingSuggestion] = useState<number | null>(null);
  // null = untouched: the box shows the chosen niche inside {{ }} and follows niche changes.
  const [promptEdited, setPromptEdited] = useState<string | null>(null);
  const prompt = promptEdited ?? promptFor(nicheLabel);
  // Claude AI Employee: server-written suggestions (null = show the built-in ones) and the engine note.
  const [claudeIdeas, setClaudeIdeas] = useState<string[] | null>(null);
  const [engineNote, setEngineNote] = useState<{ engine: "claude" | "builtin"; text: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [improving, setImproving] = useState(false);
  const [offerDraft, setOfferDraft] = useState<NicheOffer | null>(null);
  const [budget, setBudget] = useState<number>(500);
  const [launchMode, setLaunchMode] = useState<"paused" | "active">("paused");
  const [publishing, setPublishing] = useState(false);
  const [results, setResults] = useState<PublishResult[] | null>(null);

  // The AI agent's offer — editable, defaulted per niche (no effect needed).
  const baseOffer = offerFor(nicheLabel);
  const offer = offerDraft ?? (discount && discount !== NO_DISCOUNT ? { ...baseOffer, title: `${discount[0].toUpperCase()}${discount.slice(1)} — ${baseOffer.title.replace(/^\d+% Off /, "")}` } : baseOffer);
  const aiDraft = nicheLabel ? nicheAdDraft(nicheLabel, offer) : null;
  // The ad that gets published: whatever is on the Ad Studio screen (AI-written or typed from blank); keywords come from the niche.
  const draft = aiDraft && studio
    ? {
        ...aiDraft,
        goal: studio.goal,
        headlines: studio.headlines.map((h) => h.trim()).filter(Boolean),
        primaryText: (studio.adCopies[studio.copyUsed] || studio.adCopies.find((c) => c.trim()) || "").trim(),
        descriptions: studio.descriptions.map((d) => d.trim()).filter(Boolean),
      }
    : aiDraft;
  const creativeReady = !!draft && draft.headlines.length > 0 && draft.primaryText.length > 0;

  const connectedPlatforms = new Set(
    state.connections.filter((c) => c.status !== "disconnected").map((c) => c.platform),
  );
  // Only the ad accounts of the platforms chosen on the Platforms step are offered for publishing.
  const googleAccounts = state.accounts.filter(
    (a) => a.platform === "google" && platforms.google && connectedPlatforms.has(a.platform),
  );
  const metaAccounts = state.accounts.filter(
    (a) => a.platform === "meta" && platforms.meta && connectedPlatforms.has(a.platform),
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
      destinationUrl: studio?.utm.trim() ? `${destination}${destination.includes("?") ? "&" : "?"}${studio.utm.trim().replace(/^[?&]/, "")}` : destination,
      headlines: draft.headlines,
      descriptions: draft.descriptions,
      primaryText: draft.primaryText,
      cta: studio?.cta ?? offer.cta,
      keywords: draft.keywords,
      locations: studio?.locations.trim() ? studio.locations.split(",").map((l) => l.trim()).filter(Boolean) : defaultPlan().targeting.locations,
      ageRange: studio ? [studio.ageMin, studio.ageMax] : defaultPlan().targeting.ageRange,
      launchMode,
    };
    // Facebook needs a picture: the owner's upload, else the AI image rasterised to PNG (skipped where canvas isn't available).
    if (targetsMeta.length && studio && process.env.NODE_ENV !== "test") {
      try {
        const dataUrl = studio.upload ?? (await svgToPngDataUrl(renderAdSvg(studio.image, { name: businessName || "Business", cta: studio.cta })));
        input.imageBase64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      } catch {
        toast("Couldn't prepare the ad image — publishing without it.", "warn");
      }
    }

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

  /** The Studio value for an ad: Claude's / the built-in draft, or an empty ad to write yourself. */
  function studioFrom(ad: CreatedAd | null): StudioValue {
    const base = builtinAd({ niche: nicheLabel, discount, offer: offer.title, platforms, creativeMode: "ai", business: {} });
    const image = ad?.image ?? { ...base.image, headline: offer.title.replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").trim() || base.image.headline, subline: "", badge: "" };
    const pad = (list: string[] | undefined) => [...(list ?? []), "", "", ""].slice(0, 3);
    return {
      adCopies: pad(ad?.adCopies), headlines: pad(ad?.headlines), descriptions: pad(ad?.descriptions),
      copyUsed: 0, cta: ad?.cta ?? "Learn more", image, upload: null,
      goal: draft?.goal ?? aiDraft?.goal ?? "leads",
      locations: defaultPlan().targeting.locations.join(", "),
      ageMin: defaultPlan().targeting.ageRange[0], ageMax: defaultPlan().targeting.ageRange[1], utm: "",
    };
  }

  /** "Create Ad →": the Claude AI Employee evaluates every step and builds the ad (or you start from blank). */
  async function createAd() {
    if (building) return;
    // Coming back with the same choice keeps what is already on the Ad Studio screen.
    if (studio && creativeFrom === creativeMode) { setStep(4); return; }
    if (creativeMode === "blank") {
      setStudio(studioFrom(null));
      setCreativeFrom("blank");
      setEngineNoteAd(null);
      setStep(4);
      return;
    }
    setBuilding(true);
    setBuildPhase(0);
    const phase = setTimeout(() => setBuildPhase(1), 1800);
    const started = Date.now();
    let ad: CreatedAd | null = null;
    let note: string | null = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch("/api/ai-ads/create-ad", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ niche: nicheLabel, discount, offer: offer.title, platforms, creativeMode }),
      });
      const j = (await res.json().catch(() => ({}))) as Partial<CreatedAd> & { ok?: boolean; error?: string };
      if (res.ok && j.ok !== false && j.headlines?.length && j.adCopies?.length) {
        ad = j as CreatedAd;
        if (ad.engine !== "claude") note = "Claude isn't connected yet (ANTHROPIC_API_KEY is not set) — this ad was drafted with the built-in writer. You can edit everything.";
      } else throw new Error(j.error ?? "failed");
    } catch {
      ad = builtinAd({ niche: nicheLabel, discount, offer: offer.title, platforms, creativeMode, business: { name: businessName || undefined } });
      note = "Couldn't reach the AI — this ad was drafted with the built-in writer. You can edit everything.";
    } finally {
      clearTimeout(timer);
    }
    // Let the loading screen be seen for a moment (not under test).
    const minimum = process.env.NODE_ENV === "test" ? 0 : 2600;
    const wait = Math.max(0, minimum - (Date.now() - started));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    clearTimeout(phase);
    setStudio(studioFrom(ad));
    setCreativeFrom("ai");
    setEngineNoteAd(note);
    setBuilding(false);
    setStep(4);
  }

  /**
   * Claude AI Employee: write five offers for the topic inside the prompt's {{ }}. The box shows the chosen niche there; if you
   * change it (for example to "Car Wash") the new topic is what the suggestions are written for. Falls back to the built-in ideas.
   */
  async function generateIdeas() {
    const topic = promptTopic(prompt, nicheLabel);
    if (generating || !topic) return;
    setGenerating(true);
    const next = round + 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000); // never leave the button stuck on "Generating…"
    try {
      const res = await fetch("/api/ai-ads/promote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ action: "suggest", niche: topic, discount, round: next, prompt: prompt.replace(/\{\{[^{}]*\}\}/g, topic) }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; suggestions?: string[]; engine?: "claude" | "builtin"; error?: string };
      if (!res.ok || j.ok === false || !j.suggestions?.length) throw new Error(j.error ?? "failed");
      setClaudeIdeas(j.suggestions);
      setPromptEdited(prompt.replace(/\{\{[^{}]*\}\}/, `{{${topic}}}`)); // the box now names the topic the ideas are for
      setEngineNote(j.engine === "claude"
        ? { engine: "claude", text: `✨ Written by your Claude AI Employee for ${topic}` }
        : { engine: "builtin", text: `Claude isn't connected yet (ANTHROPIC_API_KEY is not set) — showing built-in ideas for ${topic}.` });
    } catch {
      setClaudeIdeas(builtinOffers(topic, discount, next));
      setPromptEdited(prompt.replace(/\{\{[^{}]*\}\}/, `{{${topic}}}`));
      setEngineNote({ engine: "builtin", text: `Couldn't reach the AI — showing built-in ideas for ${topic}.` });
    } finally {
      clearTimeout(timer);
    }
    setRound(next);
    setPickedSuggestion(null);
    setSuggestionEdits({});
    setEditingSuggestion(null);
    setGenerating(false);
  }

  /** Claude sharpens the offer written in "Write Your Own". */
  async function improveOwn() {
    if (improving || !offer.title.trim() || !nicheLabel) return;
    setImproving(true);
    try {
      const res = await fetch("/api/ai-ads/promote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "improve", niche: nicheLabel, discount, offer: offer.title }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; offer?: string; engine?: "claude" | "builtin" };
      if (res.ok && j.ok !== false && j.offer) {
        setOfferDraft({ ...offer, title: j.offer });
        setEngineNote(j.engine === "claude"
          ? { engine: "claude", text: "✨ Sharpened by your Claude AI Employee" }
          : { engine: "builtin", text: "Claude isn't connected yet (ANTHROPIC_API_KEY is not set), so your offer was left as written." });
      } else setEngineNote({ engine: "builtin", text: "Couldn't reach the AI — your offer was left as written." });
    } catch {
      setEngineNote({ engine: "builtin", text: "Couldn't reach the AI — your offer was left as written." });
    }
    setImproving(false);
  }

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

      {!results && step < 4 ? <StepDots step={step} /> : null}
      {gate.setupPanel}

      {/* 1 — Select Your Target Niche: searchable industry list + optional discount */}
      {!results && step === 0 ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "1.15rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--blue-600)", marginBottom: "0.3rem" }}>Select Your Target Niche</div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>Select your industry to create a targeted ad.</div>
          <div style={{ display: "grid", gap: "0.8rem" }}>
            <NichePicker id="ads-instant-niche-select" label="Select Category Niche" placeholder="Select your business niche" clearable value={nicheLabel} onChange={(v) => { setNicheLabel(v); setOfferDraft(null); setPickedSuggestion(null); setSuggestionEdits({}); setRound(0); setClaudeIdeas(null); setEngineNote(null); setPromptEdited(null); setStudio(null); setCreativeFrom(null); }} />
            <label htmlFor="ads-instant-discount" style={{ display: "block", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 12, padding: "0.55rem 0.9rem 0.6rem" }}>
              <span style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "var(--accent-light)", marginBottom: 2 }}>Include a discount offer?</span>
              <select
                id="ads-instant-discount"
                aria-label="Include a discount offer"
                value={discount}
                onChange={(e) => { setDiscount(e.target.value); setOfferDraft(null); setPickedSuggestion(null); setSuggestionEdits({}); setClaudeIdeas(null); setEngineNote(null); }}
                style={{ width: "100%", background: "transparent", border: "none", outline: "none", color: discount ? "var(--text-primary)" : "var(--text-muted)", fontSize: "0.95rem", cursor: "pointer" }}
              >
                <option value="" style={{ color: "#111", background: "#fff" }}>Select discount offer</option>
                <option value={NO_DISCOUNT} style={{ color: "#111", background: "#fff" }}>No</option>
                {DISCOUNTS.map((d) => <option key={d} value={d} style={{ color: "#111", background: "#fff" }}>{d}</option>)}
              </select>
            </label>
          </div>
          {nicheLabel ? (
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.8rem" }}>
              Your AI agent will draft the offer and the ad for <strong style={{ color: "var(--text-secondary)" }}>{nicheLabel}</strong>.
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 2 — What Will This Ad Promote? (AI suggestion or your own), then the offer details */}
      {!results && step === 1 ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "1.15rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--blue-600)", marginBottom: "0.3rem" }}>What Will This Ad Promote?</div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>📝 This could be a special offer or a key service.</div>

          <div role="radiogroup" aria-label="How to choose what to promote" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.7rem", marginBottom: "1rem" }}>
            {([
              { id: "ai" as const, label: "AI Suggestion", icon: "🤖" },
              { id: "own" as const, label: "Write Your Own", icon: "✏️" },
            ]).map((m) => {
              const on = promoteMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  id={`ads-promote-mode-${m.id}`}
                  onClick={() => setPromoteMode(m.id)}
                  style={{ display: "flex", alignItems: "center", gap: "0.6rem", padding: "0.85rem 0.9rem", borderRadius: 12, cursor: "pointer", textAlign: "left", color: on ? "var(--text-primary)" : "var(--text-muted)", background: on ? "color-mix(in srgb, var(--accent) 10%, var(--bg-elevated))" : "var(--bg-elevated)", border: on ? "2px solid var(--accent)" : "1px solid var(--border)" }}
                >
                  <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: "50%", border: `2px solid ${on ? "var(--accent)" : "var(--text-muted)"}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {on ? <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent)" }} /> : null}
                  </span>
                  <span aria-hidden="true">{m.icon}</span>
                  <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>{m.label}</span>
                </button>
              );
            })}
          </div>

          {promoteMode === "ai" ? (
            <>
              <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.6rem" }}>Select from AI suggestions based on top performing ads:</div>
              <div role="radiogroup" aria-label="AI suggestions" style={{ display: "grid", gap: "0.5rem" }}>
                {(claudeIdeas ?? builtinOffers(nicheLabel, discount, round)).map((text, i) => {
                  const shown = suggestionEdits[i] ?? text;
                  const on = pickedSuggestion === i;
                  return (
                    <div key={`${round}-${i}`} style={{ display: "flex", alignItems: "center", gap: "0.6rem", padding: "0.6rem 0.8rem", borderRadius: 12, background: "var(--bg-elevated)", border: on ? "2px solid var(--accent)" : "1px solid var(--border)" }}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={`Promote: ${shown}`}
                        id={`ads-suggestion-${i}`}
                        onClick={() => { setPickedSuggestion(i); setOfferDraft({ ...offer, title: shown }); }}
                        style={{ width: 18, height: 18, borderRadius: "50%", border: `2px solid ${on ? "var(--accent)" : "var(--text-muted)"}`, background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, padding: 0 }}
                      >
                        {on ? <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent)" }} /> : null}
                      </button>
                      {editingSuggestion === i ? (
                        <input
                          autoFocus
                          aria-label="Edit suggestion"
                          style={{ ...fieldStyle, flex: 1 }}
                          value={shown}
                          onChange={(e) => { setSuggestionEdits((m) => ({ ...m, [i]: e.target.value })); if (on) setOfferDraft({ ...offer, title: e.target.value }); }}
                          onBlur={() => setEditingSuggestion(null)}
                          onKeyDown={(e) => { if (e.key === "Enter") setEditingSuggestion(null); }}
                        />
                      ) : (
                        <span style={{ flex: 1, fontSize: "0.86rem", color: "var(--text-secondary)" }}>{shown}</span>
                      )}
                      <button type="button" aria-label="Edit suggestion" onClick={() => setEditingSuggestion(i)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--accent-light)", fontSize: "0.95rem" }}>✎</button>
                    </div>
                  );
                })}
              </div>

              <div style={{ marginTop: "1rem", borderRadius: 14, padding: 3, background: "linear-gradient(135deg, #a855f7, #22d3ee 60%, #34d399)" }}>
                <textarea
                  id="ads-promote-prompt"
                  aria-label="Prompt for the AI suggestions"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPromptEdited(e.target.value)}
                  style={{ display: "block", width: "100%", resize: "vertical", border: "none", outline: "none", borderRadius: 11, padding: "0.8rem 0.9rem", fontSize: "0.82rem", lineHeight: 1.5, background: "var(--bg-panel)", color: "var(--text-primary)" }}
                />
              </div>
              <div style={{ textAlign: "right", marginTop: "0.6rem" }}>
                <button
                  type="button"
                  id="ads-promote-generate"
                  disabled={generating}
                  onClick={() => void generateIdeas()}
                  style={{ padding: "0.5rem 1.2rem", borderRadius: 999, cursor: "pointer", fontSize: "0.82rem", fontWeight: 600, color: "var(--text-primary)", background: "var(--bg-panel)", border: "2px solid transparent", backgroundImage: "linear-gradient(var(--bg-panel), var(--bg-panel)), linear-gradient(135deg, #a855f7, #22d3ee)", backgroundOrigin: "border-box", backgroundClip: "padding-box, border-box" }}
                >
                  {generating ? "Generating…" : "↻ Generate"}
                </button>
                {engineNote ? <div style={{ fontSize: "0.7rem", marginTop: "0.4rem", color: engineNote.engine === "claude" ? "var(--green-400)" : "var(--text-muted)" }}>{engineNote.text}</div> : null}
              </div>
            </>
          ) : (
            <div>
              <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.5rem" }}>Tips for High-Converting Offers:</div>
              <ul style={{ margin: "0 0 1rem", padding: 0, listStyle: "none", display: "grid", gap: "0.35rem", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                {["Include Specific value ($X off, X% discount)", "Add urgency (limited time, Today only)", "Keep it clear and concise"].map((t) => (
                  <li key={t} style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                    <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--blue-600)", flexShrink: 0 }} />
                    {t}
                  </li>
                ))}
              </ul>
              <label htmlFor="ads-own-offer" style={{ position: "relative", display: "block", border: "1.5px solid var(--blue-600)", borderRadius: 12, padding: "0.55rem 0.9rem 0.6rem", background: "var(--bg-elevated)" }}>
                <span style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "var(--accent-light)", marginBottom: 2 }}>Ad Offer</span>
                <textarea
                  id="ads-own-offer"
                  rows={3}
                  maxLength={300}
                  placeholder="Write your ad offer here"
                  value={offerDraft ? offer.title : ""}
                  onChange={(e) => setOfferDraft({ ...offer, title: e.target.value })}
                  style={{ width: "100%", resize: "vertical", border: "none", outline: "none", background: "transparent", color: "var(--text-primary)", fontSize: "0.9rem", lineHeight: 1.5, paddingRight: "1.8rem" }}
                />
                {offerDraft && offer.title ? (
                  <button type="button" aria-label="Clear ad offer" onClick={() => setOfferDraft({ ...offer, title: "" })} style={{ position: "absolute", right: 12, top: 10, background: "none", border: "none", cursor: "pointer", color: "var(--accent-light)", fontSize: "1rem" }}>✕</button>
                ) : null}
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", marginTop: "0.6rem", flexWrap: "wrap" }}>
                <button type="button" id="ads-own-improve" className="btn-secondary" disabled={improving || !offerDraft || !offer.title.trim()} onClick={() => void improveOwn()} style={{ fontSize: "0.78rem" }}>
                  {improving ? "Improving…" : "✨ Improve with Claude"}
                </button>
                {engineNote ? <span style={{ fontSize: "0.7rem", color: engineNote.engine === "claude" ? "var(--green-400)" : "var(--text-muted)" }}>{engineNote.text}</span> : null}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* 3 — Confirm Your Target Ad Platform(s) */}
      {!results && step === 2 ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "1.15rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--blue-600)", marginBottom: "0.3rem" }}>Confirm Your Target Ad Platform(s)</div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>Select platforms to attract different audiences.</div>
          <div role="group" aria-label="Target ad platforms" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.8rem" }}>
            {([
              { id: "meta" as const, label: "Facebook", logo: (
                <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#1877F2" /><path d="M16.6 15.5l.5-3.5h-3.3v-2.2c0-1 .5-1.9 2-1.9h1.5V5s-1.4-.2-2.7-.2c-2.7 0-4.5 1.7-4.5 4.7V12H7v3.5h3.1V24h3.7v-8.5h2.8z" fill="#fff" /></svg>
              ) },
              { id: "google" as const, label: "Google", logo: <GoogleGLogo size={26} /> },
            ]).map((p) => {
              const on = platforms[p.id];
              return (
                <label
                  key={p.id}
                  htmlFor={`ads-platform-${p.id}`}
                  style={{ display: "flex", alignItems: "center", gap: "0.8rem", padding: "0.85rem 1rem", borderRadius: 12, cursor: "pointer", background: on ? "color-mix(in srgb, var(--accent) 10%, var(--bg-elevated))" : "var(--bg-elevated)", border: on ? "2px solid var(--accent)" : "1px solid var(--border)" }}
                >
                  <input
                    id={`ads-platform-${p.id}`}
                    type="checkbox"
                    checked={on}
                    onChange={(e) => { setPlatforms((cur) => ({ ...cur, [p.id]: e.target.checked })); setTargetIds(null); }}
                    style={{ width: 18, height: 18, accentColor: "var(--accent)", cursor: "pointer" }}
                  />
                  <span style={{ display: "inline-flex", width: 30, justifyContent: "center" }}>{p.logo}</span>
                  <span style={{ fontSize: "0.88rem", color: "var(--text-secondary)", fontWeight: 600 }}>{p.label}</span>
                </label>
              );
            })}
          </div>
          {!platforms.meta && !platforms.google ? (
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.8rem" }}>Pick at least one platform to continue.</div>
          ) : null}
        </div>
      ) : null}

      {/* 4 — building screen while the Claude AI Employee writes the ad */}
      {!results && step === 3 && building ? <BuildingAd phase={buildPhase} /> : null}

      {/* 4 — Bring Your Ad to Life: Generate With AI / Start With Blank */}
      {!results && step === 3 && !building ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "1.15rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--blue-600)", marginBottom: "0.3rem" }}>Bring Your Ad to Life</div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>Let our AI work its magic or take creative control—your ad, your choice!</div>
          <div role="radiogroup" aria-label="How to create the ad" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.7rem" }}>
            {([
              { id: "ai" as const, label: "Generate With AI", icon: "🤖" },
              { id: "blank" as const, label: "Start With Blank", icon: "" },
            ]).map((m) => {
              const on = creativeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  id={`ads-creative-${m.id}`}
                  onClick={() => setCreativeMode(m.id)}
                  style={{ display: "flex", alignItems: "center", gap: "0.6rem", padding: "0.85rem 0.9rem", borderRadius: 12, cursor: "pointer", textAlign: "left", color: on ? "var(--text-primary)" : "var(--text-muted)", background: on ? "color-mix(in srgb, var(--accent) 10%, var(--bg-elevated))" : "var(--bg-elevated)", border: on ? "2px solid var(--accent)" : "1px solid var(--border)" }}
                >
                  <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: "50%", border: `2px solid ${on ? "var(--accent)" : "var(--text-muted)"}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {on ? <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent)" }} /> : null}
                  </span>
                  {m.icon ? <span aria-hidden="true">{m.icon}</span> : null}
                  <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 5 — Ad Studio: the Claude-built ad, ready to edit and launch */}
      {!results && step === 4 && draft && studio ? (
        <AdStudio
          title={studio.headlines.find((h) => h.trim()) ? `${studio.headlines.find((h) => h.trim())}` : offer.title}
          value={studio}
          onChange={(patch) => setStudio((cur) => (cur ? { ...cur, ...patch } : cur))}
          platforms={platforms}
          businessName={businessName}
          siteHost={(() => { try { return new URL(destination).host; } catch { return "yourwebsite.com"; } })()}
          warning={engineNoteAd}
          // Portal to <body> so it fills the window; tests render inside their own container instead.
          portal={process.env.NODE_ENV !== "test"}
          launchLabel={platforms.meta && !platforms.google ? "Launch Facebook Ad" : platforms.google && !platforms.meta ? "Launch Google Ad" : `Launch Ads${selectedAccounts.length ? ` (${selectedAccounts.length})` : ""}`}
          launchDisabled={!selectedAccounts.length || !creativeReady}
          launching={publishing}
          onBack={() => setStep(3)}
          onWizard={() => onEditInWizard(draft ? nichePlanSeed(draft) : null)}
          onLaunch={() => void publish()}
          requiredSettings={
            <div>
              <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.8rem" }}>
                Website link (where the ad sends people)
                <input id="ads-instant-url" style={{ ...fieldStyle, marginTop: "0.25rem" }} value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="https://yourwebsite.com" />
              </label>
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
                          style={{ accentColor: "var(--blue-600)" }}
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
                        style={{ accentColor: "var(--blue-600)" }}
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
                  <span style={{ fontSize: "0.72rem", color: "var(--red-400)" }}>No ad accounts connected — use ⚙ Connect accounts first.</span>
                ) : null}
              </div>
              {accounts.length && !selectedAccounts.length ? (
                <div style={{ fontSize: "0.72rem", color: "var(--yellow-400)", marginTop: "0.55rem" }}>
                  Select at least one ad account to publish to.
                </div>
              ) : null}
            </div>
          }
        />
      ) : null}

      {/* Results */}
      {results ? (
        <div id="ads-instant-results" style={{ display: "grid", gap: "0.65rem" }}>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--blue-600)" }}>Publish Report</div>
          {results.map((r, i) => (
            <div
              key={`${r.platform}-${r.account}-${i}`}
              style={{
                border: `1px solid ${r.ok ? "color-mix(in srgb, var(--green-500) 35%, transparent)" : "color-mix(in srgb, var(--red-400) 35%, transparent)"}`,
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
                <div key={w} style={{ color: "var(--yellow-400)", fontSize: "0.72rem", marginTop: "0.2rem" }}>⚠ {w}</div>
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
        ) : step === 1 || step === 2 ? (
          <>
            <button className="btn-secondary" id="ads-instant-back" onClick={() => setStep(step - 1)}>← Back</button>
            <button className="btn-primary" id="ads-instant-next" disabled={step === 2 && !platforms.meta && !platforms.google} onClick={() => setStep(step + 1)}>Next →</button>
          </>
        ) : step === 3 ? (
          building ? null : (
            <>
              <button className="btn-secondary" id="ads-instant-back" onClick={() => setStep(2)}>← Back</button>
              <button className="btn-primary" id="ads-instant-create" onClick={() => void createAd()}>Create Ad →</button>
            </>
          )
        ) : null}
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
