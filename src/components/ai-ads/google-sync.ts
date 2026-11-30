// AI Ads Portal — cross-browser Google connection reconciliation.
//
// The Google grant lives server-side (shared by every browser), while the
// console store (connections + ad accounts) is local to each browser's
// localStorage. Without reconciliation every browser shows a different
// "connected" state. On load we converge the local store onto the server truth:
// import the granted Google Ads accounts (with live details) everywhere, and
// drop stale local connections once the server-side grant is gone.

import { connectPlatform, disconnectConnection, getAdsState, removePlatformAccounts } from "./store";
import { fetchGoogleAccounts, fetchGoogleStatus, type GoogleCustomer } from "./google-auth";
import { formatCustomerId } from "@/lib/google/logic";

export interface GoogleSyncResult {
  /** Server-side grant state; "unknown" when Google isn't configured (local state left alone). */
  status: "connected" | "disconnected" | "unknown";
  /** Local account rows after the sync. */
  accounts: number;
  /** True when a stale local connection was dropped. */
  removed: boolean;
}

function customerLabel(c: GoogleCustomer, email: string): string {
  return c.descriptiveName || email || `Google Ads ${formatCustomerId(c.customerId)}`;
}

let inFlight: Promise<GoogleSyncResult> | null = null;

/** Idempotent, concurrency-safe — safe to call on mount, focus, reconnect. */
export function syncGoogleConnection(): Promise<GoogleSyncResult> {
  if (inFlight) return inFlight;
  inFlight = runSync().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runSync(): Promise<GoogleSyncResult> {
  const status = await fetchGoogleStatus();
  // Not configured — nothing to verify against, never destroy local state.
  if (!status.configured) return { status: "unknown", accounts: 0, removed: false };

  const state = getAdsState();
  const localGoogle = state.connections.filter(
    (c) => c.platform === "google" && c.status !== "disconnected",
  );

  // Server grant gone (disconnected / expired) — the local rows are stale.
  if (status.status !== "ready") {
    let removed = false;
    for (const c of localGoogle) {
      disconnectConnection(c.id);
      removed = true;
    }
    if (removed) removePlatformAccounts("google");
    return { status: "disconnected", accounts: 0, removed };
  }

  // Server connected — bring the account list over (details when available,
  // bare customer ids as the fallback).
  const customers = await fetchGoogleAccounts();
  const email = status.email ?? "";
  const selected = customers.length
    ? customers.map((c) => ({
        externalId: c.customerId,
        name: customerLabel(c, email),
        currency: c.currencyCode,
      }))
    : status.customerIds.map((id) => ({
        externalId: id,
        name: `Google Ads ${formatCustomerId(id)}`,
        currency: "",
      }));

  // The grant exists — this browser must show connected even when discovery is
  // empty. Never wipe existing rows on a transient empty discovery, but do
  // establish the connection (accounts appear once discovery succeeds).
  const localAccounts = state.accounts.filter((a) => a.platform === "google");
  if (!selected.length) {
    if (localAccounts.length) {
      return { status: "connected", accounts: localAccounts.length, removed: false };
    }
    if (!localGoogle.length) {
      connectPlatform({
        platform: "google",
        authType: "user_oauth",
        readOnly: false,
        displayName: email || "Google",
        selected: [],
      });
    }
    return { status: "connected", accounts: 0, removed: false };
  }

  // connectPlatform is a no-op for an identical selection (idempotent) and
  // replaces the platform's rows when the list changed — exactly the
  // convergence we want. The real grant stays on the server.
  const storeAccountIds = connectPlatform({
    platform: "google",
    authType: "user_oauth",
    readOnly: false,
    displayName: email || "Google",
    selected,
  });
  return { status: "connected", accounts: storeAccountIds.length, removed: false };
}
