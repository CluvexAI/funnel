"use client";

import { accentOf, mix, type PageState } from "./state";

export type ThankYouMode = "preview" | "live";

const CONFETTI_COLORS = [
  "#EC4899", "#E11D48", "#F43F5E", "#F0ABFC", "#A855F7", "#A78BFA",
  "#84CC16", "#22C55E", "#FF7A1A", "#FBBF24", "#FFFFFF", "#FDE047",
];

const CONFETTI = Array.from({ length: 160 }, (_, i) => ({
  key: i,
  left: `${(i * 53 + 3) % 101}%`,
  delay: `${((i * 13) % 32) / 10 + (i % 3) * 1.1}s`,
  duration: `${3.2 + ((i * 17) % 45) / 10}s`,
  size: 6 + (i % 5) * 2,
  h: i % 3 === 0 ? 0 : i % 3 === 1 ? 0.7 : 1.45,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  radius: i % 4 === 0 ? "50%" : i % 4 === 1 ? "1px" : "2px",
  sway: `${(i % 2 === 0 ? 1 : -1) * (14 + (i % 5) * 10)}px`,
}));

interface ThankYouViewProps {
  state: PageState;
  mode: ThankYouMode;
  name?: string;
  email?: string;
}

export function ThankYouView({ state, mode, name, email }: ThankYouViewProps) {
  const live = mode === "live";
  const accent = accentOf(state);
  // The preview has no real visitor, so it shows a sample first name; the live page uses whoever filled the form.
  const rawName = (name ?? "").trim() || (mode === "preview" ? "Rahul" : "");
  const firstName = state.thankYouGreet !== false && rawName ? rawName.split(/\s+/)[0] : "";
  const linkUrl = state.thankYouLinkUrl.trim();
  const resourceUrl = state.mediaMode !== "none" ? state.mediaUrl.trim() : "";
  const ctaUrl =
    state.thankYouDeliveryMode === "external_link"
      ? linkUrl || resourceUrl
      : resourceUrl || linkUrl;
  const headline = state.thankYouHeadline.trim() || "You're in! 🎉";
  const message =
    state.thankYouMessage.trim() ||
    (email
      ? `Your details are confirmed and your resource is on its way to ${email}.`
      : "Your submission has been received and your resource is on its way.");

  return (
    <div
      style={{
        minHeight: live ? "100vh" : "560px",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: live ? "2.5rem 1.25rem" : "2rem 1.25rem",
        background: `radial-gradient(ellipse 70% 48% at 50% -8%, ${mix(accent, 30)} 0%, transparent 62%), radial-gradient(ellipse 42% 45% at -4% 102%, ${mix(accent, 16)} 0%, transparent 60%), radial-gradient(ellipse 50% 55% at 104% 58%, rgba(124, 45, 180, 0.3) 0%, transparent 62%), linear-gradient(180deg, #15091f 0%, #0b0613 55%, #090410 100%)`,
        color: "#fff",
      }}
    >
      {state.thankYouConfetti ? (
        <div className="ty-confetti" aria-hidden="true">
          {CONFETTI.map((c) => (
            <span
              key={c.key}
              style={{
                left: c.left,
                width: `${c.size}px`,
                height: c.h === 0 ? `${c.size}px` : `${c.size * c.h}px`,
                background: c.color,
                borderRadius: c.radius,
                animationDelay: c.delay,
                animationDuration: c.duration,
                ["--sway" as string]: c.sway,
              }}
            />
          ))}
        </div>
      ) : null}

      <div
        className="animate-fade-up"
        style={{
          position: "relative",
          zIndex: 1,
          width: "100%",
          maxWidth: live ? "560px" : "520px",
          background: "rgba(16, 10, 26, 0.62)",
          border: "1px solid rgba(255, 255, 255, 0.1)",
          borderRadius: "20px",
          padding: live ? "3rem 2.75rem" : "2rem 1.5rem",
          textAlign: "center",
          backdropFilter: "blur(18px)",
          WebkitBackdropFilter: "blur(18px)",
          boxShadow: "0 34px 80px rgba(0, 0, 0, 0.5)",
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: live ? "88px" : "64px",
            height: live ? "88px" : "64px",
            borderRadius: "50%",
            margin: "0 auto 1.5rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(255, 255, 255, 0.05)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            animation: "ty-pop 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) both",
          }}
        >
          <svg
            width={live ? 44 : 32}
            height={live ? 44 : 32}
            viewBox="0 0 48 48"
            fill="none"
            stroke={accent}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ filter: `drop-shadow(0 0 10px ${mix(accent, 65)})` }}
          >
            <circle cx="24" cy="24" r="19" />
            <path d="M15.5 24.5l6 6 11-12" />
          </svg>
        </div>

        <h1
          style={{
            fontSize: live ? "clamp(1.9rem, 4.5vw, 2.5rem)" : "1.5rem",
            fontWeight: 800,
            lineHeight: 1.15,
            letterSpacing: "-0.02em",
            margin: "0 0 0.85rem",
          }}
        >
          {firstName ? `Hey ${firstName}, ` : ""}
          {firstName ? headline.replace(/^([A-Z])(?=[a-z'’])/, (c) => c.toLowerCase()) : headline}
        </h1>

        <p
          style={{
            fontSize: live ? "1.05rem" : "0.8rem",
            lineHeight: 1.65,
            color: "rgba(255, 255, 255, 0.78)",
            margin: "0 auto",
            maxWidth: "46ch",
          }}
        >
          {message}
        </p>

        <p
          style={{
            fontSize: live ? "0.95rem" : "0.72rem",
            color: "rgba(255, 255, 255, 0.55)",
            margin: "1.5rem 0 0",
          }}
        >
          Check your inbox for the details.
        </p>

        {ctaUrl ? (
          <a
            href={ctaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="funnel-cta"
            style={{
              display: "block",
              width: "100%",
              margin: "1.75rem 0 0",
              padding: live ? "0.95rem 1.5rem" : "0.75rem 1.1rem",
              borderRadius: "12px",
              border: "none",
              color: "#fff",
              fontWeight: 700,
              fontSize: live ? "0.95rem" : "0.8rem",
              textDecoration: "none",
              textAlign: "center",
              background: `linear-gradient(135deg, ${accent}, ${accent}cc)`,
              boxShadow: `0 10px 30px ${mix(accent, 40)}`,
            }}
          >
            {state.thankYouButtonText.trim() || "Download My Free Guide →"}
          </a>
        ) : null}
      </div>
    </div>
  );
}
