// The ranking copy kit: for one money keyword, ready-to-use options for the page title, headline, sub-headline, meta title, meta description and the other
// on-page parameters that affect ranking (URL, image alt text, share text, question headings, FAQ questions, schema type, link anchors, button text).
// Pure and deterministic. Every option is built only from the inputs and the owner's facts: a price or a proof point appears only if it was given, and no
// superlative ("best", "No. 1", "trusted") is ever added. Each option is measured against its limit and for the search phrase, so weak ones say so.

import { mentions, parseFacts } from "../content/build";

export type KitKind = "service" | "local" | "guide" | "comparison";
export const KIT_KINDS: readonly KitKind[] = ["service", "local", "guide", "comparison"];

export interface KitInput { keyword: string; business: string; city: string; audience: string; kind: KitKind; facts: string[]; phone: string; email: string; questions: string[] }
export interface Option { text: string; length: number; limit: number; status: "good" | "short" | "long"; keyword: boolean; note: string }
export interface Field { id: string; label: string; why: string; limit: number | null; min: number | null; options: Option[]; needs: string }
export interface RankKit { fields: Field[]; schema: { type: string; why: string }; notes: string[] }

const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/[\s,;:|-]+\S*$/, "").replace(/[\s,;:|-]+$/, "")}…`);
const clean = (s: string): string => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
const sentence = (s: string): string => { const t = clean(s).replace(/[.!?;:,\s]+$/, ""); return t ? `${cap(t)}.` : ""; };
const first = (s: string): string => (clean(s).split(/(?<=[.!?])\s+/)[0] ?? "").replace(/[.!?]+$/, "");
/** The money part of a price fact: "from 4,500 rupees" out of "price: from 4,500 rupees for front teeth". Only what the fact itself states. */
const priceOf = (s: string): string => /((?:from\s+)?(?:₹|rs\.?|\$|€|£)\s*\d[\d,.]*(?:\s*(?:rupees|dollars|euros|pounds|usd|inr|eur|gbp))?|(?:from\s+)?\d[\d,.]*\s*(?:rupees|dollars|euros|pounds|usd|inr|eur|gbp))/i.exec(s)?.[1].trim() ?? "";

function opt(text: string, o: { kw: string; limit: number; min: number | null }): Option {
  const t = clean(text);
  const length = t.length;
  const keyword = mentions(t, o.kw);
  const status: Option["status"] = length > o.limit ? "long" : o.min !== null && length < o.min ? "short" : "good";
  const note = status === "long" ? `${length - o.limit} characters too long` : status === "short" ? `${o.min! - length} characters short of ${o.min}` : "";
  return { text: t, length, limit: o.limit, status, keyword, note: note || (!keyword && o.limit < 400 ? "Does not name the search phrase" : "") };
}
const uniq = (xs: string[]): string[] => xs.filter((x, i) => x && xs.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);

function field(id: string, label: string, why: string, texts: string[], o: { kw: string; limit: number | null; min?: number | null; sort?: boolean }, needs = ""): Field {
  const limit = o.limit ?? 400, min = o.min ?? null;
  const options = uniq(texts.filter(Boolean)).map((t) => opt(t, { kw: o.kw, limit, min })).sort((a, b) => (o.sort === false ? 0 : Number(b.status === "good" && b.keyword) - Number(a.status === "good" && a.keyword)));
  return { id, label, why, limit: o.limit, min, options, needs: options.length ? "" : needs };
}

export function buildRankKit(i: KitInput): RankKit {
  const kw = clean(i.keyword).toLowerCase(), K = cap(kw), biz = clean(i.business), city = clean(i.city), aud = clean(i.audience);
  const f = parseFacts(i.facts);
  const inCity = city ? ` in ${city}` : "";
  const price = f.price[0] ? priceOf(f.price[0]) : "";
  const proof = f.proof[0] ? first(f.proof[0]) : "";
  const about = f.definition[0] ? first(f.definition[0]) : f.about[0] ? first(f.about[0]) : "";
  const include = f.include[0] ? first(f.include[0]) : "";
  const hasSteps = f.step.length > 0;
  const call = i.phone ? `Call ${i.phone}.` : i.email ? `Email ${i.email}.` : "";
  const notes: string[] = [];
  if (!f.price.length) notes.push("Add a price (for example: price: from 4,500) to get titles and descriptions that show it. Searchers click prices.");
  if (!f.proof.length) notes.push("Add one proof point (for example: proof: 12 years in business) to get proof-led headlines.");
  if (!city && i.kind === "local") notes.push("A local page needs a city.");

  // Meta title: the title tag, 30 to 60 characters, search phrase first, business last.
  const metaTitle = field("meta-title", "Meta title (title tag)", "The headline of your result in Google and the tab of the browser. The search phrase near the start and 30 to 60 characters is the shape that fits.", [
    `${K}${inCity} | ${biz}`,
    price ? `${K}${inCity}: ${price} | ${biz}` : "",
    hasSteps ? `${K}${inCity}: How It Works | ${biz}` : "",
    f.price.length ? `${K}${inCity}: Cost and Process | ${biz}` : `${K}${inCity}: What to Know | ${biz}`,
    `${biz}: ${K}${inCity}`,
  ].map((t) => cut(t, 60)), { kw, limit: 60, min: 30 });

  const metaDescription = field("meta-description", "Meta description", "The text under your result. It does not rank by itself, but a clear one that names the search and gives a reason to click raises clicks. 70 to 155 characters.", [
    [`${biz} offers ${kw}${aud ? ` for ${aud}` : ""}${inCity}.`, price && `Prices ${price.toLowerCase().startsWith("from") ? price : `from ${price}`}.`, proof && `${sentence(proof)}`, call].filter(Boolean).join(" "),
    [`${K}${inCity} from ${biz}.`, about && sentence(about), include && `Includes ${include.toLowerCase().replace(/[.]+$/, "")}.`, call].filter(Boolean).join(" "),
    [`Looking for ${kw}${inCity}?`, `${biz} explains what it involves${f.price.length ? ", what it costs" : ""}${hasSteps ? " and how it works" : ""}.`, call].filter(Boolean).join(" "),
  ].map((t) => cut(t, 155)), { kw, limit: 155, min: 70 });

  const pageTitle = field("title", "Page title (main heading, H1)", "One H1 per page that says what the page is about. Match the search phrase; do not repeat the meta title word for word.", [
    `${K}${inCity}`,
    biz ? `${K}${inCity} by ${biz}` : "",
    i.kind === "guide" ? `${K}: A Complete Guide${inCity}` : i.kind === "comparison" ? `${K}: How to Choose` : `${K}: What It Is, What It Costs${inCity ? `, Where${inCity}` : ""}`.replace(/, Where in/, ", In"),
    `What Is ${K}${i.kind === "local" ? inCity : ""}?`,
  ].map((t) => cut(t, 70)), { kw, limit: 70, min: 15 });

  const headline = field("headline", "Headline (hero, above the fold)", "The first big words a visitor reads. State the offer plainly; if you have a real price or proof, lead with it.", [
    `${K}${inCity}`,
    price ? `${K}${inCity}, ${price.toLowerCase().startsWith("from") ? price : `from ${price}`}` : "",
    proof ? `${cut(proof, 60)}: ${kw}${inCity}` : "",
    `${biz}: ${kw}${inCity}`,
    i.phone ? `${K}${inCity}. Call ${i.phone}` : "",
  ].map((t) => cut(t, 80)), { kw, limit: 80, min: 15 });

  const subHeadline = field("sub-headline", "Sub-headline", "One line under the headline that says who it is for and what they get, and repeats the search phrase in other words.", [
    `${biz} offers ${kw}${aud ? ` for ${aud}` : ""}${inCity}.`,
    about ? sentence(about) : "",
    include ? `Includes ${include.toLowerCase().replace(/[.]+$/, "")}.` : "",
    [proof && sentence(proof), call].filter(Boolean).join(" "),
    hasSteps ? `${f.step.length} clear steps from first call to finished work.` : "",
  ].map((t) => cut(t, 140)), { kw, limit: 140, min: 20 });

  const slug = field("slug", "URL slug", "Short, readable and made of the search phrase. Change it only on a new page, or add a redirect from the old one.", uniq([
    `${kw} ${city}`, kw, `${kw} ${city} ${biz}`,
  ].map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60))), { kw, limit: 60, min: 3 });
  slug.options.forEach((o) => { o.keyword = mentions(o.text.replace(/-/g, " "), kw); if (o.keyword && o.note.startsWith("Does not")) o.note = ""; });

  const alt = field("image-alt", "Image alt text", "Describes the picture for people who cannot see it and for search. Say what the image shows; do not stuff the phrase. Replace with what is really in each photo.", [
    `${biz} ${kw}${inCity}`, `${K}${inCity} at ${biz}`, i.kind === "guide" ? `Diagram or example of ${kw}` : `${biz} team providing ${kw}`,
  ].map((t) => cut(t, 120)), { kw, limit: 125, min: 5 });

  const og = field("og-title", "Share title and text (Open Graph)", "What shows when the page is shared on WhatsApp, Facebook or LinkedIn. A reason to click, not only the keyword.", [
    cut(`${K}${inCity}: ${biz}`, 70), price ? cut(`${K}${inCity} ${price.toLowerCase().startsWith("from") ? price : `from ${price}`}`, 70) : "", cut(`${K}${inCity}. ${call || `Ask ${biz}.`}`, 70),
  ], { kw, limit: 70, min: 15 });

  const outline = field("headings", "Section headings (H2) written as questions", "Headings that are the question a customer asks, each answered in its first sentence, are the shape AI answers and featured snippets quote.", [
    `What is ${kw}?`, `How much does ${kw} cost${inCity}?`, hasSteps || i.kind !== "comparison" ? `How does ${kw} work?` : `How do you choose between ${kw} options?`,
    `What does ${kw} include at ${biz}?`, `Why choose ${biz}${inCity}?`, ...(aud ? [`Is ${kw} right for ${aud}?`] : []), ...(city ? [`Where does ${biz} offer ${kw} in ${city}?`] : []),
  ].map((t) => cut(t, 90)), { kw, limit: 90, min: 10 });

  const faq = field("faq", "FAQ questions to answer on the page", "Questions customers really ask. Answer each in one or two sentences from your own facts; the guide marks any you cannot answer yet.", uniq([
    ...i.questions.map((q) => clean(q)).filter(Boolean).map((q) => (q.endsWith("?") ? q : `${q}?`)),
    `How much does ${kw} cost${inCity}?`, `How long does ${kw} take?`, `Is ${kw} worth it?`, `What should I ask before booking ${kw}${inCity}?`, `Does ${biz} offer ${kw}${inCity}?`,
  ]).slice(0, 10), { kw, limit: 120, min: 10, sort: false });

  const anchors = field("anchors", "Link text for links to this page", "How other pages of your site should link here: words that describe the page, never 'click here'. Vary them.", [
    `${kw}${inCity}`, `${kw} cost`, `learn about ${kw}`, `${biz}'s ${kw} service`, `how ${kw} works`,
  ], { kw, limit: 60, min: 3 });

  const cta = field("cta", "Button text", "Word the button as the action. One main action per page, near the top and again after the answer.", uniq([
    i.phone ? `Call ${i.phone}` : "", i.kind === "guide" ? `Talk to ${biz}` : "Get a quote", i.kind === "local" ? "Book a visit" : "Book a consultation", i.email ? "Email us" : "", "Contact us",
  ]), { kw: "", limit: 30, min: 3 });

  const schema = i.kind === "local" ? { type: "LocalBusiness", why: "A business that serves customers in a place. Add the address, phone, hours and profile links, and keep them identical to your Google Business Profile." }
    : i.kind === "guide" ? { type: "Article", why: "A guide or article. Add the author, publish date and last-updated date." }
    : i.kind === "comparison" ? { type: "Article", why: "A comparison. Mark it as an Article with author and dates; add a table the page really shows." }
    : { type: "Service", why: "A service you provide. Add the provider (Organization), the area served and, only if you publish one, the price." };

  const fields = [metaTitle, metaDescription, pageTitle, headline, subHeadline, slug, alt, og, outline, faq, anchors, cta];
  fields.forEach((x) => { if (!x.options.length) x.needs = x.needs || "More details are needed."; });
  return { fields, schema, notes };
}

/** The picked option of each field as a Markdown sheet to hand to a client or paste into a brief. */
export function kitMarkdown(host: string, i: KitInput, k: RankKit, picks: Record<string, string>, date = new Date().toISOString().slice(0, 10)): string {
  const out = [`# Ranking copy: ${i.keyword}${host ? ` (${host})` : ""}`, "", `Built ${date}. Only your facts were used; check every line before publishing.`, ""];
  for (const f of k.fields) {
    const chosen = picks[f.id] ?? f.options[0]?.text;
    out.push(`## ${f.label}`, "", chosen ? chosen : `Needs more details: ${f.needs}`, "");
    const rest = f.options.filter((o) => o.text !== chosen).slice(0, 3);
    if (rest.length) out.push("Other options:", ...rest.map((o) => `- ${o.text}`), "");
  }
  out.push(`## Structured data`, "", `Use ${k.schema.type}: ${k.schema.why}`, "");
  return out.join("\n");
}
