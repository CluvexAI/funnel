"use client";

import { useEffect } from "react";

const KEY = "cluvex.theme.css";
const STYLE_ID = "cluvex-console-theme";

function apply(css: string): void {
  const root = document.documentElement;
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!css) { el?.remove(); root.removeAttribute("data-console-theme"); return; }
  if (!el) { el = document.createElement("style"); el.id = STYLE_ID; document.head.appendChild(el); }
  if (el.textContent !== css) el.textContent = css;
  root.setAttribute("data-console-theme", "1");
}

/** Applies the admin-published dashboard theme: cached copy first (no flash on later visits), then the server's, refreshed every 60 s and on focus. */
export function ThemeSync() {
  useEffect(() => {
    try { const c = localStorage.getItem(KEY); if (c) apply(c); } catch { /* storage may be blocked */ }
    let etag = "";
    const pull = async () => {
      try {
        const res = await fetch("/api/theme", { cache: "no-cache", headers: etag ? { "If-None-Match": `"${etag}"` } : {} });
        if (res.status === 304 || !res.ok) return;
        const j = (await res.json()) as { css?: string; etag?: string };
        etag = j.etag ?? "";
        apply(j.css ?? "");
        try { if (j.css) localStorage.setItem(KEY, j.css); else localStorage.removeItem(KEY); } catch { /* ignore */ }
      } catch { /* offline: keep what is applied */ }
    };
    void pull();
    const t = setInterval(() => { if (document.visibilityState === "visible") void pull(); }, 60_000);
    const onFocus = () => void pull();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, []);
  return null;
}

/** Live preview on the admin's own screen only: pass css to try a theme without publishing, null to go back to the published one. */
export function previewTheme(css: string | null): void {
  if (css) { apply(css); return; }
  let c = "";
  try { c = localStorage.getItem(KEY) ?? ""; } catch { /* ignore */ }
  apply(c);
}
