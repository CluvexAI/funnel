// AI Ads Portal — Inserts: "Personalize Ads". Business default values + a custom insert (testimonial, website) used to
// personalise every ad. Everything collected at sign-up is already here; edits are saved on the server
// (POST /api/ai-ads/account {action:"inserts"}, lib/ai-ads/accounts.ts).

"use client";

import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Box, PhoneField, bareInput, useAdsAccount } from "./account-gate";
import { toast } from "@/components/pipeline/ui";

interface Inserts {
  businessName: string; ownerName: string; website: string; privacyUrl: string; targetArea: string;
  phoneCountry: string; phone: string; address: string; testimonialLinks: string[]; customWebsite: string;
}

const EMPTY: Inserts = { businessName: "", ownerName: "", website: "", privacyUrl: "", targetArea: "", phoneCountry: "in", phone: "", address: "", testimonialLinks: [], customWebsite: "" };

type Load = "loading" | "ready" | "no-account" | "error";

const eyebrow: CSSProperties = { fontSize: "0.72rem", fontWeight: 600, color: "var(--accent-light)" };
const heading: CSSProperties = { fontSize: "1.25rem", fontWeight: 600, margin: "0.2rem 0 1rem", color: "var(--text-primary)" };

export function InsertsView() {
  const local = useAdsAccount(); // the profile this browser signed up / signed in with
  const [load, setLoad] = useState<Load>("loading");
  const [v, setV] = useState<Inserts>(EMPTY);
  const [saved, setSaved] = useState<Inserts>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (local === undefined) return; // browser profile still loading
    let alive = true;
    const apply = (ins: Inserts) => { setV({ ...EMPTY, ...ins }); setSaved({ ...EMPTY, ...ins }); setLoad("ready"); };
    (async () => {
      try {
        const j = (await (await fetch("/api/ai-ads/account", { cache: "no-store" })).json()) as { account?: { inserts?: Inserts } | null };
        if (!alive) return;
        if (j.account?.inserts) return apply(j.account.inserts);
        // Signed up before accounts were kept in the database: save this browser's sign-up data there now.
        if (local) {
          const res = await fetch("/api/ai-ads/account", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "adopt", firstName: local.firstName, lastName: local.lastName, email: local.email, phone: local.phone, country: local.country, business: local.business }),
          });
          const a = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; account?: { inserts?: Inserts } };
          if (!alive) return;
          if (res.ok && a.account?.inserts) return apply(a.account.inserts);
          setError(a.error ?? null);
        }
        setLoad("no-account");
      } catch {
        if (alive) setLoad("error");
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `local` is re-parsed every render; its email identifies it
  }, [local === undefined ? "loading" : local ? local.email : "none"]);

  const [linkDraft, setLinkDraft] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const set = (p: Partial<Inserts>) => { setV((x) => ({ ...x, ...p })); setError(null); };

  /** Add the typed link to the list; anything that is not a web link is refused. */
  function addLink() {
    const raw = linkDraft.trim();
    if (!raw) return;
    let link = "";
    try {
      const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      if ((u.protocol === "http:" || u.protocol === "https:") && /\.[a-z]{2,}$/i.test(u.hostname) && !/\s/.test(raw)) link = u.toString();
    } catch { /* not a link */ }
    if (!link) return setLinkError("Only links are allowed here — paste a web address such as https://…");
    if (v.testimonialLinks.includes(link)) return setLinkError("That link is already added.");
    if (v.testimonialLinks.length >= 10) return setLinkError("You can add up to 10 testimonial links.");
    set({ testimonialLinks: [...v.testimonialLinks, link] });
    setLinkDraft("");
    setLinkError(null);
  }
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai-ads/account", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "inserts", ...v }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; account?: { inserts?: Inserts } };
      if (!res.ok || j.ok === false || !j.account?.inserts) { setError(j.error ?? "Could not save your changes."); return; }
      setV({ ...EMPTY, ...j.account.inserts });
      setSaved({ ...EMPTY, ...j.account.inserts });
      toast("Inserts saved", "success");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (load === "loading") return <div style={{ minHeight: "30vh" }} />;
  if (load !== "ready") {
    return (
      <div className="card" style={{ padding: "1.2rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
        {load === "no-account" ? (error ?? "No Ad Portal account was found for you yet. Sign out and complete the sign-up to create your Inserts.") : "Could not load your Inserts. Reload the page and try again."}
      </div>
    );
  }

  const field = (id: string, label: string, key: keyof Inserts, placeholder: string, extra?: { type?: string; node?: ReactNode }) => (
    <Box id={id} label={label}>
      {extra?.node ?? (
        <input id={id} type={extra?.type ?? "text"} style={bareInput} placeholder={placeholder} value={v[key]} onChange={(e) => set({ [key]: e.target.value } as Partial<Inserts>)} />
      )}
    </Box>
  );

  return (
    <div style={{ maxWidth: 520, margin: "0 auto" }}>
      <div style={eyebrow}>Personalize Ads</div>
      <h2 style={heading}>Business Default Values</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.8rem" }}>
        {field("ins-business-name", "Business Name", "businessName", "Enter business name")}
        {field("ins-owner-name", "Owner Name", "ownerName", "Enter Business Owner Name")}
        {field("ins-website", "Business Website", "website", "Enter Your Business Website Address", { type: "url" })}
        {field("ins-privacy", "Privacy Policy URL", "privacyUrl", "Enter Your Privacy Policy Link", { type: "url" })}
        {field("ins-target-area", "Target Area Name", "targetArea", "Enter Target Area Name")}
        {field("ins-phone", "Business Phone", "phone", "", { node: <PhoneField id="ins-phone" country={v.phoneCountry} phone={v.phone} onCountry={(iso) => set({ phoneCountry: iso })} onPhone={(p) => set({ phone: p })} /> })}
      </div>
      <div style={{ marginTop: "0.8rem" }}>{field("ins-address", "Business Address", "address", "Enter business address")}</div>

      <h2 style={{ ...heading, marginTop: "1.6rem" }}>Custom Insert</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.8rem" }}>
        <div style={{ gridColumn: "1 / -1" }}>
          <Box id="ins-testimonial" label="Customer Testimonial (links only)">
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <input
                id="ins-testimonial"
                type="url"
                style={bareInput}
                placeholder="Paste a link to your best testimonial (https://…)"
                value={linkDraft}
                onChange={(e) => { setLinkDraft(e.target.value); setLinkError(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } }}
              />
              <button type="button" className="btn-secondary" id="ins-testimonial-add" onClick={addLink} style={{ padding: "0.35rem 0.9rem", fontSize: "0.78rem" }}>Add</button>
            </div>
          </Box>
          {linkError ? <div role="alert" style={{ fontSize: "0.74rem", color: "#EF4444", marginTop: "0.4rem" }}>{linkError}</div> : null}
          {v.testimonialLinks.length ? (
            <ul style={{ listStyle: "none", margin: "0.6rem 0 0", padding: 0, display: "flex", flexDirection: "column", gap: "0.4rem" }}>
              {v.testimonialLinks.map((l) => (
                <li key={l} style={{ display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.4rem 0.7rem", borderRadius: 10, background: "var(--bg-elevated)", border: "1px solid var(--border)", fontSize: "0.78rem" }}>
                  <a href={l} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{l}</a>
                  <button type="button" aria-label={`Remove ${l}`} onClick={() => set({ testimonialLinks: v.testimonialLinks.filter((x) => x !== l) })} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "1rem" }}>×</button>
                </li>
              ))}
            </ul>
          ) : null}
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.4rem" }}>Add links only (a Google review, video or page). They are used when you create an ad set.</div>
        </div>
        {field("ins-custom-website", "Website", "customWebsite", "Enter Website", { type: "url" })}
      </div>

      {error ? (
        <div role="alert" style={{ marginTop: "1rem", fontSize: "0.78rem", color: "#EF4444", background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 10, padding: "0.5rem 0.75rem" }}>{error}</div>
      ) : null}

      <div style={{ textAlign: "center", marginTop: "1.5rem" }}>
        <button className="btn-primary" id="ins-save" disabled={busy || !dirty} onClick={() => void save()} style={{ padding: "0.8rem 3rem", fontSize: "0.9rem" }}>
          {busy ? "Saving…" : "Save Changes"}
        </button>
      </div>
    </div>
  );
}
