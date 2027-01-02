"use client";

// The editor's Domain tab: the website's own web address (Add domain, what to set at the registrar, its status) and the site's details.

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { EditorIcon } from "@/components/builder/editor-icons";
import { DomainStatus, useDomain, type Method } from "@/components/link-in-bio/domain-status";
import { Modal, toast } from "@/components/pipeline/ui";
import { isBareDomain } from "@/lib/link-in-bio/shared";

interface SiteInfo { id: string; name: string; slug: string; status: "draft" | "published"; createdAt?: number; publishedAt: number | null; settings?: { sitemap: boolean; pageViews: boolean } }
interface DayViews { day: string; views: number }

/** "https://WWW.Brand.com/page " → "www.brand.com". The server checks it again. */
export const cleanHostname = (raw: string): string => raw.replace(/\s+/g, "").toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
const day = (at: number | null | undefined) => (at ? new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

export interface DomainSettingsProps {
  siteId: string;
  /** `/api/websites/:id/domain` */
  endpoint: string;
  onPublish: () => void;
  publishing: boolean;
  /** The site was renamed: the open document takes the new title too. */
  onRenamed: (name: string) => void;
}

export function DomainSettings({ siteId, endpoint, onPublish, publishing, onRenamed }: DomainSettingsProps) {
  const { domain, setup, nsAvailable, loaded, busy, problems, error, checking, act } = useDomain(endpoint);
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState("");
  const [forceRecords, setForceRecords] = useState(false);
  const [info, setInfo] = useState<SiteInfo | null>(null);
  const [views, setViews] = useState<DayViews[]>([]);
  const [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);

  const host = cleanHostname(input);
  const method: Method = nsAvailable && isBareDomain(host) && !forceRecords ? "nameservers" : "records";

  // Records that can't work are no use to an owner. A bare domain with an A record doesn't need the target name.
  const ready = !setup || setup.targetResolves || (!!domain?.isApex && setup.platformIp && domain.method === "records");

  const loadInfo = useCallback(async () => {
    const res = await fetch(`/api/websites/${siteId}`, { cache: "no-store" }).catch(() => null);
    const j = res?.ok ? ((await res.json().catch(() => null)) as { site?: SiteInfo; views?: DayViews[] } | null) : null;
    if (j?.site) { setInfo(j.site); setViews(j.views ?? []); }
  }, [siteId]);
  // Again after a publish finishes, so the status and date are current.
  useEffect(() => { if (!publishing) void loadInfo(); }, [publishing, loadInfo]);

  const add = async () => {
    if (!host || !(await act("connect", { hostname: host, method }))) return;
    setAdding(false); setInput(""); setForceRecords(false);
  };
  const rename = async () => {
    const name = (renaming ?? "").trim();
    const res = await fetch(`/api/websites/${siteId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { site?: SiteInfo; error?: string } | null;
    if (!res?.ok || !j?.site) { toast(j?.error ?? "Could not rename the website.", "error"); return; }
    setRenaming(null); onRenamed(j.site.name); void loadInfo();
  };
  const toggle = async (key: "sitemap" | "pageViews", on: boolean) => {
    setSaving(true);
    const res = await fetch(`/api/websites/${siteId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { [key]: on } }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { site?: SiteInfo; error?: string } | null;
    setSaving(false);
    if (!res?.ok || !j?.site) { toast(j?.error ?? "Could not save that.", "error"); return; }
    setInfo(j.site);
  };
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast("Copied.", "success"), () => toast("Copy failed. Select it and copy.", "error"));
  const address = info && typeof window !== "undefined" ? `${window.location.origin}/site/${info.slug}` : "";

  const total = (n: number) => views.slice(0, n).reduce((sum, v) => sum + v.views, 0);
  const switchRow = (key: "sitemap" | "pageViews", label: string, about: string) => {
    const on = info?.settings?.[key] !== false;
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 16, justifyContent: "space-between" }}>
        <div>
          <div style={{ fontWeight: 700 }}>{label}</div>
          <div style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>{about}</div>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={!info || saving} onClick={() => void toggle(key, !on)}
          style={{ width: 38, height: 22, flexShrink: 0, borderRadius: 11, border: "none", padding: 2, cursor: "pointer", display: "flex", justifyContent: on ? "flex-end" : "flex-start", background: on ? "#22c55e" : "var(--border)" }}>
          <span style={{ width: 18, height: 18, borderRadius: "50%", background: "#fff" }} />
        </button>
      </div>
    );
  };
  const detail = (label: string, value: ReactNode) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, minHeight: 30 }}>
      <span style={{ color: "var(--text-muted)" }}>{label}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, overflowWrap: "anywhere", textAlign: "right" }}>{value}</span>
    </div>
  );

  return (
    <div style={{ display: "flex", height: "100%", background: "var(--bg-base)", color: "var(--text-primary)" }}>
      <nav aria-label="Domain settings" style={{ width: 200, flexShrink: 0, padding: 8, borderRight: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        <div aria-current="page" style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 8, background: "var(--bg-elevated)", fontSize: "0.82rem", fontWeight: 700 }}>
          <EditorIcon name="globe" size={15} /> Domain Settings
        </div>
      </nav>

      <div style={{ flex: 1, overflow: "auto", padding: 20 }}>
        <div style={{ maxWidth: 620, fontSize: "0.82rem" }}>
          <section aria-label="Domains" style={{ paddingBottom: 20, borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h2 style={heading}>Domains</h2>
              <button type="button" aria-expanded={adding} onClick={() => setAdding((v) => !v)} style={primary}><EditorIcon name="plus" size={14} /> {domain ? "Change domain" : "Add domain"}</button>
            </div>

            {adding && (
              <form onSubmit={(e) => { e.preventDefault(); void add(); }} style={{ ...card, marginBottom: 12 }}>
                <label htmlFor="site-domain" style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>Domain</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input id="site-domain" className="input" autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="yourbusiness.com" maxLength={253} autoComplete="off" spellCheck={false} style={{ flex: 1, minWidth: 0 }} />
                  <button type="submit" disabled={busy || !host} style={{ ...primary, opacity: busy || !host ? 0.5 : 1 }}>{busy ? "Adding…" : "Add domain"}</button>
                </div>
                <p style={hint}>Type your domain, such as yourbusiness.com or www.yourbusiness.com. Leave out https://.</p>
                {method === "nameservers" && (
                  <p style={hint}>
                    You will change this domain&apos;s name servers, which moves all its DNS to us. Email and other records on it stop working unless you add them again.{" "}
                    <button type="button" onClick={() => setForceRecords(true)} style={link}>Use DNS records instead</button>
                  </p>
                )}
              </form>
            )}
            {error && <p role="alert" style={{ color: "var(--red-400)", margin: "0 0 10px" }}>{error}</p>}

            {!!setup?.problems.length && (
              <div role="note" style={{ ...card, marginBottom: 12, borderColor: setup.targetResolves ? "var(--border)" : "var(--red-400)" }}>
                <strong>Server setup (only admins see this)</strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18, color: "var(--text-muted)", lineHeight: 1.6 }}>{setup.problems.map((p) => <li key={p}>{p}</li>)}</ul>
              </div>
            )}

            {domain && !ready && !setup?.problems.length ? (
              <div style={card}>
                <p style={{ margin: "0 0 10px" }}><code>{domain.hostname}</code> is saved. Custom domains are being set up, so there is nothing for you to add yet. Please check back later.</p>
                <button type="button" disabled={busy} onClick={() => void act("remove")} style={{ ...link, color: "var(--red-400)" }}>Remove domain</button>
              </div>
            ) : domain ? (
              <div style={card}>
                {info?.status === "draft" && (
                  <p style={{ margin: "0 0 12px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    Publish your site to put it live on this domain.
                    <button type="button" onClick={onPublish} disabled={publishing} style={primary}>{publishing ? "Publishing…" : "Publish"}</button>
                  </p>
                )}
                <DomainStatus domain={domain} busy={busy} problems={problems} checking={checking} onVerify={() => void act("verify")} onRemove={() => void act("remove")} />
              </div>
            ) : (
              <p style={{ color: "var(--text-muted)", margin: 0 }}>{loaded ? "No custom domains configured." : error ? "" : "Loading…"}</p>
            )}
          </section>

          <section aria-label="Site Info" style={{ paddingTop: 20 }}>
            <h2 style={{ ...heading, display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}><EditorIcon name="globe" size={15} /> Site Info</h2>
            {info && (
              <div style={card}>
                {detail("Name", <><strong>{info.name}</strong><button type="button" onClick={() => setRenaming(info.name)} style={link}>Rename</button></>)}
                {detail("Web address", <><code>{address}</code><button type="button" aria-label="Copy web address" onClick={() => void copy(address)} style={link}><EditorIcon name="copy" size={14} /></button></>)}
                {detail("Status", <span style={{ padding: "2px 10px", borderRadius: 7, border: "1px solid var(--border)", fontWeight: 700 }}>{info.status === "published" ? "Published" : "Draft"}</span>)}
                {detail("Last published", day(info.publishedAt))}
                {detail("Created", day(info.createdAt))}
              </div>
            )}
          </section>

          <section aria-label="Sitemap" style={{ marginTop: 20, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
            {switchRow("sitemap", "Sitemap", "Generate an XML sitemap so search engines can find every page.")}
          </section>

          <section aria-label="Page views" style={{ marginTop: 20, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
            {switchRow("pageViews", "Page views", "Count visits to the published website. No cookies, and nothing about the visitor is kept.")}
            {views.length > 0 && (
              <div style={{ ...card, marginTop: 12 }}>
                <p style={{ margin: "0 0 8px" }}>Today <strong>{total(1)}</strong> · Last 7 days <strong>{total(7)}</strong> · Last 30 days <strong>{total(30)}</strong></p>
                {views.slice(0, 7).map((v) => (
                  <div key={v.day} style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)" }}><span>{v.day}</span><span>{v.views}</span></div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {renaming !== null && (
        <Modal title="Rename website" onClose={() => setRenaming(null)} width={420} footer={<button className="btn-primary" disabled={renaming.trim().length < 2} onClick={() => void rename()}>Save name</button>}>
          <input className="input" aria-label="Website name" value={renaming} maxLength={60} onChange={(e) => setRenaming(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        </Modal>
      )}
    </div>
  );
}

const heading: CSSProperties = { margin: 0, fontSize: "0.9rem", fontWeight: 700 };
const card: CSSProperties = { border: "1px solid var(--border)", borderRadius: 10, padding: 14, background: "var(--bg-panel)" };
const primary: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: "none", background: "var(--accent)", color: "#fff", fontWeight: 700, fontSize: "0.78rem", cursor: "pointer", whiteSpace: "nowrap" };
const hint: CSSProperties = { margin: "8px 0 0", color: "var(--text-muted)", fontSize: "0.74rem" };
const link: CSSProperties = { border: "none", background: "none", padding: 0, color: "var(--accent-light)", cursor: "pointer", fontSize: "0.76rem", display: "inline-flex" };
