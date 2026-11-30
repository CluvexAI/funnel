// AI Ads Portal — shared Facebook sign-in gate hook + notice banner. Every "Launch
// campaign" / "Connect Facebook" entry point runs this: GET /api/facebook/status first
// (not-configured and dead-token handling), then the centered popup opens
// /api/auth/facebook/start → Facebook's own Login dialog, and the interrupted action
// resumes on success.

"use client";

import { useCallback, useState } from "react";
import {
  disconnectFacebook,
  fetchFacebookStatus,
  NOT_CONFIGURED_MESSAGE,
  openFacebookAuthPopup,
  PERMISSION_WHY,
  type FbAdAccount,
  type FbAuthSession,
} from "./fb-auth";
import { FbConnectPanel, type FbConnectSummary } from "./fb-connect-panel";
import { syncMetaCampaigns } from "./fb-sync";
import { getAdsState } from "./store";
import { toast } from "@/components/pipeline/ui";

export interface GateNotice {
  kind: "blocked" | "error" | "permissions" | "no-accounts";
  message: string;
  permissions?: string[];
}

export type GateResult =
  | { ok: true; adAccounts: FbAdAccount[]; justAuthenticated: boolean; summary: FbConnectSummary | null }
  | { ok: false };

export function useFbReauthGate() {
  const [phase, setPhase] = useState<"idle" | "checking" | "popup" | "setup">("idle");
  const [notice, setNotice] = useState<GateNotice | null>(null);
  // Post-auth setup panel ("the connected account and ad account selector"): shown after
  // every successful popup, its Connect resolves ensureFresh so callers can continue.
  const [setup, setSetup] = useState<{
    session: FbAuthSession;
    resolve: (summary: FbConnectSummary | null) => void;
  } | null>(null);

  const ensureFresh = useCallback(async (): Promise<GateResult> => {
    if (phase !== "idle") return { ok: false }; // prevent double clicks while the popup is open
    setPhase("checking");
    setNotice(null);

    const status = await fetchFacebookStatus();
    if (!status.configured) {
      setPhase("idle");
      setNotice({ kind: "error", message: NOT_CONFIGURED_MESSAGE });
      return { ok: false };
    }
    if (status.status === "token_expired") {
      // Marketing API 190/102 — clear the dead token, then sign in from scratch.
      await disconnectFacebook();
    }

    // The entry button always opens the popup → Facebook's own Login dialog
    // ("Continue as …" when logged in, Facebook's login form when not).
    setPhase("popup");
    const outcome = await openFacebookAuthPopup();
    setPhase("idle");

    if (!outcome.ok) {
      if (outcome.code === "popup_closed") toast(outcome.reason, "info");
      else if (outcome.fbCode === "permission_denied") {
        setNotice({
          kind: "permissions",
          message: outcome.reason,
          permissions: outcome.requestedScopes ?? ["ads_management", "ads_read"],
        });
      } else {
        setNotice({ kind: outcome.code === "popup_blocked" ? "blocked" : "error", message: outcome.reason });
      }
      return { ok: false };
    }
    if (!outcome.adAccounts.length) {
      setNotice({
        kind: "no-accounts",
        message: "Facebook sign-in succeeded, but no ad account was found on this Facebook account.",
      });
      return { ok: false };
    }
    const after = await fetchFacebookStatus();
    if (after.missingPermissions.length) {
      setNotice({
        kind: "permissions",
        message: "Facebook sign-in completed, but a required permission is missing.",
        permissions: after.missingPermissions,
      });
      return { ok: false };
    }

    // Connect once: when a Meta connection already exists, don't ask again for the
    // Page / ad account — just refresh the campaign list from the existing connection
    // and continue. The setup panel below runs on the FIRST connect only.
    const alreadyConnected = getAdsState().connections.some(
      (c) => c.platform === "meta" && c.status !== "disconnected",
    );
    if (alreadyConnected) {
      void syncMetaCampaigns();
      return { ok: true, adAccounts: outcome.adAccounts, justAuthenticated: true, summary: null };
    }

    // Setup panel: connected account + Meta ad account selector + "Choose which
    // campaigns to sync" + Page picker — then the caller continues (launch/resume).
    setPhase("setup");
    const summary = await new Promise<FbConnectSummary | null>((resolve) => {
      setSetup({ session: { adAccounts: outcome.adAccounts, fbUser: outcome.fbUser }, resolve });
    });
    setSetup(null);
    setPhase("idle");
    if (!summary) {
      setNotice({ kind: "error", message: "Facebook setup was cancelled — the action was paused." });
      return { ok: false };
    }
    return { ok: true, adAccounts: outcome.adAccounts, justAuthenticated: true, summary };
  }, [phase]);

  const setupPanel = setup ? (
    <FbConnectPanel
      session={setup.session}
      onClose={() => setup.resolve(null)}
      onConnected={(summary) => setup.resolve(summary)}
    />
  ) : null;

  return { phase, notice, setNotice, ensureFresh, setupPanel };
}

export function FbGateNoticeBanner({ notice, onRetry }: { notice: GateNotice | null; onRetry?: () => void }) {
  if (!notice) return null;
  return (
    <div
      style={{
        marginTop: "1rem", padding: "0.95rem 1.15rem", borderRadius: 12,
        background: "color-mix(in srgb, var(--yellow-500) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--yellow-500) 30%, transparent)",
      }}
    >
      <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--yellow-400)" }}>
        {notice.kind === "blocked"
          ? "Popup blocked"
          : notice.kind === "no-accounts"
            ? "No ad account found"
            : notice.kind === "permissions"
              ? "Missing permission"
              : "Facebook sign-in did not complete"}
      </div>
      <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "0.35rem", lineHeight: 1.6 }}>
        {notice.message}
      </div>
      {notice.permissions?.length ? (
        <div style={{ marginTop: "0.55rem", display: "grid", gap: "0.3rem" }}>
          {notice.permissions.map((p) => (
            <div key={p} style={{ fontSize: "0.72rem", color: "var(--text-secondary)" }}>
              <code style={{ color: "var(--accent-light)" }}>{p}</code> — {PERMISSION_WHY[p] ?? "required for the AI Ads Portal"}
            </div>
          ))}
        </div>
      ) : null}
      {notice.kind === "no-accounts" ? (
        <div style={{ marginTop: "0.6rem" }}>
          <a
            href="https://business.facebook.com/"
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontSize: "0.74rem", color: "var(--accent-light)", fontWeight: 700 }}
          >
            Open Meta Business Manager →
          </a>
        </div>
      ) : onRetry ? (
        <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem", marginTop: "0.65rem" }} id="ads-reauth-retry" onClick={onRetry}>
          Retry Facebook sign-in
        </button>
      ) : null}
    </div>
  );
}
