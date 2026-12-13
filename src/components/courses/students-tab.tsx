"use client";

// Owner → Students: LMS switch, add learners, hand out courses, reset passwords.

import { useCallback, useEffect, useState } from "react";
import { confirmDialog } from "@/components/ui/dialogs";

interface StudentRow { status: "active" | "pending" | "suspended"; id: string; name: string; email: string; createdAt: number; lastLoginAt: number; courses: { courseId: string; title: string; done: number }[] }
interface CourseOpt { id: string; title: string }
interface Props {
  id: string;
  slug: string;
  live: boolean;
  lms: boolean;
  openSignup: boolean;
  requireApproval: boolean;
  courses: CourseOpt[];
  onPending?: (n: number) => void;
  onSave: (b: Record<string, unknown>) => Promise<boolean>;
}

const json = { "content-type": "application/json" };
const when = (t: number) => (t ? new Date(t).toLocaleString() : "Never");

export function StudentsTab({ id, slug, live, lms, openSignup, requireApproval, courses, onSave, onPending }: Props) {
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ name: "", email: "", password: "", courseIds: [] as string[] });
  const [secret, setSecret] = useState<{ who: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch(`/api/courses/${id}/students`, { cache: "no-store" })).json();
      if (d.ok) { setRows(d.students); onPending?.(d.students.filter((s: StudentRow) => s.status === "pending").length); }
    } catch { /* keep what we have */ }
  }, [id, onPending]);
  useEffect(() => { void load(); }, [load]);

  const call = async (method: string, body?: Record<string, unknown>, query = ""): Promise<Record<string, unknown> | null> => {
    setErr("");
    try {
      const res = await fetch(`/api/courses/${id}/students${query}`, { method, headers: json, body: body ? JSON.stringify(body) : undefined });
      const d = await res.json();
      if (!res.ok || !d.ok) { setErr(d.error ?? "That didn't work."); return null; }
      return d;
    } catch { setErr("Couldn't reach the server."); return null; }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const d = await call("POST", form);
    setBusy(false);
    if (!d) return;
    const st = d.student as { name: string; email: string };
    setSecret({ who: `${st.name} <${st.email}>`, password: String(d.password) });
    setForm({ name: "", email: "", password: "", courseIds: [] });
    void load();
  };

  const toggle = (cid: string) => setForm((f) => ({ ...f, courseIds: f.courseIds.includes(cid) ? f.courseIds.filter((x) => x !== cid) : [...f.courseIds, cid] }));
  const loginUrl = `${origin}/c/${slug}/login`;
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ } };

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div className="card" style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h3 style={{ margin: 0 }}>Student login (LMS mode)</h3>
            <p style={{ margin: "4px 0 0", fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
              When on, learners sign in with their email and a password to enroll, watch lessons, track progress and ask questions. Course content is only sent to signed-in students who own the course.
            </p>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: "0.85rem" }}>
            <input type="checkbox" checked={lms} onChange={(e) => void onSave({ studentLogin: e.target.checked })} /> {lms ? "On" : "Off"}
          </label>
        </div>
        {lms && (
          <>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.82rem" }}>
              <input type="checkbox" checked={openSignup} onChange={(e) => void onSave({ openSignup: e.target.checked })} /> Let anyone create an account (turn off to allow only students you add below)
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.82rem" }}>
              <input type="checkbox" checked={requireApproval} disabled={!openSignup} onChange={(e) => void onSave({ requireApproval: e.target.checked })} /> Approve new students before they can access courses
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: "0.8rem" }}>
              <span style={{ color: "var(--text-muted)" }}>Student sign-in page:</span>
              <strong style={{ color: "#6ee7b7", wordBreak: "break-all" }}>{loginUrl}</strong>
              <button className="btn-secondary" style={{ padding: "0.2rem 0.6rem", fontSize: "0.72rem" }} onClick={() => void copy(loginUrl)}>{copied ? "Copied!" : "⧉ Copy"}</button>
            </div>
            {!live && <p style={{ margin: 0, fontSize: "0.78rem", color: "#fbbf24" }}>The academy is a draft — publish it so students can sign in.</p>}
          </>
        )}
      </div>

      {err && <div role="alert" className="badge badge-danger" style={{ padding: "0.5rem 0.75rem" }}>{err}</div>}

      {secret && (
        <div className="card" role="status" style={{ display: "grid", gap: 8, borderColor: "rgba(16,185,129,.5)" }}>
          <strong>Password for {secret.who}</strong>
          <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" }}>Share it with the student now. It is stored only as a hash, so it can&apos;t be shown again (you can always reset it).</p>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <code style={{ fontSize: "1rem", padding: "6px 10px", background: "var(--bg-elevated)", borderRadius: 8, userSelect: "all" }}>{secret.password}</code>
            <button className="btn-secondary" onClick={() => void copy(secret.password)}>{copied ? "Copied!" : "⧉ Copy"}</button>
            <button className="btn-ghost" onClick={() => setSecret(null)}>Done</button>
          </div>
        </div>
      )}

      <form className="card" onSubmit={add} style={{ display: "grid", gap: 10 }}>
        <h3 style={{ margin: 0 }}>Add a student</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
          <input className="input" required placeholder="Name" aria-label="Student name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" required type="email" placeholder="Email" aria-label="Student email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input className="input" placeholder="Password (blank = generate one)" aria-label="Student password" value={form.password} autoComplete="off" onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </div>
        {courses.length > 0 && (
          <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <legend style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 6 }}>Give access to</legend>
            {courses.map((c) => (
              <label key={c.id} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.8rem", padding: "5px 10px", borderRadius: 99, border: `1px solid ${form.courseIds.includes(c.id) ? "rgba(16,185,129,.6)" : "var(--border)"}`, cursor: "pointer" }}>
                <input type="checkbox" checked={form.courseIds.includes(c.id)} onChange={() => toggle(c.id)} /> {c.title}
              </label>
            ))}
          </fieldset>
        )}
        <div><button className="btn-primary" disabled={busy}>{busy ? "Adding…" : "+ Add student"}</button></div>
      </form>

      {rows.some((r) => r.status === "pending") && (
        <div className="card" style={{ display: "grid", gap: 8, borderColor: "rgba(251,191,36,.6)" }}>
          <h3 style={{ margin: 0 }}>Waiting for approval <span className="badge badge-warning">{rows.filter((r) => r.status === "pending").length}</span></h3>
          {rows.filter((r) => r.status === "pending").map((r) => (
            <div key={r.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: 12, padding: "8px 12px" }}>
              <div style={{ flex: 1, minWidth: 180 }}><strong>{r.name}</strong> <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{r.email}</span><div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Requested {when(r.createdAt)}</div></div>
              <button className="btn-primary" style={{ fontSize: "0.78rem", padding: "0.35rem 0.9rem" }} onClick={async () => { if (await call("PATCH", { studentId: r.id, action: "approve" })) void load(); }}>✓ Approve</button>
              <button className="btn-danger" style={{ fontSize: "0.78rem", padding: "0.35rem 0.9rem" }} onClick={async () => { if (await call("DELETE", undefined, `?studentId=${encodeURIComponent(r.id)}`)) void load(); }}>✕ Reject</button>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h3 style={{ margin: "0 0 8px" }}>Students <span className="badge badge-neutral">{rows.filter((r) => r.status !== "pending").length}</span></h3>
        {rows.filter((r) => r.status !== "pending").length === 0 ? <p style={{ color: "var(--text-muted)", margin: 0 }}>No student accounts yet.</p> : (
          <div style={{ display: "grid", gap: 10 }}>
            {rows.filter((r) => r.status !== "pending").map((r) => {
              const missing = courses.filter((c) => !r.courses.some((x) => x.courseId === c.id));
              return (
                <div key={r.id} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "10px 12px", display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <strong>{r.name}</strong> <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{r.email}</span> {r.status === "suspended" && <span className="badge badge-danger">Suspended</span>}
                      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Joined {when(r.createdAt)} · Last sign-in {when(r.lastLoginAt)}</div>
                    </div>
                    <button className="btn-secondary" style={{ fontSize: "0.75rem", padding: "0.3rem 0.7rem" }} onClick={async () => {
                      if (!(await confirmDialog(`Reset the password for ${r.name}? They'll be signed out everywhere.`))) return;
                      const d = await call("PATCH", { studentId: r.id, action: "reset-password" });
                      if (d) setSecret({ who: `${r.name} <${r.email}>`, password: String(d.password) });
                    }}>Reset password</button>
                    <button className="btn-secondary" style={{ fontSize: "0.75rem", padding: "0.3rem 0.7rem" }} onClick={async () => { if (await call("PATCH", { studentId: r.id, action: r.status === "suspended" ? "reactivate" : "suspend" })) void load(); }}>{r.status === "suspended" ? "Reactivate" : "Suspend"}</button>
                    <button className="btn-danger" style={{ fontSize: "0.75rem", padding: "0.3rem 0.7rem" }} onClick={async () => {
                      if (!(await confirmDialog(`Remove ${r.name}'s account? Their purchase records stay, but they can no longer sign in.`))) return;
                      if (await call("DELETE", undefined, `?studentId=${encodeURIComponent(r.id)}`)) void load();
                    }}>Remove</button>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    {r.courses.length === 0 && <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>No courses yet</span>}
                    {r.courses.map((c) => (
                      <span key={c.courseId} className="badge badge-success" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                        {c.title} · {c.done} done
                        <button aria-label={`Remove ${c.title} from ${r.name}`} onClick={async () => { if (await call("PATCH", { studentId: r.id, action: "revoke", courseId: c.courseId })) void load(); }} style={{ background: "none", border: 0, color: "inherit", cursor: "pointer", padding: 0 }}>×</button>
                      </span>
                    ))}
                    {missing.length > 0 && (
                      <select aria-label={`Give ${r.name} a course`} className="input" style={{ width: "auto", padding: "0.2rem 0.5rem", fontSize: "0.75rem" }} value="" onChange={async (e) => { if (e.target.value && await call("PATCH", { studentId: r.id, action: "grant", courseIds: [e.target.value] })) void load(); }}>
                        <option value="">+ Give access…</option>
                        {missing.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
