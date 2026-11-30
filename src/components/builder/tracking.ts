/**
 * Tracking code (plan §5.11): funnel-level header/footer snippets — Facebook
 * Pixel, Google Ads gtag and anything else the owner pastes. Injected into the
 * published page's <head>/<body> by the runtime; the builder stores the code.
 */

export interface TrackingCode {
  header: string;
  footer: string;
}

export const EMPTY_TRACKING: TrackingCode = { header: "", footer: "" };

export interface TrackingSnippet {
  key: string;
  name: string;
  target: "header" | "footer";
  code: string;
}

const FACEBOOK_PIXEL = `<!-- Facebook Pixel -->
<script>
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
  n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
  document,'script','https://connect.facebook.net/en_US/fbevents.js');
  fbq('init', 'YOUR_PIXEL_ID');
  fbq('track', 'PageView');
</script>
<noscript><img height="1" width="1" style="display:none"
  src="https://www.facebook.com/tr?id=YOUR_PIXEL_ID&ev=PageView&noscript=1"/></noscript>`;

const GOOGLE_ADS = `<!-- Google Ads (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=AW-XXXXXXXXXX"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'AW-XXXXXXXXXX');
</script>`;

/** Quick-insert templates for the Tracking Code panel. */
export const TRACKING_SNIPPETS: TrackingSnippet[] = [
  { key: "facebook", name: "Facebook Pixel", target: "header", code: FACEBOOK_PIXEL },
  { key: "google-ads", name: "Google Ads (gtag)", target: "header", code: GOOGLE_ADS },
];

/** Normalise a possibly-missing tracking payload (older saved documents). */
export function normalizeTracking(raw: unknown): TrackingCode {
  const value = (raw ?? {}) as Partial<TrackingCode>;
  return {
    header: typeof value.header === "string" ? value.header : "",
    footer: typeof value.footer === "string" ? value.footer : "",
  };
}

function mountScripts(html: string, target: HTMLElement): () => void {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const mounted: Node[] = [];
  for (const child of Array.from(holder.childNodes)) {
    if (child.nodeType === 1 && (child as Element).tagName === "SCRIPT") {
      const source = child as HTMLScriptElement;
      const script = document.createElement("script");
      for (const attr of Array.from(source.attributes)) script.setAttribute(attr.name, attr.value);
      if (!source.src) script.textContent = source.textContent ?? "";
      target.appendChild(script);
      mounted.push(script);
    } else {
      const clone = child.cloneNode(true);
      target.appendChild(clone);
      mounted.push(clone);
    }
  }
  return () => {
    for (const node of mounted) node.parentNode?.removeChild(node);
  };
}

/**
 * Inject tracking snippets into the document: header code into <head>, footer
 * code at the end of <body>. Returns a cleanup that removes everything again.
 */
export function injectTrackingCode(code: TrackingCode): () => void {
  if (typeof document === "undefined") return () => {};
  const cleanups: Array<() => void> = [];
  if (code.header.trim()) cleanups.push(mountScripts(code.header, document.head));
  if (code.footer.trim()) cleanups.push(mountScripts(code.footer, document.body));
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
