"use client";

// Client Portals — creation wizard (plan §4.1): Select Snapshot modal (tabs, search,
// hover actions, Blank Snapshot) → Find address (Places autocomplete + manual) →
// Company details → submit runs the atomic create transaction.

import { useEffect, useMemo, useRef, useState } from "react";
import { Field, Modal, toast } from "@/components/pipeline/ui";
import { createPortal, fetchSnapshot, listSnapshots, searchPlaces, type CreatePortalPayload, type SnapshotPublic } from "./api";
import type { PortalCard } from "@/lib/client-portals/types";
import type { PlaceSuggestion } from "@/lib/client-portals/places";
import { slugify } from "@/lib/client-portals/slugs";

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

const NICHES = [
  "Restaurant & Food",
  "Retail & Shopping",
  "Beauty & Wellness",
  "Health & Fitness",
  "Education & Coaching",
  "Home Services",
  "Professional Services",
  "Other",
];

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
    niche: NICHES[0],
    phone: "",
    website: "",
    timezone: TIMEZONES[0],
    includeSampleData: true,
    accountType: "business",
    codeDigits: 6,
  });
  const [linkName, setLinkName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  const slugPreview = useMemo(() => slugify(linkName || details.businessName), [linkName, details.businessName]);

  function choosePlace(p: PlaceSuggestion) {
    setPlace(p);
    setPlaceQuery(p.name);
    setAddress({ address: p.address, city: p.city, state: p.state, country: p.country, zip: p.zip });
    setDetails((d) => (d.businessName ? d : { ...d, businessName: p.name }));
    setManual(true);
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
    setSubmitting(true);
    const payload: CreatePortalPayload = {
      snapshotId: snapshot?.id ?? "snap_blank",
      firstName: details.firstName.trim(),
      lastName: details.lastName.trim(),
      email: details.email.trim(),
      businessName: details.businessName.trim(),
      niche: details.niche,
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
      const res = await createPortal(payload);
      toast(
        res.billingState === "due"
          ? `${res.portal.businessName} created — billing is Due (not enough Build Credits).`
          : `${res.portal.businessName} created — ${res.charged} credits charged.`,
        res.billingState === "due" ? "warn" : "success",
      );
      onCreated(res.portal);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Creation failed.");
      idempotencyKey.current = newIdempotencyKey(); // let the user retry with a fresh key
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      id="create-portal-wizard"
      title={step === 0 ? "Select Snapshot Template" : STEPS[step]}
      subtitle={step === 0 ? undefined : `Step ${step + 1} of 3 · New Client Portal`}
      onClose={onClose}
      width={step === 0 ? 1120 : 640}
      maximizable={step === 0}
      maximized={maximized}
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
              <button type="button" id="wizard-next" className="btn-primary" onClick={() => setStep(step + 1)}>
                Continue
              </button>
            ) : (
              <button type="button" id="wizard-submit" className="btn-primary" disabled={submitting} onClick={submit}>
                {submitting ? "Creating…" : "Create Client Portal"}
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
            background: "#FFFFFF",
            borderRadius: "var(--radius-lg)",
            border: "1px solid #E5E7EB",
            padding: "1.15rem 1.25rem 1.35rem",
            // Scrollable gallery — vertical scrollbar at the right edge; the fixed
            // 4-column grid below overflows horizontally on narrow windows, so the
            // horizontal scrollbar shows along the bottom. The cap keeps the modal
            // itself from scrolling (its dark scrollbars would be invisible here and
            // would clip the bottom scrollbar): header + step dots + footer + body
            // padding leave 100vh − 231px in maximized mode, 90vh − 245px otherwise.
            maxHeight: maximized
              ? "calc(100vh - 245px)"
              : "min(calc(100vh - 335px), calc(90vh - 245px))",
            overflow: "auto",
          }}
        >
          {/* Tabs with counts — "Snapshot Templates (123)" per Template.png */}
          <div style={{ display: "flex", gap: "1.6rem", borderBottom: "1px solid #E2E8F0", marginBottom: "1.15rem" }}>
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
                  color: tab === t ? "#2563EB" : "#64748B",
                  borderBottom: tab === t ? "2px solid #2563EB" : "2px solid transparent",
                }}
              >
                {t === "system" ? "Snapshot Templates" : t === "mine" ? "My Snapshots" : "Imported Snapshots"} ({counts[t]})
              </button>
            ))}
          </div>

          {/* Search — right aligned, placeholder "Snapshot name" */}
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "1.15rem" }}>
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
                  border: "1px solid #E2E8F0",
                  background: "#fff",
                  color: "#334155",
                  fontSize: "0.8rem",
                }}
              />
            </div>
          </div>

          {/* Template cards — category chip, illustration, label (Template.png) */}
          {/* 4 columns with a roomy minimum (the reference sheet's card width) so the
              grid always overflows horizontally in the dialog — the bottom scrollbar
              is always visible and pans left/right meaningfully. */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(280px, 1fr))", gap: "1.15rem" }}>
            {snapshots === null ? (
              <>
                <div className="skeleton" style={{ height: 215, borderRadius: 14 }} />
                <div className="skeleton" style={{ height: 215, borderRadius: 14 }} />
                <div className="skeleton" style={{ height: 215, borderRadius: 14 }} />
                <div className="skeleton" style={{ height: 215, borderRadius: 14 }} />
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
                      background: selected ? "#EBF2FF" : "#fff",
                      border: selected ? "2px solid #2563EB" : "1px solid #E5E7EB",
                      borderRadius: 14,
                      padding: "1.1rem 0.9rem 1rem",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: "0.85rem",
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
                        background: blank ? "#F1F3F6" : "#EAF1FE",
                        color: blank ? "#4B5563" : "#2563EB",
                        zIndex: 2,
                      }}
                    >
                      {blank ? "Blank Snapshot" : s.category}
                    </span>

                    {/* Thumbnail / icon */}
                    {s.thumbnailUrl ? (
                      <img src={s.thumbnailUrl} alt="" style={{ width: "100%", height: 132, objectFit: "contain" }} />
                    ) : (
                      <div
                        style={{
                          width: "100%",
                          height: 132,
                          borderRadius: 12,
                          background: selected ? "#DBEAFE" : "#EEF1F5",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "2.4rem",
                          transition: "background 0.15s",
                        }}
                      >
                        {s.icon || "📄"}
                      </div>
                    )}

                    {/* Card name */}
                    <div style={{ fontSize: "0.8rem", fontWeight: 500, color: "#374151", textAlign: "center" }}>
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
                          background: "#2563EB",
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
                >
                  📍 {p.name} — {p.city}
                </button>
              ))}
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
            {place ? (
              <>
                <iframe
                  title="Map preview"
                  src={`https://www.google.com/maps?q=${place.lat},${place.lng}&z=15&output=embed`}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
                />
                <div style={{ position: "absolute", left: "0.75rem", bottom: "0.6rem", fontSize: "0.68rem", color: "#E2E8F0", background: "rgba(10,22,38,0.75)", padding: "0.2rem 0.45rem", borderRadius: "0.4rem" }}>
                  {place.lat.toFixed(4)}, {place.lng.toFixed(4)} · {place.city}
                </div>
              </>
            ) : (
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#475569", fontSize: "0.72rem" }}>
                Map preview — pick a result or add the address manually
              </div>
            )}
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
          <Field label="Business name *">
            <input id="details-business-name" className="input" value={details.businessName} onChange={(e) => setDetails({ ...details, businessName: e.target.value })} />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
            <Field label="Niche">
              <select className="input" value={details.niche} onChange={(e) => setDetails({ ...details, niche: e.target.value })}>
                {NICHES.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </Field>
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
          <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Include sample data (menu/products from the snapshot)</span>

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
  );
}
