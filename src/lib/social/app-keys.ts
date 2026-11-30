// Social Media app: the platform apps' keys (Instagram, TikTok, Pinterest, Threads). The environment wins (a deployment can pin them); anything it does not set can be saved by an admin
// in the Socials dialog. Saved secrets are encrypted at rest, live in a document that is NOT inside any reseller workspace, and never reach the browser (only a masked hint).

import { docIO } from "@/lib/insforge/doc-store";
import { makeCipher } from "@/lib/security/secrets";
import { maskSecret } from "@/lib/payments/shared";

export const APP_KEY_NAMES = ["IG_APP_ID", "IG_APP_SECRET", "LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "PINTEREST_APP_ID", "PINTEREST_APP_SECRET", "THREADS_APP_ID", "THREADS_APP_SECRET"] as const;
export type AppKeyName = (typeof APP_KEY_NAMES)[number];

/** The two settings each platform needs, and where the admin registers the app. */
export const KEYED_PLATFORMS = {
  instagram: { id: "IG_APP_ID", secret: "IG_APP_SECRET", idLabel: "Instagram app ID", secretLabel: "Instagram app secret", portal: "https://developers.facebook.com/apps/", help: "Meta app > Instagram > API setup with Instagram login. Add the redirect address below to Valid OAuth Redirect URIs." },
  tiktok: { id: "TIKTOK_CLIENT_KEY", secret: "TIKTOK_CLIENT_SECRET", idLabel: "Client key", secretLabel: "Client secret", portal: "https://developers.tiktok.com/apps/", help: "Create an app, add Login Kit and Content Posting API, and register the redirect address below." },
  pinterest: { id: "PINTEREST_APP_ID", secret: "PINTEREST_APP_SECRET", idLabel: "App ID", secretLabel: "App secret", portal: "https://developers.pinterest.com/apps/", help: "Create an app and add the redirect address below to its redirect URIs." },
  threads: { id: "THREADS_APP_ID", secret: "THREADS_APP_SECRET", idLabel: "Threads app ID", secretLabel: "Threads app secret", portal: "https://developers.facebook.com/apps/", help: "Meta app > Threads API. Add the redirect address below." },
} as const;
export type KeyedPlatform = keyof typeof KEYED_PLATFORMS;
export const isKeyedPlatform = (p: string): p is KeyedPlatform => Object.prototype.hasOwnProperty.call(KEYED_PLATFORMS, p);

const cipher = makeCipher("cluvex-social-app-keys-v1", ["SOCIAL_KEYS_ENC_KEY", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);
const io = docIO("social-app-keys", "SOCIAL_APP_KEYS_STORE_PATH", "social-app-keys-store.json");

type Saved = { keys: Partial<Record<AppKeyName, string>>; updatedAt: number };
const read = (): Saved => {
  try { const r = io.read() as Partial<Saved> | null; return { keys: r && typeof r.keys === "object" && r.keys ? r.keys : {}, updatedAt: r?.updatedAt ?? 0 }; } catch { return { keys: {}, updatedAt: 0 }; }
};

/** One setting: the environment first, then what an admin saved. Empty when neither has it. */
export function appKey(name: AppKeyName): string {
  const env = (process.env[name] ?? "").trim();
  if (env) return env;
  const enc = read().keys[name];
  if (!enc) return "";
  try { return cipher.decrypt(enc).trim(); } catch { return ""; }
}

/** Is a setting pinned by the environment (an admin cannot change it here)? */
export const pinnedByEnv = (name: AppKeyName): boolean => !!(process.env[name] ?? "").trim();

/** What the admin sees for one platform: whether each setting is set, where from, and a masked hint of the ID (a secret is never shown). */
export function keyView(p: KeyedPlatform): { idSet: boolean; secretSet: boolean; idHint: string; pinned: boolean } {
  const k = KEYED_PLATFORMS[p];
  const id = appKey(k.id);
  return { idSet: !!id, secretSet: !!appKey(k.secret), idHint: maskSecret(id), pinned: pinnedByEnv(k.id) && pinnedByEnv(k.secret) };
}

/** Saves the keys of one platform. An empty field keeps what is already saved. A setting pinned by the environment is refused. */
export function saveKeys(p: KeyedPlatform, v: { id?: unknown; secret?: unknown }): { ok: true } | { ok: false; error: string } {
  const k = KEYED_PLATFORMS[p];
  const clean = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  const id = clean(v.id), secret = clean(v.secret);
  if (id.length > 300 || secret.length > 500 || /\s/.test(id) || /\s/.test(secret)) return { ok: false, error: "That does not look like a key: it has spaces or is too long." };
  if (!id && !secret) return { ok: false, error: "Paste the keys from the platform's developer page." };
  if ((id && pinnedByEnv(k.id)) || (secret && pinnedByEnv(k.secret))) return { ok: false, error: "These keys are set in the server's environment and cannot be changed here." };
  const s = read();
  if (id) s.keys[k.id] = cipher.encrypt(id);
  if (secret) s.keys[k.secret] = cipher.encrypt(secret);
  io.write({ keys: s.keys, updatedAt: Date.now() });
  return { ok: true };
}

/** Removes the saved keys of one platform (the environment's stay). */
export function clearKeys(p: KeyedPlatform): void {
  const k = KEYED_PLATFORMS[p];
  const s = read();
  delete s.keys[k.id]; delete s.keys[k.secret];
  io.write({ keys: s.keys, updatedAt: Date.now() });
}
