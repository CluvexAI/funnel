"use client";

// /shop/:slug/refer?ref=CODE — the PUBLIC referral form. A friend's tracking
// link lands here; the campaign decides which fields are asked.

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";

interface Info {
  ok: boolean;
  businessName: string;
  referrerName: string | null;
  campaigns: { id: string; name: string; fields: string[] }[];
}

const PURPLE = "#7C3AED";
const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", border: "1px solid #0F172A", borderRadius: 12, padding: "0.7rem 0.85rem", fontSize: "0.95rem", fontFamily: "inherit", background: "#fff", color: "#0F172A" };

export default function ReferPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#F5F3FF" }} />}>
      <Inner />
    </Suspense>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ minHeight: "100dvh", background: "linear-gradient(180deg,#F5F3FF,#EDE9FE)", padding: "1.2rem 1rem 3rem", boxSizing: "border-box", color: "#0F172A", fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" }}>
      <div style={{ maxWidth: 440, margin: "0 auto" }}>{children}</div>
    </main>
  );
}

function Inner() {
  const { slug } = useParams<{ slug: string }>();
  const ref = useSearchParams().get("ref") ?? "";
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", city: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/shop/${slug}/refer?ref=${encodeURIComponent(ref)}`)
      .then((r) => r.json())
      .then((j: Info & { error?: string }) => {
        if (!j.ok) return setErr(j.error ?? "Not found.");
        setInfo(j);
        setCampaignId(j.campaigns[0]?.id ?? "");
      })
      .catch(() => setErr("Couldn't load this page."));
  }, [slug, ref]);

  const campaign = info?.campaigns.find((c) => c.id === campaignId);
  const wants = (n: string) => campaign?.fields.includes(n);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/shop/${slug}/refer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ref, campaignId, ...f }) });
      const j = (await r.json()) as { ok?: boolean; error?: string; message?: string };
      if (!r.ok || j.ok === false) setErr(j.error ?? "Couldn't send your details.");
      else setThanks(j.message ?? "Thanks!");
    } catch {
      setErr("Network error — please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!info && !err) return <Shell><div style={{ textAlign: "center", color: "#64748B", padding: "3rem 0" }}>Loading…</div></Shell>;
  if (!info) return <Shell><div style={{ textAlign: "center", padding: "3rem 0" }}>{err}</div></Shell>;

  if (thanks) {
    return (
      <Shell>
        <div style={{ background: "#fff", border: "1px solid #0F172A", borderRadius: 20, padding: "2rem 1.4rem", textAlign: "center" }}>
          <div style={{ fontSize: "2.4rem" }}>✅</div>
          <h1 style={{ fontSize: "1.2rem" }}>{thanks}</h1>
          <a href={`/shop/${slug}/home`} style={{ color: PURPLE, fontWeight: 800, textDecoration: "none" }}>Browse {info.businessName} →</a>
        </div>
      </Shell>
    );
  }
  if (info.campaigns.length === 0) {
    return <Shell><div style={{ textAlign: "center", padding: "3rem 1rem" }}><div style={{ fontSize: "2rem" }}>🤝</div><h1 style={{ fontSize: "1.15rem" }}>No referral offer is open right now</h1><a href={`/shop/${slug}`} style={{ color: PURPLE, fontWeight: 800, textDecoration: "none" }}>Visit {info.businessName} →</a></div></Shell>;
  }

  const ok = f.name.trim() && (!wants("Phone") || f.phone.replace(/\D/g, "").length >= 10) && !busy;
  return (
    <Shell>
      <div style={{ background: "#fff", border: "1px solid #0F172A", borderRadius: 20, padding: "1.3rem", boxShadow: "0 12px 30px rgba(15,23,42,0.15)" }}>
        <div style={{ fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.1em", color: PURPLE }}>{info.businessName.toUpperCase()}</div>
        <h1 style={{ fontSize: "1.3rem", margin: "6px 0 4px" }}>{info.referrerName ? `${info.referrerName} thinks you'll love this` : "Tell us how to reach you"}</h1>
        <p style={{ color: "#64748B", fontSize: "0.88rem", margin: "0 0 14px" }}>Share your details and {info.businessName} will get in touch.</p>
        {info.campaigns.length > 1 ? (
          <select style={{ ...field, marginBottom: 8 }} value={campaignId} onChange={(e) => setCampaignId(e.target.value)} aria-label="What are you interested in?">
            {info.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        ) : null}
        <input style={field} placeholder="Your name" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={80} autoComplete="name" />
        {wants("Phone") ? <input style={{ ...field, marginTop: 8 }} placeholder="Phone number" inputMode="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} maxLength={30} autoComplete="tel" /> : null}
        {wants("Email") ? <input style={{ ...field, marginTop: 8 }} placeholder="Email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} maxLength={120} autoComplete="email" /> : null}
        {wants("City") ? <input style={{ ...field, marginTop: 8 }} placeholder="City" value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={60} /> : null}
        {wants("Message") ? <textarea style={{ ...field, marginTop: 8, minHeight: 70, resize: "vertical" }} placeholder="Anything we should know?" value={f.message} onChange={(e) => set("message", e.target.value)} maxLength={300} /> : null}
        {err ? <div style={{ color: "#B91C1C", fontSize: "0.82rem", marginTop: 10 }}>{err}</div> : null}
        <button type="button" disabled={!ok} onClick={() => void submit()} style={{ width: "100%", marginTop: 14, background: PURPLE, color: "#fff", border: "none", borderRadius: 14, padding: "0.9rem", fontWeight: 800, fontSize: "1rem", cursor: ok ? "pointer" : "not-allowed", opacity: ok ? 1 : 0.5 }}>{busy ? "Sending…" : "Send my details"}</button>
      </div>
    </Shell>
  );
}
