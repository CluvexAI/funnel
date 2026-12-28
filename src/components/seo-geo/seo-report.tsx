"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { FIXABLE_ACTIONS } from "@/lib/seo-geo/recipes";
import { reportMarkdown, summaryText } from "@/lib/seo-geo/report";
import type { Change, FixSet, SeoScan } from "@/lib/seo-geo/types";
import { useBrand } from "@/lib/sync/brand";
import { useMe } from "@/components/auth/use-me";
import { cleanContact, type AuditContact } from "@/lib/ai-audit/contact";
import { ContactFooter } from "./contact-footer";
import { printReport } from "./print-report";
import { StoryReport, type FixControls } from "./story-report";

const download = (name: string, text: string, type: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

export type { FixControls };

/** Every section of the report, in the same story layout on the reseller's page and on the shared public link (see story-report.tsx). */
export function ReportBody({ scan, controls, onCopy, embedded, children }: { scan: SeoScan; controls?: FixControls; onCopy?: (text: string, ok: string) => void; embedded?: boolean; children?: ReactNode }) {
  return <StoryReport scan={scan} controls={controls} onCopy={onCopy} embedded={embedded}>{children}</StoryReport>;
}

export function SeoReportRoute() {
  const { id } = useParams<{ id: string }>();
  return <SeoReport id={String(id ?? "")} />;
}

async function post<T>(url: string, body?: unknown, method = "POST"): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

export function SeoReport({ id }: { id: string }) {
  const router = useRouter();
  const brand = useBrand();
  const me = useMe();
  // Who prepared the report: the account holder, from Settings, Branding. Read live, so a change there shows at once.
  const mine: AuditContact = cleanContact({ company: brand.name, person: brand.contactPerson || me?.name || "", whatsapp: brand.whatsapp, phone: brand.phone, website: brand.website });
  const [scan, setScan] = useState<SeoScan | null | undefined>(undefined);
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fixes, setFixes] = useState<FixSet | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [fixErr, setFixErr] = useState("");
  const [shared, setShared] = useState("");
  const [applied, setApplied] = useState<{ siteId: string; n: number } | null>(null);

  useEffect(() => {
    let stop = false, timer = 0;
    const tick = async () => {
      try {
        const r = await fetch(`/api/seo-geo/${id}`, { cache: "no-store" });
        const j = (await r.json().catch(() => ({}))) as { scan?: SeoScan };
        if (stop) return;
        if (!r.ok || !j.scan) { setScan(null); return; }
        setScan(j.scan);
        if (j.scan.fixes) { setFixes(j.scan.fixes); }
        if (j.scan.slug) setShared(`/seo-report/${j.scan.slug}`);
        if (j.scan.status === "scanning") timer = window.setTimeout(() => void tick(), 2000);
      } catch { if (!stop) setScan(null); }
    };
    void tick();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [id]);

  const flash = (m: string) => { setNote(m); window.setTimeout(() => setNote(""), 3500); };
  const back = <Link href="/seo-geo/audit" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to scans</Link>;

  if (scan === undefined) return <div className="page-header">{back}<p style={{ color: "var(--text-muted)" }}>Loading…</p></div>;
  if (scan === null) return <div className="page-header">{back}<div className="card"><p style={{ margin: 0 }}>This scan could not be found.</p></div></div>;

  if (scan.status !== "ready") {
    return (
      <div>
        <div className="page-header">{back}<h1 className="page-title">{scan.host}</h1></div>
        <div className="card" role="status" aria-live="polite">
          <p style={{ margin: "0 0 0.6rem", color: scan.status === "failed" ? "var(--danger, #EF4444)" : undefined }}>{scan.status === "failed" ? scan.stage : `${scan.stage}…`}</p>
          {scan.status === "scanning" ? <div style={{ height: 8, borderRadius: 8, background: "var(--border)", overflow: "hidden" }}><div style={{ width: `${scan.percent}%`, height: "100%", background: "var(--accent)", transition: "width .3s" }} /></div> : <Link className="btn btn-primary" href="/seo-geo">Try again</Link>}
        </div>
      </div>
    );
  }

  const copy = (text: string, ok: string) => navigator.clipboard.writeText(text).then(() => flash(ok), () => flash("Could not copy automatically. Select the link below and copy it."));
  const isDraft = scan.mode === "draft";
  const toggle = (aid: string) => setSelected((s) => { const n = new Set(s); if (n.has(aid)) n.delete(aid); else n.add(aid); return n; });
  const fixable = scan.actions.filter((a) => FIXABLE_ACTIONS.has(a.id));
  const quick = scan.actions.filter((a) => a.quickWin).map((a) => a.id);

  const rescan = async () => {
    setBusy("rescan");
    const r = isDraft && scan.siteId ? await post<{ id?: string }>("/api/seo-geo", { mode: "draft", siteId: scan.siteId }) : await post<{ id?: string }>("/api/seo-geo", { url: scan.url, depth: scan.depth, siteId: scan.siteId });
    setBusy("");
    if (r.ok && r.data.id) router.push(`/seo-geo/${r.data.id}`); else flash(r.error ?? "Could not start the scan.");
  };
  const share = async () => {
    setBusy("share");
    const r = await post<{ path?: string }>(`/api/seo-geo/${scan.id}/share`);
    setBusy("");
    if (r.ok && r.data.path) { setShared(r.data.path); void copy(`${window.location.origin}${r.data.path}`, "Share link created and copied. Anyone with it can read this report."); } else flash(r.error ?? "Could not create the link.");
  };
  const toggleAuto = async () => {
    const r = await post<{ auto?: boolean }>(`/api/seo-geo/${scan.id}`, { auto: !scan.auto }, "PATCH");
    if (r.ok) { setScan({ ...scan, auto: !!r.data.auto }); flash(r.data.auto ? "This site will be re-scanned every month." : "Monthly re-scans are off."); } else flash(r.error ?? "Could not change that.");
  };
  const print = async () => {
    setBusy("print");
    const ok = await printReport(document.querySelector<HTMLElement>(".ps-page"), `${scan.host} - SEO, AEO and GEO report`);
    setBusy("");
    if (!ok) flash("Could not open the print window. Allow pop-ups and frames for this site, then try again.");
  };
  const unshare = async () => { setBusy("share"); await post(`/api/seo-geo/${scan.id}/share`, undefined, "DELETE"); setBusy(""); setShared(""); flash("The public link is turned off."); };
  const propose = async (ids: string[]) => {
    setBusy("fix"); setFixErr(""); setApplied(null);
    const r = await post<{ fixes?: FixSet }>(`/api/seo-geo/${scan.id}/fixes`, { actionIds: ids });
    setBusy("");
    if (r.ok && r.data.fixes) { setFixes(r.data.fixes); setAccepted(new Set(r.data.fixes.changes.filter((c) => !c.review).map((c) => c.id))); } else setFixErr(r.error ?? "Could not write the fixes.");
  };
  const apply = async () => {
    if (!fixes) return;
    setBusy("apply"); setFixErr("");
    const r = await post<{ applied?: number; siteId?: string }>(`/api/seo-geo/${scan.id}/fixes/apply`, { accept: [...accepted] });
    setBusy("");
    if (r.ok) {
      setApplied({ siteId: r.data.siteId ?? scan.siteId ?? "", n: r.data.applied ?? 0 });
      const j = (await (await fetch(`/api/seo-geo/${scan.id}`, { cache: "no-store" })).json().catch(() => ({}))) as { scan?: SeoScan };
      if (j.scan?.fixes) setFixes(j.scan.fixes);
    } else setFixErr(r.error ?? "Could not apply the fixes.");
  };

  const open = fixes?.changes.filter((c) => c.status === "proposed") ?? [];
  const groups = [...new Set(open.map((c) => c.actionId))];

  return (
    <div>
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          {back}
          <h1 className="page-title">{scan.host} {isDraft ? <span style={{ fontSize: "0.7rem", fontWeight: 800, padding: "2px 9px", borderRadius: 999, background: "var(--bg-elevated)", border: "1px solid var(--border)", verticalAlign: "middle" }}>PREVIEW</span> : null}</h1>
          <p className="page-subtitle">{isDraft ? "Preview of your working copy" : scan.depth === "full" ? "Full scan" : "Quick scan"} · {new Date(scan.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })} · {scan.businessType === "other" ? "general site" : `${scan.businessType} business`}</p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Link className="btn btn-primary" href={`/seo-geo/guide?host=${encodeURIComponent(scan.host)}`}>Optimize</Link>
          <Link className="btn btn-secondary" href={`/seo-geo/pages?url=${encodeURIComponent(scan.url)}&business=${encodeURIComponent(scan.host)}`}>Optimize a page</Link>
          <Link className="btn btn-secondary" href={`/seo-geo/content?business=${encodeURIComponent(scan.host)}`}>Create content</Link>
          <button type="button" className="btn btn-secondary" disabled={busy === "rescan"} onClick={() => void rescan()}>{busy === "rescan" ? "Starting…" : "Re-scan"}</button>
          <button type="button" className="btn btn-secondary" onClick={() => void copy(summaryText(scan), "Summary copied.")}>Copy summary</button>
          <button type="button" className="btn btn-secondary" onClick={() => download(`${scan.host}-seo-geo-report.md`, reportMarkdown(scan), "text/markdown")}>Download Markdown</button>
          <button type="button" className="btn btn-secondary" disabled={busy === "print"} onClick={() => void print()}>{busy === "print" ? "Preparing…" : "Print / PDF"}</button>
          {shared ? <button type="button" className="btn btn-secondary" disabled={busy === "share"} onClick={() => void unshare()}>Stop sharing</button> : null}
          <button type="button" className="btn btn-primary" disabled={busy === "share"} onClick={() => void (shared ? copy(`${window.location.origin}${shared}`, "Share link copied.") : share())}>{shared ? "Copy share link" : "Share report"}</button>
        </div>
      </div>
      {note ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{note}</p> : null}
      {!isDraft ? (
        <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: "0.82rem", margin: "0 0 0.6rem" }}>
          <input type="checkbox" checked={!!scan.auto} onChange={() => void toggleAuto()} /> Re-scan this address every month and track the change
        </label>
      ) : null}
      {shared ? <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0 0 0.6rem" }}>Anyone with the link can read this report: <code>{`${typeof window === "undefined" ? "" : window.location.origin}${shared}`}</code></p> : null}

      {scan.siteId ? (
        <div className="card" style={{ margin: "0 0 1rem", display: "grid", gap: 8 }}>
          <strong>Fix this website</strong>
          <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>Tick plan items below (or use a shortcut), then write the fixes. Nothing changes until you accept each one, and nothing is published automatically.</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary" disabled={busy === "fix" || selected.size === 0} onClick={() => void propose([...selected])}>{busy === "fix" ? "Writing…" : `Write fixes for ${selected.size} item${selected.size === 1 ? "" : "s"}`}</button>
            <button type="button" className="btn btn-secondary" disabled={busy === "fix" || quick.length === 0} onClick={() => { setSelected(new Set(quick)); void propose(quick); }}>Fix all quick wins</button>
            <button type="button" className="btn btn-secondary" disabled={busy === "fix" || fixable.length === 0} onClick={() => { const all = fixable.map((a) => a.id); setSelected(new Set(all)); void propose(all); }}>Fix everything I can</button>
          </div>
          {fixErr ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{fixErr}</p> : null}
          {applied ? (
            <p role="status" style={{ margin: 0, fontSize: "0.84rem" }}><strong>{applied.n ? `✓ ${applied.n} change${applied.n > 1 ? "s" : ""} added to your draft.` : "Nothing was changed (the text had already been edited)."}</strong> Review and publish it, then re-scan to see the new score. <Link href={`/website-builder/${applied.siteId}/editor`}>Open in Website Builder</Link></p>
          ) : null}
          {fixes ? (
            <div style={{ display: "grid", gap: 10, marginTop: 4 }}>
              {fixes.note ? <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" }}>{fixes.note}</p> : null}
              {open.length === 0 && fixes.guided.length === 0 && !fixes.note ? <p style={{ margin: 0 }}>No fixes were needed for the items you picked.</p> : null}
              {groups.map((g) => (
                <div key={g} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem 0.8rem", display: "grid", gap: 8 }}>
                  <strong style={{ fontSize: "0.84rem" }}>{scan.actions.find((a) => a.id === g)?.title ?? g}</strong>
                  {open.filter((c) => c.actionId === g).map((c: Change) => (
                    <label key={c.id} style={{ display: "grid", gap: 3, fontSize: "0.82rem", cursor: "pointer" }}>
                      <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <input type="checkbox" checked={accepted.has(c.id)} onChange={() => setAccepted((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
                        <strong>{c.label}</strong>
                        {c.review ? <span style={{ fontSize: "0.64rem", fontWeight: 800, padding: "1px 6px", borderRadius: 999, background: "#EAB30822", color: "#A16207" }}>REVIEW</span> : null}
                        <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>{c.engine === "claude" ? "written by AI" : "from your site's own text"}</span>
                      </span>
                      {c.before ? <span style={{ color: "var(--text-muted)", textDecoration: "line-through", whiteSpace: "pre-wrap" }}>{c.before.slice(0, 260)}</span> : null}
                      <span style={{ whiteSpace: "pre-wrap" }}>{c.after.slice(0, 700)}</span>
                    </label>
                  ))}
                </div>
              ))}
              {open.length ? <div><button type="button" className="btn btn-primary" disabled={busy === "apply" || accepted.size === 0} onClick={() => void apply()}>{busy === "apply" ? "Applying…" : `Add ${accepted.size} accepted change${accepted.size === 1 ? "" : "s"} to my draft`}</button></div> : null}
              {fixes.guided.length ? (
                <div style={{ border: "1px dashed var(--border)", borderRadius: 10, padding: "0.6rem 0.8rem", display: "grid", gap: 8 }}>
                  <strong style={{ fontSize: "0.84rem" }}>Steps only you can do</strong>
                  {fixes.guided.map((g) => (
                    <div key={g.actionId} style={{ fontSize: "0.82rem" }}>
                      <strong>{g.title}</strong>{g.href ? <> · <Link href={g.href}>Open</Link></> : null}
                      <ol style={{ margin: "2px 0 0", paddingLeft: "1.2rem" }}>{g.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <ReportBody embedded scan={scan} controls={scan.siteId ? { selected, toggle } : undefined} onCopy={(t, ok) => void copy(t, ok)}>
        <ContactFooter contact={mine} host={scan.host} />
      </ReportBody>
    </div>
  );
}
