"use client";

// Courses — academies list + "New academy" modal.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface Row { id: string; slug: string; name: string; tagline: string; logo: string; status: "draft" | "live"; courseCount: number; enrollmentCount: number }

export default function CoursesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let off = false;
    fetch("/api/courses", { cache: "no-store" }).then((r) => r.json()).then((d) => { if (!off) { if (d.ok) setRows(d.academies); else setError("Couldn't load your academies."); } }).catch(() => { if (!off) setError("Couldn't load your academies."); });
    return () => { off = true; };
  }, []);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/courses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "Couldn't create the academy.");
      router.push(`/courses/${d.academy.id}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn't create the academy."); setBusy(false); }
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap", marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem", minWidth: 0 }}>
          <Link
            href="/apps"
            aria-label="Back to Apps"
            title="Back to Apps"
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "50%",
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--text-primary)",
              fontSize: "1rem",
              flexShrink: 0,
            }}
          >
            ←
          </Link>
          <div>
            <h1 className="page-title">Courses</h1>
            <p className="page-subtitle">Host free or paid video courses with a clean, branded player. Each academy has its own public link, look, courses and enrollments.</p>
          </div>
        </div>
        <button className="btn-primary" id="new-academy-btn" onClick={() => { setName(""); setError(""); setOpen(true); }}>+ New academy</button>
      </div>

      {error && !open && <div role="alert" className="badge badge-danger" style={{ marginBottom: "1rem", padding: "0.5rem 0.75rem" }}>{error}</div>}
      {rows === null && !error && <p style={{ color: "var(--text-muted)" }}>Loading…</p>}

      {rows && rows.length === 0 && (
        <div className="card" style={{ textAlign: "center", padding: "3rem 1.5rem" }}>
          <div style={{ fontSize: "2rem" }}>🎓</div>
          <h2 style={{ fontSize: "1.05rem", margin: "0.5rem 0 0.25rem" }}>No academies yet</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", margin: "0 0 1rem" }}>Create an academy, then add your first course.</p>
          <button className="btn-primary" onClick={() => setOpen(true)}>Create your first academy</button>
        </div>
      )}

      {rows && rows.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: "1rem" }}>
          {rows.map((a) => (
            <div key={a.id} className="card" style={{ padding: 0, overflow: "hidden", borderColor: "color-mix(in srgb, var(--emerald-500) 25%, transparent)" }}>
              <div style={{ height: 96, display: "grid", placeItems: "center", background: "linear-gradient(135deg, color-mix(in srgb, var(--emerald-500) 18%, transparent), color-mix(in srgb, var(--emerald-500) 4%, transparent))" }}>
                {a.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={a.logo} alt="" style={{ width: 56, height: 56, borderRadius: 14, objectFit: "cover" }} /> : <span style={{ fontSize: "2rem" }}>🎓</span>}
              </div>
              <div style={{ padding: "1rem", display: "grid", gap: "0.6rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <strong style={{ fontSize: "0.95rem" }}>{a.name}</strong>
                  <span className={`badge ${a.status === "live" ? "badge-success" : "badge-neutral"}`}>{a.status === "live" ? "Live" : "Draft"}</span>
                </div>
                <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.75rem" }}>{a.courseCount} course{a.courseCount === 1 ? "" : "s"} · {a.enrollmentCount} enrollment{a.enrollmentCount === 1 ? "" : "s"}</p>
                <Link href={`/courses/${a.id}`} className="btn-secondary" style={{ textDecoration: "none", textAlign: "center", justifyContent: "center", color: "var(--emerald-400)", borderColor: "color-mix(in srgb, var(--emerald-500) 35%, transparent)" }}>✎ Manage</Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {open && (
        <div role="dialog" aria-modal="true" aria-labelledby="na-title" onClick={() => !busy && setOpen(false)}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "color-mix(in srgb, var(--c-02020a) 72%, transparent)", backdropFilter: "blur(4px)", display: "grid", placeItems: "center", padding: 16 }}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={create}
            style={{ width: "100%", maxWidth: 446, background: "var(--c-0f0e1c)", border: "1px solid color-mix(in srgb, var(--emerald-500) 28%, transparent)", borderRadius: 20, padding: "22px 20px", display: "grid", gap: 14, boxShadow: "0 30px 80px color-mix(in srgb, var(--black) 60%, transparent)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <div>
                <h2 id="na-title" style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>New academy</h2>
                <p style={{ margin: "5px 0 0", fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.45 }}>A fresh course academy with its own public link, look, courses and enrollments.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)", cursor: "pointer" }}>✕</button>
            </div>
            <input ref={inputRef} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Growth Academy" aria-label="Academy name" style={{ padding: "13px 14px" }} />
            {error && <div role="alert" style={{ color: "var(--red-400)", fontSize: 12.5 }}>{error}</div>}
            <button type="submit" disabled={busy || !name.trim()} style={{ border: 0, borderRadius: 12, padding: "13px", fontWeight: 800, fontSize: 14, color: "var(--white)", cursor: busy || !name.trim() ? "default" : "pointer", opacity: busy || !name.trim() ? 0.6 : 1, background: "linear-gradient(135deg,var(--emerald-500),var(--emerald-600))" }}>
              {busy ? "Creating…" : "+ Create academy"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
