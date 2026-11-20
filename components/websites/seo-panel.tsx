"use client";

import { useState } from "react";
import type { FunnelDoc } from "@/components/builder/model";
import { AI_POLICIES, AI_POLICY_LABEL, DESC_MAX, EMPTY_PROFILE, SITE_KINDS, SITE_KIND_LABEL, TITLE_MAX, cleanText, cleanUrl, normalizeSite, type PageSeo, type SiteProfile } from "@/components/builder/site-seo";
import { pageFacts, resolveSeo, siteNameOf } from "@/lib/websites/seo";
import { Modal } from "./modal";

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const hint: React.CSSProperties = { fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 3 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const tabBtn = (on: boolean): React.CSSProperties => ({ padding: "0.35rem 0.9rem", borderRadius: 999, fontSize: "0.8rem", fontWeight: 700, cursor: "pointer", background: on ? "var(--bg-elevated)" : "transparent", color: "var(--text-primary)", border: on ? "1.5px solid var(--accent)" : "1px solid var(--border)" });

const Count = ({ n, max }: { n: number; max: number }) => <span style={{ float: "right", fontWeight: 600, color: n > max ? "var(--danger, #EF4444)" : "var(--text-muted)" }}>{n}/{max}</span>;

/** Search & AI visibility of a website: this page's title, description and share image, and the business behind the whole site. */
export function SeoPanel({ doc, pageId, origin, slug, onSave, onClose }: { doc: FunnelDoc; pageId: string; origin: string; slug: string; onSave: (doc: FunnelDoc) => void; onClose: () => void }) {
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  const [tab, setTab] = useState<"page" | "site">("page");
  const [seo, setSeo] = useState<PageSeo>(page.seo ?? { title: "", description: "", image: "", noindex: false });
  const [site, setSite] = useState<SiteProfile>(doc.site ?? { ...EMPTY_PROFILE, businessName: doc.title === "Untitled funnel" ? "" : doc.title });
  const [links, setLinks] = useState((doc.site?.sameAs ?? []).join("\n"));
  const [langs, setLangs] = useState((doc.site?.languages ?? []).map((l) => `${l.code} ${l.url}`).join("\n"));

  const draft: FunnelDoc = { ...doc, site, pages: doc.pages.map((p) => (p.id === page.id ? { ...p, seo } : p)) };
  const name = siteNameOf(draft, doc.title);
  const where = { origin, prefix: `/site/${slug}` };
  const shown = resolveSeo(draft, draft.pages.find((p) => p.id === page.id)!, name, where);
  const facts = pageFacts(page);
  const noAlt = facts.images.filter((i) => !i.alt).length;
  const setAddr = (k: keyof SiteProfile["address"], v: string) => setSite((s) => ({ ...s, address: { ...s.address, [k]: v } }));

  const save = () => {
    const cleaned = normalizeSite({ ...site, sameAs: links.split(/\s+/).map(cleanUrl).filter(Boolean), languages: langs.split("\n").map((l) => l.trim().split(/\s+/)).filter((x) => x.length >= 2).map(([code, url]) => ({ code, url })) });
    const next: FunnelDoc = { ...doc, pages: doc.pages.map((p) => (p.id === page.id ? { ...p, seo: { title: cleanText(seo.title, TITLE_MAX), description: cleanText(seo.description, DESC_MAX), image: cleanUrl(seo.image), noindex: seo.noindex } } : p)) };
    onSave(cleaned && (cleaned.businessName || cleaned.phone || cleaned.address.street || cleaned.address.city || cleaned.sameAs.length || doc.site) ? { ...next, site: cleaned } : next);
    onClose();
  };

  return (
    <Modal title="Search & AI visibility" onClose={onClose} footer={<>
      <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" onClick={save}>Save</button>
    </>}>
      <div role="tablist" aria-label="Search and AI settings" style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        <button type="button" role="tab" aria-selected={tab === "page"} style={tabBtn(tab === "page")} onClick={() => setTab("page")}>This page</button>
        <button type="button" role="tab" aria-selected={tab === "site"} style={tabBtn(tab === "site")} onClick={() => setTab("site")}>Business &amp; AI</button>
      </div>

      {tab === "page" ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div aria-label="How this page looks in Google" style={{ background: "#FFFFFF", color: "#202124", borderRadius: 10, padding: "0.8rem 1rem", border: "1px solid var(--border)" }}>
            <div style={{ fontSize: "0.72rem", color: "#4D5156", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shown.canonical}</div>
            <div style={{ fontSize: "1.1rem", color: "#1A0DAB", margin: "2px 0" }}>{shown.title}</div>
            <div style={{ fontSize: "0.82rem", color: "#4D5156" }}>{shown.description || "No description yet: search engines will pick some text from the page."}</div>
          </div>

          <div>
            <label style={lab} htmlFor="sp-title">Page title<Count n={seo.title.length} max={TITLE_MAX} /></label>
            <input id="sp-title" className="input" style={full} value={seo.title} placeholder={shown.title} onChange={(e) => setSeo({ ...seo, title: e.target.value.replace(/[<>]/g, "") })} />
            <div style={hint}>What shows as the blue link in Google. Aim for 50 to 60 characters with what the page is about and your business name.</div>
          </div>
          <div>
            <label style={lab} htmlFor="sp-desc">Description<Count n={seo.description.length} max={DESC_MAX} /></label>
            <textarea id="sp-desc" className="input" rows={3} style={full} value={seo.description} placeholder={shown.description} onChange={(e) => setSeo({ ...seo, description: e.target.value.replace(/[<>]/g, "") })} />
            <div style={hint}>One or two sentences, about 120 to 155 characters, saying what a visitor gets.</div>
          </div>
          <div>
            <label style={lab} htmlFor="sp-img">Share image address</label>
            <input id="sp-img" className="input" style={full} value={seo.image} placeholder="https://… (shown when the page is shared on WhatsApp or Facebook)" onChange={(e) => setSeo({ ...seo, image: e.target.value.trim() })} />
            <div style={hint}>{seo.image || !shown.image ? "Leave empty to use your logo or the first picture on the page." : ""}</div>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.84rem" }}>
            <input type="checkbox" checked={seo.noindex} onChange={(e) => setSeo({ ...seo, noindex: e.target.checked })} />
            <span><strong>Hide this page from search engines</strong><br /><span style={hint}>Use it for thank-you pages and anything private. It is also left out of the sitemap.</span></span>
          </label>

          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
            <strong style={{ fontSize: "0.82rem" }}>Quick checks for this page</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: "1.1rem", fontSize: "0.8rem", display: "grid", gap: 3 }}>
              <li>{facts.h1 ? "✓ The page has a main heading. The first headline becomes the H1; later ones are sub-headings." : "✗ No headline on this page. Add a Headline so search engines know what it is about."}</li>
              <li>{facts.paragraphs.join(" ").split(/\s+/).length >= 150 ? "✓ There is enough text to be read and quoted." : "✗ Little text on this page. Pages with 150+ words of real content do much better."}</li>
              <li>{facts.images.length === 0 ? "– No images on this page." : noAlt === 0 ? "✓ Every image has a description (alt text)." : `✗ ${noAlt} image${noAlt > 1 ? "s have" : " has"} no alt text. Select the image and fill in "Alt text".`}</li>
              <li>{facts.faqs.length ? `✓ ${facts.faqs.length} FAQ question${facts.faqs.length > 1 ? "s" : ""} found. They are added as structured data.` : "– A FAQ block with real customer questions helps answer engines and AI quote you."}</li>
            </ul>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-secondary)" }}>These details are shared by every page. They become structured data (so Google and AI systems can read your business as facts) and your robots.txt and llms.txt files. Only what you fill in is published.</p>
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div><label style={lab} htmlFor="sb-name">Business name</label><input id="sb-name" className="input" style={full} maxLength={80} value={site.businessName} onChange={(e) => setSite({ ...site, businessName: e.target.value })} /></div>
            <div><label style={lab} htmlFor="sb-kind">Type of site</label><select id="sb-kind" className="input" style={full} value={site.kind} onChange={(e) => setSite({ ...site, kind: e.target.value as SiteProfile["kind"] })}>{SITE_KINDS.map((k) => <option key={k} value={k}>{SITE_KIND_LABEL[k]}</option>)}</select></div>
            <div><label style={lab} htmlFor="sb-phone">Phone</label><input id="sb-phone" className="input" style={full} value={site.phone} onChange={(e) => setSite({ ...site, phone: e.target.value })} /></div>
            <div><label style={lab} htmlFor="sb-email">Email</label><input id="sb-email" className="input" style={full} value={site.email} onChange={(e) => setSite({ ...site, email: e.target.value })} /></div>
            <div><label style={lab} htmlFor="sb-year">Year started</label><input id="sb-year" className="input" style={full} maxLength={4} placeholder="2015" value={site.foundingYear} onChange={(e) => setSite({ ...site, foundingYear: e.target.value.replace(/\D/g, "") })} /></div>
            <div><label style={lab} htmlFor="sb-lang">Language code</label><input id="sb-lang" className="input" style={full} maxLength={10} placeholder="en" value={site.language} onChange={(e) => setSite({ ...site, language: e.target.value.trim() })} /></div>
          </div>
          <div><label style={lab} htmlFor="sb-logo">Logo address</label><input id="sb-logo" className="input" style={full} placeholder="https://…" value={site.logo} onChange={(e) => setSite({ ...site, logo: e.target.value.trim() })} /></div>
          <fieldset style={{ border: 0, margin: 0, padding: 0, display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            <legend style={{ ...lab, marginBottom: 6 }}>Address (shown to Google as a local business)</legend>
            {(["street", "city", "region", "postalCode", "country"] as const).map((k) => <input key={k} className="input" style={full} aria-label={k === "postalCode" ? "Postal code" : k[0].toUpperCase() + k.slice(1)} placeholder={k === "postalCode" ? "Postal code" : k[0].toUpperCase() + k.slice(1)} value={site.address[k]} onChange={(e) => setAddr(k, e.target.value)} />)}
          </fieldset>
          <div><label style={lab} htmlFor="sb-hours">Opening hours</label><input id="sb-hours" className="input" style={full} placeholder="Mon to Sat, 9 am to 7 pm" value={site.hours} onChange={(e) => setSite({ ...site, hours: e.target.value })} /></div>
          <div>
            <label style={lab} htmlFor="sb-links">Your official profiles (one address per line)</label>
            <textarea id="sb-links" className="input" rows={4} style={full} placeholder={"https://www.facebook.com/yourbusiness\nhttps://www.instagram.com/yourbusiness\nhttps://g.page/yourbusiness"} value={links} onChange={(e) => setLinks(e.target.value)} />
            <div style={hint}>Google Business Profile, Facebook, Instagram, LinkedIn, YouTube. They help search and AI tell it is really you.</div>
          </div>
          <div>
            <label style={lab} htmlFor="sb-langs">The same site in other languages (optional)</label>
            <textarea id="sb-langs" className="input" rows={3} style={full} placeholder={"hi https://hindi.example.com\nmr https://marathi.example.com"} value={langs} onChange={(e) => setLangs(e.target.value)} />
            <div style={hint}>One per line: the language code, then the address of that version. Tells Google which version to show to whom.</div>
          </div>
          <fieldset style={{ border: 0, margin: 0, padding: 0, display: "grid", gap: 6 }}>
            <legend style={{ ...lab, marginBottom: 6 }}>AI crawlers</legend>
            {AI_POLICIES.map((p) => (
              <label key={p} style={{ display: "flex", gap: 8, padding: "0.5rem 0.7rem", borderRadius: 10, border: site.ai.policy === p ? "1.5px solid var(--accent)" : "1px solid var(--border)", cursor: "pointer" }}>
                <input type="radio" name="sb-ai" checked={site.ai.policy === p} onChange={() => setSite({ ...site, ai: { policy: p } })} />
                <span><strong style={{ fontSize: "0.84rem" }}>{AI_POLICY_LABEL[p].name}</strong><br /><span style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>{AI_POLICY_LABEL[p].text}</span></span>
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </Modal>
  );
}
