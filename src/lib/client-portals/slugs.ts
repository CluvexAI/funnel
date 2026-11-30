// Client Portals — slugs (CP-2): lowercase a-z0-9-, 3–40 chars, no reserved words,
// collisions get a numeric suffix, and renames keep a 90-day redirect from the old slug.

import type { PreviousSlug } from "./types";

export const SLUG_MIN = 3;
export const SLUG_MAX = 40;
export const REDIRECT_DAYS = 90;

/** Route words and platform names that must never be a portal slug. */
export const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "app",
  "apps",
  "assets",
  "auth",
  "blog",
  "dashboard",
  "f",
  "favicon",
  "help",
  "login",
  "logout",
  "p",
  "portal",
  "portals",
  "public",
  "robots",
  "settings",
  "shop",
  "signup",
  "static",
  "status",
  "support",
  "thank-you",
  "webhooks",
  "www",
]);

const VALID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(slug: string): boolean {
  return (
    typeof slug === "string" &&
    slug.length >= SLUG_MIN &&
    slug.length <= SLUG_MAX &&
    VALID_RE.test(slug) &&
    !RESERVED_SLUGS.has(slug)
  );
}

export type SlugValidation = { ok: true } | { ok: false; reason: string };

export function validateSlug(slug: string): SlugValidation {
  if (typeof slug !== "string" || slug.trim() === "") return { ok: false, reason: "Link name is required." };
  if (slug.length < SLUG_MIN) return { ok: false, reason: `Link name needs at least ${SLUG_MIN} characters.` };
  if (slug.length > SLUG_MAX) return { ok: false, reason: `Link name can be at most ${SLUG_MAX} characters.` };
  if (!/^[a-z0-9-]+$/.test(slug)) return { ok: false, reason: "Use lowercase letters, numbers and dashes only." };
  if (!VALID_RE.test(slug)) return { ok: false, reason: "Dashes can't lead, trail or repeat." };
  if (RESERVED_SLUGS.has(slug)) return { ok: false, reason: "That link name is reserved." };
  return { ok: true };
}

/**
 * URL-safe slug from a business name. Falls back to `fallback` (e.g. "my-business")
 * when the name transliterates to nothing — non-English names never crash creation.
 */
export function slugify(name: string, fallback = "my-business"): string {
  const base = (name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX);
  if (base.length >= SLUG_MIN && !RESERVED_SLUGS.has(base)) return base;
  if (base.length >= SLUG_MIN) return `${base.slice(0, SLUG_MAX - 2)}-1`.replace(/^-+|-+$/g, "");
  return fallback;
}

/**
 * Unique slug: the base slug, or `base-2`, `base-3` … on collision. `taken` must
 * contain every live slug including old slugs still inside their redirect window.
 */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  const root = base.slice(0, SLUG_MAX);
  if (!set.has(root) && isValidSlug(root)) return root;
  for (let i = 2; i < 1000; i++) {
    const suffix = `-${i}`;
    const candidate = `${root.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!set.has(candidate)) return candidate;
  }
  // Pathological fallback — still unique.
  return `${root.slice(0, SLUG_MAX - 9)}-${Date.now().toString(36).slice(-6)}`;
}

/** Old slug redirect bookkeeping on rename (90-day window, CP-2). */
export function retireSlug(
  previous: PreviousSlug[],
  oldSlug: string,
  now: number,
): PreviousSlug[] {
  return [
    ...previous.filter((p) => p.slug !== oldSlug && p.until > now),
    { slug: oldSlug, until: now + REDIRECT_DAYS * 86_400_000 },
  ];
}

export function pruneSlugs(previous: PreviousSlug[], now: number): PreviousSlug[] {
  return previous.filter((p) => p.until > now);
}

/** Confirm-by-name check that ignores case, extra/odd spaces and invisible characters (e.g. a pasted non-breaking space). */
export function sameBusinessName(a: string, b: string): boolean {
  const norm = (s: string) => s.normalize("NFKC").replace(/[​-‍﻿]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  return norm(a) !== "" && norm(a) === norm(b);
}
