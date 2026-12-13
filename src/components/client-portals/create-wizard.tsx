"use client";

// Client Portals — creation wizard (plan §4.1): Select Snapshot modal (tabs, search,
// hover actions, Blank Snapshot) → Find address (Places autocomplete + manual) →
// Company details → submit runs the atomic create transaction.

import { useEffect, useMemo, useRef, useState } from "react";
import { AnalysisLive, type LiveAnalysis } from "./analysis-live";
import { failedBuildMessage, incompleteBuildNote } from "./build-problem";
import { Field, Modal, toast } from "@/components/pipeline/ui";
import { fetchCategories, fetchSnapshot, listSnapshots, type CategoryOption, searchPlaces, lookupBusiness, analyzeBusiness, getAnalysisJob, launchPortal, getCreateJob, type AnalysisJobView, type CreatePortalPayload, type SnapshotPublic } from "./api";
import type { PortalCard } from "@/lib/client-portals/types";
import type { PlaceSuggestion } from "@/lib/client-portals/places";
import { slugify } from "@/lib/client-portals/slugs";
import { LaunchProgress, type LaunchState } from "./launch-progress";

const STEPS = ["Select Snapshot", "Find Address", "Company Details"] as const;

/** Built-in directory used when Google Places isn't configured (graceful fallback). */
const SAMPLE_PLACES: PlaceSuggestion[] = [
  { placeId: "sim_1", name: "Anushree's Fine Dine", address: "21 MG Road, Shivajinagar", city: "Bengaluru", state: "Karnataka", country: "India", zip: "560001", lat: 12.9756, lng: 77.6066 },
  { placeId: "sim_2", name: "Spice Route Kitchen", address: "14 Park Street", city: "Kolkata", state: "West Bengal", country: "India", zip: "700016", lat: 22.5535, lng: 88.3524 },
  { placeId: "sim_3", name: "Bombay Brew Café", address: "3rd Floor, Linking Road", city: "Mumbai", state: "Maharashtra", country: "India", zip: "400050", lat: 19.0607, lng: 72.8362 },
  { placeId: "sim_4", name: "Chandni Salon & Spa", address: "Block B, Connaught Place", city: "New Delhi", state: "Delhi", country: "India", zip: "110001", lat: 28.6315, lng: 77.2167 },
  { placeId: "sim_5", name: "Green Valley Grocers", address: "7 Anna Salai", city: "Chennai", state: "Tamil Nadu", country: "India", zip: "600002", lat: 13.0604, lng: 80.2496 },
  { placeId: "sim_6", name: "Pink City Handicrafts", address: "Hawa Mahal Road", city: "Jaipur", state: "Rajasthan", country: "India", zip: "302002", lat: 26.9239, lng: 75.8267 },
];

/** Simulated autocomplete — used while GOOGLE_MAPS_API_KEY is unset or unreachable. */
function sampleSuggestions(query: string): PlaceSuggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  return SAMPLE_PLACES.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      p.city.toLowerCase().includes(q) ||
      p.address.toLowerCase().includes(q),
  ).slice(0, 5);
}

const OTHER = "__other";

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York"];

function newIdempotencyKey(): string {
  return `cp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CreateWizard({ onClose, onCreated }: { onClose: () => void; onCreated: (card: PortalCard) => void }) {
  const [step, setStep] = useState(0);
  const [maximized, setMaximized] = useState(false);
  const [allSnapshots, setAllSnapshots] = useState<SnapshotPublic[] | null>(null);
  const [tab, setTab] = useState<"system" | "mine" | "imported">("system");
  const [query, setQuery] = useState("");
  const [snapshot, setSnapshot] = useState<SnapshotPublic | null>(null);
  const [guide, setGuide] = useState<{ name: string; steps: string[] } | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());

  // Address step
  const [manual, setManual] = useState(false);
  const [placeQuery, setPlaceQuery] = useState("");
  const [hoverPlace, setHoverPlace] = useState<PlaceSuggestion | null>(null);
  const [mapQuery, setMapQuery] = useState("");
  const [place, setPlace] = useState<PlaceSuggestion | null>(null);
  const [address, setAddress] = useState({ address: "", city: "", state: "", country: "India", zip: "" });
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [placesConfigured, setPlacesConfigured] = useState<boolean | null>(null);

  // Details step
  const [details, setDetails] = useState({
    firstName: "",
    lastName: "",
    email: "",
    businessName: "",
    phone: "",
    website: "",
    timezone: TIMEZONES[0],
    includeSampleData: true,
    accountType: "business",
    codeDigits: 6,
  });
  // Business category — preset from the chosen snapshot template, editable. It decides which
  // Products & Services the AI agent prepares for the portal.
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [category, setCategory] = useState<string>("");
  const [customType, setCustomType] = useState("");
  const [linkName, setLinkName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [autofill, setAutofill] = useState<"idle" | "loading" | "done" | "none">("idle");
  const categoryTouched = useRef(false);
  const [autofillNote, setAutofillNote] = useState("");
  // The launch sequence: 360° analysis first, then the build.
  const [launch, setLaunch] = useState<LaunchState | null>(null);
  // Resolvers the launch sequence waits on (Screen A "continue", Screen B "every step shown").
  const continueRef = useRef<(() => void) | null>(null);
  // The AI agent's analysis, started when Company Details opens so the client can watch it while filling in the form.
  const [live, setLive] = useState<LiveAnalysis | null>(null);
  const liveToken = useRef(0);
  const liveSig = (): string => [details.businessName.trim().toLowerCase(), address.city.trim().toLowerCase(), category === OTHER || !category ? customType.trim().toLowerCase() : category].join("|");
  async function startLive(): Promise<void> {
    const business = details.businessName.trim();
    if (business.length < 2) return;
    const sig = liveSig();
    const token = ++liveToken.current;
    const niche = category === OTHER || !category ? customType.trim() : categories.find((c) => c.id === category)?.label ?? "";
    setLive({ sig, business, state: "running", view: null });
    try {
      const { jobId } = await analyzeBusiness({ businessName: business, city: address.city, niche, ...(category && category !== OTHER ? { category } : {}), idempotencyKey: idempotencyKey.current });
      const t0 = Date.now();
      for (;;) {
        const view = (await getAnalysisJob(jobId)).job;
        if (token !== liveToken.current) return;
        setLive({ sig, business, state: view.status === "done" ? "done" : "running", view });
        if (view.status === "done" || Date.now() - t0 > 60_000) break;
        await new Promise((r) => setTimeout(r, 500));
      }
    } catch (e) {
      if (token === liveToken.current) setLive({ sig, business, state: "error", view: null, error: e instanceof Error ? e.message : undefined });
    }
  }
  // Starts once when the details step opens with a business name (from the address lookup); later edits offer "analyse again" instead of re-running on every keystroke.
  useEffect(() => {
    if (step !== 2 || live || details.businessName.trim().length < 2) return;
    const t = setTimeout(() => { void startLive(); }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, details.businessName, live]);
  const settledRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    fetchCategories().then((r) => setCategories(r.categories)).catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    const blank = snapshot.id === "snap_blank";
    setCategory(blank ? "" : snapshot.businessCategory ?? OTHER);
    setCustomType(blank || snapshot.businessCategory ? "" : snapshot.name);
  }, [snapshot]);

  useEffect(() => {
    let cancelled = false;
    listSnapshots("all", "")
      .then((res) => {
        if (!cancelled) setAllSnapshots(res.snapshots);
      })
      .catch(() => {
        if (!cancelled) setAllSnapshots([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Tab counts like the reference sheet — "Snapshot Templates (123)" excludes the
  // Blank Snapshot card, which sits first in the grid but isn't a template.
  const counts = useMemo(() => {
    const all = allSnapshots ?? [];
    return {
      system: all.filter((s) => s.type === "system" && s.id !== "snap_blank").length,
      mine: all.filter((s) => s.type === "mine").length,
      imported: all.filter((s) => s.type === "imported").length,
    };
  }, [allSnapshots]);

  const snapshots = useMemo(() => {
    if (allSnapshots === null) return null;
    const q = query.trim().toLowerCase();
    return allSnapshots.filter(
      (s) => s.type === tab && (!q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)),
    );
  }, [allSnapshots, tab, query]);

  // Debounced Google Places lookup — real autocomplete via /api/places, falling
  // back to the simulated directory while GOOGLE_MAPS_API_KEY is unset or the
  // request fails. Suggestions render only while the query is 2+ characters.
  useEffect(() => {
    const q = placeQuery.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchPlaces(q)
        .then((res) => {
          if (cancelled) return;
          const live = res.configured && !res.error;
          setPlacesConfigured(live);
          setSuggestions(live ? res.suggestions : sampleSuggestions(q));
        })
        .catch(() => {
          if (cancelled) return;
          setPlacesConfigured(false);
          setSuggestions(sampleSuggestions(q));
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placeQuery]);

  // The map follows what is typed (debounced so the embed doesn't reload on every keystroke).
  useEffect(() => {
    const q = placeQuery.trim();
    const timer = setTimeout(() => setMapQuery(q.length >= 3 ? q : ""), 600);
    return () => clearTimeout(timer);
  }, [placeQuery]);

  const slugPreview = useMemo(() => slugify(linkName || details.businessName), [linkName, details.businessName]);

  function choosePlace(p: PlaceSuggestion) {
    setPlace(p);
    setPlaceQuery(p.name);
    setAddress({ address: p.address, city: p.city, state: p.state, country: p.country, zip: p.zip });
    setDetails((d) => (d.businessName ? d : { ...d, businessName: p.name }));
    setManual(true);
  }

  // Continue: leaving Find Address pre-fills Company Details from what was picked / typed.
  function goNext() {
    if (step === 1) {
      const typed = placeQuery.trim();
      // Nothing picked yet: use the top result of the lookup the map is showing (real places only, not the simulated list).
      const p = place ?? (!manual && placesConfigured && suggestions[0] ? suggestions[0] : null);
      if (p) {
        setPlace(p);
        setAddress({ address: p.address, city: p.city, state: p.state, country: p.country || "India", zip: p.zip });
      }
      const name = p?.name || typed;
      if (name) setDetails((d) => (d.businessName ? d : { ...d, businessName: name }));
      void autofillFromGoogle([name, p?.address, p?.city].filter(Boolean).join(" ") || typed);
    }
    setStep(step + 1);
  }

  /** After Find Address: look the business up on Google and fill every EMPTY Company Details field (never overwrites typing). */
  async function autofillFromGoogle(q: string) {
    if (q.trim().length < 2) return;
    setAutofill("loading");
    try {
      const r = await lookupBusiness(q);
      setAutofillNote(r.error ?? "");
      setDetails((d) => ({ ...d, phone: d.phone || r.phone, website: d.website || r.website }));
      setAddress((a) => ({ address: a.address || r.address, city: a.city || r.city, state: a.state || r.state, country: a.country || "India", zip: a.zip || r.zip }));
      // Google's category is more accurate than the template's preset — unless the reseller already picked one.
      if (r.categoryId && !categoryTouched.current) setCategory(r.categoryId);
      setAutofill(r.found || r.categoryId ? "done" : "none");
    } catch {
      setAutofill("none");
    }
  }

  function openGuide(id: string, name: string) {
    fetchSnapshot(id)
      .then((res) => setGuide({ name, steps: res.guide.steps }))
      .catch(() => setGuide({ name, steps: ["Setup guide unavailable right now."] }));
  }

  async function submit() {
    setFormError(null);
    if (!details.firstName.trim() || !details.businessName.trim() || !details.email.trim()) {
      setFormError("First name, business name and a client email are required.");
      return;
    }
    const categoryLabel = categories.find((c) => c.id === category)?.label ?? "";
    const niche = category === OTHER || !category ? customType.trim() : categoryLabel;
    if (details.includeSampleData && !niche) {
      setFormError("Pick the business category (or describe the business type) so the AI agent can prepare its products & services.");
      return;
    }
    setSubmitting(true);
    const payload: CreatePortalPayload = {
      snapshotId: snapshot?.id ?? "snap_blank",
      firstName: details.firstName.trim(),
      lastName: details.lastName.trim(),
      email: details.email.trim(),
      businessName: details.businessName.trim(),
      niche,
      ...(category && category !== OTHER ? { category } : {}),
      ...(snapshot && snapshot.id !== "snap_blank" ? { templateName: snapshot.name } : {}),
      phone: details.phone.trim(),
      website: details.website.trim(),
      timezone: details.timezone,
      address: address.address,
      city: address.city,
      state: address.state,
      country: address.country,
      zip: address.zip,
      includeSampleData: details.includeSampleData,
      accountType: details.accountType,
      codeDigits: details.codeDigits,
      idempotencyKey: idempotencyKey.current,
    };
    if (linkName.trim()) payload.slug = slugPreview;
    try {
      // 1) 360° analysis as a job — each step appears as the server finishes it. Never blocks the launch.
      let analysis: AnalysisJobView | null = null;
      if (live?.state === "done" && live.view && live.sig === liveSig()) {
        // Already analysed while the details were filled in: show the finished findings, no second run.
        analysis = live.view;
        setLaunch({ phase: "analyzing", analysis });
      } else try {
        setLaunch({ phase: "analyzing", analysis: null });
        const { jobId } = await analyzeBusiness({ businessName: payload.businessName, city: address.city, niche, ...(category && category !== OTHER ? { category } : {}), idempotencyKey: payload.idempotencyKey });
        const t0 = Date.now();
        for (;;) {
          analysis = (await getAnalysisJob(jobId)).job;
          setLaunch({ phase: "analyzing", analysis });
          if (analysis.status === "done" || Date.now() - t0 > 60_000) break;
          await new Promise((r) => setTimeout(r, 500));
        }
      } catch {
        analysis = null;
      }
      // Let the reseller read the findings; the screen auto-continues (Pause / Continue now).
      if (analysis) await new Promise<void>((resolve) => { continueRef.current = resolve; setTimeout(resolve, 45_000); });
      continueRef.current = null;

      // 2) the real build job — poll its stages.
      setLaunch({ phase: "building", analysis, build: null });
      const started = await launchPortal(payload);
      let build = null as Awaited<ReturnType<typeof getCreateJob>> | null;
      for (;;) {
        build = await getCreateJob(started.jobId);
        setLaunch({ phase: "building", analysis, build: build.job });
        if (build.job.status !== "running") break;
        await new Promise((r) => setTimeout(r, 600));
      }
      // A portal that was created but did not pass every check yet still exists: show it, with the reasons. Only a build that produced nothing is an error.
      const incomplete = build.job.status === "setup_incomplete" && !!build.portal;
      if ((build.job.status !== "done" && !incomplete) || !build.portal) {
        throw new Error(failedBuildMessage(build.job));
      }
      await new Promise<void>((resolve) => { settledRef.current = resolve; setTimeout(resolve, 8_000); }); // show every step ticked
      settledRef.current = null;
      const portal = build.portal;
      if (incomplete) toast(incompleteBuildNote(build.job), "error");
      else toast(
        build.job.dueCredits > 0 ? `${portal.businessName} created — ${build.job.dueCredits} credits (billing Due).` : `${portal.businessName} created.`,
        "success",
      );
      onCreated(portal);
      setLaunch(null);
      setSubmitting(false);
    } catch (e) {
      idempotencyKey.current = newIdempotencyKey(); // a retry gets a fresh key
      setLaunch({ phase: "error", message: e instanceof Error ? e.message : "Creation failed." });
      setSubmitting(false);
    }
  }

  return (
    <>
    {launch ? (
      <LaunchProgress
        state={launch}
        business={details.businessName.trim()}
        categoryLabel={categories.find((c) => c.id === category)?.label ?? customType}
        onContinue={() => continueRef.current?.()}
        onBuildSettled={() => settledRef.current?.()}
        onRetry={() => { setLaunch(null); void submit(); }}
        onClose={() => setLaunch(null)}
      />
    ) : null}
    <Modal
      id="create-portal-wizard"
      persistent
      title={step === 0 ? "Select Snapshot Template" : STEPS[step]}
      subtitle={step === 0 ? undefined : `Step ${step + 1} of 3 · New Client Portal`}
      onClose={onClose}
      width={step === 0 ? 1120 : 640}
      maxHeight={step === 0 ? "98vh" : undefined}
      avoidSidebar={step === 0 && !maximized}
      maximizable={step === 0}
      // Maximize only exists on the template gallery (step 1). Steps 2–3 are a compact form —
      // a leftover "maximized" flag made them full-screen and pushed their content under the sidebar.
      maximized={step === 0 && maximized}
      onToggleMaximize={() => setMaximized((m) => !m)}
      footer={
        step === 0 ? (
          <>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              id="wizard-next"
              className="btn-primary"
              disabled={!snapshot}
              onClick={() => setStep(1)}
              style={{ opacity: snapshot ? 1 : 0.45, cursor: snapshot ? "pointer" : "not-allowed" }}
            >
              Continue
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn-secondary" onClick={() => setStep(step - 1)}>
              Back
            </button>
            {step < 2 ? (
              <button type="button" id="wizard-next" className="btn-primary" onClick={goNext}>
                Continue
              </button>
            ) : (
              <button type="button" id="wizard-submit" className="btn-primary" disabled={submitting} onClick={submit}>
                {submitting ? (details.includeSampleData ? "Researching your business, then preparing products & services…" : "Creating…") : "Create Client Portal"}
              </button>
            )}
          </>
        )
      }
    >
      {/* Step dots */}
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
        {STEPS.map((s, i) => (
          <div
            key={s}
            className={`step-dot ${i < step ? "completed" : i === step ? "active" : ""}`}
            title={s}
            style={{ width: 26, height: 26, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: "0.7rem", border: "1px solid var(--border)", color: "var(--text-muted)" }}
          >
            {i + 1}
          </div>
        ))}
      </div>

      {step === 0 ? (
        <div
          className="snap-gallery"
          style={{
            background: "rgba(255,255,255,0.03)",
            borderRadius: "var(--radius-lg)",
            border: "1px solid rgba(255,255,255,0.1)",
            padding: "1.15rem 1.25rem 1.35rem",
            // Scrollable gallery — vertical scrollbar at the right edge; the fixed
            // 4-column grid below overflows horizontally on narrow windows, so the
            // horizontal scrollbar shows along the bottom. The cap keeps the modal
            // itself from scrolling (its dark scrollbars would be invisible here and
            // would clip the bottom scrollbar): header + step dots + footer + body
            // padding leave 100vh − 231px in maximized mode, 90vh − 245px otherwise.
            maxHeight: maximized
              ? "calc(100vh - 245px)"
              : "calc(98vh - 190px)",
            overflow: "auto",
          }}
        >
          {/* Tabs with counts — "Snapshot Templates (123)" per Template.png */}
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: "0.6rem 1rem", borderBottom: "1px solid rgba(255,255,255,0.1)", marginBottom: "1rem" }}>
          <div style={{ display: "flex", gap: "1.6rem" }}>
            {(["system", "mine", "imported"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "0 0 0.7rem",
                  marginBottom: "-1px",
                  fontSize: "0.82rem",
                  fontWeight: tab === t ? 700 : 500,
                  color: tab === t ? "var(--text-primary)" : "var(--text-muted)",
                  borderBottom: tab === t ? "2px solid var(--accent)" : "2px solid transparent",
                }}
              >
                {t === "system" ? "Snapshot Templates" : t === "mine" ? "My Snapshots" : "Imported Snapshots"} ({counts[t]})
              </button>
            ))}
          </div>

          {/* Search — right aligned on the tab row, placeholder "Snapshot name" */}
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.5rem" }}>
            <div style={{ position: "relative", width: 230 }}>
              <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.8"
                aria-hidden="true"
                style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", width: 14, height: 14 }}
              >
                <circle cx="9" cy="9" r="5.5" />
                <path d="M13 13l4 4" strokeLinecap="round" />
              </svg>
              <input
                id="snapshot-search"
                placeholder="Snapshot name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.55rem 0.75rem 0.55rem 2.1rem",
                  borderRadius: 10,
                  border: "1px solid rgba(255,255,255,0.14)",
                  background: "rgba(255,255,255,0.05)",
                  color: "var(--text-primary)",
                  fontSize: "0.8rem",
                }}
              />
            </div>
          </div>
          </div>

          {/* Template cards — category chip, illustration, label (Template.png) */}
          {/* 4 columns with a roomy minimum (the reference sheet's card width) so the
              grid always overflows horizontally in the dialog — the bottom scrollbar
              is always visible and pans left/right meaningfully. */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "0.75rem" }}>
            {snapshots === null ? (
              <>
                <div className="skeleton" style={{ height: 100, borderRadius: 14 }} />
                <div className="skeleton" style={{ height: 100, borderRadius: 14 }} />
                <div className="skeleton" style={{ height: 100, borderRadius: 14 }} />
                <div className="skeleton" style={{ height: 100, borderRadius: 14 }} />
              </>
            ) : (
              snapshots.map((s) => {
                const blank = s.id === "snap_blank";
                const selected = snapshot?.id === s.id;
                return (
                  <div
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    className="snap-card"
                    onClick={() => setSnapshot(s)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSnapshot(s);
                      }
                    }}
                    style={{
                      position: "relative",
                      background: selected ? "rgba(236,72,153,0.14)" : "rgba(255,255,255,0.05)",
                      border: selected ? "2px solid var(--accent)" : "1px solid rgba(255,255,255,0.12)",
                      borderRadius: 14,
                      // Compact cards so three full rows are visible before scrolling; width follows the grid.
                      minHeight: "clamp(80px, calc((100vh - 300px) / 5), 150px)",
                      padding: "0.55rem 0.7rem 0.5rem",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: "0.4rem",
                      transition: "border-color 0.15s, background 0.15s",
                    }}
                  >
                    {/* Category chip */}
                    <span
                      style={{
                        position: "absolute",
                        top: 10,
                        left: 10,
                        fontSize: "0.62rem",
                        fontWeight: 600,
                        padding: "0.22rem 0.6rem",
                        borderRadius: 999,
                        background: blank ? "rgba(255,255,255,0.12)" : "rgba(236,72,153,0.2)",
                        color: blank ? "#cbd5e1" : "#f9a8d4",
                        zIndex: 2,
                      }}
                    >
                      {blank ? "Blank Snapshot" : s.category}
                    </span>

                    {/* Thumbnail / icon */}
                    {s.thumbnailUrl ? (
                      <img
                        src={s.thumbnailUrl}
                        alt=""
                        // The artwork is dark line-art on a white PNG. Inverting + rotating the hue back makes it light line-art with the
                        // original colours; "lighten" then lets the (now black) page colour fall away to the card's own background.
                        style={{ width: "100%", height: "clamp(36px, calc((100vh - 300px) / 5 - 58px), 88px)", objectFit: "contain", filter: "invert(1) hue-rotate(180deg)", mixBlendMode: "lighten" }}
                      />
                    ) : (
                      <div
                        style={{
                          width: "100%",
                          height: "clamp(36px, calc((100vh - 300px) / 5 - 58px), 88px)",
                          borderRadius: 12,
                          background: selected ? "rgba(236,72,153,0.2)" : "rgba(255,255,255,0.07)",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "1.9rem",
                          transition: "background 0.15s",
                        }}
                      >
                        {s.icon || "📄"}
                      </div>
                    )}

                    {/* Card name */}
                    <div style={{ fontSize: "0.8rem", fontWeight: 500, color: "#e5e7eb", textAlign: "center" }}>
                      {blank ? "Blank snapshot" : s.name}
                    </div>

                    {/* Hover / selected overlay — "Select & continue" + "Setup guide" */}
                    <div
                      className="snap-overlay"
                      style={{
                        position: "absolute",
                        inset: 0,
                        borderRadius: 13,
                        background: "rgba(30,42,68,0.72)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "0.5rem",
                        opacity: 0,
                        transition: "opacity 0.18s",
                        zIndex: 3,
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSnapshot(s);
                          setStep(1);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.45rem",
                          background: "var(--accent)",
                          color: "#fff",
                          border: "none",
                          borderRadius: 8,
                          padding: "0.45rem 1.05rem",
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 10h12M12 5l5 5-5 5" />
                        </svg>
                        Select &amp; continue
                      </button>
                      {!blank && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openGuide(s.id, s.name);
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.4rem",
                            background: "rgba(255,255,255,0.12)",
                            color: "#E2E8F0",
                            border: "1px solid rgba(255,255,255,0.25)",
                            borderRadius: 8,
                            padding: "0.38rem 0.9rem",
                            fontSize: "0.75rem",
                            fontWeight: 500,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                          }}
                        >
                          <svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            <circle cx="10" cy="10" r="7" />
                            <path d="M10 9v5M10 7h.01" />
                          </svg>
                          Setup guide
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            {snapshots !== null && snapshots.length === 0 ? (
              <div style={{ gridColumn: "1 / -1", fontSize: "0.75rem", color: "var(--text-muted)" }}>No snapshots in this tab yet.</div>
            ) : null}
          </div>
        </div>
      ) : null}

      {step === 1 ? (
        <div>
          <Field
            label="Find the business address"
            hint={
              placesConfigured === false
                ? "Simulated directory — set GOOGLE_MAPS_API_KEY and enable “Places API (New)” for the project to search real places."
                : "Google Places autocomplete — start typing to search real businesses and addresses."
            }
            htmlFor="place-input"
          >
            <input
              id="place-input"
              className="input"
              placeholder="Start typing a business or city…"
              value={placeQuery}
              onChange={(e) => {
                setPlaceQuery(e.target.value);
                setManual(false);
                setPlace(null);
              }}
            />
          </Field>
          {!manual && placeQuery.trim().length >= 2 && suggestions.length > 0 ? (
            <div className="card" style={{ padding: "0.35rem", marginBottom: "0.85rem" }}>
              {suggestions.map((p) => (
                <button
                  key={p.placeId}
                  type="button"
                  className="btn-ghost"
                  style={{ width: "100%", justifyContent: "flex-start", fontSize: "0.75rem", padding: "0.5rem 0.65rem" }}
                  onClick={() => choosePlace(p)}
                  onMouseEnter={() => setHoverPlace(p)}
                  onMouseLeave={() => setHoverPlace(null)}
                  onFocus={() => setHoverPlace(p)}
                >
                  📍 {p.name} — {p.city}
                </button>
              ))}
            </div>
          ) : null}

          {!manual && !place && mapQuery && suggestions.length === 0 ? (
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: "0.6rem", lineHeight: 1.5 }}>
              No address data found for this search in the free directory, so only the business name can be carried over.
              Use “Add manually”, or set <code>GOOGLE_MAPS_API_KEY</code> to fill the address straight from Google.
            </div>
          ) : null}

          {/* Map preview */}
          <div
            style={{
              height: 150,
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border)",
              background: "linear-gradient(135deg, #101827 0%, #0c1a2d 55%, #0a1626 100%)",
              position: "relative",
              overflow: "hidden",
              marginBottom: "0.85rem",
            }}
          >
            <div style={{ position: "absolute", inset: 0, backgroundImage: "linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)", backgroundSize: "28px 28px" }} />
            {(() => {
              // What the map shows: the chosen place, else the highlighted / top suggestion, else a search for the typed text.
              const hasCoords = (p: PlaceSuggestion | null | undefined) => !!p && (p.lat !== 0 || p.lng !== 0);
              const shown = place ?? (hasCoords(hoverPlace) ? hoverPlace : null) ?? (!manual && hasCoords(suggestions[0]) ? suggestions[0] : null);
              const src = shown
                ? `https://www.google.com/maps?q=${shown.lat},${shown.lng}&z=15&output=embed`
                : mapQuery
                  ? `https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=14&output=embed`
                  : null;
              if (!src) {
                return (
                  <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#475569", fontSize: "0.72rem" }}>
                    Map preview — type an address or pick a result
                  </div>
                );
              }
              return (
                <>
                  <iframe
                    key={src}
                    title="Map preview"
                    src={src}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
                  />
                  <div style={{ position: "absolute", left: "0.75rem", bottom: "0.6rem", fontSize: "0.68rem", color: "#E2E8F0", background: "rgba(10,22,38,0.75)", padding: "0.2rem 0.45rem", borderRadius: "0.4rem" }}>
                    {shown ? `${shown.name ? shown.name + " · " : ""}${shown.city || `${shown.lat.toFixed(4)}, ${shown.lng.toFixed(4)}`}` : mapQuery}
                  </div>
                </>
              );
            })()}
          </div>

          <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => setManual(true)}>
            Add manually
          </button>

          {manual ? (
            <div style={{ marginTop: "0.85rem" }}>
              <Field label="Street address">
                <input className="input" value={address.address} onChange={(e) => setAddress({ ...address, address: e.target.value })} />
              </Field>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                <Field label="City">
                  <input className="input" value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} />
                </Field>
                <Field label="State / Region">
                  <input className="input" value={address.state} onChange={(e) => setAddress({ ...address, state: e.target.value })} />
                </Field>
                <Field label="Country">
                  <input className="input" value={address.country} onChange={(e) => setAddress({ ...address, country: e.target.value })} />
                </Field>
                <Field label="ZIP / Postal code">
                  <input className="input" value={address.zip} onChange={(e) => setAddress({ ...address, zip: e.target.value })} />
                </Field>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 2 ? (
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
            <Field label="Client first name *">
              <input id="details-first-name" className="input" value={details.firstName} onChange={(e) => setDetails({ ...details, firstName: e.target.value })} />
            </Field>
            <Field label="Client last name">
              <input className="input" value={details.lastName} onChange={(e) => setDetails({ ...details, lastName: e.target.value })} />
            </Field>
          </div>
          <Field label="Client email *">
            <input id="details-email" className="input" type="email" value={details.email} onChange={(e) => setDetails({ ...details, email: e.target.value })} />
          </Field>
          {live ? <AnalysisLive live={live} stale={live.sig !== liveSig()} onRerun={() => void startLive()} /> : null}
          <Field label="Business name *">
            <input id="details-business-name" className="input" value={details.businessName} onChange={(e) => setDetails({ ...details, businessName: e.target.value })} />
          </Field>
          {autofill !== "idle" ? (
            <div id="details-autofill-status" style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "-0.2rem 0 0.5rem" }}>
              {autofill === "loading" ? "Looking up this business on Google to fill the details…" : autofill === "done" ? `Filled what we could find${autofillNote ? "" : " from the Google listing"} — check and edit if needed.${autofillNote ? ` Google details unavailable: ${autofillNote}` : ""}` : `Nothing found automatically — fill the details in manually.${autofillNote ? ` ${autofillNote}` : ""}`}
            </div>
          ) : null}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
            <Field label="Business category *" hint="The AI agent prepares products & services for this category.">
              <select id="details-category" className="input" value={category} onChange={(e) => { categoryTouched.current = true; setCategory(e.target.value); }}>
                <option value="" disabled>Select a category…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
                <option value={OTHER}>Other — describe it</option>
              </select>
            </Field>
            {category === OTHER ? (
              <Field label="Business type *" hint="e.g. Tax accounting, Towing service">
                <input id="details-business-type" className="input" value={customType} maxLength={80} onChange={(e) => setCustomType(e.target.value)} />
              </Field>
            ) : null}
            <Field label="Phone">
              <input className="input" value={details.phone} onChange={(e) => setDetails({ ...details, phone: e.target.value })} placeholder="+91 98765 43210" />
            </Field>
            <Field label="Website">
              <input className="input" value={details.website} onChange={(e) => setDetails({ ...details, website: e.target.value })} placeholder="https://" />
            </Field>
            <Field label="Time zone">
              <select className="input" value={details.timezone} onChange={(e) => setDetails({ ...details, timezone: e.target.value })}>
                {TIMEZONES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </Field>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: "0.6rem" }}>
            <Field label="Address">
              <input className="input" value={address.address} onChange={(e) => setAddress({ ...address, address: e.target.value })} />
            </Field>
            <Field label="City">
              <input className="input" value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} />
            </Field>
            <Field label="ZIP">
              <input className="input" value={address.zip} onChange={(e) => setAddress({ ...address, zip: e.target.value })} />
            </Field>
          </div>

          <Field label="Custom link name" hint={`Owners reach the dashboard at /p/${slugPreview} — unique, lowercase, dashes.`}>
            <input id="details-link-name" className="input" value={linkName} placeholder={slugPreview} onChange={(e) => setLinkName(e.target.value)} />
          </Field>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
            <Field label="Account type">
              <select className="input" value={details.accountType} onChange={(e) => setDetails({ ...details, accountType: e.target.value })}>
                <option value="business">Business</option>
                <option value="individual">Individual</option>
                <option value="nonprofit">Nonprofit</option>
              </select>
            </Field>
            <Field label="Access code length" hint="6 digits recommended; 4 allowed by agency setting.">
              <select className="input" value={details.codeDigits} onChange={(e) => setDetails({ ...details, codeDigits: Number(e.target.value) })}>
                <option value={6}>6 digits (recommended)</option>
                <option value={4}>4 digits</option>
              </select>
            </Field>
          </div>

          <button
            type="button"
            id="details-sample-data"
            className={`toggle-track ${details.includeSampleData ? "on" : ""}`}
            style={{ marginTop: "0.35rem", marginRight: "0.5rem", width: 34, height: 18, borderRadius: 999, border: "none", padding: 2, cursor: "pointer", verticalAlign: "middle" }}
            onClick={() => setDetails({ ...details, includeSampleData: !details.includeSampleData })}
            aria-pressed={details.includeSampleData}
          >
            <span className="toggle-knob" />
          </button>
          <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Include sample data — the AI agent prepares products & services for the business category (falls back to the template's samples)</span>

          <div style={{ marginTop: "0.75rem", fontSize: "0.72rem", color: "var(--text-muted)" }}>
            Creating charges <strong style={{ color: "var(--text-secondary)" }}>1,500 credits · 1 year</strong> when the balance
            covers it — otherwise the portal is created <strong style={{ color: "#FACC15" }}>Due</strong> with a 30-day grace.
          </div>

          {formError ? (
            <div style={{ marginTop: "0.65rem", fontSize: "0.75rem", color: "#F87171" }}>{formError}</div>
          ) : null}
        </div>
      ) : null}

      {guide ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 9500, background: "rgba(0,0,0,0.7)", display: "grid", placeItems: "center" }} onClick={() => setGuide(null)}>
          <div className="card animate-fade-up" style={{ width: "min(92vw, 460px)", padding: "1.1rem" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontWeight: 800, fontSize: "0.92rem", color: "var(--text-primary)", marginBottom: "0.6rem" }}>
              Setup guide — {guide.name}
            </div>
            <ol style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.78rem", color: "var(--text-secondary)", lineHeight: 1.7 }}>
              {guide.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <button type="button" className="btn-secondary" style={{ marginTop: "0.85rem" }} onClick={() => setGuide(null)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
    </>
  );
}
