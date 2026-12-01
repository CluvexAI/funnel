"use client";

import { useEffect } from "react";

import { THEME_KEY as KEY, THEME_STYLE_ID as STYLE_ID } from "./boot";

function apply(css: string): void {
  const root = document.documentElement;
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!css) { el?.remove(); root.removeAttribute("data-console-theme"); return; }
  if (!el) { el = document.createElement("style"); el.id = STYLE_ID; document.head.appendChild(el); }
  if (el.textContent !== css) el.textContent = css;
  root.setAttribute("data-console-theme", "1");
}

/**
 * Applies the dashboard theme: cached copy first (no flash on later visits), then the server's, refreshed every 60 s and on focus.
 *
 * `override` is for a white-label client, whose dashboard has the inside colours its provider picked:
 *   - a CSS string: that theme, and nothing else (the admin's published theme never replaces it);
 *   - "": the client was asked and has no choice of its own, so it follows the published theme like everyone else;
 *   - undefined: not known yet (the client's settings are still loading). Nothing is fetched and the last theme stays, so there is no flip
 *     between the platform's colours and the client's while the page loads. Accounts that are not clients pass "".
 */
export function ThemeSync({ override }: { override?: string }) {
  useEffect(() => {
    if (override === undefined) {
      try { const c = localStorage.getItem(KEY); if (c) apply(c); } catch { /* storage may be blocked */ }
      return;
    }
    if (override) {
      apply(override);
      try { localStorage.setItem(KEY, override); } catch { /* ignore */ }
      return;
    }
    let alive = true; // an answer that arrives after this effect was replaced must not repaint the page
    try { const c = localStorage.getItem(KEY); if (c) apply(c); } catch { /* storage may be blocked */ }
    let etag = "";
    const pull = async () => {
      try {
        const res = await fetch("/api/theme", { cache: "no-cache", headers: etag ? { "If-None-Match": `"${etag}"` } : {} });
        if (!alive || res.status === 304 || !res.ok) return;
        const j = (await res.json()) as { css?: string; etag?: string };
        if (!alive) return;
        etag = j.etag ?? "";
        apply(j.css ?? "");
        try { if (j.css) localStorage.setItem(KEY, j.css); else localStorage.removeItem(KEY); } catch { /* ignore */ }
      } catch { /* offline: keep what is applied */ }
    };
    void pull();
    const t = setInterval(() => { if (document.visibilityState === "visible") void pull(); }, 60_000);
    const onFocus = () => void pull();
    window.addEventListener("focus", onFocus);
    return () => { alive = false; clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [override]);
  return null;
}

/** Live preview on the admin's own screen only: pass css to try a theme without publishing, null to go back to the published one. */
export function previewTheme(css: string | null): void {
  if (css) { apply(css); return; }
  let c = "";
  try { c = localStorage.getItem(KEY) ?? ""; } catch { /* ignore */ }
  apply(c);
}
