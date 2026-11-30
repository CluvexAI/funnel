"use client";

// Public academy page — /c/[slug]: the course catalogue.

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { courseTheme, formatPrice, type CourseThemeId } from "@/lib/courses/shared";
import { courseVars } from "@/components/courses/view";

interface Card { id: string; slug: string; title: string; subtitle: string; coverImage: string; price: number; compareAt: number; difficulty: string; featured: boolean; theme: CourseThemeId; lessons: number; published: boolean }
interface Data { academy: { name: string; tagline: string; logo: string; slug: string }; courses: Card[]; lms?: boolean; student?: { name: string } | null }

function AcademyContent() {
  const params = useParams();
  const search = useSearchParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const preview = search.get("preview") === "1";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!slug) return;
    let off = false;
    fetch(`/api/c/${encodeURIComponent(slug)}${preview ? "?preview=1" : ""}`, { cache: "no-store" }).then((r) => r.json()).then((d) => { if (off) return; if (d.ok) setData(d); else setError(d.error ?? "This academy isn't available."); }).catch(() => { if (!off) setError("Something went wrong loading this academy."); });
    return () => { off = true; };
  }, [slug, preview]);

  const theme = courseTheme("spotlight");
  if (error) return <div style={{ minHeight: "100vh", background: "#0a0a0f", color: "#fff", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}><div><h1 style={{ fontSize: 20 }}>Academy unavailable</h1><p style={{ color: "#9ca3af" }}>{error}</p></div></div>;
  if (!data) return <div style={{ minHeight: "100vh", background: "#0a0a0f", color: "#9ca3af", display: "grid", placeItems: "center" }}>Loading…</div>;

  const q = preview ? "?preview=1" : "";
  return (
    <div style={{ ...courseVars(theme), minHeight: "100vh", background: "var(--c-grad)", color: "var(--c-text)" }}>
      {preview && <div style={{ background: "#f59e0b", color: "#000", textAlign: "center", fontSize: 12, fontWeight: 700, padding: 6 }}>Preview — this academy isn&apos;t published yet</div>}
      <header style={{ maxWidth: 1100, margin: "0 auto", padding: "40px 20px 20px", display: "flex", gap: 16, alignItems: "center" }}>
        {data.academy.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={data.academy.logo} alt="" style={{ width: 64, height: 64, borderRadius: 16, objectFit: "cover" }} /> : <span style={{ width: 64, height: 64, borderRadius: 16, background: "var(--c-accent)", display: "grid", placeItems: "center", fontSize: 28 }}>🎓</span>}
        <div style={{ flex: 1 }}><h1 style={{ margin: 0, fontSize: 28, fontWeight: 800 }}>{data.academy.name}</h1><p style={{ margin: "4px 0 0", color: "var(--c-muted)" }}>{data.academy.tagline}</p></div>
        {data.lms && (data.student
          ? <a href={`/c/${data.academy.slug}/learn`} style={{ background: "var(--c-accent)", color: "var(--c-accent-text)", borderRadius: 10, padding: "10px 16px", fontWeight: 800, fontSize: 13, textDecoration: "none" }}>My learning</a>
          : <a href={`/c/${data.academy.slug}/login`} style={{ background: "var(--c-accent)", color: "var(--c-accent-text)", borderRadius: 10, padding: "10px 16px", fontWeight: 800, fontSize: 13, textDecoration: "none" }}>Student sign in</a>)}
      </header>
      <main style={{ maxWidth: 1100, margin: "0 auto", padding: "10px 20px 60px" }}>
        {data.courses.length === 0 ? <p style={{ color: "var(--c-muted)" }}>No courses published yet — check back soon.</p> : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 18 }}>
            {data.courses.map((c) => {
              const t = courseTheme(c.theme);
              return (
                <a key={c.id} href={`/c/${data.academy.slug}/${c.slug}${q}`} style={{ textDecoration: "none", color: "inherit", background: "var(--c-panel)", border: "1px solid var(--c-border)", borderRadius: 16, overflow: "hidden", display: "grid" }}>
                  <div style={{ aspectRatio: "16/9", background: c.coverImage ? `center/cover url(${c.coverImage})` : t.gradient, position: "relative" }}>
                    {c.featured && <span style={{ position: "absolute", top: 10, left: 10, background: "var(--c-accent)", color: "var(--c-accent-text)", fontSize: 10, fontWeight: 800, padding: "3px 9px", borderRadius: 99 }}>★ FEATURED</span>}
                    {!c.published && <span style={{ position: "absolute", top: 10, right: 10, background: "#000a", color: "#fff", fontSize: 10, fontWeight: 800, padding: "3px 9px", borderRadius: 99 }}>DRAFT</span>}
                  </div>
                  <div style={{ padding: 14, display: "grid", gap: 6 }}>
                    <strong style={{ fontSize: 16 }}>{c.title}</strong>
                    {c.subtitle && <span style={{ color: "var(--c-muted)", fontSize: 13 }}>{c.subtitle}</span>}
                    <span style={{ color: "var(--c-muted)", fontSize: 12 }}>{c.difficulty} · {c.lessons} lesson{c.lessons === 1 ? "" : "s"}</span>
                    <span style={{ fontWeight: 800, color: "var(--c-accent)" }}>{formatPrice(c.price)} {c.compareAt > c.price && c.price > 0 && <s style={{ color: "var(--c-muted)", fontWeight: 400, marginLeft: 6 }}>₹{c.compareAt.toLocaleString("en-IN")}</s>}</span>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default function PublicAcademyPage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0a0f" }} />}><AcademyContent /></Suspense>;
}
