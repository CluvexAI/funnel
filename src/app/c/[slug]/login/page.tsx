"use client";

// Student sign-in / create account — /c/[slug]/login?next=/c/[slug]/some-course

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { courseTheme, safeNext } from "@/lib/courses/shared";
import { courseVars } from "@/components/courses/view";

interface Info { academy: { name: string; tagline: string; logo: string; slug: string }; lms: boolean; openSignup: boolean; requireApproval?: boolean; student: { name: string } | null }

function LoginContent() {
  const params = useParams();
  const search = useSearchParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const next = safeNext(search.get("next"), slug);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [msg, setMsg] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let off = false;
    fetch(`/api/c/${encodeURIComponent(slug)}/student`, { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (off) return;
      if (!d.ok) { setError(d.error ?? "This academy isn't available."); return; }
      setInfo(d);
      if (d.student) window.location.replace(next);
    }).catch(() => { if (!off) setError("Something went wrong loading this page."); });
    return () => { off = true; };
  }, [slug, next]);

  const theme = courseTheme("spotlight");
  const shell = (children: React.ReactNode) => (
    <div style={{ ...courseVars(theme), minHeight: "100vh", background: "var(--c-grad)", color: "var(--c-text)", display: "grid", placeItems: "center", padding: 20 }}>{children}</div>
  );
  if (error) return shell(<div style={{ textAlign: "center" }}><h1 style={{ fontSize: 20 }}>Academy unavailable</h1><p style={{ color: "var(--c-muted)" }}>{error}</p></div>);
  if (!info) return shell(<span style={{ color: "var(--c-muted)" }}>Loading…</span>);
  if (!info.lms) return shell(<div style={{ textAlign: "center" }}><h1 style={{ fontSize: 20 }}>Student sign-in is off</h1><p style={{ color: "var(--c-muted)" }}>This academy doesn&apos;t use student accounts. <a href={`/c/${slug}`} style={{ color: "var(--c-accent)" }}>Browse courses</a></p></div>);

  const signup = mode === "signup";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg("");
    try {
      const res = await fetch(`/api/c/${encodeURIComponent(slug)}/student`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: signup ? "signup" : "login", ...form }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.status === 202 && d.pending) { setNotice(d.message ?? "Your account is waiting for approval."); setMode("login"); setForm({ name: "", email: "", password: "" }); setBusy(false); return; }
      if (res.ok && d.ok) { window.location.assign(next); return; }
      setMsg(d.error ?? "Couldn't sign you in.");
    } catch { setMsg("Couldn't reach the server. Check your connection."); }
    setBusy(false);
  };

  return shell(
    <form onSubmit={submit} style={{ width: "100%", maxWidth: 400, background: "var(--c-panel)", border: "1px solid var(--c-border)", borderRadius: 20, padding: 26, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        {info.academy.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={info.academy.logo} alt="" style={{ width: 46, height: 46, borderRadius: 12, objectFit: "cover" }} /> : <span style={{ width: 46, height: 46, borderRadius: 12, background: "var(--c-accent)", display: "grid", placeItems: "center", fontSize: 22 }}>🎓</span>}
        <div><strong style={{ fontSize: 17 }}>{info.academy.name}</strong><div style={{ color: "var(--c-muted)", fontSize: 12 }}>Student portal</div></div>
      </div>
      <h1 style={{ margin: "6px 0 0", fontSize: 21 }}>{signup ? "Create your account" : "Sign in to learn"}</h1>
      {signup && <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" aria-label="Your name" autoComplete="name" maxLength={80} style={field} />}
      <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email" aria-label="Email" autoComplete="email" style={field} />
      <input required type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={signup ? "Choose a password (8+ characters)" : "Password"} aria-label="Password" autoComplete={signup ? "new-password" : "current-password"} maxLength={200} style={field} />
      {notice && <div role="status" style={{ color: "#4ade80", fontSize: 13, background: "color-mix(in srgb,#4ade80 10%,transparent)", borderRadius: 10, padding: "10px 12px", lineHeight: 1.5 }}>{notice}</div>}
      {msg && <div role="alert" style={{ color: "#f87171", fontSize: 13 }}>{msg}</div>}
      <button type="submit" disabled={busy} style={{ background: "var(--c-accent)", color: "var(--c-accent-text)", border: 0, borderRadius: 10, padding: 12, fontWeight: 800, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>{busy ? "Please wait…" : signup ? "Create account" : "Sign in"}</button>
      {info.openSignup ? (
        <button type="button" onClick={() => { setMode(signup ? "login" : "signup"); setMsg(""); }} style={{ background: "none", border: 0, color: "var(--c-accent)", cursor: "pointer", fontSize: 13 }}>
          {signup ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      ) : !signup && <p style={{ margin: 0, color: "var(--c-muted)", fontSize: 12.5, textAlign: "center" }}>Accounts are created by the academy. Forgot your password? Ask your instructor to reset it.</p>}
      <a href={`/c/${slug}`} style={{ color: "var(--c-muted)", fontSize: 12.5, textAlign: "center" }}>← Browse courses</a>
    </form>,
  );
}

const field: React.CSSProperties = { background: "var(--c-panel2)", color: "var(--c-text)", border: "1px solid var(--c-border)", borderRadius: 10, padding: "11px 12px", fontSize: 14, outline: "none" };

export default function StudentLoginPage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0a0f" }} />}><LoginContent /></Suspense>;
}
