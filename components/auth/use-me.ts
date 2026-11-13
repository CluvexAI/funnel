"use client";

import { useEffect, useState } from "react";

export interface Me { id: string; kind: "admin" | "reseller" | "client"; email: string; name: string; accountState?: string | null; resellerId?: string | null; trialEndsAt?: number | null; paidUntil?: number | null }

let cached: Me | null | undefined;
let inflight: Promise<Me | null> | null = null;

function load(): Promise<Me | null> {
  inflight ??= fetch("/api/auth/me", { cache: "no-store" })
    .then((r) => r.json())
    .then((d: { user?: Me | null }) => (cached = d.user ?? null))
    .catch(() => (cached = null));
  return inflight;
}

/** The signed-in account (undefined while loading). Used to give admins a different console from resellers. */
export function useMe(): Me | null | undefined {
  const [me, setMe] = useState<Me | null | undefined>(cached);
  useEffect(() => {
    let alive = true;
    void load().then((m) => { if (alive) setMe(m); });
    return () => { alive = false; };
  }, []);
  return me;
}
