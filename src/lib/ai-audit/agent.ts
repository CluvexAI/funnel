// The AI agent behind an audit. It is given the measured facts (website checks, Google rating and reviews, the nearby competitors
// and the scores computed in local.ts) and writes: the findings in plain business language, one line per competitor, the pitch
// scripts (WhatsApp, call, email) and a short proposal. Claude when ANTHROPIC_API_KEY is set; otherwise a built-in writer that
// uses the same facts, so an audit always completes. The model never sees raw pages and never invents numbers: its text is
// clamped and shown as plain text.

import { connectorAllowed } from "@/lib/agents/runtime";
import { openAgentCall, type AgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import type { BusinessInput, Finding, Scores } from "./analyze";
import { gradeFor } from "./analyze";
import { fameLabel, inr, type Competitor, type LocalFinding, type Metrics, type Scripts } from "./local";
import { reviewHealth, type Signals } from "./signals";
import type { DeepAudit } from "./deep";
import { profileFor } from "./profiles";

export interface AgentInput {
  /** The deep website/GBP audit, so the AI writes about what was actually found. */
  deep?: DeepAudit;
  business: BusinessInput;
  scores: Scores;
  findings: Finding[];
  metrics: Metrics;
  fame: number;
  competitors: Competitor[];
  loss: { monthly: number };
  signals: Signals;
  /** Who the messages are from, e.g. "Kalki from Cluvex Digital Solutions". */
  sender: string;
}

/** One short written analysis for each part of the report. */
export interface SectionNotes { reviews: string; rankings: string; social: string; visitors: string; /** The website in Google; empty when there is no website data. */ seo: string }

export interface AgentOutput {
  localFindings: LocalFinding[];
  sectionNotes: SectionNotes;
  /** Same order as `competitors`. */
  insights: string[];
  scripts: Scripts;
  proposal: string;
  summary: string;
  topOpportunities: string[];
  engine: "opencode" | "claude" | "builtin";
  /** Why the AI could not be used (out of funds, rate limit...), when a key is set but the call failed. Shown to the reseller only. */
  aiProblem?: string;
}

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-5";
const clamp = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n) : "");
const kind = (b: BusinessInput) => (b.category ? b.category.toLowerCase() : "business");
const where = (b: BusinessInput) => (b.city ? ` in ${b.city}` : "");

// ─── what matters for this kind of business ──────────────────────────────────

/** The few things that decide whether a customer picks this kind of business, so the analysis fits the trade. */
export const typeGuidance = (category: string): string => profileFor(category).guidance;

const fmtN = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-IN"));

/** Short plain-language notes for the four signal sections, from the measured data only. */
export function builtinNotes(i: AgentInput): SectionNotes {
  const { signals: sg, business: b, competitors } = i;
  const gbp = sg.gbp;
  const health = reviewHealth(gbp?.histogram ?? null);
  const rivalAvg = competitors.length ? Math.round(competitors.reduce((t, c) => t + (c.reviews ?? 0), 0) / competitors.length) : null;
  const reviews = !gbp?.found && b.reviews == null
    ? "We could not read this business's Google profile, so reviews could not be checked."
    : [
        `${fmtN(gbp?.reviews ?? b.reviews)} Google reviews${gbp?.rating ?? b.rating ? `, rated ${gbp?.rating ?? b.rating}` : ""}.`,
        health ? `${health.positive}% are 4-5 stars and ${health.negative}% are 1-2 stars.` : "",
        gbp?.recent[0] ? `Latest review: ${gbp.recent[0].when || "recent"}.` : "",
        rivalAvg != null ? `Nearby competitors average ${fmtN(rivalAvg)} reviews.` : "",
      ].filter(Boolean).join(" ");

  const ranks = sg.ranks ?? [];
  const seen = ranks.filter((r) => r.position);
  const best = [...seen].sort((a, c) => (a.position ?? 99) - (c.position ?? 99))[0];
  const rankings = ranks.length === 0
    ? "Google Maps rankings could not be measured for this business."
    : seen.length === 0
      ? `Not found in the top ${ranks[0].total || "results"} of any of the ${ranks.length} searches customers use (${ranks.map((r) => `"${r.keyword}"`).slice(0, 2).join(", ")}…). Customers searching these words see other businesses first.`
      : `Appears in ${seen.length} of ${ranks.length} customer searches. Best position: #${best.position} for "${best.keyword}".${seen.length < ranks.length ? ` Missing from ${ranks.length - seen.length}.` : ""}`;

  const social = sg.social ?? [];
  const man = sg.manual;
  const socialNote = social.length === 0 && !man?.instagramFollowers && !man?.facebookFollowers
    ? "No Facebook, Instagram or other social profile was found linked from the business's listing or website, so customers cannot follow or message it there."
    : [
        social.map((x) => `${x.network[0].toUpperCase()}${x.network.slice(1)}${x.followers != null ? ` ${fmtN(x.followers)} followers` : " (follower count not public)"}`).join(", "),
        man?.instagramFollowers ? `Owner reports ${fmtN(man.instagramFollowers)} Instagram followers.` : "",
        man?.facebookFollowers ? `Owner reports ${fmtN(man.facebookFollowers)} Facebook followers.` : "",
      ].filter(Boolean).join(". ") + ".";

  const visitors = man?.monthlyVisitors || man?.viralPostUrl || man?.viralPostReach
    ? [
        man.monthlyVisitors ? `The owner reports about ${fmtN(man.monthlyVisitors)} visitors a month.` : "",
        man.viralPostReach ? `Best post reached ${fmtN(man.viralPostReach)} people.` : "",
        man.notes ?? "",
      ].filter(Boolean).join(" ")
    : "Monthly visitors and viral posts can't be measured from outside. Ask the owner for their Google Analytics or Facebook/Instagram Insights numbers and add them to this report.";
  const seo = sg.seo;
  const seoNote = !seo || (seo.totalKeywords == null && seo.domainStrength == null && seo.backlinks == null)
    ? ""
    : [
        seo.totalKeywords != null ? (seo.totalKeywords === 0 ? `${seo.domain} does not rank in Google for any keyword.` : `${seo.domain} ranks in Google for ${fmtN(seo.totalKeywords)} keyword${seo.totalKeywords === 1 ? "" : "s"}${seo.inTop10 != null ? `, ${fmtN(seo.inTop10)} of them on page one` : ""}.`) : "",
        seo.top[0] ? `Best: "${seo.top[0].keyword}" at position ${seo.top[0].position}.` : "",
        seo.domainStrength != null ? `Domain strength is ${seo.domainStrength}/100${seo.referringDomains != null ? ` from ${fmtN(seo.referringDomains)} linking websites` : ""}.` : "",
      ].filter(Boolean).join(" ");
  return { reviews, rankings, social: socialNote, visitors, seo: seoNote };
}

// ─── the built-in writer ─────────────────────────────────────────────────────

export function builtinAgent(i: AgentInput): AgentOutput {
  const { business: b, competitors, fame } = i;
  const out: LocalFinding[] = [];
  const better = competitors.filter((c) => (c.reviews ?? 0) > (b.reviews ?? 0));
  const topComp = [...competitors].sort((a, c) => (c.reviews ?? 0) - (a.reviews ?? 0))[0];

  if (!b.website) {
    out.push({ severity: "critical", title: "No destination for local discovery", detail: `${b.name} has no website or portal showcasing its ${kind(b)} offer, location and how to get in touch. People searching${where(b)} compare the options that have a page, and those win the choice first.` });
    out.push({ severity: "critical", title: "Nothing easy to share", detail: `A happy customer has no polished page to forward to friends on WhatsApp or post on social media. That stops a personal recommendation from spreading reliably.` });
  } else {
    for (const f of i.findings.filter((x) => x.severity === "critical").slice(0, 2)) out.push({ severity: "critical", title: f.title, detail: `${f.detail}${f.fix ? ` ${f.fix}` : ""}` });
  }
  if (topComp && (topComp.reviews ?? 0) > (b.reviews ?? 0)) {
    out.push({ severity: better.length >= 2 ? "critical" : "warning", title: "A review-count gap is costing attention", detail: `${b.name} has ${b.reviews ?? 0} Google reviews, while nearby ${topComp.name} has ${topComp.reviews}${better.length > 1 ? ` and ${better.length - 1} other${better.length > 2 ? "s" : ""} are ahead too` : ""}. People comparing options notice the deeper social proof first.` });
  }
  const higher = competitors.find((c) => c.rating != null && b.rating != null && c.rating > b.rating);
  if (higher) out.push({ severity: "warning", title: "Rating falls behind nearby rivals", detail: `${b.name} is rated ${b.rating}, while ${higher.name} shows ${higher.rating}. A steady, honest review-request flow after every happy visit can close that gap.` });
  const sg = i.signals;
  const ranks = (sg.ranks ?? []).filter((r) => r.total >= 10 || r.position); // short result lists prove nothing about absence
  if (ranks.length && ranks.every((r) => !r.position)) {
    out.push({ severity: "critical", title: "Not showing up when customers search", detail: `${b.name} did not appear in Google Maps results for any of ${ranks.length} searches a customer would type, such as "${ranks[0].keyword}". Those customers are being shown other businesses.` });
  } else if (ranks.length) {
    const lowRanked = ranks.filter((r) => !r.position || (r.position ?? 0) > 10);
    if (lowRanked.length >= ranks.length / 2) out.push({ severity: "warning", title: "Ranks low in local search", detail: `${b.name} is outside the top 10 for ${lowRanked.length} of ${ranks.length} customer searches. Most people never look past the first few results.` });
  }
  const health = reviewHealth(sg.gbp?.histogram ?? null);
  if (health && health.negative >= 15) out.push({ severity: "warning", title: "Too many unhappy reviews", detail: `${health.negative}% of Google reviews are 1-2 stars. Replying politely and asking happy customers to review would lift the overall impression.` });
  if (sg.seo && sg.seo.totalKeywords === 0) out.push({ severity: "warning", title: "Website does not appear in Google searches", detail: `${sg.seo.domain} is not ranking in Google for any keyword. People who search for what the business sells will not find the website.` });
  else if (sg.seo && sg.seo.domainStrength != null && sg.seo.domainStrength < 15) out.push({ severity: "note", title: "Website has little authority", detail: `The website's domain strength is ${sg.seo.domainStrength}/100 with ${fmtN(sg.seo.referringDomains)} other sites linking to it, so Google has few reasons to rank it above competitors.` });
  if (!(sg.social ?? []).length && !sg.manual?.instagramFollowers && !sg.manual?.facebookFollowers) out.push({ severity: "warning", title: "No social media to discover or follow", detail: `No Facebook or Instagram page is linked from the business's listing or website. A social presence gives happy customers something to share and a place to see offers.` });
  out.push({ severity: "warning", title: "No portal-led return visit or referral loop", detail: `There is no online offer, referral prompt or shareable deal page to encourage customers to come back or bring someone new. Rivals can win the next purchase when customers can't quickly find your offer.` });
  if (b.phone) out.push({ severity: "note", title: "Listed phone, but no digital journey", detail: `A phone number is available, but customers have no official page to check details before calling. A portal with WhatsApp enquiry links makes it easier to turn a local search or a shared recommendation into a customer.` });

  const insights = competitors.map((c) => {
    const parts: string[] = [];
    if ((c.reviews ?? 0) > (b.reviews ?? 0)) parts.push(`has ${c.reviews} reviews against ${b.reviews ?? 0}`);
    if (c.rating != null && b.rating != null && c.rating > b.rating) parts.push(`is rated ${c.rating} against ${b.rating}`);
    if (c.website && !b.website) parts.push("has a website while this business does not");
    return parts.length ? `${c.name} ${parts.join(", ")}, so it is easier for people to trust and find.` : `${c.name} is a similar local business; the gap here is small, so a clear online presence could tip the choice.`;
  });

  const top = out.filter((f) => f.severity !== "note").slice(0, 4).map((f) => f.title);
  const link = "{link}";
  return {
    localFindings: out.slice(0, 7),
    sectionNotes: builtinNotes(i),
    insights,
    scripts: {
      whatsapp: `Hi! This is ${i.sender}. I checked how ${b.name} shows up to customers searching${where(b)} and made a short report with ${out.length} quick wins. You can see it here: ${link}\nShall I explain how to fix them?`,
      call: `Opening: "Hello, is this the owner of ${b.name}? I'm ${i.sender}. I looked at how customers find ${kind(b)}s${where(b)}, and ${b.name} scores ${fame}/100 locally. I've sent you a short report.\"\nIf interested: walk through the top gap — ${top[0]?.toLowerCase() ?? "visibility"} — and offer a free 15-minute call.\nIf busy: "No problem — I'll WhatsApp the report; please look when free."`,
      email: `Subject: ${b.name}: ${out.length} quick wins for more local customers\n\nHello,\n\nI'm ${i.sender}. I reviewed how ${b.name} appears to customers${where(b)} and prepared a short report: ${link}\n\nIt shows where you stand against nearby ${kind(b)}s and what could bring you more customers. Happy to walk you through it.\n\nRegards,\n${i.sender}`,
    },
    proposal: `A simple customer portal for ${b.name}: a shareable page with the menu or services, offers and directions, WhatsApp enquiry buttons, a review-request flow and a refer-a-friend reward. It gives every happy customer something easy to forward and gives new customers a clear next step. Estimated opportunity: up to ${inr(i.loss.monthly)} a month.`,
    summary: `${b.name}${where(b)} scores ${fame}/100 locally (${fameLabel(fame).toLowerCase()}, grade ${gradeFor(i.scores.overall)} online). ${out[0] ? `The biggest gap: ${out[0].title.toLowerCase()}.` : ""}`,
    topOpportunities: top,
    engine: "builtin",
  };
}

// ─── the Claude agent ────────────────────────────────────────────────────────

function prompt(i: AgentInput) {
  const system =
    "You are a senior local-marketing consultant in India writing a digital audit for a local business owner. Be specific, plain-spoken, respectful and encouraging; no jargon. " +
    "Use ONLY the facts given: never invent numbers, competitors, prices or results. Write in simple English a shop owner understands. " +
    "Analyse the business as its trade demands (see tradeFocus): lead with what matters most for that kind of business. Use siteAudit (what was actually found on the website and Google profile) for findings and topOpportunities when present. " +
    'Reply with JSON only: {"findings":[{"severity":"critical"|"warning"|"note","title":string (max 8 words),"detail":string (max 45 words)}] (4-6 items, most serious first),' +
    '"sectionNotes":{"reviews":string,"rankings":string,"social":string,"visitors":string,"seo":string (empty string when websiteInGoogle is null)} (each max 45 words, plain language, from the given data only; if data for a part is missing say what is missing and how to get it, never guess numbers),' +
    '"insights":[string] (exactly one per competitor, in order, max 28 words each, comparing it with this business using the given numbers),' +
    '"scripts":{"whatsapp":string (max 60 words, friendly, must contain the literal text {link}),"call":string (max 110 words, opening line plus how to handle "busy" and "interested"),"email":string (subject line then body, max 120 words, must contain {link})},' +
    '"proposal":string (max 70 words: what a customer portal would fix for this business),"summary":string (max 55 words),"topOpportunities":[string] (3-5 concrete actions with the benefit)}.';
  const user = JSON.stringify({
    sender: i.sender,
    business: { name: i.business.name, category: i.business.category ?? null, city: i.business.city ?? null, hasWebsite: !!i.business.website, googleRating: i.business.rating ?? null, googleReviews: i.business.reviews ?? null, hasPhone: !!i.business.phone },
    localFameScore: i.fame,
    metrics: i.metrics,
    tradeFocus: typeGuidance(i.business.category ?? ""),
    googleProfile: i.signals.gbp ? { rating: i.signals.gbp.rating, reviews: i.signals.gbp.reviews, starSplit: i.signals.gbp.histogram, newestReviews: i.signals.gbp.recent.map((r) => ({ stars: r.rating, when: r.when })), hasHours: i.signals.gbp.hasHours, hasPhone: i.signals.gbp.hasPhone } : null,
    mapsRankings: (i.signals.ranks ?? []).map((r) => ({ search: r.keyword, position: r.position, resultsChecked: r.total })),
    websiteInGoogle: i.signals.seo ? { domain: i.signals.seo.domain, keywordsRanked: i.signals.seo.totalKeywords, onPageOne: i.signals.seo.inTop10, topKeywords: i.signals.seo.top.slice(0, 5), backlinks: i.signals.seo.backlinks, linkingWebsites: i.signals.seo.referringDomains, domainStrength: i.signals.seo.domainStrength } : null,
    socialProfiles: (i.signals.social ?? []).map((x) => ({ network: x.network, followers: x.followers, posts: x.posts, readable: x.readable ?? null, hasBio: x.bio ? true : x.readable ? false : null, linkedFromWebsite: x.foundOn.includes("website") })),
    ownerReportedFigures: i.signals.manual ?? null,
    competitors: i.competitors.map((c) => ({ name: c.name, rating: c.rating, reviews: c.reviews, hasWebsite: !!c.website, fame: c.fame, mapsPositions: c.ranks?.map((r) => r.position) })),
    websiteChecks: i.findings.filter((f) => f.severity !== "good").slice(0, 8).map((f) => ({ severity: f.severity, title: f.title, detail: f.detail })),
    siteAudit: i.deep ? { trade: i.deep.tradeLabel, scores: Object.fromEntries((Object.keys(i.deep.sections) as (keyof DeepAudit["sections"])[]).map((k) => [k, i.deep!.sections[k].score])), biggestProblems: (Object.keys(i.deep.sections) as (keyof DeepAudit["sections"])[]).flatMap((k) => i.deep!.sections[k].checks.filter((c) => c.status === "fail").slice(0, 2).map((c) => ({ area: k, problem: c.label, detail: c.detail }))).slice(0, 8) } : null,
    estimatedMonthlyOpportunityRupees: i.loss.monthly,
  });
  return { system, user };
}

const OPENCODE_URL = "https://opencode.ai/zen/v1/chat/completions";
const OPENCODE_MODEL = process.env.OPENCODE_MODEL?.trim() || "deepseek-v4.1-flash";

/** One request to a model. Returns the text, or the reason it could not answer (in words a reseller can act on). */
async function askModel(system: string, user: string, env: NodeJS.ProcessEnv, call: AgentCall): Promise<{ text: string; engine: "opencode" | "claude"; tokensIn?: number; tokensOut?: number; tags?: ReturnType<typeof runTags> } | { problem: string }> {
  const problems: string[] = [];
  const opencode = env.OPENCODE_API_KEY?.trim();
  if (opencode && connectorAllowed("ai-audit-agent", "llm")) {
    try {
      const res = await fetch(OPENCODE_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${opencode}` },
        body: JSON.stringify({ model: OPENCODE_MODEL, max_tokens: 3200, temperature: 0.4, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        signal: AbortSignal.timeout(90_000),
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } } | null;
      const text = body?.choices?.[0]?.message?.content;
      if (res.ok && typeof text === "string" && text.trim()) return { text, engine: "opencode" };
      problems.push(`OpenCode: ${body?.error?.message ?? `HTTP ${res.status}`}`);
    } catch { problems.push("OpenCode: could not be reached"); }
  }
  const claude = env === process.env ? agentApiKey("ai-audit-agent") : env.ANTHROPIC_API_KEY?.trim();
  // With the real environment the agent may also run on OmniRoute (backup, or alone when there is no Claude key); a test environment is used as given.
  if (env === process.env ? agentCanCall("ai-audit-agent") : !!claude) {
    try {
      const res = await modelFetch("ai-audit-agent", { budgetMs: 60_000 })(CLAUDE_API_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": claude ?? "", "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: call.model, max_tokens: call.maxTokens, system, messages: [{ role: "user", content: user }] }),
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) {
        const payload = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
        const text = (payload.content ?? []).filter((x) => x.type === "text").map((x) => x.text ?? "").join("");
        if (text.trim()) return { text, engine: "claude", tags: runTags(res), tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0 };
      }
      problems.push(`Claude: HTTP ${res.status}`);
    } catch { problems.push("Claude: could not be reached"); }
  }
  return { problem: problems.length ? problems.join(" · ") : "No AI service is set up (add OPENCODE_API_KEY on the server)." };
}

export async function runAgent(i: AgentInput, env: NodeJS.ProcessEnv = process.env): Promise<AgentOutput> {
  const builtin = builtinAgent(i);
  const { system: baseSystem, user } = prompt(i);
  // The administrator's additions (Admin > AI agents) are added to the built-in prompt; model and limit follow the published version.
  const call = openAgentCall("ai-audit-agent", { model: CLAUDE_MODEL, maxTokens: 2800 }, { task: i.business.name, action: "write_audit_report" });
  const label = i.business.name;
  if (call.stopped) {
    call.log({ input: label, output: "Stopped: this agent is paused, over its spend cap or gated.", ok: true, engine: "fallback", fallback: true });
    return { ...builtin, aiProblem: "The audit agent is paused or has reached its spend cap, so the built-in writer was used." };
  }
  const system = call.system(baseSystem);
  const started = Date.now();
  const got = await askModel(system, user, env, call);
  const usage = "problem" in got ? {} : { tokensIn: "tokensIn" in got ? got.tokensIn : 0, tokensOut: "tokensOut" in got ? got.tokensOut : 0, latencyMs: Date.now() - started };
  if ("problem" in got) {
    call.log({ input: label, output: got.problem, ok: false, engine: "fallback", fallback: true });
    return { ...builtin, aiProblem: got.problem };
  }
  const text = got.text;
  try {
    const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;

    const sev = new Set(["critical", "warning", "note"]);
    const findings: LocalFinding[] = (Array.isArray(j.findings) ? j.findings : []).flatMap((f) => {
      const o = f as Record<string, unknown>;
      const title = clamp(o.title, 90), detail = clamp(o.detail, 420);
      return title && detail && sev.has(String(o.severity)) ? [{ severity: o.severity as LocalFinding["severity"], title, detail }] : [];
    }).slice(0, 7);
    const sn = (j.sectionNotes ?? {}) as Record<string, unknown>;
    const notes = builtin.sectionNotes;
    const sectionNotes: SectionNotes = { reviews: clamp(sn.reviews, 420) || notes.reviews, rankings: clamp(sn.rankings, 420) || notes.rankings, social: clamp(sn.social, 420) || notes.social, visitors: clamp(sn.visitors, 420) || notes.visitors, seo: clamp(sn.seo, 420) || notes.seo };
    const insights = Array.isArray(j.insights) ? j.insights.map((x) => clamp(x, 260)) : [];
    const s = (j.scripts ?? {}) as Record<string, unknown>;
    const scripts: Scripts = { whatsapp: clamp(s.whatsapp, 700), call: clamp(s.call, 1200), email: clamp(s.email, 1400) };
    const proposal = clamp(j.proposal, 700), summary = clamp(j.summary, 600);
    const top = Array.isArray(j.topOpportunities) ? j.topOpportunities.map((x) => clamp(x, 220)).filter(Boolean).slice(0, 5) : [];
    // Anything the model left out comes from the built-in writer, so one bad field never costs the whole audit.
    if (findings.length === 0 || !scripts.whatsapp || !summary) {
      call.log({ input: label, output: text.slice(0, 500), ok: false, engine: "fallback", fallback: true, ...usage });
      return { ...builtin, aiProblem: "The AI answered, but left out required parts of the report." };
    }
    if (!scripts.whatsapp.includes("{link}")) scripts.whatsapp += "\n{link}";
    call.log({ input: label, output: summary, ok: true, engine: got.engine === "claude" ? ("tags" in got ? got.tags?.engine ?? "claude" : "claude") : "fallback", ...("tags" in got && got.tags?.backupModel ? { backupModel: got.tags.backupModel, failoverReason: got.tags.failoverReason } : {}), fallback: got.engine !== "claude", outcome: "audit written", ...usage });
    return {
      localFindings: findings,
      sectionNotes,
      insights: i.competitors.map((_, k) => insights[k] || builtin.insights[k]),
      scripts: { whatsapp: scripts.whatsapp, call: scripts.call || builtin.scripts.call, email: scripts.email || builtin.scripts.email },
      proposal: proposal || builtin.proposal,
      summary,
      topOpportunities: top.length ? top : builtin.topOpportunities,
      engine: got.engine,
    };
  } catch {
    call.log({ input: label, output: "Could not use the model's answer", ok: false, engine: "fallback", fallback: true, ...usage });
    return { ...builtin, aiProblem: "The AI answered, but not in a form we could use." };
  }
}
