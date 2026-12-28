// VSL: the reseller's own catalogue of services. The video may only say a service fixes a problem, or gives a benefit, when it is written here:
// the script picks an offer for each problem from this list and repeats its words, so it can never promise something the reseller does not sell.
// Stored per reseller workspace (ambientDoc).

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import { TAG_KEYS, type Issue } from "./issues";

export interface Benefit { id: string; text: string }
export interface Offer {
  id: string;
  name: string;
  /** One line: what the service is, for the owner of the business. */
  promise: string;
  /** Which kinds of problem it fixes (ISSUE_TAGS keys). */
  solves: string[];
  /** How it fixes them, in one to three plain sentences. */
  howItWorks: string;
  /** What the person gets when they subscribe. Each is said as written. */
  benefits: Benefit[];
  /** Shown as written ("from ₹4,999 a month"), or empty. Never changed or worked out. */
  price: string;
  /** The https page where the person subscribes or books. */
  bookingUrl: string;
  createdAt: number;
  updatedAt: number;
}

export const MAX_OFFERS = 30;
export const MAX_BENEFITS = 8;
const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const newId = (p: string): string => `${p}_${randomBytes(6).toString("hex")}`;

export type OfferInput = { id?: unknown; name?: unknown; promise?: unknown; solves?: unknown; howItWorks?: unknown; benefits?: unknown; price?: unknown; bookingUrl?: unknown };
type Clean = { ok: true; value: Omit<Offer, "id" | "createdAt" | "updatedAt"> } | { ok: false; error: string };

function httpsOnly(v: unknown): string {
  const s = clip(v, 500);
  if (!s) return "";
  try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : ""; } catch { return ""; }
}

/** An offer as saved: trimmed, limited, only known problem kinds, an https booking address. */
export function cleanOffer(b: OfferInput): Clean {
  const name = clip(b.name, 80);
  if (!name) return { ok: false, error: "Give the service a name." };
  const howItWorks = clip(b.howItWorks, 600);
  if (howItWorks.length < 10) return { ok: false, error: "Say in a sentence or two how the service fixes the problem." };
  const solves = [...new Set((Array.isArray(b.solves) ? b.solves : []).map((x) => clip(x, 30)).filter((x) => TAG_KEYS.has(x)))];
  if (!solves.length) return { ok: false, error: "Choose at least one kind of problem the service solves." };
  const raw = Array.isArray(b.benefits) ? b.benefits : typeof b.benefits === "string" ? b.benefits.split("\n") : [];
  const benefits: Benefit[] = [];
  for (const x of raw.slice(0, MAX_BENEFITS * 2)) {
    const text = clip(typeof x === "string" ? x : (x as { text?: unknown } | null)?.text, 200);
    if (!text) continue;
    const given = typeof x === "object" && x ? clip((x as { id?: unknown }).id, 40) : "";
    benefits.push({ id: /^ben_[a-z0-9]{6,20}$/.test(given) ? given : newId("ben"), text });
    if (benefits.length >= MAX_BENEFITS) break;
  }
  if (!benefits.length) return { ok: false, error: "Add at least one benefit the person gets." };
  const bookingRaw = clip(b.bookingUrl, 500);
  const bookingUrl = httpsOnly(bookingRaw);
  if (bookingRaw && !bookingUrl) return { ok: false, error: "The booking link must be a full https address." };
  return { ok: true, value: { name, promise: clip(b.promise, 200), solves, howItWorks, benefits, price: clip(b.price, 60), bookingUrl } };
}

interface Db { version: 1; offers: Offer[] }
const io = ambientDoc("vsl-offers", "VSL_OFFERS_STORE_PATH", "vsl-offers-store.json");
function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, offers: Array.isArray(raw?.offers) ? raw!.offers : [] };
}

export const listOffers = (): Offer[] => load().offers.slice().sort((a, b) => a.createdAt - b.createdAt);
export const getOffer = (id: string): Offer | undefined => load().offers.find((o) => o.id === id);

export function saveOffer(b: OfferInput): { ok: true; offer: Offer } | { ok: false; error: string; status: number } {
  const c = cleanOffer(b);
  if (!c.ok) return { ok: false, error: c.error, status: 400 };
  const db = load();
  const id = typeof b.id === "string" ? b.id : "";
  const now = Date.now();
  const at = id ? db.offers.findIndex((o) => o.id === id) : -1;
  if (id && at < 0) return { ok: false, error: "That service no longer exists.", status: 404 };
  if (at < 0 && db.offers.length >= MAX_OFFERS) return { ok: false, error: `You can keep up to ${MAX_OFFERS} services.`, status: 409 };
  const offer: Offer = at >= 0 ? { ...db.offers[at], ...c.value, updatedAt: now } : { id: newId("off"), ...c.value, createdAt: now, updatedAt: now };
  if (at >= 0) db.offers[at] = offer; else db.offers.push(offer);
  io.write(db);
  return { ok: true, offer };
}

export function deleteOffer(id: string): boolean {
  const db = load();
  const next = db.offers.filter((o) => o.id !== id);
  if (next.length === db.offers.length) return false;
  io.write({ ...db, offers: next });
  return true;
}

/** The offer that fixes this problem: the one sharing the most problem kinds with it. Null when no offer covers it (the video then says so honestly). */
export function offerFor(issue: Pick<Issue, "tags">, offers: Offer[]): Offer | null {
  let best: Offer | null = null, bestScore = 0;
  for (const o of offers) {
    const score = o.solves.filter((t) => issue.tags.includes(t)).length;
    if (score > bestScore) { best = o; bestScore = score; }
  }
  return best;
}
