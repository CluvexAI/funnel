"use client";

// Academy dashboard — link bar, publish toggle and the Courses / Enrollments / Q&A /
// Payment / Academy tabs.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatPrice, slugify, type Course, type CourseStats } from "@/lib/courses/shared";
import { uploadFile } from "./upload";
import { StudentsTab } from "./students-tab";
import { confirmDialog } from "@/components/ui/dialogs";

interface AcademyView {
  id: string; slug: string; name: string; tagline: string; logo: string; status: "draft" | "live";
  razorpayKeyId: string; hasRazorpaySecret: boolean; studentLogin: boolean; openSignup: boolean; requireApproval: boolean;
}
type CourseRow = Course & { stats: CourseStats };
interface EnrollmentRow { id: string; name: string; email: string; courseTitle: string; paid: number; createdAt: number }
interface QuestionRow { id: string; name: string; email: string; text: string; answer: string; courseTitle: string; createdAt: number }
type Tab = "courses" | "students" | "enrollments" | "qa" | "payment" | "academy";

const GREEN = "#10b981";

export function AcademyDashboard({ id }: { id: string }) {
  const router = useRouter();
  const [a, setA] = useState<AcademyView | null>(null);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [error, setError] = useState("");
  const [fatal, setFatal] = useState("");
  const [tab, setTab] = useState<Tab>("courses");
  const [host, setHost] = useState("");
  const [copied, setCopied] = useState(false);
  const [editingSlug, setEditingSlug] = useState(false);
  const [slugDraft, setSlugDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [pending, setPending] = useState(0);

  useEffect(() => { setHost(window.location.host); }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/courses/${id}`, { cache: "no-store" });
      const d = await res.json();
      if (!res.ok || !d.ok) { setFatal(d.error ?? "Academy not found."); return; }
      setA(d.academy); setCourses(d.courses);
    } catch { setFatal("Couldn't load this academy."); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  // Pending sign-ups show on the tab even before it is opened.
  const lmsOn = a?.studentLogin ?? false;
  useEffect(() => {
    if (!lmsOn) { setPending(0); return; }
    fetch(`/api/courses/${id}/students`, { cache: "no-store" }).then((r) => r.json()).then((d) => d.ok && setPending(d.students.filter((x: { status: string }) => x.status === "pending").length)).catch(() => undefined);
  }, [id, lmsOn]);

  useEffect(() => {
    if (tab === "enrollments") fetch(`/api/courses/${id}/enrollments`, { cache: "no-store" }).then((r) => r.json()).then((d) => d.ok && setEnrollments(d.enrollments)).catch(() => undefined);
    if (tab === "qa") fetch(`/api/courses/${id}/questions`, { cache: "no-store" }).then((r) => r.json()).then((d) => d.ok && setQuestions(d.questions)).catch(() => undefined);
  }, [tab, id]);

  const patch = async (body: Record<string, unknown>): Promise<boolean> => {
    setError("");
    try {
      const res = await fetch(`/api/courses/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "Couldn't save.");
      setA(d.academy);
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't save."); return false; }
  };

  const newCourse = async () => {
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/courses/${id}/courses`, { method: "POST" });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "Couldn't create the course.");
      router.push(`/courses/${id}/${d.course.id}`);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't create the course."); setBusy(false); }
  };

  if (fatal) return <div style={{ textAlign: "center", padding: "3rem 1rem", display: "grid", gap: 12, justifyItems: "center" }}><h2>Academy not found</h2><p style={{ color: "var(--text-secondary)" }}>{fatal}</p><Link href="/courses" className="btn-primary" style={{ textDecoration: "none" }}>Back to courses</Link></div>;
  if (!a) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;

  const live = a.status === "live";
  const pubUrl = `${host || "your-domain"}/c/${a.slug}`;
  const copy = async () => { try { await navigator.clipboard.writeText(`${window.location.origin}/c/${a.slug}`); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ } };
  const saveSlug = async () => { const s = slugify(slugDraft); if (s && s !== a.slug) await patch({ slug: s }); setEditingSlug(false); };

  const tabs: [Tab, string][] = [["courses", "Courses"], ["students", "Students"], ["enrollments", "Enrollments"], ["qa", "Q&A"], ["payment", "Payment"], ["academy", "Academy"]];

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Link href="/courses" aria-label="Back to academies" className="btn-secondary" style={{ width: 38, height: 38, padding: 0, justifyContent: "center", textDecoration: "none", color: GREEN }}>←</Link>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 800 }}>{a.name}</h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.78rem", color: "var(--text-muted)" }}>{a.tagline}</p>
        </div>
        <a className="btn-secondary" href={`/c/${a.slug}${live ? "" : "?preview=1"}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>↗ View courses</a>
        <button className="btn-secondary" onClick={() => void patch({ status: live ? "draft" : "live" })}>{live ? "⊘ Unpublish" : "◎ Publish"}</button>
        <button className="btn-primary" onClick={newCourse} disabled={busy} style={{ background: `linear-gradient(135deg,${GREEN},#059669)` }}>{busy ? "Creating…" : "+ New course"}</button>
      </div>

      {error && <div role="alert" className="badge badge-danger" style={{ padding: "0.5rem 0.75rem" }}>{error}</div>}

      <div className="card" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "0.7rem 1rem" }}>
        <span className={`badge ${live ? "badge-success" : "badge-neutral"}`}>● {live ? "Live" : "Draft"}</span>
        {editingSlug ? (
          <>
            <span style={{ color: "var(--text-muted)" }}>{host}/c/</span>
            <input className="input" style={{ width: 200, padding: "0.35rem 0.6rem" }} value={slugDraft} autoFocus onChange={(e) => setSlugDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} onKeyDown={(e) => { if (e.key === "Enter") void saveSlug(); if (e.key === "Escape") setEditingSlug(false); }} />
            <button className="btn-secondary" onClick={() => void saveSlug()}>Save</button>
          </>
        ) : (
          <>
            <strong style={{ color: "#6ee7b7", wordBreak: "break-all" }}>{pubUrl}</strong>
            <button className="btn-secondary" style={{ color: GREEN, padding: "0.25rem 0.65rem", fontSize: "0.75rem" }} onClick={() => { setSlugDraft(a.slug); setEditingSlug(true); }}>✎ Edit</button>
            <button className="btn-secondary" style={{ padding: "0.25rem 0.65rem", fontSize: "0.75rem" }} onClick={copy}>{copied ? "Copied!" : "⧉ Copy"}</button>
          </>
        )}
      </div>

      {!a.studentLogin && (
        <div className="card" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "0.7rem 1rem", borderColor: "rgba(16,185,129,.4)" }}>
          <span style={{ flex: 1, minWidth: 220, fontSize: "0.85rem" }}><strong>Student login is off.</strong> Turn it on so learners can sign in, enroll and open courses from their own account.</span>
          <button className="btn-primary" onClick={() => { void patch({ studentLogin: true }); setTab("students"); }}>Turn on student login</button>
        </div>
      )}

      <div role="tablist" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            style={{ padding: "0.55rem 1.1rem", borderRadius: 12, fontWeight: 700, fontSize: "0.85rem", cursor: "pointer", border: `1px solid ${tab === k ? "rgba(16,185,129,.5)" : "var(--border)"}`, background: tab === k ? "rgba(16,185,129,.16)" : "var(--bg-panel)", color: tab === k ? "#fff" : "var(--text-secondary)" }}>{label}{k === "students" && pending > 0 && <span className="badge badge-warning" style={{ marginLeft: 8 }}>{pending} pending</span>}</button>
        ))}
      </div>

      {tab === "courses" && (
        courses.length === 0 ? (
          <div className="card" style={{ textAlign: "center", padding: "2.5rem 1rem" }}>
            <p style={{ color: "var(--text-secondary)", margin: "0 0 1rem" }}>No courses yet. Create your first one.</p>
            <button className="btn-primary" onClick={newCourse} disabled={busy}>+ New course</button>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(440px,1fr))", gap: "1rem" }}>
            {courses.map((c) => (
              <div key={c.id} className="card" style={{ display: "flex", padding: 0, overflow: "hidden" }}>
                <div style={{ width: 112, flexShrink: 0, background: "#111 center/cover", backgroundImage: c.coverImage ? `url(${c.coverImage})` : "linear-gradient(135deg,#1f2937,#111827)", display: "grid", placeItems: "center", fontSize: 28 }}>{!c.coverImage && "🎓"}</div>
                <div style={{ flex: 1, padding: "0.9rem 1rem", display: "grid", gap: 6, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</strong>
                    <span className={`badge ${c.status === "published" ? "badge-success" : "badge-neutral"}`}>{c.status === "published" ? "Published" : "Draft"}</span>
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "#34d399" }}>{formatPrice(c.price)}</div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", display: "flex", gap: 12 }}><span>▶ {c.stats.lessons} lessons</span><span>👥 {c.stats.enrollments}</span><span>👁 {c.stats.views}</span></div>
                  <Link href={`/courses/${id}/${c.id}`} className="btn-secondary" style={{ textDecoration: "none", justifyContent: "center", color: "#34d399", borderColor: "rgba(16,185,129,.3)", background: "rgba(16,185,129,.08)" }}>✎ Edit course</Link>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {tab === "enrollments" && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Enrollments <span className="badge badge-neutral">{enrollments.length}</span></h3>
            {enrollments.length > 0 && <a className="btn-secondary" href={`/api/courses/${id}/enrollments?format=csv`} style={{ textDecoration: "none" }}>Export CSV</a>}
          </div>
          {enrollments.length === 0 ? <p style={{ color: "var(--text-muted)" }}>No enrollments yet.</p> : (
            <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
              <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}>{["Student", "Email", "Course", "Paid", "Enrolled"].map((h) => <th key={h} style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>{h}</th>)}</tr></thead>
              <tbody>{enrollments.map((e) => <tr key={e.id}>{[e.name, e.email, e.courseTitle, e.paid ? `₹${e.paid.toLocaleString("en-IN")}` : "Free", new Date(e.createdAt).toLocaleString()].map((v, i) => <td key={i} style={{ padding: "9px 10px", borderBottom: "1px solid var(--border)" }}>{v}</td>)}</tr>)}</tbody>
            </table></div>
          )}
        </div>
      )}

      {tab === "students" && <StudentsTab id={id} slug={a.slug} live={live} lms={a.studentLogin} openSignup={a.openSignup} requireApproval={a.requireApproval} onPending={setPending} courses={courses.map((c) => ({ id: c.id, title: c.title }))} onSave={patch} />}

      {tab === "qa" && <QaTab id={id} questions={questions} setQuestions={setQuestions} />}

      {tab === "payment" && <PaymentTab a={a} onSave={patch} />}

      {tab === "academy" && <SettingsTab a={a} onSave={patch} onDelete={async () => {
        if (!(await confirmDialog(`Delete "${a.name}" and all its courses, enrollments and questions? This can't be undone.`))) return;
        const res = await fetch(`/api/courses/${id}`, { method: "DELETE" });
        if (res.ok) router.push("/courses"); else setError("Couldn't delete the academy.");
      }} />}
    </div>
  );
}

function QaTab({ id, questions, setQuestions }: { id: string; questions: QuestionRow[]; setQuestions: React.Dispatch<React.SetStateAction<QuestionRow[]>> }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const reply = async (q: QuestionRow) => {
    const answer = (drafts[q.id] ?? q.answer).trim();
    const res = await fetch(`/api/courses/${id}/questions`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ questionId: q.id, answer }) });
    const d = await res.json();
    if (res.ok && d.ok) { setQuestions((cur) => cur.map((x) => (x.id === q.id ? { ...x, answer: d.question.answer } : x))); setMsg(""); } else setMsg(d.error ?? "Couldn't save the answer.");
  };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {msg && <div role="alert" className="badge badge-danger">{msg}</div>}
      {questions.length === 0 && <div className="card"><p style={{ color: "var(--text-muted)", margin: 0 }}>No student questions yet. They appear here when enrolled students use Q&amp;A on a course page.</p></div>}
      {questions.map((q) => (
        <div key={q.id} className="card" style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: "0.75rem", color: "var(--text-muted)" }}><span><b style={{ color: "var(--text-primary)" }}>{q.name}</b> · {q.courseTitle}</span><span>{new Date(q.createdAt).toLocaleString()}</span></div>
          <p style={{ margin: 0 }}>{q.text}</p>
          <textarea className="input" rows={2} placeholder="Write an answer…" value={drafts[q.id] ?? q.answer} onChange={(e) => setDrafts({ ...drafts, [q.id]: e.target.value })} maxLength={3000} />
          <div><button className="btn-primary" style={{ fontSize: "0.78rem", padding: "0.4rem 0.9rem" }} onClick={() => void reply(q)}>{q.answer ? "Update answer" : "Send answer"}</button></div>
        </div>
      ))}
    </div>
  );
}

function PaymentTab({ a, onSave }: { a: AcademyView; onSave: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [keyId, setKeyId] = useState(a.razorpayKeyId);
  const [secret, setSecret] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <div className="card" style={{ display: "grid", gap: 12, maxWidth: 560 }}>
      <h3 style={{ margin: 0 }}>Razorpay</h3>
      <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.82rem", lineHeight: 1.5 }}>Optional: academy-specific Razorpay keys. Leave empty to use the gateways connected under Settings → Integrations (Razorpay or Stripe). Learners pay by card, UPI or netbanking and are enrolled instantly after the payment is verified on the server. Free courses don&apos;t need this.</p>
      <label style={{ display: "grid", gap: 6, fontSize: "0.8rem", fontWeight: 700 }}>Key ID<input className="input" value={keyId} onChange={(e) => { setKeyId(e.target.value); setSaved(false); }} placeholder="rzp_live_…" autoComplete="off" /></label>
      <label style={{ display: "grid", gap: 6, fontSize: "0.8rem", fontWeight: 700 }}>Key secret<input className="input" type="password" value={secret} onChange={(e) => { setSecret(e.target.value); setSaved(false); }} placeholder={a.hasRazorpaySecret ? "•••••••• (saved — leave blank to keep)" : "Paste your key secret"} autoComplete="new-password" /></label>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button className="btn-primary" onClick={async () => { const ok = await onSave({ razorpayKeyId: keyId, razorpayKeySecret: secret }); if (ok) { setSecret(""); setSaved(true); } }}>Save payment settings</button>
        {saved && <span style={{ color: "#4ade80", fontSize: "0.8rem" }}>Saved ✓</span>}
        <span className={`badge ${a.razorpayKeyId && a.hasRazorpaySecret ? "badge-success" : "badge-warning"}`} style={{ marginLeft: "auto" }}>{a.razorpayKeyId && a.hasRazorpaySecret ? "Connected" : "Not connected"}</span>
      </div>
    </div>
  );
}

function SettingsTab({ a, onSave, onDelete }: { a: AcademyView; onSave: (b: Record<string, unknown>) => Promise<boolean>; onDelete: () => void }) {
  const [name, setName] = useState(a.name);
  const [tagline, setTagline] = useState(a.tagline);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr("");
    try { await onSave({ logo: await uploadFile(file, "image") }); } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed."); }
  };
  return (
    <div className="card" style={{ display: "grid", gap: 12, maxWidth: 560 }}>
      <h3 style={{ margin: 0 }}>Academy settings</h3>
      <label style={{ display: "grid", gap: 6, fontSize: "0.8rem", fontWeight: 700 }}>Name<input className="input" value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setSaved(false); }} /></label>
      <label style={{ display: "grid", gap: 6, fontSize: "0.8rem", fontWeight: 700 }}>Tagline<input className="input" value={tagline} maxLength={200} onChange={(e) => { setTagline(e.target.value); setSaved(false); }} /></label>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {a.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={a.logo} alt="Logo" style={{ width: 52, height: 52, borderRadius: 12, objectFit: "cover" }} /> : <span style={{ width: 52, height: 52, borderRadius: 12, background: "var(--bg-elevated)", display: "grid", placeItems: "center" }}>🎓</span>}
        <label className="btn-secondary" style={{ cursor: "pointer" }}>Upload logo<input type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} /></label>
        {a.logo && <button className="btn-ghost" onClick={() => void onSave({ logo: "" })}>Remove</button>}
      </div>
      {err && <div role="alert" style={{ color: "#f87171", fontSize: "0.8rem" }}>{err}</div>}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button className="btn-primary" onClick={async () => { if (await onSave({ name, tagline })) setSaved(true); }}>Save</button>
        {saved && <span style={{ color: "#4ade80", fontSize: "0.8rem" }}>Saved ✓</span>}
      </div>
      <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "6px 0" }} />
      <div><button className="btn-danger" onClick={onDelete}>Delete academy</button></div>
    </div>
  );
}
