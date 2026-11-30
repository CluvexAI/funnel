"use client";

import { useCallback, useEffect, useState } from "react";

export const CREDITS_CHANGED_EVENT = "cluvex:credits-changed";

export interface CreditsInfo {
  /** null = the agency, which is not metered. */
  credits: number | null;
  canBuy: boolean;
  /** Online payment is set up on the server. */
  online: boolean;
  packs: number[];
  min: number;
  max: number;
  rupeesPerCredit: number;
  payee: { upiId: string; name: string; bank: string };
  requests: { orderId: string; credits: number; status: string; reference: string; note: string; createdAt: number }[];
}

/** The signed-in account's real Build Credits balance; refreshes after a purchase or a charge. undefined while loading. */
export function useCredits(): { info: CreditsInfo | null | undefined; refresh: () => void } {
  const [info, setInfo] = useState<CreditsInfo | null | undefined>(undefined);
  const refresh = useCallback(() => {
    fetch("/api/credits", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ok?: boolean } & Partial<CreditsInfo>) => setInfo(d.ok ? (d as CreditsInfo) : null))
      .catch(() => setInfo(null));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener(CREDITS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(CREDITS_CHANGED_EVENT, refresh);
  }, [refresh]);
  return { info, refresh };
}

export const formatCredits = (c: CreditsInfo | null | undefined): string => (c === undefined ? "…" : c === null || c.credits === null ? "∞" : c.credits.toLocaleString("en-IN"));
