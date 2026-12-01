"use client";

import { useEffect, useState } from "react";

export interface ClientMe {
  /** The CSS for the dashboard's inside colours the provider picked for this client ("" = the platform's own look). */
  themeCss?: string;
  /** The client's own login page (/login/<provider>/<client>). */
  loginPath?: string;
  businessName: string; clientName: string; tools: string[]; appKeys: string[]; hrefs: string[]; accent: string; frozen: boolean;
  brand: { name: string; logoUrl: string; whatsapp: string; phone: string; email: string; website: string; address?: string };
  /** Show "Powered by" with the provider's details on the dashboard. */
  poweredBy?: boolean;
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
    // Pick up what the provider changes (the dashboard colours, the tools) without the client having to reload: every 20 seconds while the
    // page is visible, and when the window is focused again.
    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const r = await fetch("/api/wl/me", { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { me?: ClientMe };
        if (j.me && alive) { cached = j.me; setMe((cur) => (JSON.stringify(cur) === JSON.stringify(j.me) ? cur : j.me ?? cur)); }
      } catch { /* offline: keep what is shown */ }
    };
    const timer = window.setInterval(() => void refresh(), 20_000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [isClient]);
  return isClient ? me : null;
}
