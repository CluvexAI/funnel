// The live preview of a project's page. The page is built in the browser from the project's own files (its CSS and scripts
// are inlined) and shown in a sandboxed frame: scripts may run, but the frame has no access to Cluvex's cookies, storage or
// session (no "allow-same-origin"), and a strict content policy limits where it may load things from.

/** Where a page may load from. Local files are inlined, so only public https addresses and data: are allowed. */
export const PREVIEW_CSP =
  "default-src 'none'; img-src data: blob: https:; media-src data: blob: https:; style-src 'unsafe-inline' https:; " +
  "font-src data: https:; script-src 'unsafe-inline' https:; connect-src https:; frame-src 'none'; form-action 'none'; base-uri 'none'";

export const PREVIEW_SANDBOX = "allow-scripts allow-forms allow-modals";

const LINK = /<link\b[^>]*>/gi;
const SCRIPT = /<script\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1[^>]*>\s*<\/script\s*>/gi;
const attr = (tag: string, name: string): string | null => new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, "i").exec(tag)?.[2] ?? null;

/** "css/site.css?v=2" → "css/site.css"; null for anything that is not a plain file inside the project. */
export function localPath(ref: string | null): string | null {
  if (!ref) return null;
  const value = ref.trim();
  if (!value || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return null;
  const clean = value.split(/[?#]/)[0].replace(/^\.\//, "").replace(/^\/+/, "");
  if (!clean || clean.split(/[\\/]/).some((part) => part === ".." || part === "")) return null;
  return clean;
}

/** The project files a page refers to, so the screen can fetch them before building the preview. */
export function localRefs(html: string): string[] {
  const found = new Set<string>();
  for (const tag of html.match(LINK) ?? []) {
    if (/rel\s*=\s*(["'])[^"']*stylesheet[^"']*\1/i.test(tag)) {
      const p = localPath(attr(tag, "href"));
      if (p) found.add(p);
    }
  }
  for (const m of html.matchAll(SCRIPT)) {
    const p = localPath(m[2]);
    if (p) found.add(p);
  }
  return [...found];
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", ico: "image/x-icon", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf" };
const mimeOf = (path: string): string | null => MIME[(path.split(".").pop() ?? "").toLowerCase()] ?? null;
export const MAX_ASSETS = 24;
const IMG_SRC = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])(.*?)\2/gi;
const CSS_URL = /url\(\s*(["']?)([^"')]*?)\1\s*\)/gi;

/** The images and fonts a page uses: <img src> and url(...) in the page and in its stylesheets. Pass the HTML and the CSS text. */
export function assetRefs(...texts: string[]): string[] {
  const found = new Set<string>();
  for (const text of texts) {
    for (const m of text.matchAll(IMG_SRC)) { const p = localPath(m[3]); if (p && mimeOf(p)) found.add(p); }
    for (const m of text.matchAll(CSS_URL)) { const p = localPath(m[2]); if (p && mimeOf(p)) found.add(p); }
  }
  return [...found].slice(0, MAX_ASSETS);
}
/** A data: address for a file's bytes, or null when it is not an image or font. */
export const dataUri = (path: string, base64: string): string | null => { const t = mimeOf(path); return t && /^[A-Za-z0-9+/]*={0,2}$/.test(base64) ? `data:${t};base64,${base64}` : null; };

const safeScript = (js: string) => js.replace(/<\/(script)/gi, "<\\/$1");
const safeStyle = (css: string) => css.replace(/<\/(style)/gi, "<\\/$1");

/** The page with its local CSS, scripts, images and fonts inlined and the content policy added. Files that are missing are left as they are. */
export function buildPreview(html: string, files: Record<string, string>, assets: Record<string, string> = {}): string {
  let out = html.replace(LINK, (tag) => {
    if (!/rel\s*=\s*(["'])[^"']*stylesheet[^"']*\1/i.test(tag)) return tag;
    const p = localPath(attr(tag, "href"));
    return p && p in files ? `<style>${safeStyle(files[p])}</style>` : tag;
  });
  out = out.replace(SCRIPT, (tag, _q, src: string) => {
    const p = localPath(src);
    return p && p in files ? `<script>${safeScript(files[p])}</script>` : tag;
  });
  // Local images and fonts become data: addresses, so they show without any request to the project
  out = out.replace(IMG_SRC, (all, pre: string, q: string, src: string) => { const p = localPath(src); return p && assets[p] ? `${pre}${q}${assets[p]}${q}` : all; });
  out = out.replace(CSS_URL, (all, q: string, src: string) => { const p = localPath(src); return p && assets[p] ? `url(${q}${assets[p]}${q})` : all; });
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
  return /<head[^>]*>/i.test(out) ? out.replace(/<head[^>]*>/i, (head) => `${head}${meta}`) : `${meta}${out}`;
}
