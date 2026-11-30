"use client";

// The SEO, AEO & GEO report as a story a business owner can read: a hero with the three scores, how AI platforms see the site, what is holding
// it back, and what fixes it. Same look as the public Local Fame Audit. Used on the reseller's report page and on the shared public link.

import type { ReactNode } from "react";
import "@/app/audit/audit-public.css";
import "./story-report.css";
import { FIXABLE_ACTIONS } from "@/lib/seo-geo/recipes";
import { CATEGORY_LABEL, PLATFORM_LABEL, ratingOf, type Category, type SeoScan, type Tier } from "@/lib/seo-geo/types";

/** What the owner can do about plan items: pick them for fixing. Absent on a shared (read-only) report. */
export interface FixControls { selected: Set<string>; toggle: (actionId: string) => void }

const GREEN = "var(--green)", YELLOW = "var(--yellow)", AMBER = "var(--amber)", RED = "var(--red)";
/** Fill colour for a 0-100 score, and a text colour that reads on it. */
const tone = (v: number | null): string => (v === null ? "#999" : v >= 75 ? GREEN : v >= 60 ? YELLOW : v >= 40 ? AMBER : RED);
const onTone = (v: number | null): string => (v !== null && v >= 60 && v < 75 ? "var(--ink)" : "#fff");
const state = (v: number | null): [string, string] => (v === null ? ["NOT MEASURED", "#777"] : v >= 75 ? ["READY", GREEN] : v >= 60 ? ["CLOSE", AMBER] : v >= 40 ? ["WEAK", AMBER] : ["INVISIBLE", RED]);

const TIER: Record<Tier, { label: string; icon: string; cls: string; colour: string }> = {
  critical: { label: "Critical", icon: "!", cls: "pa-sev-critical", colour: RED },
  high: { label: "High", icon: "▲", cls: "pa-sev-warning", colour: AMBER },
  medium: { label: "Medium", icon: "i", cls: "pa-sev-note", colour: "var(--blue)" },
  low: { label: "Low", icon: "·", cls: "ps-sev-low", colour: "#777" },
};
const TAG_COLOUR = { seo: "var(--blue)", aeo: AMBER, geo: GREEN } as const;

const download = (name: string, text: string, type: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function Bar({ v, colour }: { v: number | null; colour?: string }) {
  return <div className="pa-bar" role="img" aria-label={v === null ? "not measured" : `${v} out of 100`}><div className="pa-fill" style={{ width: `${v ?? 0}%`, background: colour ?? tone(v) }} /></div>;
}

function Sec({ n, title }: { n: number; title: string }) {
  return <div className="pa-sec"><span className="pa-sec-n">{n}</span><span className="pa-sec-t">{title}</span></div>;
}

/** The big line at the top: it says how the site stands in plain words. */
function headline(geo: number | null): [string, string, string] {
  if (geo === null) return ["Your search", "readiness", "report."];
  if (geo >= 75) return ["Ready for", "AI search.", "Now own it."];
  if (geo >= 60) return ["Good bones.", "Not quoted yet.", ""];
  if (geo >= 40) return ["AI can't", "quote you yet.", ""];
  return ["Invisible to", "Google & AI.", ""];
}
const pillText = (geo: number | null): string => (geo === null ? "NOT MEASURED" : geo >= 75 ? "AI-READY" : geo >= 60 ? "ALMOST THERE" : geo >= 40 ? "NEEDS WORK" : "INVISIBLE TODAY");

const SCORE_NOTE = { seo: "Google search: titles, speed, links, crawl", aeo: "Featured answers: questions, FAQs, short direct answers", geo: "AI answers: ChatGPT, Gemini, Perplexity, Google AI" } as const;

/** The whole report. `children` (the contact footer on a shared link) is printed at the end. */
export function StoryReport({ scan, controls, onCopy, embedded, children }: { scan: SeoScan; controls?: FixControls; onCopy?: (text: string, ok: string) => void; embedded?: boolean; children?: ReactNode }) {
  const { scores } = scan;
  const [h1, h2, h3] = headline(scores.geo);
  const when = new Date(scan.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const kind = scan.businessType === "other" ? "general site" : `${scan.businessType} business`;
  const tiers = (["critical", "high", "medium", "low"] as const).map((t) => ({ t, items: scan.actions.filter((a) => a.tier === t) })).filter((x) => x.items.length);
  const quick = scan.actions.filter((a) => a.quickWin);
  const prevById = new Map((scan.previous?.checks ?? []).map((c) => [c.id, c.status]));
  const better = scan.checks.filter((c) => c.status === "pass" && prevById.has(c.id) && prevById.get(c.id) !== "pass" && prevById.get(c.id) !== "unknown");
  const worse = scan.checks.filter((c) => (c.status === "fail" || c.status === "warn") && prevById.get(c.id) === "pass");
  const delta = scores.geo !== null && scan.previous?.geo != null ? scores.geo - scan.previous.geo : null;
  const hostShort = scan.host.length > 26 ? `${scan.host.slice(0, 25)}…` : scan.host;
  const allowed = scan.crawlers.filter((c) => c.status === "allowed" || c.status === "partial").length;
  const measuredBots = scan.crawlers.filter((c) => c.status !== "unknown").length;
  const withIssues = scan.pages.filter((p) => p.issues.length).length;
  let n = 0;

  return (
    <div className={`pa-page ps-page${embedded ? " ps-embed" : ""}`}>
      <div className="pa-wrap ps-wrap">
        <header className="pa-hero">
          <div className="pa-tag"><span className="pa-tag-bolt" aria-hidden="true">⚡</span><span className="pa-tag-text">SEO · AEO · GEO report</span></div>
          <div><div className="pa-biz">
            <span className="ps-initial" aria-hidden="true">{(scan.host[0] ?? "?").toUpperCase()}</span>
            <div><div className="pa-biz-name">{scan.host}{scan.mode === "draft" ? <span className="ps-preview">PREVIEW</span> : null}</div><div className="pa-biz-sub">{kind} · {when}</div></div>
          </div></div>
          <h1 className="pa-h1">{h1}<br /><span className="pa-mark">{h2}</span>{h3 ? <><br />{h3}</> : null}</h1>
          <p className="pa-lead">{scan.summary}</p>
          <div className="ps-scores">
            {([["SEO", scores.seo, "seo"], ["AEO", scores.aeo, "aeo"], ["GEO", scores.geo, "geo"]] as const).map(([label, v]) => (
              <div className="ps-sbox" key={label} role="group" aria-label={`${label} score ${v === null ? "not measured" : `${v} out of 100`}`}>
                <div className="ps-snum" style={{ background: tone(v), color: onTone(v) }}>{v === null ? "–" : v}<small>/100</small></div>
                <div className="ps-slabel">{label}<b>{ratingOf(v)}</b></div>
              </div>
            ))}
          </div>
          <div className="ps-pills">
            <span className="pa-pill" style={{ background: tone(scores.geo), color: onTone(scores.geo) }}>{pillText(scores.geo)}</span>
            {delta !== null ? <span className="ps-delta">{delta >= 0 ? `▲ +${delta}` : `▼ ${delta}`} GEO since {new Date(scan.previous!.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span> : null}
          </div>
          <a className="pa-more" href="#ps-story">See the full story</a>
        </header>

        <div id="ps-story" />
        {better.length || worse.length ? (
          <div className="pa-card pa-col">
            <span className="pa-card-t">What changed since the last scan</span>
            {better.length ? <p className="pa-card-d"><b className="pa-good">Now passing:</b> {better.map((c) => c.label).join(", ")}</p> : null}
            {worse.length ? <p className="pa-card-d"><b className="pa-bad">No longer passing:</b> {worse.map((c) => c.label).join(", ")}</p> : null}
          </div>
        ) : null}

        <Sec n={++n} title="How AI platforms see you" />
        <h2 className="ps-h2">This is how AI rates <span className="ps-hl">{hostShort}</span></h2>
        <p className="ps-sub">When someone asks ChatGPT, Gemini, Perplexity or Google for a business like yours, these are the readers deciding whether to quote you.</p>
        <div className="ps-stage">
          <div className="ps-phone">
            <div className="ps-phone-bar"><span>🔍 Will AI recommend {hostShort}?</span><span>AI</span></div>
            {(Object.keys(PLATFORM_LABEL) as (keyof typeof PLATFORM_LABEL)[]).map((k) => {
              const v = scores.platforms[k], [word, colour] = state(v);
              return (
                <div className="ps-prow" key={k}>
                  <div className="ps-prow-h"><span>{PLATFORM_LABEL[k]}</span><span className="ps-chip" style={{ background: colour }}>{word}{v !== null ? ` · ${v}` : ""}</span></div>
                  <Bar v={v} />
                </div>
              );
            })}
          </div>
          <div className="ps-stage-cap">Readiness today. A measure of how prepared the site is, not a promise of being quoted.</div>
        </div>

        <Sec n={++n} title="Your three scores" />
        <div className="ps-three">
          {([["SEO", scores.seo, "seo"], ["AEO", scores.aeo, "aeo"], ["GEO", scores.geo, "geo"]] as const).map(([label, v, key]) => (
            <div className="pa-card pa-col" key={label}>
              <span className="pa-card-t">{label} · {ratingOf(v)}</span>
              <div className="pa-big">{v === null ? "–" : v} <small>/ 100</small></div>
              <Bar v={v} />
              <p className="pa-card-d">{SCORE_NOTE[key]}</p>
            </div>
          ))}
        </div>

        <Sec n={++n} title="What is holding you back" />
        {scan.actions.length === 0 ? (
          <div className="pa-loss" style={{ background: GREEN }}><div className="pa-loss-k">ALL CLEAR</div><div className="pa-loss-v">Nothing needs fixing</div><div className="pa-loss-s" style={{ color: "#fff" }}>From what could be measured. Well done.</div></div>
        ) : (
          <div className="pa-loss">
            <div className="pa-loss-k">Found on this site</div>
            <div className="pa-loss-v" style={{ fontSize: "2.4rem" }}>{scan.actions.length} fix{scan.actions.length === 1 ? "" : "es"}</div>
            <div className="pa-loss-s" style={{ color: "#fff", marginBottom: "0.7rem" }}>{tiers.map(({ t, items }) => `${items.length} ${TIER[t].label.toLowerCase()}`).join(" · ")}</div>
            {quick.length ? (
              <div className="pa-loss-in">
                <div className="pa-loss-k">Start here</div>
                <div className="pa-loss-v">{quick.length} quick win{quick.length === 1 ? "" : "s"}</div>
                <div className="pa-loss-s">{quick.slice(0, 3).map((a) => a.title).join(" · ")}{quick.length > 3 ? ` · and ${quick.length - 3} more` : ""}</div>
              </div>
            ) : null}
          </div>
        )}
        {tiers.map(({ t, items }) => items.map((a) => {
          const T = TIER[t];
          return (
            <div className="pa-card" key={a.id}>
              {controls ? <input className="ps-pick" type="checkbox" aria-label={`Select ${a.title} to fix`} checked={controls.selected.has(a.id)} onChange={() => controls.toggle(a.id)} /> : null}
              <span className={`pa-ico ${T.cls}`} aria-hidden="true">{T.icon}</span>
              <div className="ps-body">
                <div><span className="pa-badge" style={{ background: T.colour }}>{T.label}</span><span className="pa-card-t">{a.title}</span></div>
                <p className="pa-card-d">{a.why}</p>
                <p className="pa-fix">How to fix: {a.fix}</p>
                <div className="ps-tags">
                  {a.quickWin ? <span className="ps-tag ps-tag-quick">Quick win</span> : null}
                  {a.tags.map((x) => <span key={x} className="ps-tag" style={{ background: TAG_COLOUR[x], color: "#fff" }}>{x}</span>)}
                  {controls ? <span className="ps-tag">{FIXABLE_ACTIONS.has(a.id) ? "Can fix for you" : "Guided steps"}</span> : null}
                  <span className="pa-card-d" style={{ margin: 0 }}>Impact {a.impact}/5 · Effort {a.effort}/5</span>
                </div>
              </div>
            </div>
          );
        }))}

        <Sec n={++n} title="Scores by area" />
        <div className="pa-card pa-col">
          {(Object.keys(CATEGORY_LABEL) as Category[]).map((k) => {
            const v = scores.categories[k], [word, colour] = state(v);
            return (
              <div className="pa-row" key={k}>
                <div className="pa-row-h"><span>{CATEGORY_LABEL[k]}</span><span className="pa-status" style={{ background: colour }}>{v === null ? word : `${v} · ${word}`}</span></div>
                <Bar v={v} />
              </div>
            );
          })}
        </div>

        <Sec n={++n} title="Can AI crawlers read you?" />
        <p className="ps-sub">{measuredBots ? `${allowed} of ${measuredBots} AI crawlers can read this site.` : "The robots.txt file could not be read, so crawler access was not measured."} Blocking the ones that power AI search means they cannot quote you.</p>
        <div className="ps-bots">
          {scan.crawlers.map((c) => (
            <div className="ps-bot" key={c.bot}>
              <div className="ps-bot-h"><span>{c.bot}{c.critical ? " ★" : ""}</span><span className="ps-chip" style={{ background: c.status === "blocked" ? RED : c.status === "unknown" ? "#777" : c.status === "partial" ? AMBER : GREEN }}>{c.status === "unknown" ? "Not measured" : c.status === "blocked" ? "Blocked" : c.status === "partial" ? "Partly" : "Allowed"}</span></div>
              <div className="ps-bot-d">{c.purpose}{c.recommend ? ` — ${c.recommend}` : ""}</div>
            </div>
          ))}
        </div>

        <Sec n={++n} title="llms.txt" />
        <div className="pa-card pa-col">
          <span className="pa-card-t">{scan.llmsTxt.present ? `A llms.txt file exists: ${scan.llmsTxt.score} / 100` : "No llms.txt file"}</span>
          <Bar v={scan.llmsTxt.present ? scan.llmsTxt.score : 0} />
          <p className="pa-card-d">llms.txt is a short guide that tells AI tools what your site is and which pages matter.</p>
          {scan.llmsTxt.issues.map((i) => <p key={i} className="pa-card-d pa-bad">✕ {i}</p>)}
          {scan.llmsTxt.suggested ? (
            <>
              <pre className="ps-code">{scan.llmsTxt.suggested}</pre>
              {onCopy ? (
                <div className="ps-btns">
                  <button type="button" className="ps-btn" onClick={() => onCopy(scan.llmsTxt.suggested, "llms.txt copied.")}>Copy</button>
                  <button type="button" className="ps-btn" onClick={() => download("llms.txt", scan.llmsTxt.suggested, "text/plain")}>Download</button>
                </div>
              ) : null}
              <p className="pa-card-d">A starting point built from the site&apos;s own title, description and pages. Websites made in Website Builder publish this file automatically.</p>
            </>
          ) : null}
        </div>

        <Sec n={++n} title="Structured data" />
        <div className="pa-card pa-col">
          <span className="pa-card-t">Found on the site</span>
          <div className="pa-rank-wrap">{scan.schema.found.length ? scan.schema.found.map((s) => <span className="pa-chip" key={s}>{s}</span>) : <span className="pa-card-d">Nothing found.</span>}</div>
          <span className="pa-card-t" style={{ marginTop: "0.5rem" }}>Worth adding</span>
          <div className="pa-rank-wrap">{scan.schema.missing.length ? scan.schema.missing.map((s) => <span className="pa-chip" key={s} style={{ background: "#fff" }}>{s}</span>) : <span className="pa-card-d">Nothing missing for this kind of site.</span>}</div>
        </div>

        <Sec n={++n} title="Would AI quote your words?" />
        {scan.passages.best.length === 0 ? <div className="pa-card"><p className="pa-card-d">There was not enough page text to judge.</p></div> : (
          <>
            <p className="ps-sub">AI tools quote short, self-contained answers with real facts. Each passage below is scored out of 100.</p>
            {([["Best passages", scan.passages.best, GREEN], ["Weakest passages", scan.passages.weakest, RED]] as const).map(([title, list, colour]) => (
              <div key={title}>
                <div style={{ margin: "0.4rem 0 0.7rem" }}><span className="pa-badge" style={{ background: colour, fontSize: "0.62rem", padding: "3px 8px" }}>{title}</span></div>
                {list.map((p, i) => (
                  <div className="pa-card pa-col" key={`${p.path}-${i}`}>
                    <div className="ps-pass-h">
                      <span className="ps-path">{p.path}{p.heading ? ` · ${p.heading.slice(0, 60)}` : ""}</span>
                      <span className="pa-big" style={{ color: colour === GREEN ? "var(--green)" : "var(--red)" }}>{p.score}</span>
                    </div>
                    <p className="ps-quote">{p.text}{p.text.length >= 300 ? "…" : ""}</p>
                    <div className="ps-dims">
                      {([["Answer", p.dims.answer, 30], ["Self-contained", p.dims.selfContained, 25], ["Structure", p.dims.structure, 20], ["Facts", p.dims.statistics, 15], ["Original", p.dims.unique, 10]] as const).map(([l, v, max]) => (
                        <div key={l}><div className="ps-dim-l"><span>{l}</span><span>{v}/{max}</span></div><Bar v={Math.round((v / max) * 100)} colour="var(--ink)" /></div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </>
        )}

        <Sec n={++n} title="Brand and entity" />
        <div className="pa-card pa-col">
          <span className="pa-card-t">Profiles linked from the site</span>
          <div className="pa-rank-wrap">{scan.brand.sameAs.length ? scan.brand.sameAs.slice(0, 8).map((u) => <span className="pa-chip" key={u} style={{ textTransform: "none", overflowWrap: "anywhere" }}>{u.replace(/^https?:\/\/(www\.)?/, "")}</span>) : <span className="pa-card-d">None found.</span>}</div>
          <div className="pa-rank"><span>Wikidata</span><b className={scan.brand.wikidata === "found" ? "pa-good" : undefined}>{scan.brand.wikidata === "found" ? "An entry exists" : scan.brand.wikidata === "not-found" ? "No entry (common for small businesses)" : "Not checked in a quick scan"}</b></div>
          <p className="pa-card-d">Reddit, YouTube and LinkedIn mentions can&apos;t be read reliably, so they are not scored.</p>
        </div>

        <Sec n={++n} title="Page by page" />
        <details>
          <summary className="ps-sum">{scan.pages.length} page{scan.pages.length === 1 ? "" : "s"} scanned · {withIssues} with issues</summary>
          <div className="pa-scroll">
            <table className="pa-table">
              <thead><tr><th>Page</th><th>Status</th><th>Words</th><th>Issues</th></tr></thead>
              <tbody>{scan.pages.map((p) => (
                <tr key={p.url}><td title={p.url}>{p.path}</td><td>{p.status || "–"}</td><td>{p.words}</td><td className={p.issues.length ? "pa-warn" : "pa-good"}>{p.issues.join(", ") || "None"}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>

        {scan.notMeasured.length ? (
          <>
            <Sec n={++n} title="Not measured" />
            <div className="pa-card pa-col">
              <ul className="pa-plan" style={{ margin: 0 }}>{scan.notMeasured.map((x) => <li key={x}>{x}</li>)}</ul>
              <p className="pa-card-d">These were left out of the scores instead of being guessed.</p>
            </div>
          </>
        ) : null}

        {children}
        <p className="pa-fine">SEO is Google search, AEO is featured answers and GEO is AI answers (ChatGPT, Gemini, Perplexity). Scores show how ready the site is. They are not a promise of ranking or of being quoted.</p>
      </div>
    </div>
  );
}
