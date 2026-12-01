"use client";

import { THEME_KEY } from "@/components/theme/boot";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { mixHex, safeHex } from "@/lib/theme/engine";
import { purgeBrowserData, setOwner } from "@/lib/browser-reset";

interface Meta { client: { businessName: string; clientName: string; accent: string } | null; slug: string; name: string; logoUrl: string; accent: string; tagline: string; bullets: string[]; whatsapp: string; phone: string; email: string; website: string; address?: string; poweredBy?: boolean; themeCss?: string }

const digits = (v: string) => v.replace(/[^\d]/g, "");
const DEFAULT_ACCENT = "#DC2626";
const DEFAULT_BULLETS = ["Your tools in one place", "Leads, pages and reports", "Support from your team"];
const DEFAULT_TAGLINE = "Sign in to open your business tools. Everything your team has set up for you is waiting inside.";

/** The route's version: reads the slug in the browser, so the page itself needs no request data while it is prerendered. */
export function BrandedLoginRoute() {
  const { slug, client } = useParams<{ slug: string; client?: string }>();
  // /login/<reseller>/<client>, or the older /login/<reseller>?c=<client>.
  const hint = useSearchParams().get("c");
  const c = String(client ?? "").toLowerCase() || hint || "";
  return <BrandedLogin slug={String(slug ?? "").toLowerCase()} clientHint={c} />;
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICONS = {
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M22 6l-10 7L2 6",
  globe: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z",
  lock: "M5 11h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z M8 11V7a4 4 0 0 1 8 0v4",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  pin: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};

/** A reseller's landing page for their white-label clients: their name and colour, what the client gets, and the sign-in. */
export function BrandedLogin({ slug, clientHint = "" }: { slug: string; clientHint?: string }) {
  const [meta, setMeta] = useState<Meta | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"start" | "email" | "code">("start");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let off = false;
    fetch(`/api/wl/${encodeURIComponent(slug)}${clientHint ? `?c=${encodeURIComponent(clientHint)}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { brand?: Meta } | null) => { if (!off) setMeta(j?.brand ?? null); })
      .catch(() => { if (!off) setMeta(null); });
    return () => { off = true; };
  }, [slug, clientHint]);

  // On a client's own link the page is in the client's business name, not the reseller's.
  const who = meta?.client?.businessName ?? meta?.name ?? "";
  const accent = safeHex(meta?.client?.accent) || safeHex(meta?.accent) || DEFAULT_ACCENT;
  const deep = mixHex("#07070B", accent, 0.22);
  const post = async (url: string, body: Record<string, unknown>) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; user?: { id?: string } };
  };

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true); setMsg("");
    const j = await post("/api/auth/otp/request", { email: email.trim() }).catch(() => ({ ok: false, error: "Could not reach the server." }));
    setBusy(false);
    if (!j.ok) { setMsg(j.error ?? "Could not send the code."); return; }
    setStep("code"); setMsg("If that email is registered here, a code is on its way.");
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || digits(code).length !== 6) return;
    setBusy(true); setMsg("");
    const j: Awaited<ReturnType<typeof post>> = await post("/api/auth/otp/verify", { email: email.trim(), code: digits(code), remember: true }).catch(() => ({ ok: false, error: "Could not reach the server." }));
    setBusy(false);
    if (!j.ok) { setMsg(j.error ?? "That code isn't right."); return; }
    // A new client starts clean: nothing another account left in this browser comes along.
    purgeBrowserData();
    if (j.user?.id) setOwner(j.user.id);
    // Keep this client's dashboard colours so its dashboard is drawn in them from the very first paint (not the default look first).
    if (meta?.client && meta.themeCss) { try { localStorage.setItem(THEME_KEY, meta.themeCss); } catch { /* storage blocked: it is applied a moment after load instead */ } }
    window.location.replace("/apps");
  };

  if (meta === undefined) return <main style={{ ...root, background: "#07070B" }} />;
  if (meta === null) return <main style={{ ...root, background: "#07070B", display: "grid", placeItems: "center" }}><div style={{ textAlign: "center" }}><h1 style={{ fontSize: "1.3rem" }}>This login page doesn&apos;t exist</h1><p style={{ color: "#A1A1AA" }}>Check the link you were given.</p></div></main>;

  const wa = digits(meta.whatsapp);
  const contacts = [
    wa ? { label: "WhatsApp", href: `https://wa.me/${wa}`, d: ICONS.chat } : null,
    meta.phone ? { label: "Call", href: `tel:${meta.phone.replace(/[^\d+]/g, "")}`, d: ICONS.phone } : null,
    meta.email ? { label: "Email", href: `mailto:${meta.email}`, d: ICONS.mail } : null,
    meta.website ? { label: "Website", href: meta.website, d: ICONS.globe } : null,
  ].filter((c): c is { label: string; href: string; d: string } => !!c);
  const bullets = meta.bullets.length ? meta.bullets : DEFAULT_BULLETS;
  // "Powered by": the provider's name, address and contact details, laid out as one panel under the sign-in. On a client's own link it follows the provider's
  // switch for that client; on the provider's general link it is their own "Contact us" panel.
  const site = /^https:\/\//i.test(meta.website) ? meta.website : "";
  const details: { label: string; text: string; href?: string; d: string }[] = [
    meta.address ? { label: "Address", text: meta.address, d: ICONS.pin } : null,
    meta.phone ? { label: "Phone", text: meta.phone, href: `tel:${meta.phone.replace(/[^\d+]/g, "")}`, d: ICONS.phone } : null,
    wa ? { label: "WhatsApp", text: meta.whatsapp, href: `https://wa.me/${wa}`, d: ICONS.chat } : null,
    meta.email ? { label: "Email", text: meta.email, href: `mailto:${meta.email}`, d: ICONS.mail } : null,
    site ? { label: "Website", text: site.replace(/^https:\/\//i, ""), href: site, d: ICONS.globe } : null,
  ].filter((x): x is { label: string; text: string; href?: string; d: string } => !!x);
  const showPowered = meta.poweredBy !== false;
  // The brand name with its tail in the accent colour, like the reference landing page.
  const cut = Math.max(2, Math.ceil(who.length / 2));
  const ring = `color-mix(in srgb, ${accent} 35%, transparent)`;

  return (
    <main style={{ ...root, backgroundColor: "#07070B", backgroundImage: `radial-gradient(70% 60% at 0% 0%, ${deep} 0%, transparent 70%), radial-gradient(50% 50% at 100% 100%, ${mixHex("#07070B", accent, 0.14)} 0%, transparent 70%), linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)`, backgroundSize: "auto, auto, 44px 44px, 44px 44px" }}>
      <div style={{ maxWidth: 1040, margin: "0 auto", padding: "1.25rem 1.5rem 3rem" }}>
        <header style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {meta.logoUrl && !meta.client ? <img src={meta.logoUrl} alt="" style={{ width: 34, height: 34, borderRadius: 9, objectFit: "cover" }} /> : <span style={{ width: 34, height: 34, borderRadius: 9, background: `linear-gradient(135deg, ${accent}, ${mixHex(accent, "#000000", 0.35)})`, display: "grid", placeItems: "center", fontWeight: 800, fontSize: "0.9rem" }}>{who[0]?.toUpperCase()}</span>}
          <strong>{who}</strong>
          <nav aria-label="Contact" style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            {contacts.map((c) => <a key={c.label} href={c.href} target="_blank" rel="noreferrer" aria-label={c.label} title={c.label} style={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", color: "#F4F4F8", border: `1px solid ${ring}`, background: `color-mix(in srgb, ${accent} 14%, transparent)` }}><Icon d={c.d} /></a>)}
          </nav>
        </header>

        <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "2.5rem", alignItems: "center", marginTop: "3.5rem" }}>
          <div>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.65rem", fontWeight: 700, letterSpacing: "0.12em", padding: "5px 12px", borderRadius: 999, border: `1px solid ${ring}`, background: `color-mix(in srgb, ${accent} 12%, transparent)` }}>✦ CLIENT PORTAL</span>
            <h1 style={{ margin: "1rem 0 0", fontSize: "clamp(2.4rem, 7vw, 3.6rem)", lineHeight: 1.05, fontWeight: 800, letterSpacing: "-0.02em" }}>
              Welcome<br />to {who.slice(0, cut)}<span style={{ color: mixHex(accent, "#FFFFFF", 0.35) }}>{who.slice(cut)}</span>
            </h1>
            <p style={{ color: "#A1A1AA", margin: "1.1rem 0 0", maxWidth: 440, lineHeight: 1.55 }}>{meta.tagline || DEFAULT_TAGLINE}</p>
            <ul style={{ margin: "1.4rem 0 0", padding: 0, listStyle: "none", display: "grid", gap: 10, color: "#E4E4E7", fontSize: "0.9rem" }}>
              {bullets.map((b) => <li key={b} style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: accent, flexShrink: 0 }} />{b}</li>)}
            </ul>
          </div>

          <form onSubmit={step === "code" ? verify : step === "email" ? sendCode : (e) => { e.preventDefault(); setStep("email"); }} style={{ background: "rgba(14,14,18,0.78)", border: `1px solid ${ring}`, borderRadius: 22, padding: "1.6rem", boxShadow: `0 24px 60px -30px ${accent}` }}>
            <span style={{ width: 46, height: 46, borderRadius: 13, display: "grid", placeItems: "center", background: `color-mix(in srgb, ${accent} 18%, transparent)`, color: mixHex(accent, "#FFFFFF", 0.3) }}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS.lock} /></svg></span>
            <h2 style={{ margin: "1.2rem 0 0", fontSize: "1.3rem" }}>Sign in to your account</h2>
            <p style={{ margin: "0.4rem 0 1.2rem", color: "#A1A1AA", fontSize: "0.85rem" }}>{meta.client ? `Hi ${meta.client.clientName.split(" ")[0]}, use` : "Use"} the email address {meta.client ? "registered for you" : `${meta.name} registered for you`}.</p>

            {step !== "start" ? (
              <>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 6 }} htmlFor="wl-email">Email</label>
                <input id="wl-email" type="email" autoComplete="email" required autoFocus value={email} disabled={step === "code"} onChange={(e) => setEmail(e.target.value)} style={input} placeholder="you@business.com" />
              </>
            ) : null}
            {step === "code" ? (
              <>
                <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, margin: "0.9rem 0 6px" }} htmlFor="wl-code">6-digit code</label>
                <input id="wl-code" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} style={{ ...input, letterSpacing: 6, fontFamily: "monospace", fontSize: "1.2rem" }} placeholder="000 000" />
              </>
            ) : null}
            <button type="submit" disabled={busy} style={{ width: "100%", marginTop: step === "start" ? 0 : "1rem", padding: "0.85rem", borderRadius: 12, border: 0, color: "#fff", fontWeight: 700, fontSize: "0.95rem", cursor: "pointer", background: `linear-gradient(90deg, ${accent}, ${mixHex(accent, "#000000", 0.3)})`, boxShadow: `0 10px 30px -12px ${accent}` }}>{busy ? "Please wait…" : step === "code" ? "Login →" : step === "email" ? "Send me a code →" : "Login →"}</button>
            {step === "code" ? <button type="button" onClick={() => { setStep("email"); setCode(""); setMsg(""); }} style={{ background: "none", border: 0, color: "#A1A1AA", marginTop: 10, cursor: "pointer", fontSize: "0.8rem" }}>Use a different email</button> : null}
            {msg ? <p role="status" style={{ margin: "0.9rem 0 0", fontSize: "0.82rem", color: "#D4D4D8" }}>{msg}</p> : null}
            <p style={{ margin: "1.1rem 0 0", fontSize: "0.72rem", color: "#71717A", display: "flex", alignItems: "center", gap: 6 }}><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={ICONS.shield} /></svg> Secure sign-in with a one-time code sent to your email</p>
          </form>
        </section>

        {showPowered ? (
          <section aria-label={meta.client ? "Powered by" : "Contact us"} style={{ marginTop: "3rem", border: `1px solid ${ring}`, borderRadius: 18, padding: "1.3rem 1.5rem", background: "rgba(14,14,18,0.6)" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.65rem", fontWeight: 700, letterSpacing: "0.14em", color: "#71717A" }}>{meta.client ? "POWERED BY" : "CONTACT US"}</span>
              {meta.client ? <strong style={{ fontSize: "1.15rem" }}>{meta.name}</strong> : null}
            </div>
            <p style={{ margin: "0.35rem 0 1rem", color: "#A1A1AA", fontSize: "0.85rem" }}>{details.length ? "For more assistance, get in touch:" : "Contact details will be shown here."}</p>
            {details.length ? (
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "0.9rem 1.5rem" }}>
                {details.map((x) => (
                  <li key={x.label} style={{ display: "flex", gap: 12, alignItems: "flex-start", minWidth: 0 }}>
                    <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 10, flexShrink: 0, display: "grid", placeItems: "center", color: mixHex(accent, "#FFFFFF", 0.3), background: `color-mix(in srgb, ${accent} 16%, transparent)` }}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={x.d} /></svg>
                    </span>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: "0.68rem", color: "#71717A", letterSpacing: "0.04em" }}>{x.label}</span>
                      {x.href ? <a href={x.href} target={x.href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" style={{ color: "#F4F4F8", textDecoration: "none", fontSize: "0.9rem", overflowWrap: "anywhere" }}>{x.text}</a> : <span style={{ fontSize: "0.9rem", lineHeight: 1.45, overflowWrap: "anywhere" }}>{x.text}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        <footer style={{ marginTop: "2rem", paddingTop: "1.2rem", borderTop: "1px solid rgba(255,255,255,0.08)", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", color: "#71717A", fontSize: "0.78rem" }}>
          <span>© {new Date().getFullYear()} {who}</span>
          {showPowered && meta.client ? <span>Powered by {meta.name}</span> : null}
        </footer>
      </div>
    </main>
  );
}

const root: React.CSSProperties = { minHeight: "100vh", color: "#F4F4F8", fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" };
const input: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "0.75rem 0.9rem", borderRadius: 11, border: "1px solid #2A2A33", background: "#16161B", color: "#F4F4F8", fontSize: "0.95rem" };
