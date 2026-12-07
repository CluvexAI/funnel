"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Poppins, Space_Grotesk } from "next/font/google";
import {
  accentOf,
  accentVars,
  bandBgOf,
  cardBgOf,
  mix,
  templateBg,
  templateAccentHint,
  templateIsLight,
  type BandKey,
  type ExtraQuestion,
  DEFAULT_PAGE_STATE,
  type PageState,
} from "./state";
import { visitorGet, visitorSet } from "@/lib/visitor/client";
import { recordLead, useRecentLeads } from "./storage";
import { submitLeadTracked, getCrm } from "@/components/pipeline/store";
import { firePixels, notifyParentLead, saveThankYou } from "@/lib/tracking/client";
import type { Channel } from "@/components/pipeline/types";
import { DEFAULT_OWNER } from "@/components/pipeline/types";

export type FunnelMode = "preview" | "live";

/** Split-hero typography (the reference design is set in Poppins). */
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap" });
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], display: "swap" });

/** Split-hero sizing tokens — every split value reads from here (live + builder preview). */
interface SplitTokens {
  pagePad: string; container: string; colGap: string; leftTop: string; rightTop: string; rightGap: string;
  subMt: string; metaMt: string; visualMt: string; creatorMt: string; sectionMt: string; faqMax: string;
  badgeFs: string; badgePad: string; badgeIcon: number;
  h1: string; sub: string; counterFs: string; counterIcon: number;
  giftMax: string; giftRadius: string; giftTile: number; giftGlyph: number; giftLabel: string;
  avatar: number; creatorFs: string;
  cardPad: string; cardRadius: string; eyebrow: string; title: string;
  eventRadius: string; eventHead: string; eventHeadH: string; tileW: number; tileH: number; dateFs: string; timeFs: string;
  stepFs: string; barH: number; qFs: string;
  inputPad: string; inputFs: string; inputRadius: string;
  btnPad: string; btnFs: string; btnRadius: string;
  insideHead: string; insideItem: string; insideCheck: number; insideGap: string;
  footerFs: string; footerPad: string;
  spotMax: string; spotCol: string; spotGift: string; spotCardMin: string; spotFaq: string;
  boldMax: string; boldCol: string; boldFaq: string; boldH1: string; boldSub: string; boldPad: string; boldOverlap: string;
  showMax: string; showH1: string; showSub: string; showCardMin: string;
  minMax: string; minH1: string; minSub: string;
  cinMax: string; cinCol: string; cinH1: string; cinSub: string; cinPad: string;
  gradMax: string; gradCard: string; gradCol: string; gradH1: string; gradSub: string; gradPad: string;
}

const SPLIT: Record<FunnelMode, SplitTokens> = {
  live: {
    pagePad: "4rem 1.5rem 2rem", container: "1112px", colGap: "3.5rem", leftTop: "0", rightTop: "1.1rem", rightGap: "2rem",
    subMt: "1.75rem", metaMt: "1.75rem", visualMt: "2rem", creatorMt: "2.25rem", sectionMt: "3.5rem", faqMax: "480px",
    badgeFs: "0.72rem", badgePad: "0.38rem 0.85rem", badgeIcon: 13,
    h1: "clamp(2.4rem, 3.6vw, 3.25rem)", sub: "1.125rem", counterFs: "0.8rem", counterIcon: 15,
    giftMax: "520px", giftRadius: "26px", giftTile: 90, giftGlyph: 44, giftLabel: "1rem",
    avatar: 48, creatorFs: "0.95rem",
    cardPad: "2.1rem 2rem 2rem", cardRadius: "28px", eyebrow: "0.68rem", title: "1.25rem",
    eventRadius: "16px", eventHead: "0.68rem", eventHeadH: "32px", tileW: 68, tileH: 70, dateFs: "0.82rem", timeFs: "0.75rem",
    stepFs: "0.7rem", barH: 8, qFs: "1rem",
    inputPad: "0.8rem 1rem", inputFs: "0.95rem", inputRadius: "12px",
    btnPad: "0.9rem 1.5rem", btnFs: "1rem", btnRadius: "12px",
    insideHead: "0.68rem", insideItem: "0.88rem", insideCheck: 18, insideGap: "0.85rem",
    footerFs: "0.68rem", footerPad: "3rem 0 1.5rem",
    spotMax: "640px", spotCol: "450px", spotGift: "400px", spotCardMin: "280px", spotFaq: "480px",
    boldMax: "728px", boldCol: "448px", boldFaq: "472px", boldH1: "clamp(2.6rem, 4.7vw, 4rem)", boldSub: "1.25rem", boldPad: "3rem 2rem 3.25rem", boldOverlap: "-2rem",
    showMax: "860px", showH1: "clamp(2.4rem, 4vw, 3.5rem)", showSub: "1.125rem", showCardMin: "240px",
    minMax: "416px", minH1: "2.25rem", minSub: "1rem",
    cinMax: "984px", cinCol: "672px", cinH1: "clamp(2.6rem, 4.6vw, 3.9rem)", cinSub: "1.25rem", cinPad: "5rem 1.5rem 9.8rem",
    gradMax: "728px", gradCard: "408px", gradCol: "448px", gradH1: "3.5rem", gradSub: "1.25rem", gradPad: "5.7rem 1.5rem 7.2rem",
  },
  preview: {
    pagePad: "2rem 1.25rem 1rem", container: "100%", colGap: "1.75rem", leftTop: "0", rightTop: "0.6rem", rightGap: "1rem",
    subMt: "0.8rem", metaMt: "0.8rem", visualMt: "1rem", creatorMt: "1.1rem", sectionMt: "1.5rem", faqMax: "100%",
    badgeFs: "0.5rem", badgePad: "0.22rem 0.55rem", badgeIcon: 9,
    h1: "1.65rem", sub: "0.66rem", counterFs: "0.55rem", counterIcon: 10,
    giftMax: "240px", giftRadius: "14px", giftTile: 44, giftGlyph: 22, giftLabel: "0.55rem",
    avatar: 26, creatorFs: "0.6rem",
    cardPad: "1.1rem", cardRadius: "16px", eyebrow: "0.45rem", title: "0.78rem",
    eventRadius: "10px", eventHead: "0.42rem", eventHeadH: "18px", tileW: 38, tileH: 42, dateFs: "0.5rem", timeFs: "0.45rem",
    stepFs: "0.45rem", barH: 4, qFs: "0.62rem",
    inputPad: "0.45rem 0.6rem", inputFs: "0.55rem", inputRadius: "8px",
    btnPad: "0.5rem 0.8rem", btnFs: "0.55rem", btnRadius: "9px",
    insideHead: "0.42rem", insideItem: "0.52rem", insideCheck: 10, insideGap: "0.45rem",
    footerFs: "0.4rem", footerPad: "1.75rem 0 0.5rem",
    spotMax: "100%", spotCol: "245px", spotGift: "218px", spotCardMin: "140px", spotFaq: "260px",
    boldMax: "364px", boldCol: "224px", boldFaq: "236px", boldH1: "2rem", boldSub: "0.62rem", boldPad: "1.5rem 1rem 1.6rem", boldOverlap: "-1rem",
    showMax: "430px", showH1: "1.75rem", showSub: "0.56rem", showCardMin: "120px",
    minMax: "208px", minH1: "1.1rem", minSub: "0.5rem",
    cinMax: "492px", cinCol: "336px", cinH1: "1.94rem", cinSub: "0.62rem", cinPad: "2.5rem 1rem 3.5rem",
    gradMax: "364px", gradCard: "204px", gradCol: "224px", gradH1: "1.75rem", gradSub: "0.62rem", gradPad: "2.8rem 0.75rem 3.6rem",
  },
};

const ICON = {
  calendar: "M7 3v4 M17 3v4 M4 8h16 M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  bolt: "M13 2L3 14h9l-1 8 10-12h-9l1-8z",
  doc: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5",
  users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
};

function Ico({ d, size, color }: { d: string; size: number; color?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d={d} />
    </svg>
  );
}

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

type CardVariant = "default" | "glass" | "tinted" | "split";

function isRecentPhoneDuplicate(pipelineId: string, phone: string): boolean {
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  return getCrm().leads.some((l) => l.pipelineId === pipelineId && l.phone === phone && l.createdAt > cutoff);
}

function OptInForm({
  state,
  mode,
  variant,
  row,
  topSlot,
  dark,
  eyebrowText,
  bottomSlot,
}: {
  state: PageState;
  mode: FunnelMode;
  variant: CardVariant;
  row: boolean;
  /** Split card only: content that replaces the "Get instant access" heading. */
  topSlot?: ReactNode | false;
  /** Split card only: near-black card (Bold layout). */
  dark?: boolean;
  /** Split card only: replaces "Get instant access". */
  eyebrowText?: string;
  /** Split card only: content rendered under the form, inside the card. */
  bottomSlot?: ReactNode;
}) {
  const s = SCALE[mode];
  const T = SPLIT[mode];
  const sp = variant === "split";
  const accent = accentOf(state);
  const isLight = templateIsLight(state);
  const router = useRouter();
  const pathname = usePathname();
  const [formData, setFormData] = useState({ name: "", email: "", phone: "", phone2: "", consent: false });
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [extraAnswers, setExtraAnswers] = useState<Record<string, string>>({});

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

  const defaultEventCard = state.boosterEventEnabled ? (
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
        📅 {state.eventLabel.trim() || "Save the date"}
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

  // Split-hero save-the-date card: dark header strip, outlined calendar tile, time pill.
  const splitInk = isLight ? "#0F172A" : "#FFFFFF";
  const splitMuted = isLight ? "#475569" : "rgba(255,255,255,0.55)";
  const splitEventCard = state.boosterEventEnabled ? (
    <div
      id="event-date-card"
      style={{
        marginBottom: mode === "live" ? "1.05rem" : "0.7rem",
        borderRadius: T.eventRadius,
        background: mix(accent, 12),
        border: `1px solid ${mix(accent, 30)}`,
        overflow: "hidden",
        textAlign: "center",
      }}
    >
      <div
        style={{
          background: mix(accent, 22),
          height: T.eventHeadH,
          fontSize: T.eventHead,
          fontWeight: 800,
          letterSpacing: "0.16em",
          textTransform: "uppercase",
          color: splitInk,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "0.45em",
        }}
      >
        <Ico d={ICON.calendar} size={mode === "live" ? 13 : 8} />
        {state.eventLabel.trim() || "Save the date"}
      </div>
      <div style={{ padding: mode === "live" ? "0.95rem 1rem" : "0.55rem 0.6rem" }}>
        {eventDateObj && eventValid && mounted ? (
          <>
            <div
              style={{
                display: "inline-flex",
                flexDirection: "column",
                width: T.tileW,
                height: T.tileH,
                borderRadius: mode === "live" ? 12 : 7,
                overflow: "hidden",
                border: `1px solid ${mix(accent, 70)}`,
                background: "rgba(255,255,255,0.04)",
              }}
            >
              <div style={{ background: accent, color: "var(--on-accent)", fontSize: mode === "live" ? "0.62rem" : "0.32rem", fontWeight: 800, letterSpacing: "0.14em", height: "26%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {eventDateObj.toLocaleDateString("en-GB", { weekday: "short" }).toUpperCase()}
              </div>
              <div style={{ flex: 1, color: splitInk, fontSize: mode === "live" ? "1.6rem" : "0.9rem", fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>
                {eventDateObj.getDate()}
              </div>
              <div style={{ color: splitMuted, fontSize: mode === "live" ? "0.6rem" : "0.3rem", fontWeight: 700, letterSpacing: "0.12em", paddingBottom: mode === "live" ? "0.35rem" : "0.15rem" }}>
                {eventDateObj.toLocaleDateString("en-GB", { month: "short" }).toUpperCase()}
              </div>
            </div>
            <div style={{ marginTop: mode === "live" ? "0.65rem" : "0.35rem", lineHeight: 1.35, fontSize: T.dateFs, fontWeight: 700, color: splitInk }}>
              {eventDateObj.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </div>
            <div
              style={{
                marginTop: mode === "live" ? "0.5rem" : "0.3rem",
                lineHeight: 1.2,
                display: "inline-flex",
                alignItems: "center",
                gap: "0.4em",
                padding: "0.2em 0.8em",
                borderRadius: 999,
                background: mix(accent, 12),
                border: `1px solid ${mix(accent, 40)}`,
                fontSize: T.timeFs,
                fontWeight: 700,
                color: splitInk,
              }}
            >
              <Ico d={ICON.clock} size={mode === "live" ? 12 : 7} />
              {state.eventDateTime.split("T")[1]?.slice(0, 5)}
            </div>
            {countdownActive && eventDateObj.getTime() > now && (
              <div style={{ display: "flex", gap: "0.4rem", justifyContent: "center", marginTop: mode === "live" ? "0.9rem" : "0.5rem" }}>
                {[
                  { label: "days", value: Math.floor((eventDateObj.getTime() - now) / 86400000) },
                  { label: "hrs", value: Math.floor((eventDateObj.getTime() - now) / 3600000) % 24 },
                  { label: "min", value: Math.floor((eventDateObj.getTime() - now) / 60000) % 60 },
                  { label: "sec", value: Math.floor((eventDateObj.getTime() - now) / 1000) % 60 },
                ].map((u) => (
                  <div key={u.label} style={{ textAlign: "center", minWidth: mode === "live" ? "3rem" : "1.6rem", padding: mode === "live" ? "0.35rem 0.25rem" : "0.15rem", borderRadius: 8, background: mix(accent, 12), border: `1px solid ${mix(accent, 30)}` }}>
                    <div style={{ fontSize: mode === "live" ? "1.05rem" : "0.6rem", fontWeight: 800, color: splitInk, fontVariantNumeric: "tabular-nums" }}>{String(u.value).padStart(2, "0")}</div>
                    <div style={{ fontSize: mode === "live" ? "0.55rem" : "0.32rem", textTransform: "uppercase", letterSpacing: "0.08em", color: splitMuted }}>{u.label}</div>
                  </div>
                ))}
              </div>
            )}
            {countdownActive && eventDateObj.getTime() <= now && (
              <div style={{ marginTop: "0.55rem", fontSize: T.timeFs, fontWeight: 700, color: "#EF4444" }}>🔴 It&apos;s happening now</div>
            )}
          </>
        ) : (
          <div style={{ fontSize: mode === "live" ? "0.8rem" : "0.5rem", color: splitMuted }}>
            {eventValid ? "\u00A0" : "Date & time to be announced"}
          </div>
        )}
      </div>
    </div>
  ) : null;
  const eventCardNode = sp ? splitEventCard : defaultEventCard;

  const oneStep = state.formOneQuestionAtATime;
  const effectiveRow = row && !oneStep;
  const stepKeys: {
    key: "name" | "email" | "phone" | "phone2" | "extra";
    type: string;
    placeholder: string;
    question: string;
    required: boolean;
    /** Set for an owner-added question: its id in state.formExtraQuestions. */
    extraId?: string;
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
  const extraQuestions = (state.formExtraQuestions ?? []).filter((q) => q.label.trim());
  for (const q of extraQuestions) {
    stepKeys.push({ key: "extra", extraId: q.id, type: q.type === "choice" ? "select" : q.type === "long" ? "textarea" : "text", placeholder: "Your answer", question: q.label.trim(), required: q.required });
  }
  const answerOf = (k: (typeof stepKeys)[number]): string => (k.extraId ? (extraAnswers[k.extraId] ?? "") : k.key === "extra" ? "" : formData[k.key]);
  const step = Math.min(stepIndex, stepKeys.length - 1);
  const stepPct = Math.round(((step + 1) / stepKeys.length) * 100);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const phone = formData.phone.trim();
    const pipelineId = state.pipelineId;

    if (oneStep && step < stepKeys.length - 1) {
      const current = stepKeys[step];
      if (current.required && !answerOf(current).trim()) {
        setFormError(
          current.key === "email" ? "Please enter your email address." : current.extraId ? "Please answer this question." : "Please enter your name.",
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
    const unanswered = stepKeys.find((k) => k.extraId && k.required && !answerOf(k).trim());
    if (unanswered) {
      setFormError(`Please answer: ${unanswered.question}`);
      if (oneStep) setStepIndex(stepKeys.indexOf(unanswered));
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
    void (async () => {
      recordLead(formData.name);
      let eventId = "";
      if (pipelineId) {
        const consentChannels: Channel[] = [];
        if (state.formConsentSms) consentChannels.push("sms");
        if (state.formConsentCall) consentChannels.push("call");
        if (state.formConsentEmail) consentChannels.push("email");
        const snapshot = stepKeys.map((k, order) => ({
          question: k.question,
          fieldType: k.type,
          answer:
            k.extraId
              ? (extraAnswers[k.extraId] ?? "").trim()
              : k.key === "email"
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
        // Wait for the server to confirm the lead (or queue it for retry) BEFORE moving on: the page change used to cancel it.
        const sent = await submitLeadTracked({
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
        eventId = sent.eventId;
        // Browser pixel on the opt-in page with the SAME event id the server-side ad events carry, so it counts once.
        if (mode === "live") { firePixels(eventId); notifyParentLead(eventId); }
      }
      setIsSubmitting(false);
      if (mode === "live") {
        // Name and email go to the thank-you page through this tab's session, not the URL (no personal data in links, logs or ad-platform page URLs).
        saveThankYou({ name: formData.name, email: state.formShowEmail ? formData.email : "" });
        const parts = pathname.split("/").filter(Boolean);
        const slug = parts[0] === "f" && parts[1] ? parts[1] : "";
        router.push(slug ? `/f/${slug}/thank-you` : `/thank-you`);
      } else {
        setSubmitted(true);
      }
    })();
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

  const extraField = (q: ExtraQuestion, showLabel: boolean) => {
    const id = `funnel-extra-${q.id}`;
    const value = extraAnswers[q.id] ?? "";
    const set = (v: string) => setExtraAnswers({ ...extraAnswers, [q.id]: v });
    const style: CSSProperties = sp
      ? {
          fontSize: T.inputFs, padding: T.inputPad, borderRadius: T.inputRadius,
          background: isLight ? "rgba(15,23,42,0.05)" : "rgba(255,255,255,0.08)",
          border: `1px solid ${isLight ? "rgba(15,23,42,0.18)" : "rgba(255,255,255,0.18)"}`,
          color: isLight ? "#0F172A" : "#fff", width: "100%",
        }
      : { fontSize: s.input, padding: mode === "live" ? "0.75rem 1rem" : "0.5rem 0.75rem", width: "100%" };
    // The open list is drawn by the browser: give it a solid background and text colour from the page theme (never the default white).
    const listStyle: CSSProperties = sp
      ? isLight
        ? { background: `color-mix(in srgb, ${accent} 8%, #ffffff)`, color: "#0F172A" }
        : { background: `color-mix(in srgb, ${accent} 22%, #120c1f)`, color: "#ffffff" }
      : { background: "var(--bg-elevated)", color: "var(--text-primary)" };
    return (
      <div key={q.id} style={{ flex: effectiveRow ? "1 1 150px" : "1 1 auto" }}>
        {showLabel && (
          <label htmlFor={id} style={{ display: "block", fontSize: mode === "live" ? "0.75rem" : "0.62rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>
            {q.label.trim()}{q.required ? " *" : ""}
          </label>
        )}
        {q.type === "long" ? (
          <textarea id={id} className="input" rows={3} placeholder="Your answer" value={value} onChange={(e) => set(e.target.value)} maxLength={1000} style={{ ...style, resize: "vertical" }} />
        ) : q.type === "choice" ? (
          <select id={id} className="input" value={value} onChange={(e) => set(e.target.value)} style={{ ...style, colorScheme: sp ? (isLight ? "light" : "dark") : undefined }}>
            <option value="" style={listStyle}>{q.label.trim()}</option>
            {q.options.filter((o) => o.trim()).map((o) => <option key={o} value={o} style={listStyle}>{o}</option>)}
          </select>
        ) : (
          <input id={id} className="input" type="text" placeholder="Your answer" value={value} onChange={(e) => set(e.target.value)} maxLength={300} style={style} />
        )}
      </div>
    );
  };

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
        style={
          sp
            ? {
                fontSize: T.inputFs,
                padding: T.inputPad,
                borderRadius: T.inputRadius,
                background: isLight ? "rgba(15,23,42,0.05)" : "rgba(255,255,255,0.08)",
                border: `1px solid ${isLight ? "rgba(15,23,42,0.18)" : "rgba(255,255,255,0.18)"}`,
                color: isLight ? "#0F172A" : "#fff",
                width: "100%",
              }
            : { fontSize: s.input, padding: mode === "live" ? "0.75rem 1rem" : "0.5rem 0.75rem" }
        }
      />
    </div>
  );

  const splitCardStyle: CSSProperties = {
    padding: T.cardPad,
    borderRadius: T.cardRadius,
    background: isLight ? "rgba(15,23,42,0.04)" : "rgba(255,255,255,0.06)",
    WebkitBackdropFilter: "blur(18px)",
    backdropFilter: "blur(18px)",
    border: `1px solid ${isLight ? "rgba(15,23,42,0.1)" : "rgba(255,255,255,0.12)"}`,
    boxShadow: "0 30px 80px rgba(0,0,0,0.35)",
    ...(dark ? { background: "rgba(12,8,22,0.9)", border: "1px solid rgba(255,255,255,0.1)" } : null),
  };

  return (
    <div
      id="opt-in-form"
      className={sp ? undefined : cardClass}
      style={sp ? splitCardStyle : { padding: s.cardPad, boxShadow: cardShadow, background: cardBgOf(state, "formCard") }}
    >
      {sp && topSlot === false ? null : sp && topSlot ? (
        <div style={{ marginBottom: mode === "live" ? "1.25rem" : "0.7rem", display: "flex", justifyContent: "center" }}>{topSlot}</div>
      ) : sp ? (
        <div style={{ marginBottom: mode === "live" ? "1.25rem" : "0.7rem" }}>
          <div style={{ fontSize: T.eyebrow, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase", color: accent }}>
            {eyebrowText ?? "Get instant access"}
          </div>
          <h3 style={{ fontSize: T.title, fontWeight: 700, color: splitInk, marginTop: "0.3rem" }}>Enter your details below</h3>
        </div>
      ) : (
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
      )}

      {eventCardNode}

      <form
        onSubmit={handleSubmit}
        style={{
          display: "flex",
          flexDirection: oneStep ? "column" : row ? "row" : "column",
          flexWrap: !oneStep && row ? "wrap" : "nowrap",
          gap: sp ? (oneStep ? "0.4rem" : "0.7rem") : "1rem",
          marginBottom: sp && oneStep ? "-0.6rem" : undefined, // cancel the trailing flex gap so bottom padding matches the card padding
        }}
      >
        {oneStep ? (
          <>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                fontSize: sp ? T.stepFs : mode === "live" ? "0.78rem" : "0.62rem",
                color: sp ? (isLight ? "#475569" : "rgba(255,255,255,0.65)") : "var(--text-muted)",
              }}
            >
              <span style={{ fontWeight: 600 }}>
                Step {step + 1} of {stepKeys.length}
              </span>
              <span style={{ fontWeight: 700, color: sp ? undefined : accent }}>{stepPct}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={stepPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Form progress"
              style={{
                height: sp ? T.barH : 5,
                borderRadius: 999,
                background: sp ? (isLight ? "rgba(15,23,42,0.1)" : "rgba(255,255,255,0.12)") : mode === "live" ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.1)",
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
                fontSize: sp ? T.qFs : mode === "live" ? "1.05rem" : "0.78rem",
                fontWeight: 700,
                color: sp ? splitInk : "var(--text-primary)",
                margin: sp ? "0.55rem 0 0.3rem" : "0.5rem 0 0",
              }}
            >
              {stepKeys[step].question}
            </h4>
            {stepKeys[step].extraId ? extraQuestions.filter((q) => q.id === stepKeys[step].extraId).map((q) => extraField(q, false)) : field(
              stepKeys[step].key === "extra" ? "name" : stepKeys[step].key,
              stepKeys[step].key === "name" ? "Full Name *" : stepKeys[step].key === "email" ? "Work Email Address *" : "WhatsApp / Mobile Number",
              stepKeys[step].type,
              stepKeys[step].placeholder,
              oneStep ? false : stepKeys[step].required,
              false,
            )}
          </>
        ) : (
          <>
            {field("name", "Full Name *", "text", sp ? "Your name" : "e.g. Rahul Sharma", true, !sp)}
            {state.formShowEmail && field("email", "Work Email Address *", "email", sp ? "example@gmail.com" : "e.g. rahul@company.com", true, !sp)}
            {state.formShowPhone && field("phone", "WhatsApp / Mobile Number", "tel", sp ? "10-digit mobile number" : "e.g. +91 98765 43210", false, !sp)}
            {sp && state.formShowPhone ? (
              <div
                style={{
                  display: "flex", alignItems: "center", gap: "0.45rem", padding: mode === "live" ? "0.5rem 0.7rem" : "0.3rem 0.4rem",
                  borderRadius: mode === "live" ? 10 : 5, background: mix(accent, 10), border: `1px solid ${mix(accent, 28)}`,
                  color: accent, fontSize: mode === "live" ? "0.72rem" : "0.4rem", fontWeight: 600,
                }}
              >
                <svg width={mode === "live" ? 13 : 7} height={mode === "live" ? 13 : 7} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                  <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
                </svg>
                Enter your WhatsApp number — your download link is sent here.
              </div>
            ) : null}
            {state.formShowPhone && state.formAskPhoneTwice && field("phone2", "Re-enter mobile number", "tel", "e.g. +91 98765 43210")}
            {extraQuestions.map((q) => extraField(q, true))}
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
                marginTop: oneStep ? (sp ? "0.6rem" : "0.25rem") : row ? "1.375rem" : "0.5rem",
                padding: sp ? T.btnPad : s.btnPad,
                borderRadius: sp ? T.btnRadius : "var(--radius-md)",
                background: sp ? accent : `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 55%, #000))`,
                border: "none",
                color: "var(--on-accent)",
                fontWeight: 700,
                fontSize: sp ? T.btnFs : s.btn,
                cursor: isSubmitting ? "wait" : "pointer",
                boxShadow: sp ? `0 12px 32px ${mix(accent, 40)}` : `0 8px 24px ${mix(accent, 33)}`,
                ...(sp ? { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.5em" } : {}),
                flex: oneStep ? "1 1 auto" : row ? "1 1 180px" : "1 1 auto",
                width: oneStep || !row ? "100%" : "auto",
              }}
            >
              {isSubmitting
                ? "Sending Resource…"
                : oneStep && step < stepKeys.length - 1
                  ? sp
                    ? <>Continue <Ico d={ICON.arrow} size={mode === "live" ? 16 : 9} /></>
                    : "Continue →"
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

        {state.formShowPrivacyNote ? (
        <div
          style={{
            textAlign: "center",
            fontSize: mode === "live" ? "0.7rem" : "0.58rem",
            color: "var(--text-muted)",
            marginTop: !oneStep && row ? "-0.25rem" : "0.25rem",
            flex: !oneStep && row ? "1 1 100%" : "1 1 auto",
          }}
        >
          {sp ? null : "🔒 Zero spam. We respect your privacy. Unsubscribe at any time."}
        </div>
        ) : null}
      </form>
      {sp && !oneStep && state.formShowPrivacyNote ? (
        <div style={{ marginTop: mode === "live" ? "1.1rem" : "0.55rem", textAlign: "center", fontSize: mode === "live" ? "0.72rem" : "0.42rem", color: "rgba(255,255,255,0.45)" }}>
          🔒 {mode === "live" ? DEFAULT_OWNER.name : "Creator"} will contact you about this. Unsubscribe anytime.
        </div>
      ) : null}
      {sp && bottomSlot ? (
        <div style={{ marginTop: mode === "live" ? "1.6rem" : "0.8rem", display: "flex", justifyContent: "center" }}>{bottomSlot}</div>
      ) : null}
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
  /** Editor preview only: force single-column stacking (mobile preview). */
  stacked?: boolean;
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

export function FunnelLanding({ state: rawState, mode, banner, header, footer, stacked }: FunnelLandingProps) {
  // Older saved funnels predate newer fields — fill gaps from the defaults.
  const merged: PageState = { ...DEFAULT_PAGE_STATE, ...rawState };
  // Bold's coloured band follows the page theme: with no accent picked, it takes the template's own colour.
  const templateHint = merged.layoutKey === "bold" && !merged.designAccentColor ? templateAccentHint(merged) : null;
  const state: PageState = templateHint ? { ...merged, designAccentColor: templateHint } : merged;
  const s = SCALE[mode];
  const accent = accentOf(state);
  const bg = templateBg(state);
  const layout = state.layoutKey || "spotlight";
  // Spotlight (and any unknown layout key, which renders as spotlight) shares the Split Hero page styling.
  const isSpot = !["split-hero", "bold", "showcase", "minimal", "cinematic", "magazine", "gradient", "checklist", "webinar"].includes(layout);
  const isBold = layout === "bold";
  const isShow = layout === "showcase";
  const isMin = layout === "minimal";
  const isCin = layout === "cinematic";
  const isMag = layout === "magazine";
  const isGrad = layout === "gradient";
  const isChk = layout === "checklist";
  const isWeb = layout === "webinar";
  const isFull = isCin || isGrad; // full-bleed hero band
  const isCentered = isSpot || isBold || isShow || isMin || isCin || isGrad || isChk || isWeb; // single centred column in the Adoll style
  const grotesk = isBold || isShow || isMin || isCin || isMag || isGrad || isChk || isWeb; // these use Space Grotesk
  const isSplit = layout === "split-hero" || isMag || isSpot || isBold || isShow || isMin || isCin || isGrad || isChk || isWeb;
  const T = SPLIT[mode];
  const onAccent = layout === "bold";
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
    // Shown at most once per visitor per page per day; remembered on the server, not in the browser.
    const flagKey = `exit:${window.location.pathname.replace(/[^A-Za-z0-9:_./-]/g, "_").slice(0, 100)}`;
    let alive = true;
    let detach = () => {};
    void visitorGet(flagKey).then((last) => {
      if (!alive) return;
      if (last && Date.now() - Number(last) < 24 * 3600_000) return;
      const onLeave = (e: MouseEvent) => {
        if (e.clientY > 0 || exitFiredRef.current) return;
        exitFiredRef.current = true;
        void visitorSet(flagKey, String(Date.now()));
        setExitPopupOpen(true);
      };
      document.documentElement.addEventListener("mouseleave", onLeave);
      detach = () => document.documentElement.removeEventListener("mouseleave", onLeave);
    });
    return () => { alive = false; detach(); };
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

  const h1Node = (size?: string, weight = 800, leading = 1.15, balance = false, maxEm?: number) => (
    <h1
      style={{
        fontSize: size ?? s.h1,
        fontWeight: weight,
        lineHeight: leading,
        letterSpacing: "-0.02em",
        color: tone.text,
        // Even line lengths, so a long headline never leaves one word ("Days") alone on the last line.
        ...(balance ? { textWrap: "balance" as const } : null),
        ...(maxEm ? { maxWidth: `${maxEm}em`, marginLeft: "auto", marginRight: "auto" } : null),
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

  const benefitsNode = (variant: "check" | "grid" | "number" | "chip" | "split", limit?: number) => {
    const items = state.benefits.filter((b) => b.enabled && b.text).slice(0, limit);
    if (!items.length) return null;

    if (variant === "split") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: mode === "live" ? "0.7rem" : "0.4rem" }}>
          {items.map((b) => (
            <div key={b.id} style={{ display: "flex", alignItems: "flex-start", gap: "0.6rem" }}>
              <span
                aria-hidden="true"
                style={{
                  width: T.insideCheck, height: T.insideCheck, borderRadius: "50%", background: accent, color: "#fff",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: mode === "live" ? "0.65rem" : "0.4rem", fontWeight: 900, flexShrink: 0, marginTop: "2px",
                }}
              >
                ✓
              </span>
              <span style={{ fontSize: T.insideItem, fontWeight: 700, color: tone.text, lineHeight: 1.5 }}>{b.text}</span>
            </div>
          ))}
        </div>
      );
    }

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
    state.showSignupCounter && (state.headStartCount > 0 || isSplit) ? (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.45rem",
          fontSize: isSplit ? T.counterFs : mode === "live" ? "0.8rem" : "0.62rem",
          color: tone.muted,
        }}
      >
        <svg
          aria-hidden="true"
          width={isSplit ? T.counterIcon : mode === "live" ? 15 : 12}
          height={isSplit ? T.counterIcon : mode === "live" ? 15 : 12}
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
          color: "var(--on-accent)",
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
        gap: isSplit ? T.insideGap : mode === "live" ? "0.7rem" : "0.45rem",
      }}
    >
      <div
        style={{
          fontSize: isSplit ? T.insideHead : mode === "live" ? "0.68rem" : "0.55rem",
          fontWeight: 800,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: isSplit ? (isLightPage ? "#64748B" : "rgba(255,255,255,0.5)") : tone.muted,
        }}
      >
        {(isSpot || isMin) && state.benefits.some((b) => b.enabled && b.text) ? "Also included" : "What\u2019s inside"}
      </div>
      {insideItems.map((w) => (
        <div key={w.id} style={{ display: "flex", alignItems: "flex-start", gap: "0.6rem" }}>
          <span
            aria-hidden="true"
            style={{
              width: isSplit ? T.insideCheck : mode === "live" ? "18px" : "14px",
              height: isSplit ? T.insideCheck : mode === "live" ? "18px" : "14px",
              borderRadius: "50%",
              background: accent,
              color: "var(--on-accent)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: mode === "live" ? "0.65rem" : isSplit ? "0.4rem" : "0.5rem",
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
              fontSize: isSplit ? T.insideItem : mode === "live" ? "0.88rem" : "0.66rem",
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

  const formNode = (variant: CardVariant = "default", row = false, extra?: { topSlot?: ReactNode | false; dark?: boolean; eyebrowText?: string; bottomSlot?: ReactNode }) => (
    <OptInForm state={state} mode={mode} variant={variant} row={row} topSlot={extra?.topSlot} dark={extra?.dark} eyebrowText={extra?.eyebrowText} bottomSlot={extra?.bottomSlot} />
  );

  const adoll = () => {
        const live = mode === "live";
        const rawBadge = (state.urgencyBadge || "").replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").replace(/\s+/g, " ").trim();
        const splitBadge = rawBadge ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.5em", width: "fit-content", maxWidth: "100%",
              padding: T.badgePad,
              background: mix(accent, 14), border: `1px solid ${mix(accent, 45)}`,
              borderRadius: rawBadge.length > 34 ? "14px" : "var(--radius-pill)",
              fontSize: T.badgeFs, fontWeight: 800, letterSpacing: "0.05em", textTransform: "uppercase",
              color: isLightPage ? accent : "#fff",
            }}
          >
            <span style={{ color: accent, display: "inline-flex" }}><Ico d={ICON.bolt} size={T.badgeIcon} /></span>
            {rawBadge}
          </span>
        ) : null;
        // Visual: the uploaded media when set, otherwise the tilted gift card.
        const visualNode =
          state.mediaMode !== "none" ? (
            <div style={{ width: "100%", maxWidth: T.giftMax, borderRadius: T.giftRadius, overflow: "hidden", boxShadow: `0 28px 60px ${mix(accent, 30)}` }}>
              {mediaNode()}
            </div>
          ) : (
            <div
              aria-hidden="true"
              style={{
                width: "100%", maxWidth: T.giftMax, aspectRatio: isSpot ? "4 / 5" : "16 / 10",
                transform: isSpot ? "rotate(1.5deg)" : "rotate(-3deg)", borderRadius: T.giftRadius,
                background: `linear-gradient(135deg, ${accent} 0%, color-mix(in srgb, ${accent} 68%, #000) 100%)`,
                boxShadow: `0 28px 60px ${mix(accent, 30)}, 0 0 0 1px rgba(255,255,255,0.12) inset`,
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                gap: live ? "1.1rem" : "0.55rem", color: "var(--on-accent)",
              }}
            >
              <span
                style={{
                  width: T.giftTile, height: T.giftTile, borderRadius: live ? 26 : 13,
                  background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center",
                }}
              >
                <svg width={T.giftGlyph} height={T.giftGlyph} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="8" width="18" height="4" rx="1" />
                  <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                  <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
                </svg>
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45em", fontSize: T.giftLabel, fontWeight: 800, maxWidth: "85%" }}>
                <Ico d={ICON.doc} size={live ? 16 : 8} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Free download</span>
              </span>
            </div>
          );
        const creatorName = live ? DEFAULT_OWNER.name : "Creator";
        const creatorNode = (
          <div style={{ display: "flex", width: isGrad || isWeb ? "100%" : undefined, alignItems: aboutBlurb && !isSpot && !isGrad && !isWeb ? "flex-start" : "center", justifyContent: isSpot ? "center" : undefined, gap: live ? "0.75rem" : "0.45rem" }}>
            <div
              aria-hidden="true"
              style={{
                width: T.avatar, height: T.avatar, borderRadius: "50%",
                background: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 55%, #000))`,
                color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center",
                fontWeight: 800, fontSize: live ? "1.1rem" : "0.6rem",
              }}
            >
              {creatorName.charAt(0).toUpperCase()}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: live ? "0.3rem" : "0.18rem", minWidth: 0, flex: isGrad || isWeb ? 1 : undefined, textAlign: isSpot || isGrad || isWeb ? "center" : undefined }}>
              <span style={{ fontSize: T.creatorFs, fontWeight: 700, color: tone.text }}>{creatorName}</span>
              {aboutBlurb ? (
                <p
                  style={{
                    margin: 0,
                    fontSize: live ? "0.85rem" : "0.6rem",
                    lineHeight: 1.6,
                    color: tone.muted,
                    maxWidth: isGrad || isWeb ? undefined : live ? "46ch" : "34ch",
                    marginInline: isGrad || isWeb ? "auto" : undefined,
                  }}
                >
                  {aboutBlurb}
                </p>
              ) : null}
            </div>
          </div>
        );
    return { live, splitBadge, visualNode, creatorNode };
  };

  const renderBody = (): ReactNode => {
    switch (layout) {
      case "split-hero": {
        const { live, splitBadge, visualNode, creatorNode } = adoll();
        return (
          <div
            className={poppins.className}
            style={{
              display: "grid",
              gridTemplateColumns: live
                ? "repeat(auto-fit, minmax(min(100%, 420px), 1fr))"
                : stacked
                  ? "1fr"
                  : "minmax(0, 1fr) minmax(0, 1fr)",
              columnGap: T.colGap,
              rowGap: live ? "2rem" : "1.25rem",
              alignItems: "start",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", paddingTop: T.leftTop, overflow: "visible" }}>
              {splitBadge}
              <div style={{ marginTop: live ? "1.5rem" : "0.7rem" }}>
                {h1Node(T.h1, 800, 1.05, true)}
              </div>
              {state.subheadline ? (
                <p style={{ marginTop: T.subMt, fontSize: T.sub, lineHeight: 1.6, fontWeight: 400, color: isLightPage ? "#475569" : "rgba(255,255,255,0.55)", maxWidth: "44ch" }}>
                  {state.subheadline}
                </p>
              ) : null}
              {state.benefits.some((b) => b.enabled && b.text) ? (
                <div style={{ marginTop: live ? "1.25rem" : "0.7rem" }}>{benefitsNode("split")}</div>
              ) : null}
              {counterNode ? <div style={{ marginTop: T.metaMt }}>{counterNode}</div> : null}
              <div style={{ width: "100%", marginTop: T.visualMt }}>{visualNode}</div>
              <div style={{ marginTop: T.creatorMt }}>{creatorNode}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: T.rightGap, paddingTop: T.rightTop }}>
              {formNode("split")}
              {whatsInsideNode}
            </div>
          </div>
        );
      }

      case "bold": {
        // Adoll bold: a solid colour band with the headline, the dark form card overlapping its lower edge, then
        // "Here's what you get", testimonials, creator and made-with.
        const { live, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        return (
          <div
            style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", width: "100%", maxWidth: T.boldMax, margin: "0 auto" }}
          >
            <div
              style={{
                width: "100%",
                background: `linear-gradient(160deg, ${accent} 0%, color-mix(in srgb, ${accent} 84%, #000) 100%)`,
                borderRadius: live ? 24 : 14,
                padding: T.boldPad,
                boxShadow: `0 30px 80px ${mix(accent, 35)}`,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              {badgeNode}
              <div style={{ marginTop: live ? "1.35rem" : "0.65rem", fontFamily: "var(--font-sans)" }}>{h1Node(T.boldH1, 800, 0.95, false, 10.2)}</div>
              {state.subheadline ? (
                <p style={{ marginTop: live ? "1.25rem" : "0.6rem", fontSize: T.boldSub, lineHeight: 1.45, color: "rgba(255,255,255,0.88)", maxWidth: "29em" }}>
                  {state.subheadline}
                </p>
              ) : null}
              {state.mediaMode !== "none" ? (
                <div style={{ width: "100%", maxWidth: live ? "512px" : "256px", marginTop: live ? "2.25rem" : "1.1rem", borderRadius: live ? 12 : 6, overflow: "hidden", boxShadow: "0 18px 40px rgba(0,0,0,0.25)" }}>
                  {mediaNode()}
                </div>
              ) : null}
            </div>
            <div style={{ width: "100%", maxWidth: T.boldCol, marginTop: T.boldOverlap, position: "relative", zIndex: 2 }}>
              {formNode("split", false, { topSlot: socialProofNode ?? undefined, dark: true })}
            </div>
            {hasBenefits ? (
              <div style={{ width: "100%", maxWidth: T.boldCol, marginTop: live ? "3.5rem" : "1.75rem", textAlign: "left" }}>
                <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: "rgba(255,255,255,0.5)", marginBottom: T.insideGap }}>
                  Here&apos;s what you get
                </div>
                {benefitsNode("split")}
              </div>
            ) : null}
            {whatsInsideNode ? (
              <div style={{ width: "100%", maxWidth: T.boldCol, marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div>
            ) : null}
            {testimonialsNode}
            <div style={{ marginTop: T.sectionMt, width: "100%", display: "flex", justifyContent: "center" }}>{creatorNode}</div>
            {madeWithNode}
          </div>
        );
      }

      case "showcase": {
        // Adoll showcase: wide two-line headline, tilted cover, rating, glass form, what you get, three testimonials.
        const { live, visualNode, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        const showBadge = state.urgencyBadge ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.5em", width: "fit-content", maxWidth: "100%",
              padding: T.badgePad, background: mix(accent, 14), border: `1px solid ${mix(accent, 45)}`,
              borderRadius: "var(--radius-pill)", fontSize: T.badgeFs, fontWeight: 700, letterSpacing: "0.03em",
              textTransform: "uppercase", color: isLightPage ? accent : "#fff", fontFamily: "var(--font-sans)",
            }}
          >
            {state.urgencyBadge}
          </span>
        ) : null;
        const headCenter = (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: T.eyebrow, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase", color: accent }}>Get instant access</div>
            <div style={{ fontSize: T.title, fontWeight: 700, color: isLightPage ? "#0F172A" : "#fff", marginTop: "0.3rem" }}>Enter your details below</div>
          </div>
        );
        return (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", width: "100%", maxWidth: T.showMax, margin: "0 auto" }}>
            {showBadge}
            <div style={{ marginTop: live ? "1.75rem" : "0.8rem", fontFamily: "var(--font-sans)" }}>{h1Node(T.showH1, 800, 1.1, false, 12.4)}</div>
            {state.subheadline ? (
              <p style={{ marginTop: live ? "1.5rem" : "0.7rem", fontSize: T.showSub, lineHeight: 1.6, fontFamily: "var(--font-sans)", color: isLightPage ? "#475569" : "rgba(255,255,255,0.6)", maxWidth: "34em" }}>
                {state.subheadline}
              </p>
            ) : null}
            <div style={{ width: "100%", display: "flex", justifyContent: "center", marginTop: live ? "2.25rem" : "1rem" }}>
              <div style={{ width: "100%", maxWidth: live ? "456px" : "228px" }}>{visualNode}</div>
            </div>
            {socialProofNode ? <div style={{ marginTop: live ? "1.75rem" : "0.8rem", display: "flex", justifyContent: "center" }}>{socialProofNode}</div> : null}
            <div style={{ width: "100%", maxWidth: T.boldCol, marginTop: live ? "2.5rem" : "1.2rem" }}>
              {formNode("split", false, { topSlot: headCenter })}
            </div>
            {hasBenefits ? (
              <div style={{ width: "100%", maxWidth: T.boldCol, marginTop: live ? "3rem" : "1.5rem", textAlign: "left" }}>
                <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: isLightPage ? "#64748B" : "rgba(255,255,255,0.5)", marginBottom: T.insideGap }}>
                  Here&apos;s what you get
                </div>
                {benefitsNode("split")}
              </div>
            ) : null}
            {whatsInsideNode ? (
              <div style={{ width: "100%", maxWidth: T.boldCol, marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div>
            ) : null}
            {testimonialsNode}
            <div style={{ marginTop: T.sectionMt, width: "100%", display: "flex", justifyContent: "center" }}>{creatorNode}</div>
            {madeWithNode}
          </div>
        );
      }

      case "minimal": {
        // Adoll minimal: one narrow column — badge, headline, sub, rating, form (no cover), what's inside, testimonials.
        const { live, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        const minBadge = state.urgencyBadge ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.5em", width: "fit-content", maxWidth: "100%",
              padding: T.badgePad, background: mix(accent, 14), border: `1px solid ${mix(accent, 45)}`,
              borderRadius: "var(--radius-pill)", fontSize: T.badgeFs, fontWeight: 700, letterSpacing: "0.03em",
              textTransform: "uppercase", color: isLightPage ? accent : "#fff", fontFamily: "var(--font-sans)",
            }}
          >
            <span style={{ color: accent, display: "inline-flex" }}><Ico d={ICON.bolt} size={T.badgeIcon} /></span>
            {state.urgencyBadge}
          </span>
        ) : null;
        return (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", width: "100%", maxWidth: T.minMax, margin: "0 auto" }}>
            {minBadge}
            <div style={{ marginTop: live ? "1.5rem" : "0.7rem", fontFamily: "var(--font-sans)" }}>{h1Node(T.minH1, 800, 1.1)}</div>
            {state.subheadline ? (
              <p style={{ marginTop: live ? "1.25rem" : "0.6rem", fontSize: T.minSub, lineHeight: 1.6, fontFamily: "var(--font-sans)", color: isLightPage ? "#475569" : "rgba(255,255,255,0.6)" }}>
                {state.subheadline}
              </p>
            ) : null}
            {socialProofNode ? <div style={{ marginTop: live ? "1.5rem" : "0.7rem", display: "flex", justifyContent: "center" }}>{socialProofNode}</div> : null}
            {state.mediaMode !== "none" ? (
              <div style={{ width: "100%", marginTop: live ? "2rem" : "1rem", borderRadius: live ? 16 : 8, overflow: "hidden", boxShadow: `0 20px 44px ${mix(accent, 25)}` }}>
                {mediaNode()}
              </div>
            ) : null}
            <div style={{ width: "100%", marginTop: live ? (state.mediaMode !== "none" ? "2rem" : "2.25rem") : "1.1rem" }}>{formNode("split", false, { topSlot: false })}</div>
            {hasBenefits ? (
              <div style={{ width: "100%", marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>
                <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: isLightPage ? "#64748B" : "rgba(255,255,255,0.5)", marginBottom: T.insideGap }}>
                  What&apos;s inside
                </div>
                {benefitsNode("split")}
              </div>
            ) : null}
            {whatsInsideNode ? <div style={{ width: "100%", marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div> : null}
            {testimonialsNode}
            <div style={{ marginTop: T.sectionMt, width: "100%", display: "flex", justifyContent: "center" }}>{creatorNode}</div>
            {madeWithNode}
          </div>
        );
      }

      case "cinematic": {
        // Adoll cinematic: a full-width "cover" hero (the photo, or a themed gradient, under a dark fade) holding
        // the headline and the glass form, then a wide section with what you get, testimonials and the rest.
        const { live, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        const hasPhoto = state.mediaMode === "image" && !!state.mediaUrl;
        const heroBg = hasPhoto
          ? `linear-gradient(180deg, rgba(12,6,22,0.35) 0%, rgba(12,6,22,0.9) 100%), url(${JSON.stringify(state.mediaUrl)}) center / cover no-repeat`
          : `linear-gradient(180deg, color-mix(in srgb, ${accent} 55%, #1b0d2e) 0%, color-mix(in srgb, ${accent} 5%, #0f0818) 100%)`;
        const cinBadge = state.urgencyBadge ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.5em", width: "fit-content", maxWidth: "100%",
              padding: T.badgePad, background: mix(accent, 14), border: `1px solid ${mix(accent, 45)}`,
              borderRadius: "var(--radius-pill)", fontSize: T.badgeFs, fontWeight: 700, letterSpacing: "0.03em",
              textTransform: "uppercase", color: "#fff", fontFamily: "var(--font-sans)",
            }}
          >
            {state.urgencyBadge}
          </span>
        ) : null;
        return (
          <div style={{ width: "100%" }}>
            <section
              style={{
                background: heroBg,
                padding: T.cinPad,
                display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center",
              }}
            >
              {cinBadge}
              <div style={{ marginTop: live ? "1.75rem" : "0.8rem", fontFamily: "var(--font-sans)" }}>{h1Node(T.cinH1, 800, 1.05, false, 9.6)}</div>
              {state.subheadline ? (
                <p style={{ marginTop: live ? "1.5rem" : "0.7rem", fontFamily: "var(--font-sans)", fontSize: T.cinSub, lineHeight: 1.6, color: "rgba(255,255,255,0.85)", maxWidth: "28em" }}>
                  {state.subheadline}
                </p>
              ) : null}
              {socialProofNode ? <div style={{ marginTop: live ? "1.75rem" : "0.8rem", display: "flex", justifyContent: "center" }}>{socialProofNode}</div> : null}
              <div style={{ width: "100%", maxWidth: live ? "448px" : "224px", marginTop: live ? "2.5rem" : "1.2rem" }}>{formNode("split")}</div>
            </section>
            <div style={{ width: "100%", maxWidth: T.cinMax, margin: "0 auto", padding: live ? "0 1.5rem" : "0 0.5rem", display: "flex", flexDirection: "column", alignItems: "center" }}>
              {state.mediaMode !== "none" && !hasPhoto ? (
                <div style={{ width: "100%", maxWidth: live ? "768px" : "384px", marginTop: live ? "5rem" : "2.5rem", borderRadius: live ? 16 : 8, overflow: "hidden", boxShadow: `0 28px 60px ${mix(accent, 30)}` }}>
                  {mediaNode()}
                </div>
              ) : null}
              {hasBenefits ? (
                <div style={{ width: "100%", maxWidth: T.cinCol, marginTop: state.mediaMode !== "none" && !hasPhoto ? (live ? "3.5rem" : "1.75rem") : live ? "5.5rem" : "2.5rem", textAlign: "left" }}>
                  <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: "rgba(255,255,255,0.5)", marginBottom: T.insideGap }}>
                    What&apos;s inside
                  </div>
                  {benefitsNode("split")}
                </div>
              ) : null}
              {whatsInsideNode ? <div style={{ width: "100%", maxWidth: T.cinCol, marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div> : null}
              {testimonialsNode}
              <div style={{ marginTop: T.sectionMt, width: "100%", display: "flex", justifyContent: "center" }}>{creatorNode}</div>
              {madeWithNode}
            </div>
          </div>
        );
      }

      case "magazine": {
        // Adoll magazine: copy, rating, creator and what you get on the left; tilted cover card above the glass form
        // on the right; testimonials, made-with and FAQ follow at page level.
        const { live, splitBadge, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        const cover =
          state.mediaMode !== "none" ? (
            <div style={{ width: "100%", borderRadius: live ? 24 : 12, overflow: "hidden", boxShadow: `0 28px 60px ${mix(accent, 30)}` }}>{mediaNode()}</div>
          ) : (
            <div
              aria-hidden="true"
              style={{
                width: "100%", aspectRatio: "1.55 / 1", transform: "rotate(-2deg)", borderRadius: live ? 24 : 12,
                background: `linear-gradient(145deg, color-mix(in srgb, ${accent} 92%, #fff) 0%, ${accent} 100%)`,
                boxShadow: `0 28px 60px ${mix(accent, 30)}, 0 0 0 1px rgba(255,255,255,0.12) inset`,
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                gap: live ? "1rem" : "0.5rem", color: "var(--on-accent)",
              }}
            >
              <span style={{ width: live ? 80 : 40, height: live ? 80 : 40, borderRadius: live ? 22 : 11, background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <svg width={live ? 38 : 19} height={live ? 38 : 19} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="8" width="18" height="4" rx="1" />
                  <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                  <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
                </svg>
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45em", fontSize: live ? "0.9rem" : "0.5rem", fontWeight: 700 }}>
                <Ico d={ICON.doc} size={live ? 14 : 7} />
                Free download
              </span>
            </div>
          );
        return (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: live ? "repeat(auto-fit, minmax(min(100%, 420px), 1fr))" : stacked ? "1fr" : "minmax(0, 1.08fr) minmax(0, 1fr)",
              columnGap: live ? "4.8rem" : "2.4rem",
              rowGap: live ? "2.5rem" : "1.25rem",
              alignItems: "start",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", paddingTop: live ? "2.2rem" : "1rem" }}>
              {eyebrowNode}
              <div style={{ marginTop: live ? "1.2rem" : "0.6rem" }}>{splitBadge}</div>
              <div style={{ marginTop: live ? "1.4rem" : "0.7rem", fontFamily: "var(--font-sans)" }}>{h1Node(live ? "3.5rem" : "1.75rem", 800, 1.05, false, 9.6)}</div>
              {state.subheadline ? (
                <p
                  style={{
                    marginTop: live ? "1.5rem" : "0.75rem", paddingLeft: live ? "1.3rem" : "0.65rem",
                    borderLeft: `2px solid ${mix(accent, 45)}`, fontSize: live ? "1.2rem" : "0.6rem", lineHeight: 1.5,
                    color: isLightPage ? "#475569" : "rgba(255,255,255,0.6)", maxWidth: "28em",
                  }}
                >
                  {state.subheadline}
                </p>
              ) : null}
              {socialProofNode ? <div style={{ marginTop: live ? "1.5rem" : "0.75rem" }}>{socialProofNode}</div> : null}
              <div style={{ marginTop: live ? "1.9rem" : "0.9rem" }}>{creatorNode}</div>
              {hasBenefits ? (
                <div style={{ marginTop: live ? "2.4rem" : "1.1rem", width: "100%" }}>
                  <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: isLightPage ? "#64748b" : "rgba(255,255,255,0.55)", marginBottom: T.insideGap }}>
                    What&apos;s inside
                  </div>
                  {benefitsNode("split")}
                </div>
              ) : null}
              {whatsInsideNode ? <div style={{ marginTop: live ? "1.5rem" : "0.75rem", width: "100%" }}>{whatsInsideNode}</div> : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: live ? "1.2rem" : "0.6rem", paddingTop: live ? "1.2rem" : "0.6rem" }}>
              {cover}
              {formNode("split", false, {
                topSlot: (
                  <div style={{ width: "100%", textAlign: "left", fontSize: T.title, fontWeight: 700, color: tone.text }}>
                    Read it free — get your copy
                  </div>
                ),
              })}
            </div>
          </div>
        );
      }

      case "gradient": {
        // Adoll gradient: a full-width colour wash holding the headline, with the glass form card lifting over its
        // lower edge, then what you get, testimonials, creator, made-with.
        const { live, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        const gradBadge = state.urgencyBadge ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.5em", width: "fit-content", maxWidth: "100%",
              padding: T.badgePad, background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.32)",
              borderRadius: "var(--radius-pill)", fontSize: T.badgeFs, fontWeight: 700, letterSpacing: "0.03em",
              textTransform: "uppercase", color: "#fff", fontFamily: "var(--font-sans)",
            }}
          >
            {state.urgencyBadge}
          </span>
        ) : null;
        return (
          <div style={{ width: "100%" }}>
            <section
              style={{
                background: `radial-gradient(circle at 4% 0%, rgba(255,255,255,0.22), transparent 32%), linear-gradient(135deg, color-mix(in srgb, ${accent} 84%, #fff) 0%, ${accent} 42%, color-mix(in srgb, ${accent} 72%, #2a0a5a) 100%)`,
                padding: T.gradPad,
                display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center",
              }}
            >
              {gradBadge}
              <div style={{ marginTop: live ? "1.6rem" : "0.75rem" }}>{h1Node(T.gradH1, 800, 1.1, false, 11.4)}</div>
              {state.subheadline ? (
                <p style={{ marginTop: live ? "1.4rem" : "0.65rem", fontSize: T.gradSub, lineHeight: 1.6, color: "rgba(255,255,255,0.88)", maxWidth: "28em" }}>
                  {state.subheadline}
                </p>
              ) : null}
            </section>
            <div style={{ width: "100%", maxWidth: T.gradMax, margin: "0 auto", padding: live ? "0 1.5rem" : "0 0.25rem", display: "flex", flexDirection: "column", alignItems: "center" }}>
              <div style={{ width: "100%", maxWidth: T.gradCard, marginTop: live ? "-4rem" : "-2rem", position: "relative", zIndex: 2 }}>
                {formNode("split", false, { eyebrowText: "Join now", bottomSlot: socialProofNode ?? undefined })}
              </div>
              {state.mediaMode !== "none" ? (
                <div style={{ width: "100%", maxWidth: live ? "672px" : "336px", marginTop: live ? "4rem" : "2rem", borderRadius: live ? 16 : 8, overflow: "hidden", boxShadow: `0 28px 60px ${mix(accent, 30)}` }}>
                  {mediaNode()}
                </div>
              ) : null}
              {hasBenefits ? (
                <div style={{ width: "100%", maxWidth: T.gradCol, marginTop: state.mediaMode !== "none" ? (live ? "3.5rem" : "1.75rem") : live ? "4.4rem" : "2.2rem", textAlign: "left" }}>
                  <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: "rgba(255,255,255,0.5)", marginBottom: T.insideGap }}>
                    What&apos;s inside
                  </div>
                  {benefitsNode("split")}
                </div>
              ) : null}
              {whatsInsideNode ? <div style={{ width: "100%", maxWidth: T.gradCol, marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div> : null}
              {testimonialsNode}
              <div style={{ marginTop: T.sectionMt, width: "100%", display: "flex", justifyContent: "center" }}>{creatorNode}</div>
              {madeWithNode}
            </div>
          </div>
        );
      }

      case "checklist": {
        // Adoll checklist: centred headline and rating, then two cards side by side — everything you get (with the
        // creator) next to the form — followed by testimonials, made-with and the FAQ.
        const { live, creatorNode } = adoll();
        const items = state.benefits.filter((b) => b.enabled && b.text);
        const chkBadge = state.urgencyBadge ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.5em", width: "fit-content", maxWidth: "100%",
              padding: T.badgePad, background: mix(accent, 14), border: `1px solid ${mix(accent, 45)}`,
              borderRadius: "var(--radius-pill)", fontSize: T.badgeFs, fontWeight: 700, letterSpacing: "0.03em",
              textTransform: "uppercase", color: "#fff", fontFamily: "var(--font-sans)",
            }}
          >
            <span style={{ color: accent, display: "inline-flex" }}><Ico d={ICON.bolt} size={T.badgeIcon} /></span>
            {state.urgencyBadge}
          </span>
        ) : null;
        const cardBase: CSSProperties = {
          padding: T.cardPad, borderRadius: T.cardRadius,
          background: isLightPage ? "rgba(15,23,42,0.04)" : "rgba(255,255,255,0.06)",
          border: `1px solid ${isLightPage ? "rgba(15,23,42,0.1)" : "rgba(255,255,255,0.12)"}`,
          WebkitBackdropFilter: "blur(18px)", backdropFilter: "blur(18px)",
        };
        const line = `1px solid ${isLightPage ? "rgba(15,23,42,0.1)" : "rgba(255,255,255,0.12)"}`;
        return (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", width: "100%" }}>
            {chkBadge}
            <div style={{ marginTop: live ? "1.6rem" : "0.75rem" }}>{h1Node(live ? "2.75rem" : "1.4rem", 800, 1.1, false, 15)}</div>
            {state.subheadline ? (
              <p style={{ marginTop: live ? "1.4rem" : "0.65rem", fontSize: live ? "1.125rem" : "0.58rem", lineHeight: 1.7, color: isLightPage ? "#475569" : "rgba(255,255,255,0.55)", maxWidth: live ? "34em" : "36em" }}>
                {state.subheadline}
              </p>
            ) : null}
            {socialProofNode ? <div style={{ marginTop: live ? "1.5rem" : "0.7rem", display: "flex", justifyContent: "center" }}>{socialProofNode}</div> : null}
            {state.mediaMode !== "none" ? (
              <div style={{ width: "100%", maxWidth: live ? "768px" : "384px", marginTop: live ? "3.1rem" : "1.5rem", borderRadius: live ? 16 : 8, overflow: "hidden", boxShadow: `0 28px 60px ${mix(accent, 30)}` }}>
                {mediaNode()}
              </div>
            ) : null}
            <div
              style={{
                width: "100%", marginTop: live ? (state.mediaMode !== "none" ? "2.75rem" : "3rem") : "1.5rem", textAlign: "left",
                display: "grid", alignItems: "start", columnGap: live ? "2.5rem" : "1.25rem", rowGap: "1.5rem",
                gridTemplateColumns: live ? "repeat(auto-fit, minmax(min(100%, 420px), 1fr))" : stacked ? "1fr" : "minmax(0, 1fr) minmax(0, 1fr)",
              }}
            >
              <div style={cardBase}>
                <div style={{ fontSize: T.eyebrow, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase", color: accent, marginBottom: live ? "1.1rem" : "0.5rem" }}>
                  Everything you&apos;ll get
                </div>
                {items.map((b, i) => (
                  <div
                    key={b.id}
                    style={{
                      display: "flex", alignItems: "flex-start", gap: live ? "0.9rem" : "0.45rem",
                      padding: live ? "1rem 0" : "0.5rem 0", borderTop: i ? line : undefined,
                      ...(i === 0 ? { paddingTop: 0 } : null),
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: live ? 28 : 14, height: live ? 28 : 14, borderRadius: live ? 8 : 4, background: accent, color: "#fff",
                        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                        fontSize: live ? "0.8rem" : "0.42rem", fontWeight: 900,
                      }}
                    >
                      ✓
                    </span>
                    <span style={{ fontSize: live ? "1rem" : "0.52rem", fontWeight: 700, color: tone.text, lineHeight: 1.4 }}>{b.text}</span>
                  </div>
                ))}
                <div style={{ marginTop: live ? "1.1rem" : "0.55rem", paddingTop: live ? "1.5rem" : "0.7rem", borderTop: line }}>{creatorNode}</div>
              </div>
              <div>
                {formNode("split", false, {
                  topSlot: (
                    <div style={{ width: "100%", textAlign: "left" }}>
                      <div style={{ fontSize: live ? "1.5rem" : "0.8rem", fontWeight: 700, color: tone.text }}>Get the full checklist</div>
                      <div style={{ marginTop: live ? "0.4rem" : "0.2rem", fontSize: live ? "0.9rem" : "0.46rem", color: tone.muted }}>
                        Enter your details and it&apos;s instantly yours.
                      </div>
                    </div>
                  ),
                })}
              </div>
            </div>
            {whatsInsideNode ? <div style={{ width: "100%", marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div> : null}
            {testimonialsNode}
            {madeWithNode}
          </div>
        );
      }

      case "webinar": {
        // Adoll webinar: centred headline, the video big up top, then the form card right beneath it, what you will
        // learn, testimonials, creator, made-with.
        const { live, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        const webBadge = state.urgencyBadge ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.5em", width: "fit-content", maxWidth: "100%",
              padding: T.badgePad, background: mix(accent, 14), border: `1px solid ${mix(accent, 45)}`,
              borderRadius: "var(--radius-pill)", fontSize: T.badgeFs, fontWeight: 700, letterSpacing: "0.03em",
              textTransform: "uppercase", color: "#fff", fontFamily: "var(--font-sans)",
            }}
          >
            <span style={{ color: accent, display: "inline-flex" }}><Ico d={ICON.bolt} size={T.badgeIcon} /></span>
            {state.urgencyBadge}
          </span>
        ) : null;
        return (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", width: "100%", maxWidth: T.gradMax, margin: "0 auto" }}>
            {webBadge}
            <div style={{ marginTop: live ? "1.6rem" : "0.75rem" }}>{h1Node(live ? "2.75rem" : "1.4rem", 800, 1.1, false, 15)}</div>
            {state.subheadline ? (
              <p style={{ marginTop: live ? "1.4rem" : "0.65rem", fontSize: live ? "1.125rem" : "0.58rem", lineHeight: 1.7, color: isLightPage ? "#475569" : "rgba(255,255,255,0.55)", maxWidth: "31em" }}>
                {state.subheadline}
              </p>
            ) : null}
            {state.mediaMode !== "none" ? (
              <div style={{ width: "100%", marginTop: live ? "2.25rem" : "1.1rem", borderRadius: live ? 16 : 8, overflow: "hidden", boxShadow: `0 28px 60px ${mix(accent, 30)}` }}>
                {mediaNode()}
              </div>
            ) : null}
            {socialProofNode ? <div style={{ marginTop: live ? "1.5rem" : "0.7rem", display: "flex", justifyContent: "center" }}>{socialProofNode}</div> : null}
            <div style={{ width: "100%", maxWidth: T.gradCol, marginTop: live ? "2rem" : "1rem" }}>
              {formNode("split", false, {
                topSlot: (
                  <div style={{ width: "100%", textAlign: "center" }}>
                    <div style={{ fontSize: T.eyebrow, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase", color: accent }}>Reserve your spot</div>
                    <div style={{ marginTop: "0.3rem", fontSize: T.title, fontWeight: 700, color: tone.text }}>Enter your details to watch</div>
                  </div>
                ),
              })}
            </div>
            {hasBenefits ? (
              <div style={{ width: "100%", maxWidth: T.gradCol, marginTop: live ? "3.4rem" : "1.7rem", textAlign: "left" }}>
                <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: isLightPage ? "#64748b" : "rgba(255,255,255,0.5)", marginBottom: T.insideGap }}>
                  What you&apos;ll learn
                </div>
                {benefitsNode("split")}
              </div>
            ) : null}
            {whatsInsideNode ? <div style={{ width: "100%", maxWidth: T.gradCol, marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div> : null}
            {testimonialsNode}
            <div style={{ marginTop: T.sectionMt, width: "100%", display: "flex", justifyContent: "center" }}>{creatorNode}</div>
            {madeWithNode}
          </div>
        );
      }

      case "spotlight":
      default: {
        // Adoll spotlight: one centred column — badge, headline, sub, rating, cover, what's inside, form,
        // testimonials, creator, made-with. Built from the same parts and tokens as Split Hero.
        const { live, splitBadge, visualNode, creatorNode } = adoll();
        const hasBenefits = state.benefits.some((b) => b.enabled && b.text);
        return (
          <div
            className={poppins.className}
            style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", width: "100%", maxWidth: T.spotMax, margin: "0 auto" }}
          >
            {splitBadge}
            <div style={{ marginTop: live ? "1.5rem" : "0.7rem" }}>{h1Node(T.h1, 800, 1.05, false, 12.4)}</div>
            {state.subheadline ? (
              <p style={{ marginTop: T.subMt, fontSize: T.sub, lineHeight: 1.6, fontWeight: 400, color: isLightPage ? "#475569" : "rgba(255,255,255,0.55)", maxWidth: "46ch" }}>
                {state.subheadline}
              </p>
            ) : null}
            {socialProofNode ? <div style={{ marginTop: T.metaMt, display: "flex", justifyContent: "center" }}>{socialProofNode}</div> : null}
            <div style={{ width: "100%", display: "flex", justifyContent: "center", marginTop: T.visualMt }}>
              <div style={{ width: "100%", maxWidth: T.spotGift }}>{visualNode}</div>
            </div>
            {hasBenefits ? (
              <div style={{ width: "100%", maxWidth: T.spotCol, marginTop: live ? "2.25rem" : "1.1rem", textAlign: "left" }}>
                <div style={{ fontSize: T.insideHead, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: isLightPage ? "#64748B" : "rgba(255,255,255,0.5)", marginBottom: T.insideGap }}>
                  What&apos;s inside
                </div>
                {benefitsNode("split")}
              </div>
            ) : null}
            <div style={{ width: "100%", maxWidth: T.spotCol, marginTop: live ? "2rem" : "1rem" }}>{formNode("split")}</div>
            {whatsInsideNode ? (
              <div style={{ width: "100%", maxWidth: T.spotCol, marginTop: live ? "2rem" : "1rem", textAlign: "left" }}>{whatsInsideNode}</div>
            ) : null}
            {testimonialsNode}
            <div style={{ marginTop: T.sectionMt, width: "100%", display: "flex", justifyContent: "center" }}>{creatorNode}</div>
            {madeWithNode}
          </div>
        );
      }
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
              color: "var(--on-accent)",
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
              color: "var(--on-accent)",
              fontSize: "0.7rem",
              fontWeight: 700,
              padding: "0.375rem",
              letterSpacing: "0.04em",
              overflow: "hidden",
            }
      }
    >
      <div style={isCentered ? { textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 800, fontSize: mode === "live" ? "0.72rem" : "0.45rem" } : undefined}>
        <AnnouncementMarquee text={state.announcementBar} />
      </div>
    </div>
  ) : null;

  const testimonials = state.testimonials
    .filter((t) => t.quote.trim() && t.authorName.trim())
    .slice(0, 3);

  // Spotlight preview: compact two-column cards, about half the window wide (matches the Adoll reference).
  const tCompact = isCentered && mode === "preview";
  const testimonialsNode =
    testimonials.length > 0 ? (
      <section
        aria-label="Testimonials"
        style={{
          width: "100%",
          maxWidth: isGrad || isWeb ? T.gradMax : isCin || isChk ? T.cinMax : isMin ? T.minMax : isShow ? T.showMax : isBold ? T.boldMax : tCompact ? "350px" : isSpot ? T.spotMax : isSplit ? T.container : s.container,
          margin: isSplit ? `${T.sectionMt} auto 0` : mode === "live" ? "3rem auto 0" : "1.25rem auto 0",
          display: "grid",
          gridTemplateColumns: isMin ? "1fr" : `repeat(auto-fit, minmax(min(100%, ${isShow || isCin || isGrad || isChk || isWeb ? T.showCardMin : isCentered ? T.spotCardMin : "240px"}), 1fr))`,
          gap: tCompact ? "0.6rem" : "1rem",
        }}
      >
        {testimonials.map((t) => (
          <figure
            key={t.id}
            style={{
              margin: 0,
              textAlign: "left",
              padding: tCompact ? "0.7rem 0.65rem" : mode === "live" ? "1.35rem" : "1rem",
              borderRadius: tCompact ? 8 : "var(--radius-card)",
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
                letterSpacing: tCompact ? "1px" : "1.5px",
                fontSize: tCompact ? "0.36rem" : mode === "live" ? "0.78rem" : "0.62rem",
              }}
            >
              {"★".repeat(Math.min(5, Math.max(1, t.rating)))}
            </div>
            <blockquote
              style={{
                fontStyle: "italic",
                fontWeight: 600,
                fontSize: tCompact ? "0.46rem" : mode === "live" ? "0.92rem" : "0.7rem",
                color: tone.text,
                lineHeight: 1.55,
                margin: tCompact ? "0.3rem 0" : "0.6rem 0",
              }}
            >
              &ldquo;{t.quote}&rdquo;
            </blockquote>
            <figcaption style={{ fontSize: tCompact ? "0.38rem" : mode === "live" ? "0.75rem" : "0.6rem", fontWeight: tCompact ? 700 : undefined, color: tone.muted }}>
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
          maxWidth: isBold || isShow || isMin || isCin || isGrad || isChk || isWeb ? T.boldFaq : isSpot ? T.spotFaq : isSplit ? T.faqMax : s.container,
          margin: mode === "live" ? "2.5rem auto 0" : "1rem auto 0",
          textAlign: "left",
        }}
      >
        <h2
          style={{
            fontSize: isCentered ? (mode === "live" ? "0.9rem" : "0.5rem") : mode === "live" ? "1.35rem" : "0.9rem",
            fontWeight: 800,
            color: tone.text,
            marginBottom: isCentered ? "1.1rem" : "0.875rem",
            textAlign: "center",
            ...(isCentered ? { display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5em", letterSpacing: "0.12em", textTransform: "uppercase" as const } : null),
          }}
        >
          {isCentered && (
            <svg aria-hidden="true" width="1.1em" height="1.1em" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" />
            </svg>
          )}
          {isCentered && !state.faqTitle.trim() ? "FAQ" : state.faqTitle.trim() || "Frequently Asked Questions"}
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
            color: "var(--on-accent)",
            fontWeight: 700,
            fontSize: "0.95rem",
            cursor: "pointer",
            boxShadow: `0 8px 24px ${mix(accent, 33)}`,
          }}
        >
          {state.stickyButtonText.trim() || state.buttonText || "Get instant access →"}
        </button>
      </div>
    ) : null;

  const madeWithNode = (
    <div className={poppins.className} style={{ textAlign: "center", fontSize: T.footerFs, fontWeight: 700, color: isLightPage ? "#64748B" : "rgba(255,255,255,0.45)", padding: T.footerPad, position: "relative", zIndex: 2 }}>
      Made with <span style={{ color: accent }}>+</span> Cluvex
    </div>
  );
  // Bold: every glow is the theme colour, so the page background and the headline band always match.
  const boldGlow = `radial-gradient(ellipse 75% 50% at 50% 0%, color-mix(in srgb, var(--accent) 42%, transparent), transparent 72%), radial-gradient(ellipse 45% 45% at 88% 50%, color-mix(in srgb, var(--accent) 30%, transparent), transparent 70%), radial-gradient(ellipse 50% 40% at 85% 100%, color-mix(in srgb, var(--accent) 34%, transparent), transparent 70%), radial-gradient(ellipse 40% 40% at 10% 55%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 70%), ${bg}`;
  const glowBg =
    (isBold || isShow || isMin || isCin || isGrad || isChk || isWeb) && !isLightPage
      ? boldGlow
      : isSplit && !isLightPage
      ? `radial-gradient(ellipse 60% 55% at 12% 8%, color-mix(in srgb, var(--accent) 28%, transparent), transparent 70%), radial-gradient(ellipse 45% 50% at 62% 40%, rgba(124,58,237,0.16), transparent 70%), radial-gradient(ellipse 40% 45% at 88% 98%, rgba(234,88,12,0.22), transparent 70%), ${bg}`
      : bg;
  const dotGrid: CSSProperties = {
    position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none",
    backgroundImage: "radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)",
    backgroundSize: "22px 22px",
  };
  if (mode === "preview") {
    return (
      <div
        aria-label="Live page preview"
        style={{
          ...(accentVars(state) as CSSProperties),
          ...(grotesk ? { fontFamily: spaceGrotesk.style.fontFamily } : null),
          position: "relative",
          borderRadius: "var(--radius-lg)",
          overflow: "hidden",
          height: "100%",
          minHeight: "400px",
          background: glowBg,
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
        {isSplit && !isLightPage && <div aria-hidden="true" style={dotGrid} />}
        {announcementNode}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            padding: isFull ? (state.announcementBar ? "1.6rem 0 1rem" : "0 0 1rem") : state.announcementBar ? "2.5rem 1rem 1.5rem" : isSplit ? T.pagePad : s.pad,
            height: "100%",
            // Spotlight's reference is drawn about 18% smaller relative to the preview window.
            ...(isSpot ? { zoom: 0.82 } : isBold || isShow || isMin || isCin || isGrad || isChk || isWeb ? { zoom: 0.9 } : null),
          }}
        >
          {isSplit ? renderBody() : bandWrap("hero", renderBody(), true)}
          {!isCentered && bandWrap("testimonials", testimonialsNode)}
          {bandWrap("faq", faqNode)}
          {isSplit && !isCentered && madeWithNode}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        ...(accentVars(state) as CSSProperties),
        minHeight: "100vh",
        ...(grotesk ? { fontFamily: spaceGrotesk.style.fontFamily } : null),
        background: glowBg,
        color: "var(--text-primary)",
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      {state.designAuroraBackground && <div className="aurora-overlay" aria-hidden="true" />}
      {isSplit && !isLightPage && <div aria-hidden="true" style={dotGrid} />}
      {banner}
      {announcementNode}
      {header}
      <main style={{ flex: 1, position: "relative", zIndex: 1, padding: isFull ? "0 0 2rem" : isSplit ? T.pagePad : s.pad }}>
        {isSplit ? (
          <div style={{ width: "100%", maxWidth: isFull ? "100%" : isChk ? T.cinMax : isMin ? T.minMax : isShow ? T.showMax : isBold ? T.boldMax : isSpot ? T.spotMax : T.container, margin: "0 auto" }}>{renderBody()}</div>
        ) : (
          bandWrap(
            "hero",
            <div style={{ width: "100%", maxWidth: layout === "bold" ? "1180px" : isSplit ? T.container : s.container, margin: "0 auto" }}>{renderBody()}</div>,
            true,
          )
        )}
        {!isCentered && bandWrap("testimonials", testimonialsNode)}
        {bandWrap("faq", faqNode)}
      </main>
      {isCentered ? null : isSplit ? madeWithNode : footer}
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
              {state.exitHeading.trim() || "Wait — before you go!"}
            </h3>
            <p
              style={{
                fontSize: "0.85rem",
                color: "var(--text-secondary)",
                lineHeight: 1.6,
                marginBottom: "1.25rem",
              }}
            >
              {state.exitMessage.trim() || "Grab this while it's still here. It only takes a few seconds."}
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
                color: "var(--on-accent)",
                fontWeight: 700,
                fontSize: "0.95rem",
                cursor: "pointer",
                boxShadow: `0 8px 24px ${mix(accent, 33)}`,
              }}
            >
              {state.exitButtonText.trim() || state.buttonText || "Yes, I want it"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
