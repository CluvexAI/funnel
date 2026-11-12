"use client";

// Student dashboard — /c/[slug]/learn: the courses this student owns, their progress, and account actions.

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { courseTheme, type CourseThemeId } from "@/lib/courses/shared";
import { courseVars } from "@/components/courses/view";

interface Mine { slug: string; title: string; subtitle: string; coverImage: string; theme: CourseThemeId; difficulty: string; lessons: number; done: number; nextLessonTitle: string }
interface Data { academy: { name: string; tagline: string; logo: string; slug: string }; lms: boolean; student: { name: string; email: string } | null; courses: Mine[] }

function LearnContent() {
  const params = useParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch(`/api/c/${encodeURIComponent(slug)}/student`, { cache: "no-store" })).json();
      if (!d.ok) { setError(d.error ?? "This academy isn't available."); return; }
      if (d.lms && !d.student) { window.location.replace(`/c/${slug}/login?next=${encodeURIComponent(`/c/${slug}/learn`)}`); return; }
      setData(d);
    } catch { setError("Something went wrong loading your courses."); }
  }, [slug]);
  useEffect(() => { if (slug) void load(); }, [slug, load]);

  const post = (body: Record<string, unknown>) => fetch(`/api/c/${encodeURIComponent(slug)}/student`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const signOut = async () => { await post({ action: "logout" }).catch(() => undefined); window.location.assign(`/c/${slug}`); };
  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setPwMsg(null);
    const res = await post({ action: "password", ...pw }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (res?.ok && d?.ok) { setPwMsg({ ok: true, text: "Password changed. Other devices were signed out." }); setPw({ current: "", next: "" }); }
    else setPwMsg({ ok: false, text: d?.error ?? "Couldn't change the password." });
    setBusy(false);
  };

  const theme = courseTheme("spotlight");
  const shell = (children: React.ReactNode) => <div style={{ ...courseVars(theme), minHeight: "100vh", background: "var(--c-grad)", color: "var(--c-text)" }}>{children}</div>;
  if (error) return shell(<div style={{ minHeight: "100vh", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}><div><h1 style={{ fontSize: 20 }}>Academy unavailable</h1><p style={{ color: "var(--c-muted)" }}>{error}</p></div></div>);
  if (!data) return shell(<div style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "var(--c-muted)" }}>Loading…</div>);
  if (!data.lms) return shell(<div style={{ minHeight: "100vh", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}><div><h1 style={{ fontSize: 20 }}>Student accounts are off</h1><p style={{ color: "var(--c-muted)" }}><a href={`/c/${slug}`} style={{ color: "var(--c-accent)" }}>Browse courses</a></p></div></div>);

  const btn: React.CSSProperties = { background: "transparent", color: "var(--c-text)", border: "1px solid var(--c-border)", borderRadius: 10, padding: "9px 14px", fontWeight: 700, fontSize: 13, cursor: "pointer", textDecoration: "none", fontFamily: "inherit" };
  return shell(
    <>
      <header style={{ maxWidth: 1100, margin: "0 auto", padding: "32px 20px 12px", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
        {data.academy.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={data.academy.logo} alt="" style={{ width: 52, height: 52, borderRadius: 14, objectFit: "cover" }} /> : <span style={{ width: 52, height: 52, borderRadius: 14, background: "var(--c-accent)", display: "grid", placeItems: "center", fontSize: 24 }}>🎓</span>}
        <div style={{ flex: 1, minWidth: 180 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>My learning</h1>
          <p style={{ margin: "3px 0 0", color: "var(--c-muted)", fontSize: 13 }}>{data.academy.name} · signed in as {data.student?.name} ({data.student?.email})</p>
        </div>
        <a href={`/c/${slug}`} style={btn}>All courses</a>
        <button style={btn} onClick={() => { setShowPw((v) => !v); setPwMsg(null); }}>Change password</button>
        <button style={btn} onClick={() => void signOut()}>Sign out</button>
      </header>
      <main style={{ maxWidth: 1100, margin: "0 auto", padding: "10px 20px 60px", display: "grid", gap: 18 }}>
        {showPw && (
          <form onSubmit={changePassword} style={{ background: "var(--c-panel)", border: "1px solid var(--c-border)", borderRadius: 16, padding: 16, display: "grid", gap: 10, maxWidth: 420 }}>
            <input required type="password" autoComplete="current-password" aria-label="Current password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} style={field} />
            <input required type="password" autoComplete="new-password" aria-label="New password" placeholder="New password (8+ characters)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} style={field} />
            {pwMsg && <div role="status" style={{ fontSize: 13, color: pwMsg.ok ? "#4ade80" : "#f87171" }}>{pwMsg.text}</div>}
            <button type="submit" disabled={busy} style={{ background: "var(--c-accent)", color: "var(--c-accent-text)", border: 0, borderRadius: 10, padding: 11, fontWeight: 800, cursor: "pointer" }}>{busy ? "Saving…" : "Save new password"}</button>
          </form>
        )}
        {data.courses.length === 0 ? (
          <div style={{ background: "var(--c-panel)", border: "1px solid var(--c-border)", borderRadius: 16, padding: "36px 20px", textAlign: "center" }}>
            <p style={{ margin: "0 0 14px", color: "var(--c-muted)" }}>You aren&apos;t enrolled in any course yet.</p>
            <a href={`/c/${slug}`} style={{ ...btn, background: "var(--c-accent)", color: "var(--c-accent-text)", border: 0 }}>Browse courses</a>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 18 }}>
            {data.courses.map((c) => {
              const t = courseTheme(c.theme);
              const pct = c.lessons ? Math.round((c.done / c.lessons) * 100) : 0;
              return (
                <a key={c.slug} href={`/c/${slug}/${c.slug}`} style={{ textDecoration: "none", color: "inherit", background: "var(--c-panel)", border: "1px solid var(--c-border)", borderRadius: 16, overflow: "hidden", display: "grid" }}>
                  <div style={{ aspectRatio: "16/9", background: c.coverImage ? `center/cover url(${c.coverImage})` : t.gradient }} />
                  <div style={{ padding: 14, display: "grid", gap: 8 }}>
                    <strong style={{ fontSize: 16 }}>{c.title}</strong>
                    {c.subtitle && <span style={{ color: "var(--c-muted)", fontSize: 13 }}>{c.subtitle}</span>}
                    <div role="progressbar" aria-label={`${c.title} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ height: 6, borderRadius: 99, background: "var(--c-border)", overflow: "hidden" }}><div style={{ width: `${pct}%`, height: "100%", background: "var(--c-accent)" }} /></div>
                    <span style={{ color: "var(--c-muted)", fontSize: 12 }}>{c.done}/{c.lessons} lessons · {pct}%{c.nextLessonTitle ? ` · Next: ${c.nextLessonTitle}` : c.lessons ? " · Completed 🎉" : ""}</span>
                    <span style={{ color: "var(--c-accent)", fontWeight: 800, fontSize: 13 }}>{c.done === 0 ? "Start learning →" : pct === 100 ? "Review course →" : "Continue →"}</span>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </main>
    </>,
  );
}

const field: React.CSSProperties = { background: "var(--c-panel2)", color: "var(--c-text)", border: "1px solid var(--c-border)", borderRadius: 10, padding: "11px 12px", fontSize: 14, outline: "none" };

export default function LearnPage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0a0f" }} />}><LearnContent /></Suspense>;
}
