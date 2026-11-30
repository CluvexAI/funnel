// Reseller offer page copy: the defaults (the "batch offer" landing page), the {placeholders} filled from the real price and dates, the tiny **bold**
// reader, and the cleaner that every saved text goes through. Pure and client-safe: the editor, the API and the page all use it.

import type { OfferContent, ResellerOffer } from "./types";

// ── Defaults ─────────────────────────────────────────────────────────────────

export function defaultContent(): OfferContent {
  return {
    topBar: { enabled: true, icon: "🎟", text: "BATCH ONLY OFFER · {days}-DAY ONLY | Valid only on {dateRange}" },
    marquee: { items: ["{days}-DAY OFFER · {price}", "BATCH ONLY", "VALID {rangeShort}", "MEMBERS EXCLUSIVE", "{credits} CREDITS · {price}"] },
    stamps: {
      enabled: true,
      items: [
        { line1: "BATCH", line2: "{endsShort}", line3: "ONLY", color: "accent" },
        { line1: "BATCH", line2: "{endsShort}", line3: "ONLY", color: "third" },
        { line1: "BATCH", line2: "{endsShort}", line3: "ONLY", color: "second" },
        { line1: "BATCH", line2: "{endsShort}", line3: "ONLY", color: "accent" },
      ],
    },
    hero: {
      pill: "BATCH EXCLUSIVE · {days} DAYS ONLY · {rangeShort}",
      kicker: "Reserved only for our batch",
      headline: ["PAY {price}.", "GET {credits} CREDITS."],
      sub: "Pay once **{price} + GST** and get **{credits} of client service credits** plus **{accessDays} days of software access**. Only for batch members, on **{dateRange}**.",
      ticket: { enabled: true, label: "MEMBERS-ONLY PASS", big: "BATCH", validLabel: "VALID", validValue: "{rangeShort}", validNote: "{days}-DAY ONLY", footer: "BATCH EXCLUSIVE" },
      helpPill: { enabled: true, text: "We personally help you make your first sales" },
      countdown: { enabled: true, label: "Offer closes {endsOn} at midnight (IST)" },
      validity: { enabled: true, text: "Offer valid from {startsOn} to {endsOn} (IST)" },
    },
    priceCard: {
      badge: "BATCH PACK",
      chip: "BATCH · BEST VALUE",
      title: "{credits} credits + {accessDays} days of software access",
      priceNote: "One-time + GST",
      bullets: [
        { icon: "✓", text: "**{credits}** of credits for client services" },
        { icon: "★", text: "**{accessDays} days** of full reseller software access" },
        { icon: "✓", text: "Unlimited client portals and white-label domain" },
        { icon: "✓", text: "Lead Finder, AI Creatives and the full marketing engine" },
        { icon: "₹", text: "Simple one-time payment — **{price} + GST**" },
      ],
      cta: "Claim This Offer",
      footnote: "Secure payment · Batch only · {rangeShort} only",
    },
    chips: { enabled: true, items: [{ label: "YOU PAY", value: "{price} + GST" }, { label: "YOU GET", value: "{credits} credits" }, { label: "ACCESS", value: "{accessDays} days" }] },
    divider: { enabled: true, text: "BATCH MEMBERS ONLY" },
    founder: {
      enabled: true,
      icon: "💚",
      pill: "FOUNDER'S PERSONAL COMMITMENT",
      title: "We Work With You Personally Until Your First 3 Sales",
      titleHighlights: ["Personally", "First 3 Sales"],
      body: "No bots. No support team. **We ourselves** will guide you: reviewing your pitches, helping you handle objections, and staying with you on WhatsApp until you close your **first sales**.",
      cards: [
        { icon: "📞", title: "Direct Access", text: "Reach us directly whenever you need help closing a deal" },
        { icon: "🎯", title: "Pitch Review", text: "We review your scripts and offers before you send them out" },
        { icon: "🚀", title: "Until 3 Sales", text: "We stay with you until you hit your first 3 sales, with no time limit" },
      ],
    },
    calculator: {
      enabled: true,
      eyebrow: "RUN THE NUMBERS",
      heading: "How Fast Do You **Get Your Money Back?**",
      title: "Your Income Calculator",
      sub: "Resell marketplace apps at {perSale}/sale",
      perSaleInr: 30000,
      minSales: 1,
      maxSales: 15,
      defaultSales: 3,
      recoverText: "At {sales} sales/month, you recover the {price} investment by **{month}**. Illustration only: not a promise of earnings.",
    },
    closing: {
      enabled: true,
      stamp: ["BATCH", "{endsShort}", "ONLY"],
      heading: "BATCH ONLY · **{days} DAYS**",
      body: "This offer is reserved **only for the batch** and valid only for purchases made on **{dateRange}**. Pay {price} and get **{credits} of credits** plus {accessDays} days of access. After {endsOn}, the offer closes.",
      tiles: [{ value: "{endsShort}", label: "Closes", tone: "second" }, { value: "{price}", label: "One Price", tone: "accent" }],
      cta: "Claim Your Offer Now",
    },
    final: {
      enabled: true,
      eyebrow: "ONE STEP AWAY",
      heading: "Reserve **Your Batch Plan**",
      icon: "✨",
      title: "Pay Securely & Get Activated",
      body: "Pay **{price} + GST**. You will receive **{credits} of credits** and **{accessDays} days of access**, activated right after payment.",
      cta: "Pay {total} Now",
      pill: "Batch members only · Valid {dateRange}",
    },
    footer: { text: "© Cluvex Platform · Batch only offer valid {dateRange}" },
    terms: { text: "Payments are processed securely. Prices shown are plus {gst} GST. Earnings examples are illustrations only and are not a promise of income." },
    upload: {
      eyebrow: "PAYMENT RECEIVED",
      heading: "Upload your payment screenshot",
      sub: "Your payment is received. A screenshot of it helps us match it quickly. This step is optional.",
      cardTitle: "Upload payment screenshot",
      boxHint: "Tap to add a screenshot of the payment",
      note: "Optional: a screenshot of the payment helps us match it quickly.",
      sendLabel: "Send screenshot",
      skipLabel: "Skip for now",
    },
    thanks: {
      enabled: true,
      icon: "🎉",
      eyebrow: "THANK YOU",
      heading: "You are in, {buyerName}!",
      sub: "Your payment of {total} is received. {credits} of credits and {accessDays} days of access are being added to your account.",
      steps: [
        { icon: "✅", title: "Payment received", text: "We have your payment of {total}." },
        { icon: "🔎", title: "We check it", text: "We match your payment and screenshot, usually within a few hours." },
        { icon: "🚀", title: "Your offer goes live", text: "The credits and access appear on your dashboard." },
      ],
      cta: "Go to the Apps Dashboard",
      ctaHref: "/apps",
      note: "Questions about your payment? Contact support and mention this offer.",
    },
  };
}

/** The copy of the reference "16 OCT BATCH" page (2 accounts + personal help), for the editor's "Load the reference text" button. Every amount and date is
 *  still a placeholder, so it follows the real price and dates; the batch name, the founder's name and "2 accounts" are text the admin edits. */
export function referenceContent(): OfferContent {
  const d = defaultContent();
  const stamp = (color: "accent" | "second" | "third") => ({ line1: "BATCH", line2: "16 OCT", line3: "ONLY", color });
  return cleanOfferContent({
    ...d,
    topBar: { enabled: true, icon: "🎟", text: "16 OCT BATCH ONLY OFFER · {days}-DAY ONLY | Valid only on {dateRange}" },
    marquee: { items: ["{days}-DAY OFFER · {price}", "16 OCT BATCH ONLY", "VALID {rangeShort}", "MEMBERS EXCLUSIVE", "2 ACCOUNTS · {price}"] },
    stamps: { enabled: true, items: [stamp("accent"), stamp("third"), stamp("second"), stamp("accent")] },
    hero: {
      pill: "16 OCT BATCH EXCLUSIVE · {days} DAYS ONLY · {rangeShort}",
      kicker: "Reserved only for our 16 October batch",
      headline: ["PAY {price}.", "GET 2 ACCOUNTS."],
      sub: "Pay once **{price} + GST** and get **2 full accounts**, plus Mr. Kalki will personally help you make your first sales. Only for members of the **16 October batch**, on **{dateRange}**.",
      ticket: { enabled: true, label: "MEMBERS-ONLY PASS", big: "16 OCT", validLabel: "VALID", validValue: "{rangeShort}", validNote: "{days}-DAY ONLY", footer: "BATCH EXCLUSIVE" },
      helpPill: { enabled: true, text: "Mr. Kalki personally helps you make your first sales" },
      countdown: { enabled: true, label: "Offer closes {endsOn} at midnight (IST)" },
      validity: { enabled: true, text: "Offer valid from {startsOn} to {endsOn} (IST)" },
    },
    priceCard: {
      badge: "2 ACCOUNTS PACK",
      chip: "16 OCT BATCH · BEST VALUE",
      title: "2 Accounts + Personal Help to Your First Sales",
      priceNote: "One-time + GST",
      bullets: [
        { icon: "👥", text: "**2 full accounts**, for you or a partner" },
        { icon: "🤝", text: "**Mr. Kalki personally helps you** make your first sales" },
        { icon: "✓", text: "All current + **all future tools** included" },
        { icon: "★", text: "Full reselling rights: keep 100% of earnings" },
        { icon: "₹", text: "Simple one-time payment — **{price} + GST**" },
      ],
      cta: "Claim This Offer",
      footnote: "Secure payment via Razorpay · 16 Oct Batch · {rangeShort} only",
    },
    chips: { enabled: true, items: [{ label: "YOU PAY", value: "{price} + GST" }, { label: "YOU GET", value: "2 Accounts" }, { label: "BONUS", value: "Personal Help to First Sales" }] },
    divider: { enabled: true, text: "16 OCT BATCH MEMBERS ONLY" },
    founder: {
      enabled: true,
      icon: "💚",
      pill: "FOUNDER'S PERSONAL COMMITMENT",
      title: "Mr. Kalki Will Work With You Personally Until Your First 3 Sales",
      titleHighlights: ["Mr. Kalki", "First 3 Sales"],
      body: "No bots. No support team. **Mr. Kalki himself** will guide you: reviewing your pitches, helping you handle objections, and staying with you on WhatsApp until you close your **3 sales**.",
      cards: [
        { icon: "📞", title: "Direct Access", text: "Reach Mr. Kalki directly whenever you need help closing a deal" },
        { icon: "🎯", title: "Pitch Review", text: "He reviews your scripts and offers before you send them out" },
        { icon: "🚀", title: "Until 3 Sales", text: "He stays with you until you hit your first 3 sales, with no time limit" },
      ],
    },
    calculator: { ...d.calculator, recoverText: "At {sales} sales/month, you recover the {price} investment by **{month}**. Everything after is 100% profit." },
    closing: {
      enabled: true,
      stamp: ["BATCH", "16 OCT", "ONLY"],
      heading: "16 OCT BATCH ONLY · **{days} DAYS**",
      body: "This offer is reserved **only for the 16 October batch** and valid only for purchases made on **{dateRange}**. Pay {price}, get **2 accounts** and personal help to make your first sales. After {endsOn}, the offer closes.",
      tiles: [{ value: "{endsShort}", label: "Closes", tone: "second" }, { value: "2 ACCOUNTS", label: "One Price", tone: "accent" }],
      cta: "Claim Your Offer Now",
    },
    final: {
      enabled: true,
      eyebrow: "ONE STEP AWAY",
      heading: "Reserve **Your Batch Plan**",
      icon: "✨",
      title: "Pay Securely & Get Activated",
      body: "Pay **{price} + GST**. You will receive **2 accounts** and personal help to make your first sales. We will activate your accounts right after payment.",
      cta: "Pay {price} + GST Now",
      pill: "16 Oct Batch members only · Valid {dateRange}",
    },
    footer: { text: "© Cluvex Platform · 16 Oct Batch only offer valid {dateRange}" },
    thanks: { ...d.thanks, sub: "Your payment of {total} is received. Your 2 accounts are being set up, and Mr. Kalki will help you make your first sales." },
  });
}

// ── Placeholders ─────────────────────────────────────────────────────────────

export interface PlaceholderInput {
  pricing: ResellerOffer["pricing"];
  startsAt: number;
  endsAt: number;
  audience?: ResellerOffer["audience"];
  seatsLeft?: number;
  buyerName?: string;
}

const IST_MS = 5.5 * 3_600_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const inr = (n: number): string => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st, 22nd, 23rd. */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

const ist = (t: number) => { const d = new Date(t + IST_MS); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }; };
const dayNo = (t: number) => Math.floor((t + IST_MS) / 86_400_000);

/** Every placeholder and its text. Dates are Indian time, so "21st Nov" is what an Indian reseller sees whatever the server's clock zone. */
export function placeholderValues(i: PlaceholderInput): Record<string, string> {
  const s = ist(i.startsAt), e = ist(i.endsAt - 1);
  const first = dayNo(i.startsAt), last = dayNo(i.endsAt - 1);
  const days = Math.max(1, last - first + 1);
  const short = (x: { m: number; d: number }) => `${ordinal(x.d)} ${MONTHS[x.m].slice(0, 3)}`;
  let range: string;
  if (days <= 6) {
    const list = Array.from({ length: days }, (_, k) => ist((first + k) * 86_400_000 - IST_MS + 1));
    const sameMonth = list.every((x) => x.m === list[0].m);
    if (sameMonth) {
      const nums = list.map((x) => ordinal(x.d));
      range = `${nums.length > 1 ? `${nums.slice(0, -1).join(", ")} & ${nums[nums.length - 1]}` : nums[0]} ${MONTHS[list[0].m]}`;
    } else range = `${short(s)} to ${short(e)}`;
  } else range = `${short(s)} to ${short(e)}`;
  const base = i.pricing.basePriceInr, gstPct = i.pricing.gstPercent;
  return {
    rangeShort: days > 1 ? (s.m === e.m ? `${s.d}-${e.d} ${MONTHS[e.m].slice(0, 3).toUpperCase()}` : `${s.d} ${MONTHS[s.m].slice(0, 3).toUpperCase()}-${e.d} ${MONTHS[e.m].slice(0, 3).toUpperCase()}`) : `${e.d} ${MONTHS[e.m].slice(0, 3).toUpperCase()}`,
    price: inr(base), total: inr(base * (1 + gstPct / 100)), gst: `${gstPct}%`,
    credits: inr(i.pricing.creditsGrant), accessDays: String(i.pricing.accessDays),
    startsOn: short(s), endsOn: short(e), dateRange: range, days: String(days), endsShort: `${e.d} ${MONTHS[e.m].slice(0, 3).toUpperCase()}`,
    batch: i.audience?.type === "tags" && i.audience.tags[0] ? i.audience.tags[0] : "",
    seatsLeft: i.seatsLeft != null ? String(i.seatsLeft) : "", buyerName: i.buyerName?.trim() || "there",
  };
}

export const PLACEHOLDER_KEYS = ["price", "total", "gst", "credits", "accessDays", "startsOn", "endsOn", "dateRange", "rangeShort", "days", "endsShort", "batch", "seatsLeft", "buyerName"] as const;

/** Fills {placeholders} in a text. A name it does not know is left as written, so a typo is visible rather than silently empty. */
export function fillPlaceholders(text: string, values: Record<string, string>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (m, k: string) => (k in values ? values[k] : m));
}

/** The whole page copy with every placeholder filled. */
export function renderOfferContent(content: OfferContent, input: PlaceholderInput): OfferContent {
  const values = placeholderValues(input);
  const walk = (v: unknown): unknown => (typeof v === "string" ? fillPlaceholders(v, values) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
  return walk(content) as OfferContent;
}

/** A typed amount (for example "₹59,000") that is not the real price, so the editor can warn: the real numbers come from {price}. */
export function strayAmounts(text: string, pricing: ResellerOffer["pricing"]): string[] {
  const real = new Set([pricing.basePriceInr, Math.round(pricing.basePriceInr * (1 + pricing.gstPercent / 100)), pricing.creditsGrant]);
  const out: string[] = [];
  for (const m of text.matchAll(/₹\s?([\d,]+)/g)) { const n = Number(m[1].replace(/,/g, "")); if (n && !real.has(n)) out.push(m[0].trim()); }
  return out;
}

// ── Text markup: only **bold** ───────────────────────────────────────────────

export interface RichPart { text: string; bold: boolean }

/** Splits "a **b** c" into parts. No HTML is ever produced: the page puts each part in a text node. */
export function parseRich(text: string): RichPart[] {
  const out: RichPart[] = [];
  text.split("**").forEach((chunk, i) => { if (chunk) out.push({ text: chunk, bold: i % 2 === 1 }); });
  return out;
}

// ── Cleaning ─────────────────────────────────────────────────────────────────

const MAX_LIST = 12;
function limitFor(path: string): number {
  if (/^hero\.headline/.test(path)) return 40;
  if (path === "hero.sub") return 220;
  if (path === "thanks.sub" || path === "upload.sub") return 400;
  if (/(^|\.)body$/.test(path) || path === "terms.text") return path === "terms.text" ? 1500 : 600;
  return 160;
}
const clipText = (s: string, n: number): string => s.replace(/[<>]/g, "").replace(/\u0000/g, "").slice(0, n);

function clean(value: unknown, tpl: unknown, path: string): unknown {
  if (typeof tpl === "string") return typeof value === "string" ? clipText(value, limitFor(path)) : tpl;
  if (typeof tpl === "boolean") return typeof value === "boolean" ? value : tpl;
  if (typeof tpl === "number") return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(10_000_000, value)) : tpl;
  if (Array.isArray(tpl)) {
    if (!Array.isArray(value)) return tpl;
    const proto = tpl[0];
    // A fixed-size tuple (the headline lines, the closing stamp) keeps its length; a list is cleaned item by item.
    if (path === "hero.headline" || path === "closing.stamp") return tpl.map((t, i) => clean(value[i], t, `${path}.${i}`));
    if (proto === undefined) return value.filter((x): x is string => typeof x === "string").slice(0, MAX_LIST).map((x) => clipText(x, limitFor(path)));
    return value.slice(0, MAX_LIST).map((x, i) => clean(x, proto, `${path}.${i}`));
  }
  if (tpl && typeof tpl === "object") {
    const src = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
    return Object.fromEntries(Object.entries(tpl as Record<string, unknown>).map(([k, t]) => [k, clean(src[k], t, path ? `${path}.${k}` : k)]));
  }
  return tpl;
}

/** Page copy from untrusted input: every field has the shape and length it must have; what is missing takes the default. */
export function cleanOfferContent(raw: unknown): OfferContent {
  const out = clean(raw && typeof raw === "object" ? raw : {}, defaultContent(), "") as OfferContent;
  // The thank-you button can only lead to a page on this site: a path that starts with one slash. Anything else becomes the dashboard.
  if (!/^\/(?!\/)[A-Za-z0-9\-._~/?=&%#]*$/.test(out.thanks.ctaHref)) out.thanks.ctaHref = "/apps";
  return out;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** An offer saved with the earlier flat copy (badgeText, headline, highlights, founderCommitment ...) is read into the sections, so nothing written is lost. */
export function upgradeContent(raw: unknown): OfferContent {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if ("topBar" in o || "hero" in o) return cleanOfferContent(o);
  const d = defaultContent();
  const fc = (o.founderCommitment ?? {}) as Record<string, unknown>;
  const calc = (o.calculator ?? {}) as Record<string, unknown>;
  const items = Array.isArray(fc.items) ? (fc.items as Record<string, unknown>[]) : [];
  const merged = {
    ...d,
    topBar: { ...d.topBar, text: str(o.topBannerText) || d.topBar.text },
    hero: {
      ...d.hero, pill: str(o.badgeText) || d.hero.pill, headline: [str(o.headline) || d.hero.headline[0], d.hero.headline[1]] as [string, string], sub: str(o.subheadline) || d.hero.sub,
      ticket: { ...d.hero.ticket, label: str(o.ticketLabel) || d.hero.ticket.label, big: str(o.ticketDateText) || d.hero.ticket.big, validNote: str(o.ticketSubtitle) || d.hero.ticket.validNote },
    },
    priceCard: { ...d.priceCard, cta: str(o.ctaText) || d.priceCard.cta, bullets: Array.isArray(o.highlights) && o.highlights.length ? (o.highlights as unknown[]).map((t) => ({ icon: "✓", text: str(t) })) : d.priceCard.bullets },
    founder: {
      ...d.founder, enabled: fc.enabled !== false, title: str(fc.title) || d.founder.title, titleHighlights: fc.title ? [] : d.founder.titleHighlights, body: str(fc.subtitle) || d.founder.body,
      cards: items.length ? items.map((it) => ({ icon: ({ phone: "📱", chat: "💬", eye: "👁" } as Record<string, string>)[str(it.icon)] ?? "⭐", title: str(it.title), text: str(it.description) })) : d.founder.cards,
    },
    calculator: { ...d.calculator, enabled: calc.enabled !== false, heading: str(calc.heading) || d.calculator.heading, sub: str(calc.subtext) || d.calculator.sub, defaultSales: Number(calc.defaultClients) || d.calculator.defaultSales, perSaleInr: Number(calc.avgPricePerClient) || d.calculator.perSaleInr },
    closing: { ...d.closing, body: str(o.urgencyNote) || d.closing.body },
  };
  return cleanOfferContent(merged);
}
