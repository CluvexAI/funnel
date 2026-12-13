// The owner's pasted pixel base code (Tracking tab), rendered into the page's server HTML. Meta's "is the pixel on this website?" check and
// any crawler / blocker-light visitor read the HTML, not the result of JavaScript that runs after the page has loaded and fetched its data.
import { publicPage } from "@/lib/sync/store";

/** Inline scripts run only on live views: a preview (`?preview=true`) must not fire real pixels. Scripts with a `src` are only loaders. */
export function guardPreview(html: string): string {
  return html.replace(/<script(?![^>]*\bsrc\s*=)([^>]*)>([\s\S]*?)<\/script>/gi, (_m, attrs: string, code: string) => `<script${attrs}>if(!/[?&]preview=true/.test(location.search)){${code}\n}</script>`);
}

/** Base pixel code for a funnel / builder page, as the page itself would inject it. Empty when none is set. */
export function serverPixelHtml(slug: string): string {
  if (!slug || slug.length > 120) return "";
  const page = publicPage(slug);
  const builder = page.builder as { tracking?: { header?: unknown } } | null;
  const funnel = page.funnel as { trackingBase?: unknown } | null;
  const raw = builder ? builder.tracking?.header : funnel?.trackingBase;
  const code = typeof raw === "string" ? raw.trim() : "";
  return code && code.length <= 20_000 ? guardPreview(code) : "";
}
