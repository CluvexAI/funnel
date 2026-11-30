"use client";

import { useEffect, useState } from "react";

export interface ClientMe {
  businessName: string; clientName: string; tools: string[]; appKeys: string[]; hrefs: string[]; accent: string; frozen: boolean;
  brand: { name: string; logoUrl: string; whatsapp: string; phone: string; email: string; website: string };
}

let cached: ClientMe | null | undefined;
let inflight: Promise<ClientMe | null> | null = null;

/** The white-label client's own tools and its provider's brand (null for anyone else). Pass `isClient` so other accounts never call the API. */
export function useClientMe(isClient: boolean): ClientMe | null {
  // Starts empty like the server; the in-memory copy is applied after mount (otherwise the first draw can differ from the server HTML).
  const [me, setMe] = useState<ClientMe | null>(null);
  useEffect(() => {
    if (!isClient) return;
    let alive = true;
    if (cached) setMe(cached);
    inflight ??= fetch("/api/wl/me", { cache: "no-store" }).then((r) => r.json()).then((j: { me?: ClientMe }) => (cached = j.me ?? null)).catch(() => (cached = null));
    void inflight.then((m) => { if (alive) setMe(m); });
    return () => { alive = false; };
  }, [isClient]);
  return isClient ? me : null;
}
