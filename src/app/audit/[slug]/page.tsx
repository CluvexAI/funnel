"use client";

// Public "Local Fame Audit": what a business owner sees when they open the link they were sent.

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { ANCHOR_COMPARE, ANCHOR_PLAN, ANCHOR_PROOF, ANCHOR_PROPOSAL, ANCHOR_SCORE, anchorDeepCheck, anchorDeepSection, anchorLocal, anchorRival } from "@/lib/vsl/anchors";
import { METRIC_LABEL, inr, type Competitor, type LocalFinding, type Metrics } from "@/lib/ai-audit/local";
import type { Presence } from "@/lib/ai-audit/presence";
import { telHref, whatsappHref, type AuditContact } from "@/lib/ai-audit/contact";
import type { PublicDeep } from "@/lib/ai-audit/deep";
import type { ProfileReport } from "@/lib/ai-audit/profile-points";
import { ProfilePoints } from "@/components/ai-audit/profile-points";
import { visitorTrend, type ActionPlan, type CompareTable } from "@/lib/ai-audit/plan";
import "../audit-public.css";

interface Report {
  name: string; category: string; city: string; thumbnail: string; website: string; rating: number | null; reviews: number | null;
  yourPresence?: Presence; fame: number; fameLabel: string; fameTag: string; metrics: Metrics | null; findings: LocalFinding[]; competitors: Competitor[];
  loss: { monthly: number; basis: string } | null; proposal: string; summary: string; preparedBy: string; contact: AuditContact | null;
  signals: {
    gbp: { rating: number | null; reviews: number | null; histogram: Record<string, number> | null; newest: string } | null;
    ranks: { keyword: string; position: number | null; total: number }[];
    social: { network: string; url: string; name: string; followers: number | null; posts: number | null; readable: boolean }[];
    seo: { domain: string; totalKeywords: number | null; top: { keyword: string; position: number; volume: number | null }[]; inTop10: number | null; estimatedTraffic: number | null; backlinks: number | null; referringDomains: number | null; domainStrength: number | null } | null;
    manual: { monthlyVisitors: number | null; instagramFollowers: number | null; facebookFollowers: number | null; viralPostReach: number | null; visitorHistory?: { month: string; visitors: number }[] } | null;
  } | null;
  notes: { reviews: string; rankings: string; social: string; visitors: string; seo?: string } | null;
  deep?: PublicDeep | null;
  profile?: ProfileReport | null;
  compare?: CompareTable | null;
  plan?: ActionPlan | null;
}

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN"));

const plural = (s: string) => { const t = s.trim(); return !t ? "Businesses" : /s$/i.test(t) ? t : /y$/i.test(t) ? t.replace(/y$/i, "ies") : `${t}s`; };
const SEV = { critical: ["CRITICAL", "!"], warning: ["WARNING", "▲"], note: ["NOTE", "i"] } as const;
const KEYS = ["search", "wordOfMouth", "reviewsBuzz", "referral"] as const;

function Bar({ v, color }: { v: number; color: string }) {
  return <div className="pa-bar" role="img" aria-label={`${v} out of 100`}><div className="pa-fill" style={{ width: `${v}%`, background: color }} /></div>;
}

interface VsRow { label: string; hint?: string; a: number; b: number; aNote: string; bNote: string }

const list = (xs: string[], none: string) => (xs.length ? xs.join(", ") : none);
const strength = (n: number, of: number) => Math.round(Math.min(1, n / of) * 100);

/** The first rival is compared on the four score bars; the others on different facts, so the same bars are never shown three times. */
function rowsFor(r: Report, c: Competitor, i: number): VsRow[] {
  const me = r.yourPresence, rv = c.presence;
  const both = !!me?.read && !!rv?.read;
  const social: VsRow | null = both ? { label: "Social media presence", hint: "Networks linked from the website", a: strength(me!.social.length, 4), b: strength(rv!.social.length, 4), aNote: list(me!.social, "none linked"), bNote: list(rv!.social, "none linked") } : null;
  const ads: VsRow | null = both ? { label: "Paid ads set-up", hint: "Ad pixels and tags installed on the website (Meta, Google Ads, TikTok…)", a: strength(me!.adTags.length, 3), b: strength(rv!.adTags.length, 3), aNote: list(me!.adTags, "no ad tags"), bNote: list(rv!.adTags, "no ad tags") } : null;
  if (i === 1) return [social, ads].filter((x): x is VsRow => !!x);
  const out: VsRow[] = [];
  if (r.reviews != null && c.reviews != null) out.push({ label: "Customer reviews", hint: "How many people reviewed on Google", a: strength(Math.log10(1 + r.reviews), 4), b: strength(Math.log10(1 + c.reviews), 4), aNote: `${r.reviews.toLocaleString("en-IN")} reviews${r.rating != null ? ` · ★ ${r.rating}` : ""}`, bNote: `${c.reviews.toLocaleString("en-IN")} reviews${c.rating != null ? ` · ★ ${c.rating}` : ""}` });
  if (both) {
    const lead = (p: Presence, site: boolean) => (site ? 34 : 0) + (p.analytics ? 33 : 0) + (p.whatsapp ? 33 : 0);
    const has = (p: Presence, site: boolean) => list([site ? "website" : "", p.analytics ? "tracking" : "", p.whatsapp ? "WhatsApp" : ""].filter(Boolean), "nothing set up");
    out.push({ label: "Website & lead capture", hint: "A website, visitor tracking and a WhatsApp link", a: lead(me!, !!r.website), b: lead(rv!, !!c.website), aNote: has(me!, !!r.website), bNote: has(rv!, !!c.website) });
  }
  if (i > 2 && social) out.push(social);
  return out;
}

function Proof({ r, c, i }: { r: Report; c: Competitor; i: number }) {
  const me = i === 0 ? r.metrics : null;
  const extra = i === 0 ? [] : rowsFor(r, c, i);
  return (
    <div className="pa-vs" id={anchorRival(i)}>
      <div className="pa-vs-top">
        <div className="pa-side pa-side-you" style={r.thumbnail ? { backgroundImage: `url(${r.thumbnail})` } : undefined}>
          <span className="pa-flag pa-flag-l">{r.fame < 45 ? "Invisible" : "Behind"}</span>
          <span className="pa-side-n">{r.name}</span><span className="pa-side-s">Fame score: <b>{r.fame}/100</b></span>
        </div>
        <div className="pa-side pa-side-rival" style={c.thumbnail ? { backgroundImage: `url(${c.thumbnail})` } : undefined}>
          <span className="pa-flag pa-flag-r">{c.fame > r.fame ? "Winning" : "Close"}</span>
          {!c.thumbnail ? <span className="pa-initial">{c.name.slice(0, 1).toUpperCase()}</span> : null}
          <span className="pa-side-n">{c.name}</span>{c.rating != null ? <span className="pa-side-s">★ {c.rating}</span> : null}
        </div>
        <span className="pa-vs-badge">VS</span>
      </div>
      {c.insight ? <div className="pa-note"><span aria-hidden="true">⚠</span><span>{c.insight}</span></div> : null}
      {me ? (
        <div className="pa-rows">
          {KEYS.map((k) => {
            const a = me[k], b = c.metrics[k];
            const cls = a > b ? "pa-ahead" : a < b ? "pa-behind" : "pa-even";
            return (
              <div className="pa-row" key={k}>
                <div className="pa-row-h"><span>{METRIC_LABEL[k]}</span><span className={`pa-status ${cls}`}>{a > b ? "YOU'RE AHEAD" : a < b ? "YOU'RE BEHIND" : "EVEN"}</span></div>
                <div className="pa-bars">
                  <div><div className="pa-bar-l">{r.name.split(" ")[0]}</div><Bar v={a} color={a >= b ? "var(--green)" : "var(--red)"} /><div className="pa-bar-v" style={{ color: a >= b ? "var(--green)" : "var(--red)" }}>{a}</div></div>
                  <div><div className="pa-bar-l">{c.name.split(" ")[0]}</div><Bar v={b} color="var(--yellow)" /><div className="pa-bar-v" style={{ color: "var(--amber)" }}>{b}</div></div>
                </div>
              </div>
            );
          })}
        </div>
      ) : extra.length ? (
        <div className="pa-rows">
          {extra.map((x) => {
            const ahead = x.a > x.b, even = x.a === x.b;
            const cls = ahead ? "pa-ahead" : even ? "pa-even" : "pa-behind";
            return (
              <div className="pa-row" key={x.label}>
                <div className="pa-row-h"><span>{x.label}</span><span className={`pa-status ${cls}`}>{ahead ? "YOU'RE AHEAD" : even ? "EVEN" : "YOU'RE BEHIND"}</span></div>
                {x.hint ? <div className="pa-bar-l" style={{ textTransform: "none", marginBottom: 4 }}>{x.hint}</div> : null}
                <div className="pa-bars">
                  <div><div className="pa-bar-l">{r.name.split(" ")[0]}</div><Bar v={x.a} color={x.a >= x.b ? "var(--green)" : "var(--red)"} /><div className="pa-bar-v" style={{ color: x.a >= x.b ? "var(--green)" : "var(--red)" }}>{x.aNote}</div></div>
                  <div><div className="pa-bar-l">{c.name.split(" ")[0]}</div><Bar v={x.b} color="var(--yellow)" /><div className="pa-bar-v" style={{ color: "var(--amber)" }}>{x.bNote}</div></div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

const CHECK_MARK = { pass: ["✓", "pa-good"], warn: ["!", "pa-warn"], fail: ["✕", "pa-bad"] } as const;

/** Website health, AI-search readiness and Google profile: each section a score, one sentence, then what was found and how to fix it. */
function DeepSections({ deep, start }: { deep: PublicDeep; start: number }) {
  return (
    <>
      <div className="pa-sec"><span className="pa-sec-n">{start}</span><span className="pa-sec-t">The full audit</span></div>
      {deep.sections.map((s) => {
        // Each check keeps its place in the section's list: that place is its anchor (lib/vsl/anchors.ts), which the video points at.
        const issues = s.checks.map((c, at) => ({ c, at })).filter(({ c }) => c.status === "warn" || c.status === "fail"), passed = s.checks.length - issues.length;
        return (
          <div className="pa-card pa-col" key={s.key} id={anchorDeepSection(s.key)}>
            <span className="pa-card-t">{s.label}</span>
            {s.score != null ? <div className="pa-big">{s.score} <small>/ 100</small></div> : null}
            {s.score != null ? <Bar v={s.score} color={s.score >= 65 ? "var(--green)" : s.score >= 40 ? "var(--yellow)" : "var(--red)"} /> : null}
            {s.note ? <p className="pa-card-d">{s.note}</p> : null}
            {issues.map(({ c, at }) => {
              const m = CHECK_MARK[c.status as "warn" | "fail"];
              return (
                <div className="pa-check" key={c.label} id={anchorDeepCheck(s.key, at)}>
                  <span className={`pa-check-m ${m[1]}`} role="img" aria-label={c.status === "fail" ? "Problem" : "Needs work"}>{m[0]}</span>
                  <div><b>{c.label}</b>{c.source ? <small className="pa-card-d"> · {c.source}</small> : null}<p className="pa-card-d">{c.detail}</p>{c.fix ? <p className="pa-fix">Fix: {c.fix}</p> : null}</div>
                </div>
              );
            })}
            {passed > 0 ? <p className="pa-card-d">{passed} other check{passed === 1 ? "" : "s"} passed.</p> : null}
          </div>
        );
      })}
      {deep.keywords.length ? (
        <div className="pa-card pa-col">
          <span className="pa-card-t">What your website talks about</span>
          <div className="pa-rank-wrap">{deep.keywords.map((k) => <span className="pa-chip" key={k.term}>{k.term}{k.position ? ` · #${k.position}` : ""}</span>)}</div>
          <p className="pa-card-d">Words your pages repeat most. A number shows where Google ranks you for it.</p>
        </div>
      ) : null}
      {deep.content.length ? (
        <div className="pa-card pa-col">
          <span className="pa-card-t">Your pages in Google</span>
          {deep.content.map((c) => <div className="pa-rank" key={c.path}><span>{c.path} <small>· {c.words} words</small></span><b className={c.position && c.position <= 10 ? "pa-good" : "pa-bad"}>{c.position ? `#${c.position}` : "not ranked"}</b></div>)}
        </div>
      ) : null}
    </>
  );
}

const VERDICT = { ahead: ["AHEAD", "pa-good"], behind: ["BEHIND", "pa-bad"], even: ["EVEN", "pa-warn"], unknown: ["", ""] } as const;

/** You and up to three nearby rivals, row by row. Scrolls sideways on a phone so no column is squeezed. */
function CompareSection({ t, start }: { t: CompareTable; start: number }) {
  return (
    <>
      <div className="pa-sec" id={ANCHOR_COMPARE}><span className="pa-sec-n">{start}</span><span className="pa-sec-t">You vs nearby rivals</span></div>
      <div className="pa-card pa-col pa-scroll">
        <table className="pa-table">
          <thead><tr><th scope="col"><span className="pa-sr">Measure</span></th>{t.names.map((nm, i) => <th scope="col" key={nm + i} className={i === 0 ? "pa-you" : ""}>{i === 0 ? "You" : nm}</th>)}<th scope="col"><span className="pa-sr">Verdict</span></th></tr></thead>
          <tbody>
            {t.rows.map((row) => { const v = VERDICT[row.verdict]; return (
              <tr key={row.label}><th scope="row">{row.label}</th><td className="pa-you">{row.you}</td>{row.others.map((o, i) => <td key={i}>{o}</td>)}<td className={`pa-v ${v[1]}`}>{v[0]}</td></tr>
            ); })}
          </tbody>
        </table>
      </div>
    </>
  );
}

const WINDOWS = [["d30", "First 30 days", "Quick fixes"], ["d60", "Days 31–60", "Build"], ["d90", "Days 61–90", "Grow"]] as const;

function PlanSection({ plan, start }: { plan: ActionPlan; start: number }) {
  return (
    <>
      <div className="pa-sec" id={ANCHOR_PLAN}><span className="pa-sec-n">{start}</span><span className="pa-sec-t">Your 30-60-90 day plan</span></div>
      {WINDOWS.map(([k, title, sub]) => plan[k].length ? (
        <div className="pa-card pa-col" key={k}>
          <span className="pa-card-t">{title} <small>· {sub}</small></span>
          <ol className="pa-plan">{plan[k].map((it) => <li key={it.title}><b>{it.title}</b><p className="pa-card-d">{it.why}</p></li>)}</ol>
        </div>
      ) : null)}
    </>
  );
}

function VisitorChart({ history }: { history: { month: string; visitors: number }[] }) {
  const max = Math.max(1, ...history.map((h) => h.visitors)), trend = visitorTrend(history);
  return (
    <div role="img" aria-label={`Visitors by month: ${history.map((h) => `${h.month} ${h.visitors}`).join(", ")}`}>
      <div className="pa-vbars">{history.map((h) => <div key={h.month} className="pa-vbar"><b>{fmt(h.visitors)}</b><div className="pa-vcol" style={{ height: `${Math.max(4, (h.visitors / max) * 70)}px` }} /><span>{h.month}</span></div>)}</div>
      {trend != null ? <p className="pa-card-d">{trend >= 0 ? "Up" : "Down"} <b>{Math.abs(trend)}%</b> from {history[0].month} to {history[history.length - 1].month}.</p> : null}
    </div>
  );
}

function Public() {
  const { slug } = useParams<{ slug: string }>();
  // ?present=1: the view the video recorder opens (bigger text, no footer). It changes no data and the report is public anyway.
  const present = useSearchParams().get("present") === "1";
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/audit/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then((x) => x.json())
      .then((d: { ok: boolean; report?: Report; error?: string }) => (d.ok && d.report ? setR(d.report) : setError(d.error ?? "This report isn't available.")))
      .catch(() => setError("Could not load this report."));
  }, [slug]);

  if (error) return <main className="pa-page"><p className="pa-msg">{error}</p></main>;
  if (!r) return <main className="pa-page"><p className="pa-msg">Loading your report…</p></main>;
  const kind = r.category || "business";

  return (
    <main className={present ? "pa-page pa-present" : "pa-page"}>
      <div className="pa-wrap">
        <header className="pa-hero">
          <div className="pa-tag"><span className="pa-tag-bolt" aria-hidden="true">⚡</span><span className="pa-tag-text">Local Fame Audit</span></div>
          <div>
            <div className="pa-biz">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {r.thumbnail ? <img className="pa-thumb" src={r.thumbnail} alt="" referrerPolicy="no-referrer" /> : null}
              <div><div className="pa-biz-name">{r.name}</div><div className="pa-biz-sub">{[r.category, r.city].filter(Boolean).join(" · ")}</div></div>
            </div>
          </div>
          <h1 className="pa-h1">Viral<br /><span className="pa-mark">Your {plural(kind)}</span><br />{r.city ? `in ${r.city}.` : "near you."}</h1>
          <p className="pa-lead">Right now, rivals{r.city ? ` in ${r.city}` : ""} are quietly taking the customers searching for a {kind.toLowerCase()} — because nobody local can find <b>you</b> yet.</p>
          <div className="pa-score" id={ANCHOR_SCORE}>
            <div className="pa-score-box"><div className="pa-score-num">{r.fame}<small>/100</small></div><div className="pa-score-label">Local fame score<b>{r.fameLabel}</b></div></div>
            <span className="pa-pill">{r.fameTag}</span>
          </div>
          <div><a className="pa-more" href="#story">See the full story</a></div>
        </header>

        <div id="story" />
        <div className="pa-sec"><span className="pa-sec-n">1</span><span className="pa-sec-t">What is holding you back</span></div>
        {r.loss ? (
          <div className="pa-loss"><div className="pa-loss-in"><div className="pa-loss-k">Every month you stay unknown</div><div className="pa-loss-v">up to {inr(r.loss.monthly)} gone</div><div className="pa-loss-s">— spent by locals who simply can&apos;t find you.</div></div></div>
        ) : null}
        {r.findings.map((f, i) => (
          <div className="pa-card" key={i} id={anchorLocal(i)}>
            <span className={`pa-ico pa-sev-${f.severity}`} aria-hidden="true">{SEV[f.severity][1]}</span>
            <div><span className={`pa-badge pa-sev-${f.severity}`}>{SEV[f.severity][0]}</span><span className="pa-card-t">{f.title}</span><p className="pa-card-d">{f.detail}</p></div>
          </div>
        ))}

        {r.competitors.length ? (
          <>
            <div className="pa-sec" id={ANCHOR_PROOF}><span className="pa-sec-n">2</span><span className="pa-sec-t">Proof of the gap</span></div>
            {r.competitors.map((c, i) => <Proof key={c.name} r={r} c={c} i={i} />)}
          </>
        ) : null}

        {(() => {
          const sg = r.signals, notes = r.notes;
          const hasAny = !!(sg && (sg.gbp || sg.ranks.length || sg.social.length || sg.manual || sg.seo)) || !!notes;
          if (!hasAny) return null;
          const hist = sg?.gbp?.histogram;
          const max = hist ? Math.max(1, ...Object.values(hist)) : 1;
          return (
            <>
              <div className="pa-sec"><span className="pa-sec-n">{r.competitors.length ? 3 : 2}</span><span className="pa-sec-t">Your numbers</span></div>
              <div className="pa-card pa-col">
                <span className="pa-card-t">Google Business Profile reviews</span>
                <div className="pa-big">{fmt(sg?.gbp?.reviews ?? r.reviews)} <small>reviews{(sg?.gbp?.rating ?? r.rating) != null ? ` · ★ ${sg?.gbp?.rating ?? r.rating}` : ""}</small></div>
                {hist ? ["5", "4", "3", "2", "1"].map((k) => (
                  <div className="pa-hist" key={k}><span>{k}★</span><div className="pa-bar"><div className="pa-fill" style={{ width: `${((hist[k] ?? 0) / max) * 100}%`, background: Number(k) >= 4 ? "var(--green)" : Number(k) === 3 ? "var(--yellow)" : "var(--red)" }} /></div><b>{fmt(hist[k])}</b></div>
                )) : null}
                {notes?.reviews ? <p className="pa-card-d">{notes.reviews}</p> : null}
              </div>
              <div className="pa-card pa-col">
                <span className="pa-card-t">Where customers find you on Google Maps</span>
                {sg?.ranks.length ? sg.ranks.map((k) => (
                  <div className="pa-rank" key={k.keyword}><span>&ldquo;{k.keyword}&rdquo;</span><b className={k.position && k.position <= 3 ? "pa-good" : "pa-bad"}>{k.position ? `#${k.position}` : `not in top ${k.total}`}</b></div>
                )) : null}
                {notes?.rankings ? <p className="pa-card-d">{notes.rankings}</p> : null}
              </div>
              {sg?.seo ? (
                <div className="pa-card pa-col">
                  <span className="pa-card-t">Your website in Google</span>
                  <div className="pa-big">{sg.seo.domainStrength != null ? `${sg.seo.domainStrength}/100` : fmt(sg.seo.totalKeywords)} <small>{sg.seo.domainStrength != null ? "domain strength" : "keywords ranked"}</small></div>
                  <div className="pa-rank"><span>Keywords ranked in Google</span><b>{fmt(sg.seo.totalKeywords)}</b></div>
                  <div className="pa-rank"><span>Backlinks</span><b>{fmt(sg.seo.backlinks)}</b></div>
                  {sg.seo.top.slice(0, 5).map((k) => <div className="pa-rank" key={k.keyword}><span>&ldquo;{k.keyword}&rdquo;</span><b className={k.position <= 3 ? "pa-good" : "pa-bad"}>#{k.position}</b></div>)}
                  {notes?.seo ? <p className="pa-card-d">{notes.seo}</p> : null}
                </div>
              ) : null}
              <div className="pa-card pa-col">
                <span className="pa-card-t">Social media</span>
                {sg?.social.length ? <div className="pa-rank-wrap">{sg.social.map((s) => <a className="pa-chip" key={s.network} href={s.url} target="_blank" rel="noopener noreferrer">{s.network}{s.name ? ` · ${s.name}` : ""}{s.followers != null ? ` · ${fmt(s.followers)} followers` : ""}{s.posts != null ? ` · ${fmt(s.posts)} posts` : ""}</a>)}</div> : null}
                {notes?.social ? <p className="pa-card-d">{notes.social}</p> : null}
              </div>
              <div className="pa-card pa-col">
                <span className="pa-card-t">Visitors and viral posts</span>
                {sg?.manual?.monthlyVisitors ? <div className="pa-big">{fmt(sg.manual.monthlyVisitors)} <small>visitors a month</small></div> : null}
                {sg?.manual?.visitorHistory?.length ? <VisitorChart history={sg.manual.visitorHistory} /> : null}
                {sg?.manual?.viralPostReach ? <p className="pa-card-d">Best post reached <b>{fmt(sg.manual.viralPostReach)}</b> people.</p> : null}
                {notes?.visitors ? <p className="pa-card-d">{notes.visitors}</p> : null}
              </div>
            </>
          );
        })()}

        {(() => {
          const base = r.competitors.length ? 4 : 3;
          let n = base;
          const cmp = r.compare && r.compare.rows.length ? <CompareSection t={r.compare} start={n++} /> : null;
          const dp = r.deep?.sections.length ? <DeepSections deep={r.deep} start={n++} /> : null;
          const pr = r.profile?.groups.length ? <><div className="pa-sec"><span className="pa-sec-n">{n++}</span><span className="pa-sec-t">Google profile details &amp; links</span></div><ProfilePoints profile={r.profile} tone="public" /></> : null;
          const pl = r.plan && (r.plan.d30.length || r.plan.d60.length || r.plan.d90.length) ? <PlanSection plan={r.plan} start={n++} /> : null;
          return <>{cmp}{dp}{pr}{pl}</>;
        })()}

        {r.proposal ? (
          <>
            <div className="pa-sec" id={ANCHOR_PROPOSAL}><span className="pa-sec-n">{(r.competitors.length ? 4 : 3) + (r.compare?.rows.length ? 1 : 0) + (r.deep?.sections.length ? 1 : 0) + (r.profile?.groups.length ? 1 : 0) + (r.plan && (r.plan.d30.length || r.plan.d60.length || r.plan.d90.length) ? 1 : 0)}</span><span className="pa-sec-t">What fixes it</span></div>
            <div className="pa-prop">{r.proposal}{r.preparedBy ? <div className="pa-by">Prepared for you by {r.preparedBy}</div> : null}</div>
          </>
        ) : null}

        {(() => {
          const c = r.contact;
          const company = c?.company || r.preparedBy;
          if (!company) return null;
          const wa = c ? whatsappHref(c, r.name) : "", tel = c ? telHref(c) : "";
          return (
            <footer className="pa-contact" aria-label="Who prepared this audit">
              <div className="pa-contact-k">Audit prepared by</div>
              <div className="pa-contact-co">{company}</div>
              {c?.person ? <div className="pa-contact-p">Contact person: <b>{c.person}</b></div> : null}
              {wa || tel ? (
                <div className="pa-contact-btns">
                  {wa ? <a className="pa-btn pa-btn-wa" href={wa} target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a> : null}
                  {tel ? <a className="pa-btn" href={tel}>Call {c?.phone}</a> : null}
                </div>
              ) : null}
              {c?.whatsapp || c?.phone ? <div className="pa-contact-n">{c.whatsapp ? `WhatsApp: ${c.whatsapp}` : ""}{c.whatsapp && c.phone ? " · " : ""}{c.phone ? `Phone: ${c.phone}` : ""}</div> : null}
            </footer>
          );
        })()}

        <p className="pa-fine">Scores compare public Google information (ratings, review counts and whether a website is listed). The money figure is a rough estimate, not a promise of results. {r.loss?.basis}</p>
      </div>
    </main>
  );
}

export default function PublicAuditPage() {
  return <Suspense fallback={null}><Public /></Suspense>;
}
