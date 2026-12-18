// Content Studio → Flyer Studio: promotional flyers for the client's Google Business profile and social posts. A list of flyers; each one holds several designs
// (scored, editable, exportable). Generating runs in the background and this page polls until it is done.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { CAMPAIGN_LABEL, type FlyerProject } from "@/lib/content-studio/flyer/types";
import type { StudioSnapshot } from "../types";
import { createFlyer, deleteFlyer, generateFlyers, getFlyer, listFlyers, newKey, type Defaults, type FlyerRow } from "./api";
import { Editor, Preview } from "./editor";
import { Wizard } from "./wizard";
import type { SavedOffer } from "@/lib/content-studio/flyer/types";

const BADGE: Record<string, string> = { excellent: "#16a34a", good: "#65a30d", average: "#d97706", poor: "#dc2626" };

export function FlyerStudio({ portalId, snapshot, businessName }: { portalId: string; snapshot: StudioSnapshot; businessName: string }) {
  const [rows, setRows] = useState<FlyerRow[] | null>(null);
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [saved, setSaved] = useState<SavedOffer[]>([]);
  const [open, setOpen] = useState<FlyerProject | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [wizard, setWizard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastKey = useRef<string>("");

  const load = useCallback(async () => {
    try { const r = await listFlyers(portalId); setRows(r.flyers); setDefaults(r.defaults); setSaved(r.offers); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "Could not load Flyer Studio."); }
  }, [portalId]);
  useEffect(() => { void load(); }, [load]);

  // While a run is going, ask for the flyer every 2.5 seconds until it is ready or failed.
  useEffect(() => {
    if (!open || open.status !== "generating") return;
    const t = setInterval(async () => {
      try { const r = await getFlyer(portalId, open.id); setOpen(r.flyer); if (r.flyer.status !== "generating") { void load(); if (r.flyer.status === "failed") toast(r.flyer.error ?? "The flyers could not be made.", "error"); } } catch { /* try again on the next tick */ }
    }, 2500);
    return () => clearInterval(t);
  }, [open, portalId, load]);

  async function start(v: { profile: Defaults["profile"]; campaign: Defaults["campaign"]; design: Defaults["design"] }) {
    setBusy(true);
    try {
      const c = await createFlyer(portalId, v);
      lastKey.current = newKey();
      const g = await generateFlyers(portalId, c.flyer.id, lastKey.current);
      setWizard(false);
      setOpen((await getFlyer(portalId, c.flyer.id)).flyer);
      if (g.credits) toast(`Making your flyers. This uses up to ${g.credits} credit${g.credits === 1 ? "" : "s"}; any that are not used are returned.`, "info");
      void load();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not start.", "error"); } finally { setBusy(false); }
  }
  async function again(f: FlyerProject) {
    setBusy(true);
    try { lastKey.current = newKey(); await generateFlyers(portalId, f.id, lastKey.current); setOpen((await getFlyer(portalId, f.id)).flyer); } catch (e) { toast(e instanceof Error ? e.message : "Could not start.", "error"); } finally { setBusy(false); }
  }
  const apply = (f: FlyerProject) => { setOpen(f); void load(); };

  if (error) return <div className="card" style={{ padding: 16 }}>{error} <button className="btn-secondary" onClick={() => void load()}>Try again</button></div>;
  if (!rows || !defaults) return <div className="card" style={{ padding: 16 }}>Loading Flyer Studio…</div>;

  if (wizard) return <Wizard portalId={portalId} defaults={defaults} saved={saved} media={snapshot.media} busy={busy} onCreate={start} onCancel={() => setWizard(false)} onSavedChange={() => void load()} />;

  if (open) {
    const edited = open.variants.find((v) => v.id === editing);
    return (
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn-ghost" onClick={() => { setOpen(null); setEditing(null); void load(); }}>← All flyers</button>
          <b>{open.name}</b><span className="badge badge-neutral">{CAMPAIGN_LABEL[open.campaign.type]}</span>
          <span style={{ flex: 1 }} />
          <button className="btn-secondary" disabled={busy || open.status === "generating"} onClick={() => again(open)}>Make more designs</button>
        </div>
        {open.status === "generating" && <div className="card" style={{ padding: 16 }}>Making your flyers… this takes about a minute. You can leave this page; they will be here when you come back.</div>}
        {open.status === "failed" && <div className="card" style={{ padding: 16, borderColor: "#dc2626" }}>{open.error || "The flyers could not be made."} Any credits used were returned.</div>}
        {edited ? <Editor key={edited.id} portalId={portalId} flyer={open} variant={edited} onFlyer={apply} onClose={() => setEditing(null)} /> : (
          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill,minmax(250px,1fr))" }}>
            {[...open.variants].sort((a, b) => (b.quality?.total ?? 0) - (a.quality?.total ?? 0)).map((v) => (
              <button key={v.id} onClick={() => setEditing(v.id)} className="card" style={{ padding: 8, textAlign: "left", display: "grid", gap: 6, cursor: "pointer" }}>
                <Preview spec={v.spec} />
                <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                  {v.quality ? <b style={{ color: BADGE[v.quality.grade] }}>{Math.round(v.quality.total)}/100</b> : <span style={{ opacity: 0.6 }}>Not checked</span>}
                  <span style={{ textTransform: "capitalize", opacity: 0.8 }}>{v.quality?.grade ?? ""}</span>
                  {v.quality?.rejections.length ? <span className="badge" style={{ borderColor: "#dc2626" }}>Fix needed</span> : null}
                  <span style={{ flex: 1 }} />{v.favourite && "★"}{v.attachedTo && <span className="badge">On a post</span>}
                </div>
              </button>
            ))}
          </div>
        )}
        {!edited && open.variants.length > 0 && <div style={{ fontSize: 12, opacity: 0.7 }}>Click a design to edit, check, export or add it to a Google Business post. Marketing scores estimate creative quality; they do not predict results.</div>}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: 1 }}><b>Flyer Studio</b><div style={{ fontSize: 12, opacity: 0.75 }}>Promotional flyers for {businessName}&apos;s Google Business profile and social posts. Prices, dates and the business name are always copied exactly as you type them.</div></div>
        <button className="btn-primary" onClick={() => setWizard(true)}>New flyer</button>
      </div>
      {rows.length === 0 ? <div className="card" style={{ padding: 20 }}>No flyers yet. Click <b>New flyer</b> to make your first set.</div> : (
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fill,minmax(250px,1fr))" }}>
          {rows.map((r) => (
            <div key={r.id} className="card" style={{ padding: 12, display: "grid", gap: 6 }}>
              <b>{r.name}</b>
              <div style={{ fontSize: 12, opacity: 0.8 }}>{CAMPAIGN_LABEL[r.campaign.type]} · {r.variantCount} design{r.variantCount === 1 ? "" : "s"} · {r.status}</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn-secondary" onClick={async () => { try { setOpen((await getFlyer(portalId, r.id)).flyer); } catch (e) { toast(e instanceof Error ? e.message : "Could not open.", "error"); } }}>Open</button>
                <button className="btn-ghost" onClick={() => { if (window.confirm(`Delete "${r.name}" and its designs?`)) deleteFlyer(portalId, r.id).then(() => load()).catch((e) => toast(e.message, "error")); }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
