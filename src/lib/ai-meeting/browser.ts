// Browser-side helpers for the microphone and video alerts: which browser this is, and where its site permission lives.
// Pure functions, no DOM access at import time, so they are safe in server-rendered code.

export type BrowserName = "Chrome" | "Edge" | "Firefox" | "Safari" | "your browser";
export type BlockedKind = "mic" | "video" | "audio";

export function browserName(ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent): BrowserName {
  if (/Edg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/Firefox\/|FxiOS\//.test(ua)) return "Firefox";
  if (/Chrome\/|CriOS\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "your browser";
}

const THING: Record<BlockedKind, string> = { mic: "microphone", video: "video", audio: "sound" };

/** Steps to allow the permission again, for the browser the person is using. */
export function allowSteps(kind: BlockedKind, b: BrowserName = browserName()): string {
  const thing = THING[kind];
  const perm = kind === "mic" ? "Microphone" : kind === "video" ? "Autoplay" : "Sound";
  switch (b) {
    case "Chrome": return `Click the lock (or tune) icon at the left of the address bar, open Site settings, set ${perm} to Allow, then reload this page.`;
    case "Edge": return `Click the lock icon at the left of the address bar, open Permissions for this site, set ${perm} to Allow, then reload this page.`;
    case "Firefox": return `Click the permissions icon at the left of the address bar, remove the blocked ${thing} entry (or set it to Allow), then reload this page.`;
    case "Safari": return `Open Safari > Settings > Websites, choose ${kind === "mic" ? "Microphone" : "Auto-Play"}, set this site to Allow, then reload this page.`;
    default: return `Allow the ${thing} for this site in your browser's site settings, then reload this page.`;
  }
}

export function blockedTitle(kind: BlockedKind): string {
  return kind === "mic" ? "Microphone blocked" : kind === "video" ? "Video blocked" : "Sound blocked";
}

export function blockedWhy(kind: BlockedKind): string {
  return kind === "mic"
    ? "This browser is not allowing Cluvex to use your microphone, so the persona can't hear you."
    : kind === "video"
      ? "This browser stopped the persona's video from playing (blocked or an unsupported file)."
      : "This browser stopped the persona's voice from playing.";
}
