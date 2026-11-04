"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  accentOf,
  bandBgOf,
  cardBgOf,
  mix,
  templateBg,
  templateIsLight,
  type BandKey,
  type PageState,
} from "./state";
import { recordLead, useRecentLeads } from "./storage";
import { captureLead, getCrm } from "@/components/pipeline/store";
import type { Channel } from "@/components/pipeline/types";

export type FunnelMode = "preview" | "live";

interface Scale {
  h1: string;
  sub: string;
  badge: string;
  benefit: string;
  input: string;
  btn: string;
  btnPad: string;
  cardPad: string;
  gap: string;
  pad: string;
  container: string;
  formMax: string;
}

const SCALE: Record<FunnelMode, Scale> = {
  live: {
    h1: "clamp(1.85rem, 4vw, 2.75rem)",
    sub: "1.05rem",
    badge: "0.72rem",
    benefit: "0.9rem",
    input: "0.9rem",
    btn: "0.95rem",
    btnPad: "0.875rem 1.5rem",
    cardPad: "2.25rem",
    gap: "1.5rem",
    pad: "3rem 1.5rem",
    container: "960px",
    formMax: "440px",
  },
  preview: {
    h1: "1.1rem",
    sub: "0.72rem",
    badge: "0.6rem",
    benefit: "0.68rem",
    input: "0.72rem",
    btn: "0.78rem",
    btnPad: "0.6rem 1.1rem",
    cardPad: "1.1rem",
    gap: "0.875rem",
    pad: "1.5rem 1rem",
    container: "100%",
    formMax: "270px",
  },
};

interface Tone {
  text: string;
  sub: string;
  muted: string;
}

const TOKEN_TONE: Tone = {
  text: "var(--text-primary)",
  sub: "var(--text-secondary)",
  muted: "var(--text-muted)",
};

const LIGHT_TONE: Tone = {
  text: "#0F172A",
  sub: "#334155",
  muted: "#64748B",
};

const ON_ACCENT_TONE: Tone = {
  text: "#FFFFFF",
  sub: "rgba(255,255,255,0.9)",
  muted: "rgba(255,255,255,0.72)",
};

function videoEmbed(url: string): string {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
  const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;
  return url;
}

function isVideoFile(url: string): boolean {
  return /\.(mp4|webm|ogg|ogv|mov|m4v)(\?.*)?(#.*)?$/i.test(url);
}

type CardVariant = "default" | "glass" | "tinted";

function isRecentPhoneDuplicate(pipelineId: string, phone: string): boolean {
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  return getCrm().leads.some((l) => l.pipelineId === pipelineId && l.phone === phone && l.createdAt > cutoff);
}

function OptInForm({
  state,
  mode,
  variant,
  row,
}: {
  state: PageState;
  mode: FunnelMode;
  variant: CardVariant;
  row: boolean;
}) {
  const s = SCALE[mode];
  const accent = accentOf(state);
  const isLight = templateIsLight(state);
  const router = useRouter();
  const pathname = usePathname();
  const [formData, setFormData] = useState({ name: "", email: "", phone: "", phone2: "", consent: false });
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);

  const eventDateObj =
    state.boosterEventEnabled && state.eventDateTime
      ? new Date(state.eventDateTime)
      : null;
  const eventValid = Boolean(eventDateObj && Number.isFinite(eventDateObj.getTime()));
  const countdownActive = Boolean(state.boosterCountdownEnabled && eventValid);
  const [now, setNow] = useState(() => Date.now());
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!countdownActive) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [countdownActive]);

  const eventCardNode = state.boosterEventEnabled ? (
    <div
      id="event-date-card"
      style={{
        marginBottom: "1.25rem",
        padding: mode === "live" ? "1.1rem 1rem" : "0.75rem 0.65rem",
        borderRadius: "var(--radius-md)",
        background: cardBgOf(state, "eventCard"),
        border: `1px solid ${isLight ? "rgba(15,23,42,0.1)" : "var(--border)"}`,
        textAlign: "center",
      }}
    >
      <div
        style={{
          fontSize: mode === "live" ? "0.68rem" : "0.54rem",
          fontWeight: 800,
          letterSpacing: "0.16em",
          textTransform: "uppercase",
          color: accent,
          marginBottom: "0.85rem",
        }}
      >
        📅 Save the date
      </div>

      {eventDateObj && eventValid && mounted ? (
        <>
          <div
            style={{
              display: "inline-flex",
              flexDirection: "column",
              alignItems: "stretch",
              overflow: "hidden",
              borderRadius: "var(--radius-md)",
              minWidth: mode === "live" ? "5rem" : "3.6rem",
              background: `linear-gradient(165deg, ${accent}, color-mix(in srgb, ${accent} 55%, #4a044e))`,
              border: `1px solid ${mix(accent, 50)}`,
              boxShadow: `0 10px 24px ${mix(accent, 35)}`,
            }}
          >
            <div
              style={{
                background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 65%, #000))`,
                color: "#fff",
                fontSize: mode === "live" ? "0.62rem" : "0.5rem",
                fontWeight: 800,
                letterSpacing: "0.14em",
                padding: "0.22rem 0",
              }}
            >
              {eventDateObj.toLocaleDateString("en-GB", { weekday: "short" }).toUpperCase()}
            </div>
            <div
              style={{
                color: "#fff",
                fontSize: mode === "live" ? "2rem" : "1.35rem",
                fontWeight: 800,
                lineHeight: 1.15,
                padding: "0.3rem 0 0.15rem",
              }}
            >
              {eventDateObj.getDate()}
            </div>
            <div
              style={{
                color: "rgba(255,255,255,0.95)",
                background: "rgba(255,255,255,0.18)",
                fontSize: mode === "live" ? "0.6rem" : "0.48rem",
                fontWeight: 700,
                letterSpacing: "0.12em",
                padding: "0.18rem 0 0.3rem",
              }}
            >
              {eventDateObj.toLocaleDateString("en-GB", { month: "short" }).toUpperCase()}
            </div>
          </div>

          <div
            style={{
              marginTop: "0.7rem",
              fontSize: mode === "live" ? "0.95rem" : "0.7rem",
              fontWeight: 700,
              color: isLight ? "#0F172A" : "var(--text-primary)",
            }}
          >
            {eventDateObj.toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </div>

          <div
            style={{
              marginTop: "0.5rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.35rem",
              padding: mode === "live" ? "0.3rem 0.8rem" : "0.22rem 0.6rem",
              borderRadius: "var(--radius-pill)",
              background: mix(accent, 12),
              border: `1px solid ${mix(accent, 35)}`,
              fontSize: mode === "live" ? "0.78rem" : "0.6rem",
              fontWeight: 700,
              color: accent,
            }}
          >
            🕐 {state.eventDateTime.split("T")[1]?.slice(0, 5)}
          </div>

          {countdownActive && eventDateObj.getTime() > now && (
            <div style={{ display: "flex", gap: "0.4rem", justifyContent: "center", marginTop: "0.75rem" }}>
              {[
                { label: "days", value: Math.floor((eventDateObj.getTime() - now) / 86400000) },
                { label: "hrs", value: Math.floor((eventDateObj.getTime() - now) / 3600000) % 24 },
                { label: "min", value: Math.floor((eventDateObj.getTime() - now) / 60000) % 60 },
                { label: "sec", value: Math.floor((eventDateObj.getTime() - now) / 1000) % 60 },
              ].map((u) => (
                <div
                  key={u.label}
                  style={{
                    textAlign: "center",
                    minWidth: mode === "live" ? "3rem" : "2.1rem",
                    padding: mode === "live" ? "0.35rem 0.25rem" : "0.22rem 0.15rem",
                    borderRadius: "var(--radius-sm)",
                    background: mix(accent, 12),
                    border: `1px solid ${mix(accent, 30)}`,
                  }}
                >
                  <div
                    style={{
                      fontSize: mode === "live" ? "1.05rem" : "0.75rem",
                      fontWeight: 800,
                      color: isLight ? "#0F172A" : "var(--text-primary)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {String(u.value).padStart(2, "0")}
                  </div>
                  <div
                    style={{
                      fontSize: mode === "live" ? "0.55rem" : "0.45rem",
                      textTransform: "uppercase",
                      letterSpacing: "0.08em",
                      color: isLight ? "#64748B" : "var(--text-muted)",
                    }}
                  >
                    {u.label}
                  </div>
                </div>
              ))}
            </div>
          )}
          {countdownActive && eventDateObj.getTime() <= now && (
            <div
              style={{
                marginTop: "0.55rem",
                fontSize: mode === "live" ? "0.8rem" : "0.62rem",
                fontWeight: 700,
                color: "#EF4444",
              }}
            >
              🔴 It&apos;s happening now
            </div>
          )}
        </>
      ) : (
        <div
          style={{
            fontSize: mode === "live" ? "0.85rem" : "0.65rem",
            color: isLight ? "#64748B" : "var(--text-muted)",
          }}
        >
          {eventValid ? "\u00A0" : "Date & time to be announced"}
        </div>
      )}
    </div>
  ) : null;

  const oneStep = state.formOneQuestionAtATime;
  const effectiveRow = row && !oneStep;
  const stepKeys: {
    key: "name" | "email" | "phone" | "phone2";
    type: string;
    placeholder: string;
    question: string;
    required: boolean;
  }[] = [
    { key: "name", type: "text", placeholder: "Your name", question: "What's your name?", required: true },
  ];
  if (state.formShowEmail) {
    stepKeys.push({
      key: "email",
      type: "email",
      placeholder: "Your email address",
      question: "What's your email?",
      required: true,
    });
  }
  if (state.formShowPhone) {
    stepKeys.push({
      key: "phone",
      type: "tel",
      placeholder: "10-digit mobile number",
      question: "What's your mobile number?",
      required: false,
    });
  }
  if (state.formShowPhone && state.formAskPhoneTwice) {
    stepKeys.push({
      key: "phone2",
      type: "tel",
      placeholder: "Re-enter mobile number",
      question: "Re-enter your mobile number",
      required: false,
    });
  }
  const step = Math.min(stepIndex, stepKeys.length - 1);
  const stepPct = Math.round(((step + 1) / stepKeys.length) * 100);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const phone = formData.phone.trim();
    const pipelineId = state.pipelineId;

    if (oneStep && step < stepKeys.length - 1) {
      const current = stepKeys[step];
      if (current.required && !formData[current.key].trim()) {
        setFormError(
          current.key === "email" ? "Please enter your email address." : "Please enter your name.",
        );
        return;
      }
      setFormError(null);
      setStepIndex(step + 1);
      return;
    }

    if (!formData.name.trim()) {
      setFormError("Please enter your name.");
      return;
    }
    if (state.formShowEmail && !formData.email.trim()) {
      setFormError("Please enter your email address.");
      return;
    }
    if (state.formShowPhone && state.formAskPhoneTwice && phone !== formData.phone2.trim()) {
      setFormError("Phone numbers don't match — please re-enter the same number.");
      return;
    }
    if (state.formShowPhone && state.formPreventDuplicates && phone && pipelineId) {
      const duplicate = isRecentPhoneDuplicate(pipelineId, phone);
      if (duplicate) {
        setFormError("This phone number has already been used in the last 48 hours.");
        return;
      }
    }
    if (state.formConsentEnabled && !formData.consent) {
      setFormError("Please tick the consent box so we can send you the resource and any follow-up.");
      return;
    }
    setFormError(null);
    setIsSubmitting(true);
    setTimeout(() => {
      recordLead(formData.name);
      if (pipelineId) {
        const consentChannels: Channel[] = [];
        if (state.formConsentSms) consentChannels.push("sms");
        if (state.formConsentCall) consentChannels.push("call");
        if (state.formConsentEmail) consentChannels.push("email");
        const snapshot = stepKeys.map((k, order) => ({
          question: k.question,
          fieldType: k.type,
          answer:
            k.key === "email"
              ? state.formShowEmail
                ? formData.email
                : ""
              : k.key === "phone"
                ? state.formShowPhone
                  ? phone
                  : ""
                : k.key === "phone2"
                  ? state.formShowPhone && state.formAskPhoneTwice
                    ? formData.phone2
                    : ""
                  : formData.name,
          order,
        }));
        const parts = pathname.split("/").filter(Boolean);
        const slug = parts[0] === "f" && parts[1] ? parts[1] : "";
        captureLead({
          pipelineId,
          name: formData.name,
          email: state.formShowEmail ? formData.email : "",
          phone: state.formShowPhone ? phone : "",
          formSnapshot: snapshot,
          sourcePageId: slug ? `f/${slug}` : pathname,
          sourceMeta: {
            pageTitle: typeof document !== "undefined" ? document.title || undefined : undefined,
            referrer: typeof document !== "undefined" ? document.referrer || undefined : undefined,
            url: typeof window !== "undefined" ? window.location.href : undefined,
            device: typeof window !== "undefined" ? (window.innerWidth < 768 ? "mobile" : "desktop") : undefined,
          },
          consent: {
            channels: formData.consent ? consentChannels : [],
            consented: formData.consent,
            text: state.formConsentText,
          },
        });
      }
      setIsSubmitting(false);
      if (mode === "live") {
        const params = new URLSearchParams({ name: formData.name });
        if (state.formShowEmail && formData.email) params.set("email", formData.email);
        if (state.formShowPhone && phone) params.set("phone", phone);
        const parts = pathname.split("/").filter(Boolean);
        const slug = parts[0] === "f" && parts[1] ? parts[1] : "";
        router.push(slug ? `/f/${slug}/thank-you?${params.toString()}` : `/thank-you?${params.toString()}`);
      } else {
        setSubmitted(true);
      }
    }, 800);
  };

  const cardShadow =
    variant === "glass"
      ? "0 25px 60px rgba(0, 0, 0, 0.35)"
      : `0 25px 60px rgba(0, 0, 0, 0.45), 0 0 40px ${mix(accent, 14)}`;

  const cardClass = `funnel-card${variant === "default" ? "" : ` ${variant}`}`;

  if (submitted) {
    return (
      <div id="opt-in-form" className={cardClass} style={{ padding: s.cardPad, boxShadow: cardShadow, background: cardBgOf(state, "formCard") }}>
        <div style={{ textAlign: "center", padding: mode === "live" ? "1.5rem 0" : "0.75rem 0" }}>
          <div
            style={{
              width: mode === "live" ? "4rem" : "2.25rem",
              height: mode === "live" ? "4rem" : "2.25rem",
              borderRadius: "50%",
              background: "rgba(34, 197, 94, 0.15)",
              border: "1px solid rgba(34, 197, 94, 0.4)",
              color: "#22C55E",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: mode === "live" ? "2rem" : "1.1rem",
              marginBottom: "1rem",
            }}
          >
            ✓
          </div>
          <h3
            style={{
              fontSize: mode === "live" ? "1.35rem" : "0.9rem",
              fontWeight: 800,
              color: "var(--text-primary)",
              marginBottom: "0.5rem",
            }}
          >
            You&apos;re All Set, {formData.name.split(" ")[0]}!
          </h3>
          <p
            style={{
              fontSize: mode === "live" ? "0.9rem" : "0.68rem",
              color: "var(--text-secondary)",
              lineHeight: 1.6,
              marginBottom: "1.25rem",
            }}
          >
            We&apos;ve dispatched the download link to{" "}
            <strong style={{ color: "var(--text-primary)" }}>{formData.email}</strong>. Check your
            inbox and promotions folder.
          </p>
          <div
            style={{
              padding: "0.75rem 1rem",
              background: "rgba(34, 197, 94, 0.1)",
              border: "1px solid rgba(34, 197, 94, 0.25)",
              borderRadius: "var(--radius-md)",
              color: "#4ADE80",
              fontSize: mode === "live" ? "0.8rem" : "0.65rem",
              fontWeight: 600,
            }}
          >
            🚀 Step 1 Completed · Pipeline Lead Logged
          </div>
          {mode === "preview" && (
            <button
              type="button"
              className="btn-ghost"
              style={{ marginTop: "0.75rem", fontSize: "0.65rem" }}
              onClick={() => {
                setSubmitted(false);
                setFormError(null);
                setStepIndex(0);
                setFormData({ name: "", email: "", phone: "", phone2: "", consent: false });
              }}
            >
              ↺ Reset preview
            </button>
          )}
        </div>
      </div>
    );
  }

  const field = (
    key: "name" | "email" | "phone" | "phone2",
    label: string,
    type: string,
    placeholder: string,
    required?: boolean,
    showLabel?: boolean,
  ) => (
    <div style={{ flex: effectiveRow ? "1 1 150px" : "1 1 auto" }}>
      {showLabel !== false && (
        <label
          htmlFor={`funnel-${key}-input`}
          style={{
            display: "block",
            fontSize: mode === "live" ? "0.75rem" : "0.62rem",
            fontWeight: 600,
            color: "var(--text-label)",
            marginBottom: "0.375rem",
          }}
        >
          {label}
        </label>
      )}
      <input
        required={required}
        type={type}
        placeholder={placeholder}
        value={formData[key]}
        onChange={(e) => setFormData({ ...formData, [key]: e.target.value })}
        id={`funnel-${key}-input`}
        className="input"
        style={{ fontSize: s.input, padding: mode === "live" ? "0.75rem 1rem" : "0.5rem 0.75rem" }}
      />
    </div>
  );

  return (
    <div id="opt-in-form" className={cardClass} style={{ padding: s.cardPad, boxShadow: cardShadow, background: cardBgOf(state, "formCard") }}>
      <div style={{ marginBottom: "1.25rem" }}>
        <h3
          style={{
            fontSize: mode === "live" ? "1.25rem" : "0.85rem",
            fontWeight: 700,
            color: "var(--text-primary)",
            marginBottom: "0.35rem",
          }}
        >
          Get Instant Free Access
        </h3>
        <p style={{ fontSize: mode === "live" ? "0.8rem" : "0.62rem", color: "var(--text-muted)" }}>
          Fill in your details below to receive the resource directly.
        </p>
      </div>

      {eventCardNode}

      <form
        onSubmit={handleSubmit}
        style={{
          display: "flex",
          flexDirection: oneStep ? "column" : row ? "row" : "column",
          flexWrap: !oneStep && row ? "wrap" : "nowrap",
          gap: "1rem",
        }}
      >
        {oneStep ? (
          <>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                fontSize: mode === "live" ? "0.78rem" : "0.62rem",
                color: "var(--text-muted)",
              }}
            >
              <span style={{ fontWeight: 600 }}>
                Step {step + 1} of {stepKeys.length}
              </span>
              <span style={{ fontWeight: 700, color: accent }}>{stepPct}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={stepPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Form progress"
              style={{
                height: 5,
                borderRadius: 999,
                background: mode === "live" ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.1)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${stepPct}%`,
                  height: "100%",
                  borderRadius: 999,
                  background: `linear-gradient(90deg, ${accent}, color-mix(in srgb, ${accent} 60%, #fff))`,
                  transition: "width 0.3s ease",
                }}
              />
            </div>
            <h4
              style={{
                fontSize: mode === "live" ? "1.05rem" : "0.78rem",
                fontWeight: 700,
                color: "var(--text-primary)",
                margin: "0.5rem 0 0",
              }}
            >
              {stepKeys[step].question}
            </h4>
            {field(
              stepKeys[step].key,
              stepKeys[step].key === "name" ? "Full Name *" : stepKeys[step].key === "email" ? "Work Email Address *" : "WhatsApp / Mobile Number",
              stepKeys[step].type,
              stepKeys[step].placeholder,
              oneStep ? false : stepKeys[step].required,
              false,
            )}
          </>
        ) : (
          <>
            {field("name", "Full Name *", "text", "e.g. Rahul Sharma", true)}
            {state.formShowEmail && field("email", "Work Email Address *", "email", "e.g. rahul@company.com", true)}
            {state.formShowPhone && field("phone", "WhatsApp / Mobile Number", "tel", "e.g. +91 98765 43210")}
            {state.formShowPhone && state.formAskPhoneTwice && field("phone2", "Re-enter mobile number", "tel", "e.g. +91 98765 43210")}
          </>
        )}

        {state.formConsentEnabled && (!oneStep || step === stepKeys.length - 1) ? (
          <div style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", flex: !oneStep && row ? "1 1 100%" : "1 1 auto" }}>
            <input
              type="checkbox"
              id="funnel-consent-input"
              checked={formData.consent}
              onChange={(e) => setFormData({ ...formData, consent: e.target.checked })}
              style={{ marginTop: 3, accentColor: accent, width: 16, height: 16, flex: "0 0 auto" }}
            />
            <label
              htmlFor="funnel-consent-input"
              style={{ fontSize: mode === "live" ? "0.75rem" : "0.6rem", color: "var(--text-secondary)", lineHeight: 1.5, cursor: "pointer" }}
            >
              {state.formConsentText}
            </label>
          </div>
        ) : null}

        {formError && (
          <div
            id="funnel-form-error"
            role="alert"
            style={{
              fontSize: mode === "live" ? "0.78rem" : "0.62rem",
              color: "#EF4444",
              background: "rgba(239,68,68,0.1)",
              border: "1px solid rgba(239,68,68,0.3)",
              borderRadius: "var(--radius-sm)",
              padding: "0.5rem 0.7rem",
              lineHeight: 1.45,
              flex: !oneStep && row ? "1 1 100%" : "1 1 auto",
            }}
          >
            {formError}
          </div>
        )}

        {(() => {
          const backBtn =
            oneStep && step > 0 ? (
              <button
                type="button"
                id="funnel-back-btn"
                onClick={() => {
                  setFormError(null);
                  setStepIndex(step - 1);
                }}
                style={{
                  marginTop: "0.25rem",
                  padding: s.btnPad,
                  borderRadius: "var(--radius-md)",
                  background: "transparent",
                  border: mode === "live" ? "1px solid rgba(255,255,255,0.25)" : "1px solid rgba(15,23,42,0.18)",
                  color: "var(--text-muted)",
                  fontWeight: 600,
                  fontSize: s.btn,
                  cursor: "pointer",
                  flex: "0 0 auto",
                }}
              >
                ← Back
              </button>
            ) : null;
          const submitBtn = (
            <button
              type="submit"
              disabled={isSubmitting}
              id="funnel-submit-btn"
              className="funnel-cta"
              style={{
                marginTop: oneStep ? "0.25rem" : row ? "1.375rem" : "0.5rem",
                padding: s.btnPad,
                borderRadius: "var(--radius-md)",
                background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 55%, #000))`,
                border: "none",
                color: "#fff",
                fontWeight: 700,
                fontSize: s.btn,
                cursor: isSubmitting ? "wait" : "pointer",
                boxShadow: `0 8px 24px ${mix(accent, 33)}`,
                flex: oneStep ? "1 1 auto" : row ? "1 1 180px" : "1 1 auto",
                width: oneStep || !row ? "100%" : "auto",
              }}
            >
              {isSubmitting
                ? "Sending Resource…"
                : oneStep && step < stepKeys.length - 1
                  ? "Continue →"
                  : state.buttonText || "Click here"}
            </button>
          );
          return oneStep ? (
            <div style={{ display: "flex", gap: "0.6rem", width: "100%" }}>
              {backBtn}
              {submitBtn}
            </div>
          ) : (
            <>
              {backBtn}
              {submitBtn}
            </>
          );
        })()}

        <div
          style={{
            textAlign: "center",
            fontSize: mode === "live" ? "0.7rem" : "0.58rem",
            color: "var(--text-muted)",
            marginTop: !oneStep && row ? "-0.25rem" : "0.25rem",
            flex: !oneStep && row ? "1 1 100%" : "1 1 auto",
          }}
        >
          🔒 Zero spam. We respect your privacy. Unsubscribe at any time.
        </div>
      </form>
    </div>
  );
}

const MARQUEE_SPEED_PX_PER_SEC = 80;

function AnnouncementMarquee({ text }: { text: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRef = useRef<HTMLSpanElement>(null);
  const estItemWidth = Math.max(48, text.length * 7);
  const estCopies = Math.max(2, Math.ceil(2400 / estItemWidth) + 1);
  const [copies, setCopies] = useState(estCopies);
  const [duration, setDuration] = useState(() =>
    Math.min(60, Math.max(6, (estCopies * estItemWidth) / MARQUEE_SPEED_PX_PER_SEC)),
  );

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const item = itemRef.current;
      if (!container || !item) return;
      const itemWidth = item.offsetWidth;
      const containerWidth = container.offsetWidth;
      if (!itemWidth || !containerWidth) return;
      const nextCopies = Math.max(2, Math.ceil(containerWidth / itemWidth) + 1);
      setCopies(nextCopies);
      setDuration(
        Math.min(60, Math.max(6, (nextCopies * itemWidth) / MARQUEE_SPEED_PX_PER_SEC)),
      );
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [text]);

  const renderHalf = (withRef: boolean) => (
    <span style={{ display: "inline-flex", alignItems: "center" }}>
      {Array.from({ length: copies }, (_, i) => (
        <span
          key={i}
          ref={withRef && i === 0 ? itemRef : undefined}
          className="announcement-marquee-item"
        >
          {text}
        </span>
      ))}
    </span>
  );

  return (
    <div
      ref={containerRef}
      aria-label={text}
      style={{ overflow: "hidden", whiteSpace: "nowrap", textAlign: "left" }}
    >
      <div
        className="announcement-marquee-track"
        aria-hidden="true"
        style={{ animationDuration: `${duration}s` }}
      >
        {renderHalf(true)}
        {renderHalf(false)}
      </div>
    </div>
  );
}

export interface FunnelLandingProps {
  state: PageState;
  mode: FunnelMode;
  banner?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
}

function VideoPlayer({ url, interactive, accent }: { url: string; interactive: boolean; accent: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const playSize = interactive ? 58 : 40;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <video
        ref={videoRef}
        src={url}
        controls={interactive}
        playsInline
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
          pointerEvents: interactive ? "auto" : "none",
        }}
      />
      {!playing && (
        <button
          type="button"
          aria-label="Play video"
          tabIndex={interactive ? 0 : -1}
          onClick={() => {
            if (interactive) void videoRef.current?.play();
          }}
          style={{
            position: "absolute",
            inset: 0,
            margin: "auto",
            width: playSize,
            height: playSize,
            borderRadius: "50%",
            border: "none",
            background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 60%, #000))`,
            color: "#fff",
            fontSize: playSize * 0.34,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: interactive ? "pointer" : "default",
            boxShadow: `0 10px 26px ${mix(accent, 45)}`,
            pointerEvents: interactive ? "auto" : "none",
            paddingLeft: playSize * 0.06,
            transition: "transform 0.18s",
          }}
        >
          ▶
        </button>
      )}
    </div>
  );
}

/** Splits a headline into exactly two lines, breaking at the word boundary nearest the middle. */
function splitTwoLines(text: string): [string, string] {
  const clean = text.trim() || "Your headline here";
  const words = clean.split(/\s+/);
  if (words.length === 1) {
    const mid = Math.ceil(clean.length / 2);
    return [clean.slice(0, mid), clean.slice(mid)];
  }
  let bestBreak = 1;
  let bestDiff = Infinity;
  let pos = 0;
  words.forEach((word, i) => {
    pos += word.length + (i > 0 ? 1 : 0);
    if (i < words.length - 1) {
      const diff = Math.abs(pos - clean.length / 2);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestBreak = i + 1;
      }
    }
  });
  return [words.slice(0, bestBreak).join(" "), words.slice(bestBreak).join(" ")];
}

/** Headline that always stays on its given line count: font-size shrinks until every line fits its container. */
function FitLines({
  lines,
  size,
  color,
  weight = 800,
  leading = 1.15,
}: {
  lines: string[];
  size: string;
  color: string;
  weight?: number;
  leading?: number;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const probeRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const [fontSize, setFontSize] = useState(size);
  const lineKey = lines.join("\n");

  useLayoutEffect(() => {
    const fit = () => {
      const wrap = wrapRef.current;
      const probes = probeRefs.current.filter((p): p is HTMLSpanElement => Boolean(p));
      if (!wrap || !probes.length) return;
      const avail = wrap.clientWidth;
      const natural = Math.max(...probes.map((p) => p.getBoundingClientRect().width));
      const base = parseFloat(getComputedStyle(probes[0]).fontSize);
      if (avail > 0 && natural > 0 && base > 0) {
        setFontSize(natural > avail ? `${(base * avail) / natural}px` : size);
      }
    };

    fit();
    const observer = new ResizeObserver(fit);
    if (wrapRef.current) observer.observe(wrapRef.current);
    // A web font loading after mount changes the measured width — re-fit once ready.
    if (typeof document !== "undefined" && document.fonts) void document.fonts.ready.then(fit);
    return () => observer.disconnect();
  }, [lineKey, size, weight]);

  return (
    <div ref={wrapRef} style={{ width: "100%", overflow: "hidden" }}>
      {/* Hidden probes: measure each line's natural width at the base font size. */}
      {lines.map((line, i) => (
        <span
          key={i}
          ref={(el) => {
            probeRefs.current[i] = el;
          }}
          aria-hidden="true"
          style={{
            position: "absolute",
            visibility: "hidden",
            whiteSpace: "nowrap",
            fontSize: size,
            fontWeight: weight,
            letterSpacing: "-0.02em",
          }}
        >
          {line}
        </span>
      ))}
      <h1
        style={{
          fontSize,
          fontWeight: weight,
          lineHeight: leading,
          letterSpacing: "-0.02em",
          color,
          textAlign: "center",
          whiteSpace: "nowrap",
        }}
      >
        {lines.map((line, i) => (
          <span key={i} style={{ display: "block" }}>
            {line}
          </span>
        ))}
      </h1>
    </div>
  );
}

export function FunnelLanding({ state, mode, banner, header, footer }: FunnelLandingProps) {
  const s = SCALE[mode];
  const accent = accentOf(state);
  const bg = templateBg(state);
  const layout = state.layoutKey || "spotlight";
  const onAccent = layout === "gradient" || layout === "bold";
  const tone: Tone = onAccent
    ? ON_ACCENT_TONE
    : templateIsLight(state)
      ? LIGHT_TONE
      : TOKEN_TONE;
  const isLightPage = !onAccent && templateIsLight(state);

  // Full-bleed section bands: pull the band out of the content padding so its background reaches page edges.
  const padTokens = (mode === "preview" && state.announcementBar ? "2.5rem 1rem 1.5rem" : s.pad).split(" ");
  const padTop = padTokens[0];
  const padH = padTokens[1] ?? padTokens[0];
  const bandWrap = (key: BandKey, node: ReactNode, topBleed = false): ReactNode => {
    const bandBg = bandBgOf(state, key);
    if (!node || !bandBg) return node;
    return (
      <div
        style={{
          background: bandBg,
          margin: topBleed ? `-${padTop} -${padH} 0` : `0 -${padH}`,
          padding: topBleed ? `${padTop} ${padH} 0` : `0 ${padH}`,
        }}
      >
        {node}
      </div>
    );
  };

  const [exitPopupOpen, setExitPopupOpen] = useState(false);
  const [toastIdx, setToastIdx] = useState(0);
  const exitFiredRef = useRef(false);
  const recentLeads = useRecentLeads();

  useEffect(() => {
    if (mode !== "live" || !state.boosterExitIntent) return;
    try {
      if (window.sessionStorage.getItem("cluvex:exit-shown")) return;
    } catch {
      /* storage unavailable — allow showing */
    }
    const onLeave = (e: MouseEvent) => {
      if (e.clientY > 0 || exitFiredRef.current) return;
      exitFiredRef.current = true;
      try {
        window.sessionStorage.setItem("cluvex:exit-shown", "1");
      } catch {
        /* ignore */
      }
      setExitPopupOpen(true);
    };
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => document.documentElement.removeEventListener("mouseleave", onLeave);
  }, [mode, state.boosterExitIntent]);

  const showToasts = mode === "live" && state.boosterLiveToasts && recentLeads.length > 0;

  useEffect(() => {
    if (!showToasts) return;
    const timer = window.setInterval(
      () => setToastIdx((i) => (i + 1) % Math.max(1, recentLeads.length)),
      6000,
    );
    return () => window.clearInterval(timer);
  }, [showToasts, recentLeads.length]);

  const toastLead = showToasts
    ? recentLeads[Math.min(toastIdx, recentLeads.length - 1)]
    : undefined;

  const scrollToForm = () => {
    document.getElementById("opt-in-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const badgeNode = state.urgencyBadge ? (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.5rem",
        padding: "0.35rem 0.85rem",
        background: onAccent ? "rgba(255,255,255,0.16)" : mix(accent, 13),
        border: `1px solid ${onAccent ? "rgba(255,255,255,0.3)" : mix(accent, 35)}`,
        borderRadius: "var(--radius-pill)",
        fontSize: s.badge,
        fontWeight: 700,
        color: onAccent ? "#fff" : isLightPage ? accent : "var(--text-label)",
        letterSpacing: "0.04em",
        textTransform: "uppercase",
        maxWidth: "100%",
      }}
    >
      {state.urgencyBadge}
    </span>
  ) : null;

  const eyebrowNode = state.eyebrow.trim() ? (
    <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", minWidth: 0 }}>
      <span
        aria-hidden="true"
        style={{
          width: mode === "live" ? "28px" : "20px",
          height: "2px",
          background: accent,
          borderRadius: "2px",
          flexShrink: 0,
        }}
      />
      <span
        style={{
          fontSize: s.badge,
          fontWeight: 800,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: accent,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {state.eyebrow}
      </span>
    </div>
  ) : null;

  const h1Node = (size?: string, weight = 800, leading = 1.15) => (
    <h1
      style={{
        fontSize: size ?? s.h1,
        fontWeight: weight,
        lineHeight: leading,
        letterSpacing: "-0.02em",
        color: tone.text,
      }}
    >
      {state.headline || "Your headline here"}
    </h1>
  );

  const subNode = (size?: string) =>
    state.subheadline ? (
      <p style={{ fontSize: size ?? s.sub, lineHeight: 1.6, color: tone.sub, maxWidth: "58ch" }}>
        {state.subheadline}
      </p>
    ) : null;

  const benefitsNode = (variant: "check" | "grid" | "number" | "chip", limit?: number) => {
    const items = state.benefits.filter((b) => b.enabled && b.text).slice(0, limit);
    if (!items.length) return null;

    if (variant === "chip") {
      return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "inherit" }}>
          {items.map((b) => (
            <span
              key={b.id}
              style={{
                background: mix(accent, 12),
                border: `1px solid ${mix(accent, 30)}`,
                color: tone.text,
                borderRadius: "var(--radius-pill)",
                padding: "0.4rem 0.85rem",
                fontSize: s.benefit,
                fontWeight: 600,
                lineHeight: 1.4,
              }}
            >
              {b.text}
            </span>
          ))}
        </div>
      );
    }

    if (variant === "number") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {items.map((b, i) => (
            <div key={b.id} style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
              <span
                style={{
                  fontSize: "0.7rem",
                  fontWeight: 800,
                  color: accent,
                  letterSpacing: "0.08em",
                  minWidth: "1.75rem",
                  paddingTop: "0.2rem",
                  borderTop: `2px solid ${mix(accent, 55)}`,
                }}
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              <span style={{ fontSize: s.benefit, color: tone.sub, lineHeight: 1.5 }}>{b.text}</span>
            </div>
          ))}
        </div>
      );
    }

    const square = variant !== "grid";
    const wrap: CSSProperties = variant === "grid"
      ? { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "0.75rem" }
      : { display: "flex", flexDirection: "column", gap: "0.75rem" };

    return (
      <div style={wrap}>
        {items.map((b) => (
          <div key={b.id} style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
            <span
              aria-hidden="true"
              style={
                square
                  ? {
                      width: "18px",
                      height: "18px",
                      borderRadius: "5px",
                      background: "#22C55E",
                      color: "#fff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "0.7rem",
                      fontWeight: 900,
                      flexShrink: 0,
                      marginTop: "2px",
                      boxShadow: "0 2px 6px rgba(34, 197, 94, 0.4)",
                    }
                  : {
                      width: "20px",
                      height: "20px",
                      borderRadius: "50%",
                      background: onAccent ? "rgba(255,255,255,0.18)" : mix(accent, 15),
                      border: `1px solid ${onAccent ? "rgba(255,255,255,0.35)" : mix(accent, 40)}`,
                      color: onAccent ? "#fff" : accent,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      flexShrink: 0,
                      marginTop: "2px",
                    }
              }
            >
              ✓
            </span>
            <span style={{ fontSize: s.benefit, color: tone.sub, lineHeight: 1.5 }}>{b.text}</span>
          </div>
        ))}
      </div>
    );
  };

  const starsNode = state.starRating ? (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.4rem",
        lineHeight: 1,
      }}
    >
      <span
        aria-label={`${state.starRating} out of 5 stars`}
        style={{
          fontSize: mode === "live" ? "1rem" : "0.8rem",
          color: onAccent ? "#fff" : accent,
          letterSpacing: "2px",
        }}
      >
        {"★".repeat(state.starRating)}
      </span>
      <span
        style={{
          fontSize: mode === "live" ? "0.85rem" : "0.68rem",
          fontWeight: 700,
          color: tone.text,
        }}
      >
        {state.starRating.toFixed(1)}
      </span>
    </div>
  ) : null;

  const counterNode =
    state.showSignupCounter && state.headStartCount > 0 ? (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.45rem",
          fontSize: mode === "live" ? "0.8rem" : "0.62rem",
          color: tone.muted,
        }}
      >
        <svg
          aria-hidden="true"
          width={mode === "live" ? 15 : 12}
          height={mode === "live" ? 15 : 12}
          viewBox="0 0 24 24"
          fill="none"
          stroke={onAccent ? "#fff" : accent}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
        <span>
          <strong style={{ color: tone.text, fontWeight: 700 }}>
            {state.headStartCount.toLocaleString()}
          </strong>{" "}
          already grabbed this
        </span>
      </div>
    ) : null;

  const socialProofNode =
    starsNode || counterNode ? (
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: mode === "live" ? "0.9rem" : "0.55rem",
          width: "fit-content",
          maxWidth: "100%",
        }}
      >
        {starsNode}
        {counterNode}
      </div>
    ) : null;

  const aboutBlurb = state.aboutYouBlurb.trim();

  const profileNode = (
    <div
      style={{
        display: "flex",
        alignItems: aboutBlurb ? "flex-start" : "center",
        gap: mode === "live" ? "0.8rem" : "0.5rem",
        maxWidth: "100%",
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: mode === "live" ? "38px" : "26px",
          height: mode === "live" ? "38px" : "26px",
          borderRadius: "50%",
          background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 55%, #000))`,
          color: "#fff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 800,
          fontSize: mode === "live" ? "1rem" : "0.7rem",
          flexShrink: 0,
          boxShadow: `0 4px 12px ${mix(accent, 35)}`,
        }}
      >
        C
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: mode === "live" ? "0.3rem" : "0.18rem", minWidth: 0 }}>
        <span
          style={{
            fontSize: mode === "live" ? "0.95rem" : "0.68rem",
            fontWeight: 700,
            color: tone.text,
            letterSpacing: "-0.01em",
          }}
        >
          Cluvex Digital Solutions
        </span>
        {aboutBlurb ? (
          <p
            style={{
              margin: 0,
              fontSize: mode === "live" ? "0.85rem" : "0.64rem",
              lineHeight: 1.65,
              color: tone.muted,
              fontStyle: "italic",
              position: "relative",
              paddingLeft: mode === "live" ? "0.85rem" : "0.6rem",
              borderLeft: `2px solid ${mix(accent, 55)}`,
              maxWidth: mode === "live" ? "52ch" : "40ch",
            }}
          >
            {aboutBlurb}
          </p>
        ) : null}
      </div>
    </div>
  );

  const mediaNode = (force = false): ReactNode => {
    if (state.mediaMode === "none" && !force) return null;
    const shell: CSSProperties = {
      width: "100%",
      aspectRatio: "16 / 9",
      borderRadius: "var(--radius-lg)",
      overflow: "hidden",
      border: "1px solid var(--border)",
      background: `linear-gradient(135deg, ${mix(accent, 25)}, color-mix(in srgb, var(--bg-base) 85%, transparent))`,
      position: "relative",
    };
    const url = state.mediaUrl.trim();
    const interactive = mode === "live";

    if (state.mediaMode === "image" && url) {
      return (
        <div
          style={{
            ...shell,
            backgroundImage: `url("${url}")`,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
          role="img"
          aria-label="Lead magnet visual"
        />
      );
    }

    if (state.mediaMode === "video" && url) {
      if (isVideoFile(url)) {
        return (
          <div style={shell}>
            <VideoPlayer url={url} interactive={interactive} accent={accent} />
          </div>
        );
      }
      return (
        <div style={shell}>
          <iframe
            src={videoEmbed(url)}
            title="Lead magnet video"
            style={{
              border: 0,
              width: "100%",
              height: "100%",
              pointerEvents: interactive ? "auto" : "none",
            }}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        </div>
      );
    }

    return (
      <div
        aria-hidden="true"
        style={{
          ...shell,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: mode === "live" ? "2rem" : "1.1rem",
        }}
      >
        {state.mediaMode === "video" ? "▶️" : "🖼️"}
      </div>
    );
  };

  const insideItems = state.whatsInside.filter((w) => w.enabled && w.text);

  const whatsInsideNode = insideItems.length ? (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: mode === "live" ? "0.7rem" : "0.45rem",
      }}
    >
      <div
        style={{
          fontSize: mode === "live" ? "0.68rem" : "0.55rem",
          fontWeight: 800,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: tone.muted,
        }}
      >
        What&apos;s inside
      </div>
      {insideItems.map((w) => (
        <div key={w.id} style={{ display: "flex", alignItems: "flex-start", gap: "0.6rem" }}>
          <span
            aria-hidden="true"
            style={{
              width: mode === "live" ? "18px" : "14px",
              height: mode === "live" ? "18px" : "14px",
              borderRadius: "50%",
              background: accent,
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: mode === "live" ? "0.65rem" : "0.5rem",
              fontWeight: 900,
              flexShrink: 0,
              marginTop: "2px",
              boxShadow: `0 4px 10px ${mix(accent, 35)}`,
            }}
          >
            ✓
          </span>
          <span
            style={{
              fontSize: mode === "live" ? "0.88rem" : "0.66rem",
              fontWeight: 700,
              color: tone.text,
              lineHeight: 1.5,
            }}
          >
            {w.text}
          </span>
        </div>
      ))}
    </div>
  ) : null;

  const formNode = (variant: CardVariant = "default", row = false) => (
    <OptInForm state={state} mode={mode} variant={variant} row={row} />
  );

  const renderBody = (): ReactNode => {
    switch (layout) {
      case "split-hero":
        return (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
              gap: mode === "live" ? "2.5rem" : "1.25rem",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: mode === "live" ? "1.1rem" : "0.7rem" }}>
              {badgeNode}
              {h1Node()}
              {subNode()}
              {benefitsNode("check")}
              {socialProofNode}
              {mediaNode()}
              {profileNode}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: mode === "live" ? "1.75rem" : "1.1rem",
              }}
            >
              {formNode()}
              {whatsInsideNode}
            </div>
          </div>
        );

      case "bold":
        return (
          <div
            style={{
              background: `linear-gradient(155deg, ${accent} 0%, color-mix(in srgb, ${accent} 78%, #4c0519) 55%, color-mix(in srgb, ${accent} 52%, #23071d) 100%)`,
              border: `1px solid ${mix(accent, 55)}`,
              borderRadius: "var(--radius-lg)",
              padding: mode === "live" ? "3.5rem 2.5rem 3rem" : "1.75rem 1.15rem 1.5rem",
              boxShadow: `0 34px 70px ${mix(accent, 28)}`,
              containerType: "inline-size",
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                textAlign: "center",
                gap: mode === "live" ? "1.5rem" : "0.95rem",
              }}
            >
              {badgeNode}
              <div
                className={mode === "live" ? "bold-headline" : "bold-headline-preview"}
                style={{ whiteSpace: "nowrap" }}
              >
                {h1Node(`min(${s.h1}, calc(100cqw / 25))`, 900, 1.05)}
              </div>
              {subNode(mode === "live" ? "1.15rem" : "0.78rem")}
              <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem" }}>
                {benefitsNode("check")}
              </div>
              <div style={{ width: "100%", maxWidth: mode === "live" ? "620px" : "310px" }}>{mediaNode()}</div>
              <div style={{ width: "100%", maxWidth: s.formMax }}>{formNode("glass")}</div>
              <div style={{ display: "flex", justifyContent: "center" }}>{socialProofNode}</div>
              <div style={{ display: "flex", justifyContent: "center" }}>{profileNode}</div>
              <div style={{ width: "100%", display: "flex", justifyContent: "center" }}>{whatsInsideNode}</div>
            </div>
          </div>
        );

      case "showcase":
        return (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              textAlign: "center",
              gap: mode === "live" ? "1.5rem" : "0.9rem",
            }}
          >
            {mediaNode(mode === "preview")}
            {badgeNode}
            <FitLines lines={[state.headline || "Your headline here"]} size={s.h1} color={tone.text} />
            {subNode()}
            <div style={{ width: "100%", textAlign: "left" }}>{benefitsNode("grid")}</div>
            <div style={{ width: "100%", maxWidth: s.formMax }}>{formNode()}</div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem" }}>
              {socialProofNode}
              {profileNode}
            </div>
          </div>
        );

      case "minimal":
        return (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              textAlign: "center",
              gap: mode === "live" ? "1.25rem" : "0.8rem",
              maxWidth: mode === "live" ? "460px" : "280px",
              margin: "0 auto",
            }}
          >
            {badgeNode}
            {h1Node(mode === "live" ? "1.6rem" : "0.95rem", 700)}
            {subNode(mode === "live" ? "0.95rem" : "0.68rem")}
            <div style={{ width: "100%" }}>{mediaNode()}</div>
            <div style={{ width: "100%" }}>{formNode()}</div>
            <div style={{ width: "100%", textAlign: "left" }}>{benefitsNode("check")}</div>
            {socialProofNode}
            {profileNode}
          </div>
        );

      case "cinematic":
        return (
          <div
            style={{
              position: "relative",
              minHeight: mode === "live" ? "58vh" : "300px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              gap: mode === "live" ? "1.5rem" : "0.9rem",
              padding: mode === "live" ? "2rem 0" : "1rem 0",
            }}
          >
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                background:
                  "radial-gradient(ellipse at center, transparent 35%, color-mix(in srgb, var(--bg-base) 55%, transparent) 100%)",
              }}
            />
            <div
              style={{
                position: "relative",
                zIndex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: mode === "live" ? "1.5rem" : "0.9rem",
                width: "100%",
              }}
            >
              {badgeNode}
              <FitLines
                lines={splitTwoLines(state.headline)}
                size={mode === "live" ? "clamp(2rem, 4.5vw, 3rem)" : "1.2rem"}
                color={tone.text}
              />
              {subNode()}
              <div style={{ width: "100%", maxWidth: mode === "live" ? "720px" : "360px" }}>{mediaNode()}</div>
              <div style={{ display: "flex", justifyContent: "center" }}>{socialProofNode}</div>
              <div style={{ display: "flex", justifyContent: "center" }}>{benefitsNode("chip")}</div>
              <div style={{ width: "100%", maxWidth: s.formMax }}>{formNode("glass")}</div>
              <div style={{ display: "flex", justifyContent: "center" }}>{profileNode}</div>
            </div>
          </div>
        );

      case "magazine":
        return (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "flex-start",
              gap: mode === "live" ? "2.5rem" : "1.25rem",
            }}
          >
            <div
              style={{
                flex: mode === "live" ? "1 1 440px" : "1 1 300px",
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                gap: mode === "live" ? "1.1rem" : "0.7rem",
              }}
            >
              {eyebrowNode}
              {badgeNode}
              {h1Node(mode === "live" ? "clamp(2rem, 4.5vw, 3.1rem)" : "1.35rem", 800, 1.08)}
              {subNode()}
              {benefitsNode("check")}
              {socialProofNode}
              {profileNode}
              {whatsInsideNode}
            </div>
            <div
              style={{
                flex: mode === "live" ? "1 1 360px" : "1 1 260px",
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                gap: mode === "live" ? "1.4rem" : "0.9rem",
              }}
            >
              {mediaNode()}
              {formNode()}
            </div>
          </div>
        );

      case "gradient":
        return (
          <div
            style={{
              background: `linear-gradient(135deg, ${accent} 0%, color-mix(in srgb, ${accent} 45%, #1e1b4b) 60%, color-mix(in srgb, ${accent} 25%, #311042) 100%)`,
              border: `1px solid ${mix(accent, 45)}`,
              borderRadius: "var(--radius-lg)",
              padding: mode === "live" ? "3rem 2.5rem" : "1.5rem 1rem",
              boxShadow: `0 30px 60px ${mix(accent, 25)}`,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                textAlign: "center",
                gap: mode === "live" ? "1.35rem" : "0.85rem",
              }}
            >
              {badgeNode}
              <FitLines
                lines={splitTwoLines(state.headline)}
                size={mode === "live" ? "clamp(1.9rem, 4vw, 2.9rem)" : "1.15rem"}
                color={tone.text}
              />
              {subNode()}
              <div style={{ width: "100%", maxWidth: mode === "live" ? "640px" : "320px" }}>{mediaNode()}</div>
              <div style={{ width: "100%", maxWidth: "560px", textAlign: "left" }}>
                {benefitsNode("check")}
              </div>
              <div style={{ width: "100%", maxWidth: s.formMax }}>{formNode("tinted")}</div>
              <div style={{ display: "flex", justifyContent: "center" }}>{socialProofNode}</div>
              <div style={{ display: "flex", justifyContent: "center" }}>{profileNode}</div>
            </div>
          </div>
        );

      case "spotlight":
      default:
        return (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              textAlign: "center",
              gap: mode === "live" ? "1.35rem" : "0.9rem",
              maxWidth: mode === "live" ? "760px" : "340px",
              margin: "0 auto",
            }}
          >
            {badgeNode}
            {h1Node()}
            {subNode()}
            <div style={{ width: "100%", maxWidth: mode === "live" ? "640px" : "320px" }}>{mediaNode()}</div>
            <div style={{ textAlign: "left" }}>{benefitsNode("check")}</div>
            {socialProofNode}
            {profileNode}
            <div style={{ width: "100%", maxWidth: s.formMax }}>{formNode()}</div>
          </div>
        );
    }
  };

  const announcementNode = state.announcementBar ? (
    <div
      style={
        mode === "live"
          ? {
              position: "relative",
              zIndex: 2,
              background: cardBgOf(state, "announcement"),
              color: "#fff",
              fontSize: "0.75rem",
              fontWeight: 700,
              padding: "0.5rem 1rem",
              letterSpacing: "0.04em",
              overflow: "hidden",
            }
          : {
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              zIndex: 3,
              background: cardBgOf(state, "announcement"),
              color: "#fff",
              fontSize: "0.7rem",
              fontWeight: 700,
              padding: "0.375rem",
              letterSpacing: "0.04em",
              overflow: "hidden",
            }
      }
    >
      <AnnouncementMarquee text={state.announcementBar} />
    </div>
  ) : null;

  const testimonials = state.testimonials
    .filter((t) => t.quote.trim() && t.authorName.trim())
    .slice(0, 3);

  const testimonialsNode =
    testimonials.length > 0 ? (
      <section
        aria-label="Testimonials"
        style={{
          width: "100%",
          maxWidth: s.container,
          margin: mode === "live" ? "3rem auto 0" : "1.25rem auto 0",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
          gap: "1rem",
        }}
      >
        {testimonials.map((t) => (
          <figure
            key={t.id}
            style={{
              margin: 0,
              padding: mode === "live" ? "1.35rem" : "1rem",
              borderRadius: "var(--radius-card)",
              background: cardBgOf(state, "testimonialCard"),
              border: isLightPage
                ? "1px solid rgba(15,23,42,0.08)"
                : "1px solid rgba(255,255,255,0.08)",
              boxShadow: isLightPage
                ? "0 8px 24px rgba(15,23,42,0.08)"
                : "0 8px 24px rgba(0,0,0,0.25)",
            }}
          >
            <div
              aria-label={`${Math.min(5, Math.max(1, t.rating))} out of 5 stars`}
              style={{
                color: accent,
                letterSpacing: "1.5px",
                fontSize: mode === "live" ? "0.78rem" : "0.62rem",
              }}
            >
              {"★".repeat(Math.min(5, Math.max(1, t.rating)))}
            </div>
            <blockquote
              style={{
                fontStyle: "italic",
                fontWeight: 600,
                fontSize: mode === "live" ? "0.92rem" : "0.7rem",
                color: tone.text,
                lineHeight: 1.55,
                margin: "0.6rem 0",
              }}
            >
              &ldquo;{t.quote}&rdquo;
            </blockquote>
            <figcaption style={{ fontSize: mode === "live" ? "0.75rem" : "0.6rem", color: tone.muted }}>
              — {t.authorName}
              {t.authorRole ? `, ${t.authorRole}` : ""}
            </figcaption>
          </figure>
        ))}
      </section>
    ) : null;

  const faqItems = state.faqItems.filter((f) => f.question.trim() || f.answer.trim());
  const faqNode =
    state.boosterFaq && faqItems.length > 0 ? (
      <section
        aria-label="Frequently asked questions"
        style={{
          width: "100%",
          maxWidth: s.container,
          margin: mode === "live" ? "2.5rem auto 0" : "1rem auto 0",
          textAlign: "left",
        }}
      >
        <h2
          style={{
            fontSize: mode === "live" ? "1.35rem" : "0.9rem",
            fontWeight: 800,
            color: tone.text,
            marginBottom: "0.875rem",
            textAlign: "center",
          }}
        >
          Frequently Asked Questions
        </h2>
        {faqItems.map((f) => (
          <details
            key={f.id}
            className="funnel-faq-item"
            style={{
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              background: cardBgOf(state, "faqRow"),
              marginBottom: "0.5rem",
              overflow: "hidden",
            }}
          >
            <summary
              style={{
                cursor: "pointer",
                padding: mode === "live" ? "0.875rem 1.1rem" : "0.6rem 0.8rem",
                fontWeight: 600,
                fontSize: mode === "live" ? "0.92rem" : "0.7rem",
                color: tone.text,
              }}
            >
              {f.question}
            </summary>
            <p
              style={{
                padding: "0 1.1rem 0.9rem",
                fontSize: mode === "live" ? "0.85rem" : "0.65rem",
                color: tone.sub,
                lineHeight: 1.6,
                margin: 0,
              }}
            >
              {f.answer}
            </p>
          </details>
        ))}
      </section>
    ) : null;

  const stickyCtaNode =
    mode === "live" && state.boosterStickyCta ? (
      <div className="sticky-cta-bar">
        <button
          type="button"
          onClick={scrollToForm}
          style={{
            width: "100%",
            padding: "0.875rem 1.5rem",
            borderRadius: "var(--radius-md)",
            background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 55%, #000))`,
            border: "none",
            color: "#fff",
            fontWeight: 700,
            fontSize: "0.95rem",
            cursor: "pointer",
            boxShadow: `0 8px 24px ${mix(accent, 33)}`,
          }}
        >
          {state.buttonText || "Get instant access →"}
        </button>
      </div>
    ) : null;

  if (mode === "preview") {
    return (
      <div
        aria-label="Live page preview"
        style={{
          position: "relative",
          borderRadius: "var(--radius-lg)",
          overflow: "hidden",
          height: "100%",
          minHeight: "400px",
          background: bg,
          border: "1px solid var(--border)",
        }}
      >
        {state.designAuroraBackground && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 1,
              pointerEvents: "none",
              background: `radial-gradient(ellipse at 80% 20%, ${mix(accent, 35)} 0%, transparent 60%)`,
            }}
          />
        )}
        {announcementNode}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            padding: state.announcementBar ? "2.5rem 1rem 1.5rem" : s.pad,
            height: "100%",
          }}
        >
          {bandWrap("hero", renderBody(), true)}
          {bandWrap("testimonials", testimonialsNode)}
          {bandWrap("faq", faqNode)}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        background: bg,
        color: "var(--text-primary)",
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      {state.designAuroraBackground && <div className="aurora-overlay" aria-hidden="true" />}
      {banner}
      {announcementNode}
      {header}
      <main style={{ flex: 1, position: "relative", zIndex: 1, padding: s.pad }}>
        {bandWrap(
          "hero",
          <div style={{ width: "100%", maxWidth: layout === "bold" ? "1180px" : s.container, margin: "0 auto" }}>{renderBody()}</div>,
          true,
        )}
        {bandWrap("testimonials", testimonialsNode)}
        {bandWrap("faq", faqNode)}
      </main>
      {footer}
      {stickyCtaNode}
      {toastLead && (
        <div
          className="signup-toast"
          role="status"
          style={{
            position: "fixed",
            left: "1rem",
            zIndex: 70,
            maxWidth: "300px",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            padding: "0.7rem 0.9rem",
            background: "var(--bg-panel)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-card)",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.35)",
          }}
        >
          <span style={{ fontSize: "1.1rem" }}>🎉</span>
          <span style={{ fontSize: "0.78rem", color: "var(--text-secondary)", lineHeight: 1.4 }}>
            <strong style={{ color: "var(--text-primary)" }}>{toastLead.name.split(" ")[0]}</strong>{" "}
            just signed up!
          </span>
        </div>
      )}
      {exitPopupOpen && (
        <div
          onClick={() => setExitPopupOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 200,
            background: "rgba(0, 0, 0, 0.72)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
        >
          <div
            className="card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Before you go"
            style={{ width: "100%", maxWidth: "420px", padding: "2rem", textAlign: "center" }}
          >
            <button
              type="button"
              onClick={() => setExitPopupOpen(false)}
              aria-label="Close"
              style={{
                background: "none",
                border: "none",
                color: "var(--text-muted)",
                fontSize: "1.1rem",
                cursor: "pointer",
                float: "right",
                marginTop: "-0.35rem",
                marginRight: "-0.35rem",
              }}
            >
              ✕
            </button>
            <div style={{ fontSize: "1.6rem", marginBottom: "0.5rem" }}>🎁</div>
            <h3
              style={{
                fontSize: "1.15rem",
                fontWeight: 800,
                marginBottom: "0.5rem",
                color: "var(--text-primary)",
              }}
            >
              {state.headline || "Wait — don't miss out!"}
            </h3>
            <p
              style={{
                fontSize: "0.85rem",
                color: "var(--text-secondary)",
                lineHeight: 1.6,
                marginBottom: "1.25rem",
              }}
            >
              {state.subheadline ||
                "Claim your free resource before you go — it only takes a few seconds."}
            </p>
            <button
              type="button"
              onClick={() => {
                setExitPopupOpen(false);
                window.setTimeout(scrollToForm, 150);
              }}
              style={{
                width: "100%",
                padding: "0.875rem 1.5rem",
                borderRadius: "var(--radius-md)",
                background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 55%, #000))`,
                border: "none",
                color: "#fff",
                fontWeight: 700,
                fontSize: "0.95rem",
                cursor: "pointer",
                boxShadow: `0 8px 24px ${mix(accent, 33)}`,
              }}
            >
              {state.buttonText || "Yes, give me access →"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
