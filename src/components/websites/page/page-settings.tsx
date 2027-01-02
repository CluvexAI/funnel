"use client";

// The editor's Page tab: how the open page is found and shared (Overview, Discoverability, Structured data, Custom code) and the defaults of the
// whole site. Changes go into the draft by themselves; Publish makes them live.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { EditorIcon } from "@/components/builder/editor-icons";
import type { FunnelDoc } from "@/components/builder/model";
import {
  AI_POLICIES, AI_POLICY_LABEL, DESC_MAX, EMPTY_PROFILE, FAQ_MAX, META_MAX, isReservedMeta, PAGE_SCHEMAS, SITE_KINDS, SITE_KIND_LABEL, TITLE_MAX,
  normalizeMeta, normalizeSeo, normalizeSite, type MetaTag, type PageSchema, type PageSeo, type SiteProfile,
} from "@/components/builder/site-seo";
import type { TrackingCode } from "@/components/builder/tracking";
import { CUSTOM_CODE_NOTICE } from "@/lib/websites/custom-code";
import { DESC_GOOD, TITLE_GOOD, pageHealth } from "@/lib/websites/page-health";
import { pageFacts, resolveSeo, siteNameOf } from "@/lib/websites/seo";
import { Dropdown, SchemaBuilder } from "./schema-builder";

type Section = "overview" | "discover" | "data" | "code" | "defaults" | "sitecode";
const PAGE_MENU: Array<[Section, string, string]> = [["overview", "Overview", "pages"], ["discover", "Discoverability", "search"], ["data", "Structured data", "box"], ["code", "Custom code", "code"]];
const SITE_MENU: Array<[Section, string, string]> = [["defaults", "Site SEO defaults", "globe"], ["sitecode", "Site custom code", "code"]];
const LANGUAGES: Array<[string, string]> = [["en", "English"], ["hi", "Hindi"], ["bn", "Bengali"], ["ta", "Tamil"], ["te", "Telugu"], ["mr", "Marathi"], ["gu", "Gujarati"], ["kn", "Kannada"], ["ml", "Malayalam"], ["pa", "Punjabi"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["ar", "Arabic"]];
const EMPTY_SEO: PageSeo = { title: "", description: "", image: "", noindex: false };
const plain = (v: string) => v.replace(/[<>]/g, "");

export interface PageSettingsProps {
  siteId: string;
  doc: FunnelDoc;
  pageId: string;
  origin: string;
  slug: string;
  onChange: (doc: FunnelDoc) => void;
  onMakeHome: (pageId: string) => void;
}

export function PageSettings({ siteId, doc, pageId, origin, slug, onChange, onMakeHome }: PageSettingsProps) {
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  const [section, setSection] = useState<Section>("overview");
  const [seo, setSeo] = useState<PageSeo>(page.seo ?? EMPTY_SEO);
  const [code, setCode] = useState<TrackingCode>(page.code ?? { header: "", footer: "" });
  const [site, setSite] = useState<SiteProfile>(doc.site ?? { ...EMPTY_PROFILE, businessName: "" });
  const [siteCode, setSiteCode] = useState<TrackingCode>(doc.tracking);
  const [links, setLinks] = useState((doc.site?.sameAs ?? []).join("\n"));
  const [meta, setMeta] = useState<MetaTag[]>(page.meta ?? []);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [network, setNetwork] = useState<"Facebook" | "LinkedIn" | "X">("Facebook");
  const [busy, setBusy] = useState<"search" | "all" | "faqs" | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  // ── Saving ──
  const dirty = useRef(false);
  const latest = useRef({ doc, seo, code, meta, site, siteCode, links });
  latest.current = { doc, seo, code, meta, site, siteCode, links };
  const merge = () => {
    const now = latest.current;
    const cleanSeo = normalizeSeo(now.seo) ?? EMPTY_SEO;
    const cleanSite = normalizeSite({ ...now.site, sameAs: now.links.split(/\s+/).filter(Boolean) })!;
    const cleanMeta = normalizeMeta(now.meta);
    const siteSet = now.doc.site || cleanSite.businessName || cleanSite.phone || cleanSite.address.city || cleanSite.sameAs.length || cleanSite.titleSuffix || cleanSite.description || cleanSite.image || cleanSite.twitter || cleanSite.hidden;
    return {
      ...now.doc,
      pages: now.doc.pages.map((p) => (p.id === page.id ? { ...p, seo: cleanSeo, code: now.code.header || now.code.footer ? now.code : undefined, meta: cleanMeta.length ? cleanMeta : undefined } : p)),
      tracking: now.siteCode,
      ...(siteSet ? { site: cleanSite } : {}),
    };
  };
  // What the draft held when we last read or wrote it: a different value later means it was changed elsewhere (Undo, Redo).
  const seen = useRef([page.seo, page.code, page.meta, doc.site, doc.tracking] as const);
  const flush = useRef(() => {});
  flush.current = () => {
    if (!dirty.current) return;
    dirty.current = false;
    const next = merge();
    const p = next.pages.find((x) => x.id === page.id)!;
    seen.current = [p.seo, p.code, p.meta, next.site, next.tracking];
    onChange(next);
  };
  useEffect(() => {
    const now = [page.seo, page.code, page.meta, doc.site, doc.tracking] as const;
    if (now.every((v, i) => v === seen.current[i])) return;
    seen.current = now;
    dirty.current = false;
    setSeo(page.seo ?? EMPTY_SEO);
    setCode(page.code ?? { header: "", footer: "" });
    setSite(doc.site ?? { ...EMPTY_PROFILE, businessName: "" });
    setMeta(page.meta ?? []);
    setSiteCode(doc.tracking);
    setLinks((doc.site?.sameAs ?? []).join("\n"));
  }, [page.seo, page.code, page.meta, doc.site, doc.tracking]);
  useEffect(() => { if (!dirty.current) return; const t = setTimeout(() => flush.current(), 600); return () => clearTimeout(t); }, [seo, code, meta, site, siteCode, links]);
  useEffect(() => () => flush.current(), []);
  const touch = () => { dirty.current = true; };
  const set = (patch: Partial<PageSeo>) => { touch(); setSeo((s) => ({ ...s, ...patch })); };
  const setS = (patch: Partial<SiteProfile>) => { touch(); setSite((s) => ({ ...s, ...patch })); };

  // ── What the page looks like with these values ──
  const draft = merge();
  const draftPage = draft.pages.find((p) => p.id === page.id)!;
  const name = siteNameOf(draft, doc.title);
  const shown = resolveSeo(draft, draftPage, name, { origin, prefix: `/site/${slug}` });
  const health = pageHealth(draft, draftPage);
  const isHome = page.id === doc.startPageId;
  const address = isHome ? `/site/${slug}` : `/site/${slug}/${page.slug}`;
  const host = origin.replace(/^https?:\/\//, "");
  const pictures = [...new Set(doc.pages.flatMap((p) => pageFacts(p).images.map((i) => i.url)))];

  // ── AI ──
  const ai = async (what: "search" | "all" | "faqs") => {
    setBusy(what); setNote(null);
    const res = await fetch(`/api/websites/${siteId}/page-seo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doc: merge(), pageId: page.id }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { suggestion?: { title: string; description: string; faqs: Array<{ q: string; a: string }> }; error?: string } | null;
    setBusy(null);
    const s = j?.suggestion;
    if (!res?.ok || !s) { setNote({ text: j?.error ?? "Could not reach the AI. Try again.", bad: true }); return; }
    if (what !== "faqs") set({ title: s.title || latest.current.seo.title, description: s.description || latest.current.seo.description });
    // Questions the owner already wrote are kept.
    const addFaqs = what !== "search" && !latest.current.seo.faqs?.length && s.faqs.length > 0;
    if (addFaqs) set({ faqs: s.faqs });
    if (what === "faqs" && !addFaqs) setNote({ text: s.faqs.length ? "You already have questions, so they were left as they are." : "The page doesn't say enough to answer any questions yet. Add more text first.", bad: true });
    else setNote({ text: what === "search" ? "New title and description written. Check them before you publish." : what === "faqs" ? "Questions added. Check the answers before you publish." : `Optimized. Check the ${addFaqs ? "title, description and questions" : "title and description"} before you publish.` });
  };

  // ── Small building blocks ──
  const card = (title: string, icon: string, about: string, children: ReactNode, action?: ReactNode) => (
    <section aria-label={title} style={box}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderBottom: "1px solid var(--border)" }}>
        <EditorIcon name={icon} size={15} />
        <div style={{ flex: 1 }}>
          <h3 style={{ margin: 0, fontSize: "0.88rem" }}>{title}</h3>
          {about && <div style={muted}>{about}</div>}
        </div>
        {action}
      </div>
      <div style={{ padding: 14, display: "grid", gap: 14 }}>{children}</div>
    </section>
  );
  const field = (label: string, input: ReactNode, help?: string, right?: ReactNode) => (
    <label style={{ display: "block" }}>
      <span style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: 600, marginBottom: 5 }}>{label}{right}</span>
      {input}
      {help && <span style={{ ...muted, display: "block", marginTop: 4 }}>{help}</span>}
    </label>
  );
  const count = (n: number, max: number, min: number) => <span style={{ ...muted, color: n === 0 ? "var(--text-muted)" : n < min || n > max ? "#f59e0b" : "#22c55e" }}>{n}/{max}{n > 0 && n < min ? " · A bit short" : n > max ? " · A bit long" : ""}</span>;
  const toggle = (label: string, help: string, on: boolean, change: (v: boolean) => void) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
      <div><div style={{ fontWeight: 600 }}>{label}</div>{help && <div style={muted}>{help}</div>}</div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => change(!on)} style={{ width: 38, height: 22, flexShrink: 0, borderRadius: 11, border: "none", padding: 2, cursor: "pointer", display: "flex", justifyContent: on ? "flex-end" : "flex-start", background: on ? "#22c55e" : "var(--border)" }}>
        <span style={{ width: 18, height: 18, borderRadius: "50%", background: "#fff" }} />
      </button>
    </div>
  );
  const text = (value: string, change: (v: string) => void, props: { placeholder?: string; maxLength?: number; label?: string } = {}) => (
    <input className="input" aria-label={props.label} style={full} value={value} placeholder={props.placeholder} maxLength={props.maxLength} onChange={(e) => change(plain(e.target.value))} />
  );
  const area = (value: string, change: (v: string) => void, rows: number, placeholder = "", mono = false) => (
    <textarea className="input" rows={rows} style={{ ...full, resize: "vertical", ...(mono ? { fontFamily: "monospace", fontSize: "0.76rem" } : {}) }} value={value} placeholder={placeholder} spellCheck={!mono} onChange={(e) => change(mono ? e.target.value : plain(e.target.value))} />
  );
  const imagePicker = (value: string, change: (v: string) => void, label: string) => (
    <div style={{ display: "grid", gap: 6 }}>
      {text(value, (v) => change(v.trim()), { placeholder: "https://…/share.png", label })}
      {pictures.length > 0 && (
        <select className="input" style={full} aria-label={`Choose ${label.toLowerCase()} from this site`} value={pictures.includes(value) ? value : ""} onChange={(e) => change(e.target.value)}>
          <option value="">Choose an image from this site…</option>
          {pictures.map((u) => <option key={u} value={u}>{u.split("/").pop()?.slice(0, 60)}</option>)}
        </select>
      )}
    </div>
  );
  const language = (value: string, change: (v: string) => void, empty?: string) => (
    <select className="input" style={full} value={value} onChange={(e) => change(e.target.value)}>
      {empty && <option value="">{empty}</option>}
      {value && !LANGUAGES.some(([c]) => c === value) && <option value={value}>{value}</option>}
      {LANGUAGES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
    </select>
  );
  const menu = ([key, label, icon]: [Section, string, string]) => (
    <button key={key} type="button" aria-current={section === key ? "page" : undefined} onClick={() => setSection(key)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 10px", borderRadius: 8, border: "none", textAlign: "left", cursor: "pointer", fontSize: "0.82rem", background: section === key ? "var(--bg-elevated)" : "transparent", color: section === key ? "var(--text-primary)" : "var(--text-secondary)", fontWeight: section === key ? 700 : 500 }}>
      <EditorIcon name={icon} size={15} /> {label}
    </button>
  );
  const group: CSSProperties = { ...muted, fontWeight: 700, padding: "12px 10px 6px", marginTop: 8, borderTop: "1px solid var(--border)", textTransform: "uppercase" };
  const sparkle = (what: "search" | "faqs") => (
    <button type="button" onClick={() => void ai(what)} disabled={!!busy} style={{ ...linkBtn, opacity: busy ? 0.5 : 1 }}><EditorIcon name="sparkle" size={14} /> {busy === what ? "Writing…" : "Generate"}</button>
  );

  const faqs = seo.faqs ?? [];
  const editMeta = (next: MetaTag[]) => { touch(); setMeta(next); };
  const setTag = (i: number, patch: Partial<MetaTag>) => editMeta(meta.map((t, n) => (n === i ? { ...t, ...patch } : t)));
  const setFaq = (i: number, patch: Partial<{ q: string; a: string }>) => set({ faqs: faqs.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
  const ogTitle = seo.ogTitle || shown.title;

  return (
    <div style={{ display: "flex", height: "100%", background: "var(--bg-base)", color: "var(--text-primary)", fontSize: "0.82rem" }}>
      <nav aria-label="Page settings" style={{ width: 200, flexShrink: 0, padding: 8, overflow: "auto", borderRight: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        {PAGE_MENU.map(menu)}
        <div style={group}>Whole site</div>
        {SITE_MENU.map(menu)}
      </nav>

      <div style={{ flex: 1, overflow: "auto", padding: 20 }}>
        {section === "overview" ? (
          <div style={{ maxWidth: 940, margin: "0 auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <div><div style={muted}>Editing</div><h2 style={{ margin: 0, fontSize: "1.1rem" }}>{shown.title}</h2></div>
              <button type="button" onClick={() => void ai("all")} disabled={!!busy} style={{ ...primary, opacity: busy ? 0.6 : 1 }}><EditorIcon name="sparkle" size={15} /> {busy === "all" ? "Optimizing…" : "Optimize with AI"}</button>
            </div>
            {note && <p role="status" style={{ margin: "0 0 12px", color: note.bad ? "var(--red-400)" : "#22c55e" }}>{note.text}</p>}
            <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 440px", minWidth: 0, display: "grid", gap: 16 }}>
                {card("Page basics", "pages", "", <>
                  {field("Web address", <input className="input" readOnly style={{ ...full, fontFamily: "monospace" }} value={address} />, `${origin}${address}`)}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                    <div><div style={{ fontWeight: 600 }}>Page status</div><div style={muted}>Hidden pages are removed from search and your sitemap.</div></div>
                    <div role="group" aria-label="Page status" style={segment}>
                      {[false, true].map((hidden) => <button key={String(hidden)} type="button" aria-pressed={seo.noindex === hidden} onClick={() => set({ noindex: hidden })} style={chip(seo.noindex === hidden)}>{hidden ? "Hidden" : "Published"}</button>)}
                    </div>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                    <div><div style={{ fontWeight: 600 }}>Homepage</div><div style={muted}>The page visitors see first at your domain.</div></div>
                    {isHome ? <span style={{ padding: "2px 10px", borderRadius: 999, background: "rgba(34,197,94,0.15)", color: "#22c55e", fontWeight: 700 }}>Homepage</span> : <button type="button" onClick={() => onMakeHome(page.id)} style={linkBtn}>Make homepage</button>}
                  </div>
                </>)}
                {card("Search", "search", "How this page appears in Google.", <>
                  {field("Search title", text(seo.title, (v) => set({ title: v }), { placeholder: shown.title, maxLength: TITLE_MAX }), "The clickable title shown in search results.", count(seo.title.length, TITLE_GOOD.max, TITLE_GOOD.min))}
                  {field("Search description", area(seo.description, (v) => set({ description: v.slice(0, DESC_MAX) }), 3, "Describe this page in one or two sentences."), "The short summary under the title in search results.", count(seo.description.length, DESC_GOOD.max, DESC_GOOD.min))}
                </>, sparkle("search"))}
                {card("Social sharing", "share", "How this page looks when shared on social media.", <>
                  {field("Share image", imagePicker(seo.image, (v) => set({ image: v }), "Share image"), "Best size: 1200 × 630 pixels.")}
                  {toggle("Use my search title", "", seo.ogTitle === undefined, (on) => set({ ogTitle: on ? undefined : shown.title }))}
                  {seo.ogTitle !== undefined && text(seo.ogTitle, (v) => set({ ogTitle: v }), { maxLength: TITLE_MAX, label: "Share title" })}
                  {toggle("Use my search description", "", seo.ogDescription === undefined, (on) => set({ ogDescription: on ? undefined : shown.description }))}
                  {seo.ogDescription !== undefined && text(seo.ogDescription, (v) => set({ ogDescription: v }), { maxLength: DESC_MAX, label: "Share description" })}
                </>)}
              </div>

              <div style={{ flex: "1 1 280px", maxWidth: 340, display: "grid", gap: 16 }}>
                <section aria-label="Google result preview" style={box}>
                  <div style={sideHead}><span style={muted}>Google result preview</span>
                    <span style={segment}>{(["desktop", "mobile"] as const).map((d) => <button key={d} type="button" aria-label={`${d} preview`} aria-pressed={device === d} onClick={() => setDevice(d)} style={chip(device === d)}><EditorIcon name={d} size={13} /></button>)}</span>
                  </div>
                  <div style={{ background: "#fff", color: "#202124", padding: "12px 14px", maxWidth: device === "mobile" ? 260 : undefined, margin: "0 auto", overflowWrap: "anywhere" }}>
                    <div style={{ fontSize: "0.7rem", color: "#4d5156" }}>{host}{address}</div>
                    <div style={{ fontSize: device === "mobile" ? "0.95rem" : "1.05rem", color: "#1a0dab", margin: "3px 0" }}>{shown.title}</div>
                    <div style={{ fontSize: "0.76rem", color: "#4d5156" }}>{shown.description || "Add a description so people know what this page is about."}</div>
                  </div>
                </section>

                <section aria-label="When shared" style={box}>
                  <div style={sideHead}><span style={muted}>When shared</span>
                    <span style={segment}>{(["Facebook", "LinkedIn", "X"] as const).map((n) => <button key={n} type="button" aria-pressed={network === n} onClick={() => setNetwork(n)} style={chip(network === n)}>{n}</button>)}</span>
                  </div>
                  <div style={{ margin: 14, border: "1px solid var(--border)", borderRadius: network === "X" ? 14 : 8, overflow: "hidden" }}>
                    {shown.image
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={shown.image} alt="" style={{ width: "100%", aspectRatio: "1200 / 630", objectFit: "cover", display: "block" }} />
                      : <div style={{ aspectRatio: "1200 / 630", display: "grid", placeItems: "center", background: "var(--bg-elevated)", color: "var(--text-muted)" }}>No share image yet</div>}
                    <div style={{ padding: "8px 10px" }}>
                      {network !== "LinkedIn" && <div style={{ ...muted, textTransform: "uppercase" }}>{host}</div>}
                      <div style={{ fontWeight: 700 }}>{ogTitle}</div>
                      {network === "Facebook" && <div style={muted}>{seo.ogDescription || shown.description}</div>}
                      {network === "LinkedIn" && <div style={muted}>{host}</div>}
                    </div>
                  </div>
                </section>

                <section aria-label="SEO health" style={box}>
                  <div style={sideHead}><strong>SEO health</strong><strong style={{ fontSize: "1.1rem", color: scoreColour(health.score) }}>{health.score}</strong></div>
                  <div style={{ margin: "12px 14px 0", height: 6, borderRadius: 3, background: "var(--bg-elevated)" }}><div style={{ width: `${health.score}%`, height: "100%", borderRadius: 3, background: scoreColour(health.score) }} /></div>
                  <ul style={{ listStyle: "none", margin: 0, padding: 14, display: "grid", gap: 5 }}>
                    {health.checks.map((c) => <li key={c.label} style={{ color: c.ok ? "var(--text-muted)" : "var(--text-primary)" }}><span aria-hidden style={{ color: c.ok ? "#22c55e" : "#f59e0b", marginRight: 8 }}>{c.ok ? "✓" : "!"}</span>{c.label}<span style={srOnly}>{c.ok ? ", done" : ", to do"}</span></li>)}
                  </ul>
                </section>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ maxWidth: 620, margin: "0 auto", display: "grid", gap: 16 }}>
            {section === "discover" && card("Discoverability", "search", "Control how search engines and AI find this page.", <>
              {toggle("Show this page in search engines", "Turn off to hide this page from Google and other search engines.", !seo.noindex, (on) => set({ noindex: !on }))}
              {toggle("Include in sitemap", "Lists this page in your sitemap so search engines find it faster.", !seo.noSitemap && !seo.noindex, (on) => set({ noSitemap: !on }))}
              {field("Page language", language(seo.lang ?? "", (v) => set({ lang: v }), "Same as the site"))}
            </>)}

            {section === "data" && <>
              {card("Structured data", "box", "Tell Google and AI assistants what this page is, so it can be shown and cited.", <>
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 5 }}>What is this page?</div>
                  <Dropdown<PageSchema> label="What is this page?" value={seo.schema ?? ""} options={PAGE_SCHEMAS} onChange={(v) => set({ schema: v })} />
                  <span style={{ ...muted, display: "block", marginTop: 4 }}>Pick the closest match. It becomes the page&apos;s schema markup.</span>
                </div>
                {toggle("Show last-updated date", "AI engines favor pages that look fresh. Uses the day you last published.", !!seo.showUpdated, (on) => set({ showUpdated: on }))}
              </>)}
              {card("Build structured data", "code", "Describe your content so search engines and AI can use it, no code needed. Empty values are left out.", <SchemaBuilder blocks={seo.blocks ?? []} onChange={(blocks) => set({ blocks })} />)}
              {card("Common questions", "agent", "Questions and answers for search and AI. Google expects them to be visible on the page too, so add an FAQ section in Design.", <>
                {note && <p role="status" style={{ margin: 0, color: note.bad ? "var(--text-secondary)" : "#22c55e", background: note.bad ? "var(--bg-elevated)" : undefined, padding: note.bad ? "8px 10px" : 0, borderRadius: 8 }}>{note.text}</p>}
                {faqs.length === 0 && <div style={muted}>No questions yet. Add some, or generate them with AI.</div>}
                {faqs.map((f, i) => (
                  <div key={i} style={{ display: "grid", gap: 6, paddingBottom: 10, borderBottom: "1px solid var(--border)" }}>
                    {text(f.q, (v) => setFaq(i, { q: v }), { placeholder: "Question", maxLength: 200, label: `Question ${i + 1}` })}
                    {area(f.a, (v) => setFaq(i, { a: v.slice(0, 600) }), 2, "Answer")}
                    <button type="button" onClick={() => set({ faqs: faqs.filter((_, n) => n !== i) })} style={{ ...linkBtn, color: "var(--red-400)", justifySelf: "start" }}>Remove</button>
                  </div>
                ))}
                <button type="button" disabled={faqs.length >= FAQ_MAX} onClick={() => set({ faqs: [...faqs, { q: "", a: "" }] })} style={{ ...outline, justifySelf: "start" }}><EditorIcon name="plus" size={14} /> Add a question</button>
              </>, sparkle("faqs"))}
            </>}

            {section === "code" && card("Custom code", "code", "Runs on this page only. Use Site custom code for every page.", <>
              <p role="note" style={notice}>{CUSTOM_CODE_NOTICE}</p>
              {field("Code in the page header", area(code.header, (v) => { touch(); setCode({ ...code, header: v }); }, 5, "<!-- verification tags, pixels, page-specific schema -->", true), "Schema and pixels. For verification tags use Custom meta tags below.")}
              {field("Code before the page ends", area(code.footer, (v) => { touch(); setCode({ ...code, footer: v }); }, 5, "<!-- scripts that run before </body> -->", true), "Scripts.")}
              <details open={meta.length > 0 || undefined} style={{ border: "1px dashed var(--border)", borderRadius: 8, padding: "8px 12px" }}>
                <summary style={{ cursor: "pointer", fontWeight: 600 }}>Custom meta tags</summary>
                <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                  <div style={muted}>Add name / content meta tags, such as a verification code. They are in the page as it is delivered, on every address, once you publish.</div>
                  {meta.map((t, i) => (
                    <div key={i} style={{ display: "grid", gap: 4 }}>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input className="input" aria-label={`Meta tag ${i + 1} name`} placeholder="name" maxLength={60} value={t.name} onChange={(e) => setTag(i, { name: e.target.value.replace(/[^A-Za-z0-9._:-]/g, "") })} style={{ width: "35%" }} />
                        <input className="input" aria-label={`Meta tag ${i + 1} content`} placeholder="content" maxLength={500} value={t.content} onChange={(e) => setTag(i, { content: plain(e.target.value) })} style={{ flex: 1, minWidth: 0 }} />
                        <button type="button" aria-label={`Delete meta tag ${i + 1}`} onClick={() => editMeta(meta.filter((_, n) => n !== i))} style={outline}><EditorIcon name="trash" size={14} /></button>
                      </div>
                      {isReservedMeta(t.name) && <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.72rem" }}>&quot;{t.name}&quot; is written from your search and social settings, so this one is not used.</div>}
                    </div>
                  ))}
                  <button type="button" disabled={meta.length >= META_MAX} onClick={() => editMeta([...meta, { name: "", content: "" }])} style={{ ...outline, justifySelf: "start" }}><EditorIcon name="plus" size={14} /> Add a tag</button>
                </div>
              </details>
            </>)}

            {section === "sitecode" && card("Site custom code", "code", "Runs on every page of this site, including pages in funnels.", <>
              <p role="note" style={notice}>{CUSTOM_CODE_NOTICE}</p>
              {field("Code in the page header", area(siteCode.header, (v) => { touch(); setSiteCode({ ...siteCode, header: v }); }, 5, "<!-- analytics, pixels -->", true))}
              {field("Code before the page ends", area(siteCode.footer, (v) => { touch(); setSiteCode({ ...siteCode, footer: v }); }, 5, "<!-- chat widgets -->", true))}
            </>)}

            {section === "defaults" && <>
              <p style={{ margin: 0, padding: "10px 14px", borderRadius: 8, background: "var(--accent-glow)" }}>These apply to every page on the site. Each page can override them.</p>
              {card("Site basics", "globe", "", <>
                {field("Add to every page title", text(site.titleSuffix ?? "", (v) => setS({ titleSuffix: v }), { placeholder: "· Acme Co", maxLength: 40 }), 'Appended to each page\'s title, e.g. "· Acme Co".')}
                {field("Default search description", area(site.description ?? "", (v) => setS({ description: v.slice(0, DESC_MAX) }), 2))}
                {field("Default language", language(site.language, (v) => setS({ language: v })))}
                {toggle("Show the site in search engines", "Turn off while building; turn on to go live.", !site.hidden, (on) => setS({ hidden: !on }))}
              </>)}
              {card("Default social sharing", "share", "Used when a page has no share image of its own.", <>
                {field("Default share image", imagePicker(site.image ?? "", (v) => setS({ image: v }), "Default share image"), "Best size: 1200 × 630 pixels.")}
                {field("X (Twitter) handle", text(site.twitter ?? "", (v) => setS({ twitter: v.trim() }), { placeholder: "@yourbusiness", maxLength: 16 }))}
              </>)}
              {card("Business information", "box", "Powers rich results and AI answers about your business. Only what you fill in is published.", <>
                <div style={two}>
                  {field("Business name", text(site.businessName, (v) => setS({ businessName: v }), { maxLength: 80 }))}
                  {field("Business type", <select className="input" style={full} value={site.kind} onChange={(e) => setS({ kind: e.target.value as SiteProfile["kind"] })}>{SITE_KINDS.map((k) => <option key={k} value={k}>{SITE_KIND_LABEL[k]}</option>)}</select>)}
                  {field("Phone", text(site.phone, (v) => setS({ phone: v })))}
                  {field("Email", text(site.email, (v) => setS({ email: v })))}
                  {field("Year started", text(site.foundingYear, (v) => setS({ foundingYear: v.replace(/\D/g, "") }), { maxLength: 4 }))}
                  {field("Opening hours", text(site.hours, (v) => setS({ hours: v }), { placeholder: "Mon to Sat, 9 am to 7 pm" }))}
                </div>
                {field("Logo address", text(site.logo, (v) => setS({ logo: v.trim() }), { placeholder: "https://…" }))}
                <div style={two}>
                  {(["street", "city", "region", "postalCode", "country"] as const).map((k) => {
                    const label = k === "postalCode" ? "Postal code" : k[0].toUpperCase() + k.slice(1);
                    return <span key={k}>{field(label, text(site.address[k], (v) => setS({ address: { ...site.address, [k]: v } })))}</span>;
                  })}
                </div>
                {field("Your official profiles (one address per line)", area(links, (v) => { touch(); setLinks(v); }, 3, "https://www.facebook.com/yourbusiness"))}
              </>)}
              {card("AI search", "agent", "Control whether AI assistants can read your site.", <>
                {AI_POLICIES.map((p) => (
                  <label key={p} style={{ display: "flex", gap: 8, cursor: "pointer" }}>
                    <input type="radio" name="ai-policy" checked={site.ai.policy === p} onChange={() => setS({ ai: { policy: p } })} />
                    <span><strong>{AI_POLICY_LABEL[p].name}</strong><br /><span style={muted}>{AI_POLICY_LABEL[p].text}</span></span>
                  </label>
                ))}
              </>)}
            </>}
          </div>
        )}
        <p style={{ ...muted, textAlign: "center", marginTop: 18 }}>Changes are saved to your draft as you type. Publish to make them live.</p>
      </div>
    </div>
  );
}

const scoreColour = (n: number): string => (n >= 75 ? "#22c55e" : n >= 40 ? "#f59e0b" : "#ef4444");
const box: CSSProperties = { border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-panel)", overflow: "hidden" };
const sideHead: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "9px 14px", borderBottom: "1px solid var(--border)" };
const muted: CSSProperties = { color: "var(--text-muted)", fontSize: "0.72rem" };
const full: CSSProperties = { width: "100%", boxSizing: "border-box" };
const two: CSSProperties = { display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" };
const segment: CSSProperties = { display: "inline-flex", gap: 2, padding: 2, border: "1px solid var(--border)", borderRadius: 8 };
const chip = (on: boolean): CSSProperties => ({ display: "inline-flex", border: "none", borderRadius: 6, padding: "3px 9px", cursor: "pointer", fontSize: "0.72rem", fontWeight: 700, background: on ? "var(--bg-elevated)" : "transparent", color: on ? "var(--text-primary)" : "var(--text-muted)" });
const primary: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 16px", borderRadius: 8, border: "none", background: "var(--accent)", color: "#fff", fontWeight: 700, fontSize: "0.8rem", cursor: "pointer" };
const outline: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", cursor: "pointer", fontSize: "0.78rem" };
const linkBtn: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 5, border: "none", background: "none", padding: 0, color: "var(--accent-light)", cursor: "pointer", fontSize: "0.76rem", fontWeight: 600 };
const notice: CSSProperties = { margin: 0, padding: "10px 12px", borderRadius: 8, background: "var(--accent-glow)" };
const srOnly: CSSProperties = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" };
