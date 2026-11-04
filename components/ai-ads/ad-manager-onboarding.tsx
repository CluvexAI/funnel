// AI Ads Portal — "Get started with Ad Manager" onboarding (network connect screen):
// brand connect buttons for Google / Facebook / LinkedIn / TikTok. Connect Google opens
// Google's own sign-in dialog ("Choose an account" on accounts.google.com) and Connect
// Facebook opens the standard Facebook Login dialog ("Continue as …") hosted on
// facebook.com — we never collect a Google or Facebook password. LinkedIn and TikTok
// arrive in a later phase (plan §2 later phases) and are shown disabled.

"use client";

import { useState, useSyncExternalStore } from "react";
import { useAdsState } from "./store";
import { authenticateFacebook, type FbAuthSession } from "./fb-auth";
import { authenticateGoogle, type GoogleAuthSession } from "./google-auth";
import { FbConnectPanel } from "./fb-connect-panel";
import { GoogleConnectPanel, GoogleGLogo } from "./google-connect-panel";
import type { Platform } from "./types";
import { Modal, toast } from "@/components/pipeline/ui";

export const ONBOARDED_KEY = "cluvex:ai-ads-onboarded";
const ONBOARDED_EVENT = "cluvex:ai-ads-onboarded-updated";

function isOnboarded(): boolean {
  if (typeof window === "undefined") return true; // server snapshot: never render the overlay
  return !!window.localStorage.getItem(ONBOARDED_KEY);
}

function subscribeOnboarded(onChange: () => void): () => void {
  window.addEventListener(ONBOARDED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(ONBOARDED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useOnboarded(): boolean {
  return useSyncExternalStore(subscribeOnboarded, isOnboarded, () => true);
}

export function markOnboarded(): void {
  window.localStorage.setItem(ONBOARDED_KEY, "1");
  window.dispatchEvent(new Event(ONBOARDED_EVENT));
}

interface NetworkButton {
  id: "google" | "facebook" | "linkedin" | "tiktok";
  label: string;
  glyph: string;
  color: string;
  available: boolean;
  note?: string;
}

const NETWORKS: NetworkButton[] = [
  { id: "google", label: "Connect Google", glyph: "G", color: "#34A853", available: true },
  { id: "facebook", label: "Connect Facebook", glyph: "∞", color: "#1877F2", available: true },
  { id: "linkedin", label: "Connect LinkedIn", glyph: "in", color: "#0A66C2", available: false, note: "Coming soon" },
  { id: "tiktok", label: "Connect TikTok", glyph: "♪", color: "#25F4EE", available: false, note: "Coming soon" },
];

export function AdManagerOnboarding({ onClose }: { onClose: () => void }) {
  const state = useAdsState();
  const [fbBusy, setFbBusy] = useState(false);
  const [fbInfo, setFbInfo] = useState<{ name: string } | null>(null);
  const [fbSession, setFbSession] = useState<FbAuthSession | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleInfo, setGoogleInfo] = useState<{ email: string } | null>(null);
  const [googleSession, setGoogleSession] = useState<GoogleAuthSession | null>(null);

  const metaConnected = state.connections.some((c) => c.platform === "meta" && c.status !== "disconnected");
  const googleConnected = state.connections.some((c) => c.platform === "google" && c.status !== "disconnected");
  const connectedCount = (metaConnected ? 1 : 0) + (googleConnected ? 1 : 0);

  // Facebook Login ("Continue as …" dialog on facebook.com) → the setup panel picks the
  // Meta ad account, the campaigns to sync and the Facebook Page — then the connection
  // is committed to the console store.
  const connectFacebook = async () => {
    if (fbBusy) return;
    setFbBusy(true);
    const res = await authenticateFacebook();
    setFbBusy(false);

    if (!res.ok) {
      toast(res.reason ?? "Facebook sign-in did not complete", "info");
      return;
    }
    setFbSession(res.session);
  };

  // Google sign-in ("Choose an account" dialog on accounts.google.com) → the setup
  // panel picks the Google Ads accounts — then the connection is committed to the store.
  const connectGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    const res = await authenticateGoogle();
    setGoogleBusy(false);

    if (!res.ok) {
      toast(res.reason ?? "Google sign-in did not complete", "info");
      return;
    }
    setGoogleSession(res.session);
  };

  return (
    <Modal
      id="ads-onboarding"
      title="Get started with Ad Manager"
      onClose={onClose}
      width={470}
      footer={
        <button
          className="btn-primary"
          id="ads-onboarding-start"
          disabled={!connectedCount && !fbInfo}
          onClick={onClose}
          style={{ width: "100%", justifyContent: "center" }}
        >
          Get started
        </button>
      }
    >
      <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)" }}>Manage accounts</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0.35rem 0 1.15rem" }}>
        We recommend connecting 1 account to start with
      </div>

      <div style={{ display: "grid", gap: "0.65rem" }}>
        {NETWORKS.map((n) => {
          const fbOn = n.id === "facebook" && (fbInfo !== null || metaConnected);
          const googleOn = n.id === "google" && googleConnected;
          const on = fbOn || googleOn;
          return (
            <button
              key={n.id}
              id={`ads-onboarding-${n.id}`}
              disabled={!n.available || fbBusy || googleBusy}
              onClick={() => {
                if (n.id === "facebook") void connectFacebook();
                else if (n.id === "google") void connectGoogle();
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.75rem",
                padding: "0.85rem 1.05rem",
                borderRadius: 12,
                cursor: n.available ? "pointer" : "not-allowed",
                background: on ? "rgba(34,197,94,0.1)" : "var(--bg-elevated)",
                border: `1px solid ${on ? "rgba(34,197,94,0.35)" : "var(--border)"}`,
                opacity: n.available ? 1 : 0.55,
                textAlign: "left",
              }}
            >
              <span
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  display: "grid",
                  placeItems: "center",
                  background: `${n.color}22`,
                  color: n.color,
                  fontWeight: 800,
                  fontSize: "0.85rem",
                  flexShrink: 0,
                }}
              >
                {n.id === "google" ? <GoogleGLogo size={17} /> : n.glyph}
              </span>
              <span style={{ flex: 1, fontSize: "0.84rem", fontWeight: 700, color: "var(--text-primary)" }}>
                {on
                  ? n.id === "facebook"
                    ? `Connected${fbInfo ? ` · ${fbInfo.name}` : ""}`
                    : `Connected${googleInfo ? ` · ${googleInfo.email}` : ""}`
                  : fbBusy && n.id === "facebook"
                    ? "Waiting for Facebook…"
                    : googleBusy && n.id === "google"
                      ? "Waiting for Google…"
                      : n.label}
              </span>
              {on ? <span className="badge badge-success" style={{ fontSize: "0.6rem" }}>✓</span> : null}
              {!n.available && n.note ? (
                <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>{n.note}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {fbSession ? (
        <FbConnectPanel
          session={fbSession}
          onClose={() => setFbSession(null)}
          onConnected={(summary) => {
            setFbInfo({ name: summary.name });
            toast(
              `Facebook connected — ${summary.accountName}${summary.pageName ? ` · ${summary.pageName}` : ""}${summary.syncedCampaigns ? ` · ${summary.syncedCampaigns} campaign(s) syncing` : ""}`,
              "success",
            );
            setFbSession(null);
          }}
        />
      ) : null}
      {googleSession ? (
        <GoogleConnectPanel
          session={googleSession}
          onClose={() => setGoogleSession(null)}
          onConnected={(summary) => {
            setGoogleInfo({ email: summary.email });
            toast(
              `Google connected — ${summary.email}${summary.accountNames.length ? ` · ${summary.accountNames.join(", ")}` : ""}`,
              "success",
            );
            setGoogleSession(null);
          }}
        />
      ) : null}
    </Modal>
  );
}

export type { Platform };
