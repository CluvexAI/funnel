"use client";

// Course editor — left: cover, details, curriculum (drag & drop), outcomes, pricing, theme,
// layout, options; right: live preview (desktop / mobile) rendered by the same CourseView
// the public page uses. Every edit autosaves (debounced PATCH).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  COURSE_LAYOUTS, COURSE_THEMES, DIFFICULTIES, allLessons, blankLesson, cleanDripDate, cleanDuration, newId, slugify, toPublicCourse, videoSource,
  type Course, type CourseLayoutId, type CourseThemeDef, type Lesson, type LessonKind, type Section,
} from "@/lib/courses/shared";
import { LOOSE, mapLesson, moveLesson, moveSection, removeLesson } from "@/lib/courses/curriculum";
import { CourseView } from "./view";
import { probeVideoDuration, uploadFile } from "./upload";
import { confirmDialog } from "@/components/ui/dialogs";

type SaveState = "saved" | "saving" | "error";
type Drag = { kind: "lesson"; id: string } | { kind: "section"; id: string } | null;
interface AcademyInfo { id: string; slug: string; name: string; status: "draft" | "live"; hasRazorpay: boolean }

export function CourseEditor({ academyId, courseId }: { academyId: string; courseId: string }) {
  const [c, setC] = useState<Course | null>(null);
  const [academy, setAcademy] = useState<AcademyInfo | null>(null);
  const [fatal, setFatal] = useState("");
  const [save, setSave] = useState<SaveState>("saved");
  const [pubError, setPubError] = useState("");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [previewAs, setPreviewAs] = useState<"visitor" | "student">("visitor");
  const [host, setHost] = useState("");
  const [editLesson, setEditLesson] = useState<string | null>(null);
  // The lesson the live preview shows: the one being edited (and it stays on it after Save).
  const [focusId, setFocusId] = useState<string | undefined>(undefined);
  // Unsaved edits from the open lesson editor — the live preview shows them straight away.
  const [draft, setDraft] = useState<Lesson | null>(null);
  const openLesson = (id: string) => { setDraft(null); setEditLesson(id); setFocusId(id); };
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverErr, setCoverErr] = useState("");
  const drag = useRef<Drag>(null);
  const pending = useRef<Partial<Course>>({});
  const timer = useRef<number | null>(null);

  useEffect(() => { setHost(window.location.host); }, []);

  useEffect(() => {
    let off = false;
    fetch(`/api/courses/${academyId}/courses/${courseId}`, { cache: "no-store" }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))).then(({ ok, d }) => {
      if (off) return;
      if (!ok || !d.ok) setFatal(d.error ?? "Course not found."); else { setC(d.course); setAcademy(d.academy); }
    }).catch(() => { if (!off) setFatal("Couldn't load this course."); });
    return () => { off = true; };
  }, [academyId, courseId]);

  const flush = useCallback(async () => {
    const patch = pending.current;
    pending.current = {};
    if (!Object.keys(patch).length) return;
    setSave("saving");
    try {
      const res = await fetch(`/api/courses/${academyId}/courses/${courseId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error);
      if (patch.slug && d.course.slug !== patch.slug) setC((cur) => (cur ? { ...cur, slug: d.course.slug } : cur));
      setSave(Object.keys(pending.current).length ? "saving" : "saved");
    } catch { pending.current = { ...patch, ...pending.current }; setSave("error"); }
  }, [academyId, courseId]);

  const update = useCallback((patch: Partial<Course>) => {
    setC((cur) => (cur ? { ...cur, ...patch } : cur));
    pending.current = { ...pending.current, ...patch };
    setSave("saving");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 600);
  }, [flush]);

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); void flush(); }, [flush]);

  if (fatal) return <div style={{ textAlign: "center", padding: "3rem 1rem", display: "grid", gap: 12, justifyItems: "center" }}><h2>Course not found</h2><p style={{ color: "var(--text-secondary)" }}>{fatal}</p><Link href={`/courses/${academyId}`} className="btn-primary" style={{ textDecoration: "none" }}>Back to academy</Link></div>;
  if (!c || !academy) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;

  const published = c.status === "published";
  const total = allLessons(c).length;
  const setCur = (n: { sections: Section[]; looseLessons: Lesson[] }) => update({ sections: n.sections, looseLessons: n.looseLessons });

  const togglePublish = async () => {
    setPubError("");
    if (timer.current) window.clearTimeout(timer.current);
    await flush();
    const next = published ? "draft" : "published";
    try {
      const res = await fetch(`/api/courses/${academyId}/courses/${courseId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: next }) });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "Couldn't change status.");
      setC((cur) => (cur ? { ...cur, status: next } : cur));
    } catch (e) { setPubError(e instanceof Error ? e.message : "Couldn't change status."); }
  };

  const publishAcademy = async () => {
    setPubError("");
    try {
      const res = await fetch(`/api/courses/${academyId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "live" }) });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "Couldn't publish the academy.");
      setAcademy((cur) => (cur ? { ...cur, status: "live" } : cur));
    } catch (e) { setPubError(e instanceof Error ? e.message : "Couldn't publish the academy."); }
  };

  const pickCover = async (file: File | undefined) => {
    if (!file) return;
    setCoverBusy(true); setCoverErr("");
    try { update({ coverImage: await uploadFile(file, "image") }); } catch (e) { setCoverErr(e instanceof Error ? e.message : "Upload failed."); } finally { setCoverBusy(false); }
  };

  const addLesson = (secId: string) => {
    const n = total + 1;
    const l = blankLesson(`Lesson ${n}`);
    if (secId === LOOSE) update({ looseLessons: [...c.looseLessons, l] });
    else update({ sections: c.sections.map((s) => (s.id === secId ? { ...s, lessons: [...s.lessons, l] } : s)) });
    openLesson(l.id);
  };

  const dropLesson = (toSec: string, toIdx: number) => {
    const d = drag.current; drag.current = null;
    if (d?.kind === "lesson") setCur(moveLesson(c, d.id, toSec, toIdx));
  };
  const dropSection = (toIdx: number) => {
    const d = drag.current; drag.current = null;
    if (d?.kind === "section") update({ sections: moveSection(c.sections, d.id, toIdx) });
  };
  const dnd = (d: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { drag.current = d; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", d?.id ?? ""); } catch { /* ignore */ } },
    onDragEnd: () => { drag.current = null; },
  });
  const over = (accept: "lesson" | "section") => ({ onDragOver: (e: React.DragEvent) => { if (drag.current?.kind === accept) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } } });

  // Called as a function (not a component) so an open editor keeps its draft across autosave re-renders.
  const renderLesson = (l: Lesson, secId: string, idx: number) =>
    editLesson === l.id
      ? <LessonEditor key={l.id} lesson={l} onDraft={setDraft} onCancel={() => { setDraft(null); setEditLesson(null); }} onSave={(next) => { setCur(mapLesson(c, l.id, () => next)); setDraft(null); setEditLesson(null); }} />
      : <LessonRow key={l.id} l={l} secId={secId} idx={idx} />;

  const LessonRow = ({ l, secId, idx }: { l: Lesson; secId: string; idx: number }) => (
    <div className="ce-lesson" {...dnd({ kind: "lesson", id: l.id })} {...over("lesson")} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropLesson(secId, idx); }}>
      <span className="ce-grip" aria-hidden="true">⋮⋮</span>
      <span className={`ce-kind ${l.kind}`}>{l.kind === "video" ? "◉ Video" : l.kind === "text" ? "≡ Text" : "⬇ File"}</span>
      <span className="ce-ltitle" title={l.title}>{l.title}</span>
      {l.duration && <small className="ce-meta">{l.duration}</small>}
      {l.dripDate && <small className="ce-meta" title={`Unlocks on ${l.dripDate}`}>📅</small>}
      <button type="button" className={`ce-free${l.free ? " on" : ""}`} onClick={() => setCur(mapLesson(c, l.id, (x) => ({ ...x, free: !x.free })))} title="Toggle free preview" aria-pressed={l.free}>{l.free ? "◉ Free" : "🔒 Locked"}</button>
      <button type="button" className="ce-ico" onClick={() => openLesson(l.id)} aria-label={`Edit ${l.title}`}>✎</button>
      <button type="button" className="ce-ico del" onClick={() => setCur(removeLesson(c, l.id))} aria-label={`Delete ${l.title}`}>🗑</button>
    </div>
  );

  const courseUrl = `${host || "your-domain"}/c/${academy.slug}/${c.slug}`;
  const previewSource = draft && editLesson === draft.id ? { ...c, ...mapLesson(c, draft.id, () => draft) } : c;
  const publicCourse = toPublicCourse(previewSource, previewAs === "student");
  const focused = focusId ? [...publicCourse.sections.flatMap((x) => x.lessons), ...publicCourse.looseLessons].find((l) => l.id === focusId) : undefined;

  return (
    <div className="ce-root">
      <style>{CSS}</style>
      <header className="ce-top">
        <Link href={`/courses/${academyId}`} className="ce-back" aria-label="Back to academy">←</Link>
        <div className="ce-top-title">
          <strong>{c.title || "Untitled course"}</strong>
          <a href={`/c/${academy.slug}/${c.slug}?preview=1`} target="_blank" rel="noopener noreferrer">{courseUrl} ↗</a>
        </div>
        <span className="ce-save">{save === "saving" ? "Saving…" : save === "error" ? "⚠ Not saved" : "Saved"}</span>
        <div className="ce-seg" role="group" aria-label="Preview device">
          <button className={device === "desktop" ? "on" : ""} onClick={() => setDevice("desktop")} aria-label="Desktop preview">🖥</button>
          <button className={device === "mobile" ? "on" : ""} onClick={() => setDevice("mobile")} aria-label="Mobile preview">📱</button>
        </div>
        <span className={`ce-status${published ? " on" : ""}`}>● {published ? "Published" : "Draft"}</span>
        <button className="ce-publish" onClick={togglePublish}>{published ? "Unpublish" : "Publish"}</button>
      </header>
      {pubError && <div className="ce-error" role="alert">{pubError}</div>}
      {published && academy.status !== "live" && <div className="ce-warn">This course is published, but its academy is still a draft — visitors see “Academy unavailable” until the academy is published. <button type="button" className="ce-warn-btn" onClick={() => void publishAcademy()}>Publish academy</button></div>}

      <div className="ce-body">
        <div className="ce-side">
          <section className="ce-card">
            <h4>Cover image</h4>
            <div className="ce-cover" style={c.coverImage ? { backgroundImage: `url(${c.coverImage})` } : undefined}>{!c.coverImage && <span>No cover yet</span>}</div>
            <div className="ce-row">
              <label className="ce-btn">{coverBusy ? "Uploading…" : c.coverImage ? "Replace image" : "Upload image"}<input type="file" accept="image/*" hidden disabled={coverBusy} onChange={(e) => { void pickCover(e.target.files?.[0]); e.target.value = ""; }} /></label>
              {c.coverImage && <button className="ce-btn ghost" onClick={() => update({ coverImage: "" })}>Remove</button>}
            </div>
            {coverErr && <small className="ce-err">{coverErr}</small>}
          </section>

          <section className="ce-card">
            <h4>Course details</h4>
            <label className="ce-f"><span>Title</span><input className="ce-in" value={c.title} maxLength={160} onChange={(e) => update({ title: e.target.value })} /></label>
            <label className="ce-f"><span>Short subtitle</span><input className="ce-in" value={c.subtitle} maxLength={200} onChange={(e) => update({ subtitle: e.target.value })} /></label>
            <div className="ce-f"><span>Difficulty level</span>
              <div className="ce-chips">{DIFFICULTIES.map((d) => <button key={d} type="button" className={`ce-chip${c.difficulty === d ? " on" : ""}`} onClick={() => update({ difficulty: d })}>{d}</button>)}</div>
            </div>
            <label className="ce-f"><span>Description</span><textarea className="ce-in" rows={4} value={c.description} maxLength={5000} onChange={(e) => update({ description: e.target.value })} /></label>
            <SlugInput prefix={`/c/${academy.slug}/`} value={c.slug} onCommit={(v) => update({ slug: v })} />
          </section>

          <section className="ce-card">
            <h4>Curriculum ({total} lesson{total === 1 ? "" : "s"})</h4>
            <p className="ce-tip">⋮⋮ Group lessons into sections. Drag to reorder, click a title to rename. Lessons can be video, text, or a downloadable file.</p>
            {c.sections.map((s, si) => (
              <div key={s.id} className="ce-sec" {...over("lesson")} onDrop={(e) => { e.preventDefault(); dropLesson(s.id, s.lessons.length); }}>
                <div className="ce-sec-head" {...dnd({ kind: "section", id: s.id })} {...over("section")} onDrop={(e) => { if (drag.current?.kind === "section") { e.preventDefault(); e.stopPropagation(); dropSection(si); } }}>
                  <span className="ce-grip" aria-hidden="true">⋮⋮</span>
                  <button className="ce-ico" aria-label={collapsed.has(s.id) ? "Expand section" : "Collapse section"} onClick={() => setCollapsed((cur) => { const n = new Set(cur); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })}>{collapsed.has(s.id) ? "▸" : "▾"}</button>
                  <input className="ce-sec-title" value={s.title} maxLength={120} aria-label="Section title" onChange={(e) => update({ sections: c.sections.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)) })} />
                  <span className="ce-count">{s.lessons.length} lesson{s.lessons.length === 1 ? "" : "s"}</span>
                  <button className="ce-ico del" aria-label="Delete section" onClick={async () => { if (s.lessons.length && !(await confirmDialog(`Delete "${s.title}" and its ${s.lessons.length} lesson(s)?`))) return; update({ sections: c.sections.filter((x) => x.id !== s.id) }); }}>🗑</button>
                </div>
                {!collapsed.has(s.id) && (
                  <div className="ce-lessons">
                    {s.lessons.map((l, i) => renderLesson(l, s.id, i))}
                    <button className="ce-add" onClick={() => addLesson(s.id)}>+ Add lesson</button>
                  </div>
                )}
              </div>
            ))}
            {c.looseLessons.length > 0 && (
              <div className="ce-sec loose" {...over("lesson")} onDrop={(e) => { e.preventDefault(); dropLesson(LOOSE, c.looseLessons.length); }}>
                <div className="ce-loose-label">Lessons without a section</div>
                <div className="ce-lessons">{c.looseLessons.map((l, i) => renderLesson(l, LOOSE, i))}</div>
              </div>
            )}
            <button className="ce-add dashed" onClick={() => update({ sections: [...c.sections, { id: newId("sec"), title: `Section ${c.sections.length + 1}`, lessons: [] }] })}>+ Add section</button>
            <button className="ce-add plain" onClick={() => addLesson(LOOSE)}>+ Add lesson without a section</button>
          </section>

          <section className="ce-card">
            <h4>What you&apos;ll learn</h4>
            {c.outcomes.map((o, i) => (
              <div key={i} className="ce-outcome">
                <span>✓</span>
                <input className="ce-in" value={o} maxLength={200} aria-label={`Outcome ${i + 1}`} onChange={(e) => update({ outcomes: c.outcomes.map((x, j) => (j === i ? e.target.value : x)) })} onBlur={() => { if (!o.trim()) update({ outcomes: c.outcomes.filter((_, j) => j !== i) }); }} />
                <button className="ce-ico del" aria-label="Remove outcome" onClick={() => update({ outcomes: c.outcomes.filter((_, j) => j !== i) })}>✕</button>
              </div>
            ))}
            <button className="ce-add small" onClick={() => update({ outcomes: [...c.outcomes, ""] })}>+ Add outcome</button>
            <small className="ce-tip">Blank outcomes are removed automatically on save.</small>
          </section>

          <section className="ce-card">
            <h4>Pricing</h4>
            <div className="ce-two">
              <label className="ce-f"><span>Price (₹) — 0 for free</span><Num value={c.price} onCommit={(v) => update({ price: v })} /></label>
              <label className="ce-f"><span>Compare-at (₹, optional)</span><Num value={c.compareAt} onCommit={(v) => update({ compareAt: v })} /></label>
            </div>
            <small className="ce-tip">{c.price > 0 && !academy.hasRazorpay
              ? <span className="ce-err">No payment gateway is connected — connect Razorpay or Stripe under Settings → Integrations, or learners won&apos;t be able to buy this course.</span>
              : "Paid courses use the Razorpay / Stripe accounts you connect under Settings → Integrations. Learners pay by card, UPI or netbanking and are enrolled instantly. Free courses enroll learners right away."}</small>
          </section>

          <section className="ce-card">
            <h4>Course theme ({COURSE_THEMES.length} designs)</h4>
            <div className="ce-themes" role="radiogroup" aria-label="Course theme">
              {COURSE_THEMES.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={c.theme === t.id} className={`ce-theme${c.theme === t.id ? " on" : ""}`} onClick={() => update({ theme: t.id })}>
                  <ThemeSwatch t={t} />
                  <b>{t.name}{c.theme === t.id ? " ✓" : ""}</b><small>{t.blurb}</small>
                </button>
              ))}
            </div>
          </section>

          <section className="ce-card">
            <h4>Page layout ({COURSE_LAYOUTS.length} styles)</h4>
            <div className="ce-layouts" role="radiogroup" aria-label="Page layout">
              {COURSE_LAYOUTS.map((l) => (
                <button key={l.id} type="button" role="radio" aria-checked={c.layout === l.id} className={`ce-layout${c.layout === l.id ? " on" : ""}`} onClick={() => update({ layout: l.id })}>
                  <LayoutThumb id={l.id} />
                  <b>{l.name}{c.layout === l.id ? " ✓" : ""}</b><small>{l.blurb}</small>
                </button>
              ))}
            </div>
          </section>

          <section className="ce-card">
            <h4>Options</h4>
            <Toggle label="Feature this course" icon="☆" on={c.featured} onChange={(v) => update({ featured: v })} />
            <Toggle label="Enable student Q&A" icon="◌" on={c.qaEnabled} onChange={(v) => update({ qaEnabled: v })} />
            <small className="ce-tip">When on, enrolled students can ask you questions from the course page. Answer them in the Q&amp;A tab.</small>
          </section>

          <button className="ce-delete" onClick={async () => {
            if (!(await confirmDialog(`Delete "${c.title}"? Its enrollments and questions will be removed too.`))) return;
            pending.current = {}; if (timer.current) window.clearTimeout(timer.current);
            const res = await fetch(`/api/courses/${academyId}/courses/${courseId}`, { method: "DELETE" });
            if (res.ok) window.location.assign(`/courses/${academyId}`); else setPubError("Couldn't delete the course.");
          }}>🗑 Delete course</button>
        </div>

        <div className="ce-main">
          <div className="ce-prevbar">
            <span>Preview as</span>
            <div className="ce-seg"><button className={previewAs === "visitor" ? "on" : ""} onClick={() => setPreviewAs("visitor")}>New visitor</button><button className={previewAs === "student" ? "on" : ""} onClick={() => setPreviewAs("student")}>Enrolled student</button></div>
          </div>
          {focused?.locked && (
            <div className="ce-hint" role="status">
              <span>{focused.dripsOn ? `“${focused.title}” is locked until its drip date (${focused.dripsOn}).` : `“${focused.title}” is locked for new visitors — it isn’t a Free preview.`}</span>
              {!focused.dripsOn && previewAs === "visitor" && <button type="button" onClick={() => setPreviewAs("student")}>Preview as enrolled student</button>}
            </div>
          )}
          <div className={`ce-browser${device === "mobile" ? " mobile" : ""}`}>
            <div className="ce-chrome"><i style={{ background: "#ff5f57" }} /><i style={{ background: "#febc2e" }} /><i style={{ background: "#28c840" }} /><span className="ce-live">LIVE PREVIEW</span><a className="ce-url" href={`/c/${academy.slug}/${c.slug}?preview=1`} target="_blank" rel="noopener noreferrer" title="Open this course in a new tab (preview mode)">{host || "your-domain"}/c/{academy.slug}/{c.slug} ↗</a></div>
            <div className="ce-screen">
              <CourseView academy={{ id: academy.id, slug: academy.slug, name: academy.name, tagline: "", logo: "" }} course={publicCourse} focusLessonId={focusId} enrolled={previewAs === "student"} mobile={device === "mobile"} questions={[]} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function Num({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [d, setD] = useState(String(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setD(String(value)); }, [value, focus]);
  return <input className="ce-in" type="number" min={0} inputMode="numeric" value={d} onFocus={() => setFocus(true)}
    onChange={(e) => { setD(e.target.value); const n = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(n)) onCommit(Math.max(0, Math.round(n))); }}
    onBlur={() => { setFocus(false); if (d === "" || !Number.isFinite(Number(d))) setD(String(value)); }} />;
}

function SlugInput({ prefix, value, onCommit }: { prefix: string; value: string; onCommit: (v: string) => void }) {
  const [d, setD] = useState(value);
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setD(value); }, [value, focus]);
  return (
    <label className="ce-f"><span>Course link</span>
      <div className="ce-slug"><em>{prefix}</em>
        <input className="ce-in" value={d} spellCheck={false} onFocus={() => setFocus(true)}
          onChange={(e) => { const v = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"); setD(v); const s = slugify(v); if (s) onCommit(s); }}
          onBlur={() => { setFocus(false); setD(slugify(d) || value); }} />
      </div>
    </label>
  );
}

function Toggle({ label, icon, on, onChange }: { label: string; icon: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="ce-toggle"><span>{icon} {label}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={`ce-switch${on ? " on" : ""}`} onClick={() => onChange(!on)}><i /></button>
    </div>
  );
}

function ThemeSwatch({ t }: { t: CourseThemeDef }) {
  return <div className="ce-swatch" style={{ background: t.gradient, borderColor: t.border }}><i style={{ background: t.accent }} /><i style={{ background: t.muted, width: 10, opacity: 0.6 }} /></div>;
}

function LayoutThumb({ id }: { id: CourseLayoutId }) {
  const v = <b className="v" />;
  const bar = <b className="bar" />;
  return (
    <div className={`ce-lthumb ${id}`}>
      {id === "classroom" && <><div className="main">{v}</div><div className="rail">{bar}{bar}{bar}</div></>}
      {id === "theater" && <><div className="wide">{v}</div><div className="rows">{bar}{bar}</div></>}
      {id === "spotlight" && <><div className="main">{v}</div><div className="slim">{bar}{bar}</div></>}
      {id === "grid" && <><div className="wide">{v}</div><div className="cards">{bar}{bar}{bar}</div></>}
    </div>
  );
}

/** Inline lesson editor. Edits a private draft; nothing changes until "Save lesson". */
function LessonEditor({ lesson, onCancel, onSave, onDraft }: { lesson: Lesson; onCancel: () => void; onSave: (l: Lesson) => void; onDraft: (l: Lesson) => void }) {
  const [d, setD] = useState<Lesson>({ ...lesson, description: lesson.description ?? "", duration: lesson.duration ?? "", dripDate: lesson.dripDate ?? "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [auto, setAuto] = useState("");
  const draftCb = useRef(onDraft);
  draftCb.current = onDraft;
  useEffect(() => { draftCb.current(d); }, [d]);
  const set = (patch: Partial<Lesson>) => setD((cur) => ({ ...cur, ...patch }));
  const kinds: [LessonKind, string, string][] = [["video", "Video", "◉"], ["text", "Text", "≡"], ["file", "File", "⬇"]];
  const badUrl = d.kind === "video" && d.videoUrl.trim() !== "" && !/^(https?:\/\/|\/api\/uploads\/)/i.test(d.videoUrl.trim());
  const badDuration = d.duration.trim() !== "" && !cleanDuration(d.duration);
  const badDrip = d.dripDate.trim() !== "" && !cleanDripDate(d.dripDate);
  const badFile = d.fileUrl.trim() !== "" && !/^(https?:\/\/|\/api\/uploads\/)/i.test(d.fileUrl.trim());
  const invalid = badFile || badUrl || badDuration || badDrip || !d.title.trim();

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setErr("");
    try {
      // Upload and read the video's length in parallel; the length is filled in automatically.
      const [url, length] = await Promise.all([uploadFile(file, "video"), probeVideoDuration(file)]);
      set({ videoUrl: url, ...(length ? { duration: length } : {}) });
      setAuto(length ? `Duration detected automatically: ${length}` : "Uploaded — couldn't read the length from this file, so enter the duration manually.");
    } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed."); } finally { setBusy(false); }
  };
  const uploadDoc = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setErr(""); setAuto("");
    try {
      const url = await uploadFile(file, "file");
      // The button label defaults to the file's own name (without the extension) until you type another.
      set({ fileUrl: url, ...(d.fileName.trim() ? {} : { fileName: file.name.replace(/\.[^.]+$/, "").slice(0, 120) }) });
    } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed."); } finally { setBusy(false); }
  };
  // A pasted direct video link (mp4/webm/…): read its length too. YouTube / Vimeo links can't be read in the browser.
  const probeLink = async () => {
    const url = d.videoUrl.trim();
    if (badUrl || videoSource(url)?.type !== "file" || d.duration.trim()) return;
    const length = await probeVideoDuration(url);
    if (length) { setD((cur) => (cur.videoUrl.trim() === url && !cur.duration.trim() ? { ...cur, duration: length } : cur)); setAuto(`Duration detected automatically: ${length}`); }
  };
  const save = () => {
    if (invalid) return;
    onSave({ ...d, title: d.title.trim(), duration: cleanDuration(d.duration), dripDate: cleanDripDate(d.dripDate) });
  };

  return (
    <div className="ce-edit" role="group" aria-label="Edit lesson" onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}>
      <div className="ce-dh"><h3>Edit lesson</h3><button type="button" className="ce-ico" onClick={onCancel} aria-label="Close">✕</button></div>

      <div className="ce-f"><span className="ce-cap">Lesson type</span>
        <div className="ce-kinds" role="radiogroup" aria-label="Lesson type">
          {kinds.map(([k, label, icon]) => <button key={k} type="button" role="radio" aria-checked={d.kind === k} className={`ce-kbtn${d.kind === k ? " on" : ""}`} onClick={() => set({ kind: k })}>{icon} {label}</button>)}
        </div>
      </div>

      <label className="ce-f"><span className="ce-cap">Title</span><input className="ce-in" value={d.title} maxLength={160} autoFocus onChange={(e) => set({ title: e.target.value })} /></label>

      {d.kind === "video" && (
        <div className="ce-f"><span className="ce-cap">YouTube URL</span>
          <input className="ce-in" value={d.videoUrl} placeholder="https://youtube.com/watch?v=..." inputMode="url" onChange={(e) => set({ videoUrl: e.target.value })} onBlur={() => void probeLink()} />
          {badUrl && <small className="ce-err">Links must start with https://</small>}
          <div className="ce-how">
            <b>◉ How to add your video</b>
            <ol>
              <li>Upload your video to YouTube (youtube.com/upload).</li>
              <li>Set its visibility to <strong>Unlisted</strong> — not Private (Private can&apos;t play here) and not Public.</li>
              <li>Copy the video link and paste it above.</li>
            </ol>
            <p>We play it on your own branded player with no YouTube logo, so students never see it came from YouTube.</p>
          </div>
          {d.videoUrl.trim() && (
            <div className="ce-row">
              <button type="button" className="ce-btn danger" onClick={() => { set({ videoUrl: "", duration: "" }); setAuto("Video removed — it is deleted for good when you click Save lesson."); }}>🗑 Remove video</button>
            </div>
          )}
          <div className="ce-row"><label className="ce-btn">{busy ? "Uploading…" : d.videoUrl.trim() ? "Replace with another file" : "Or upload a video file"}<input type="file" accept="video/*" hidden disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} /></label><small className="ce-tip">MP4, WebM or MOV up to 200MB. Vimeo links work too.</small></div>
        </div>
      )}
      {d.kind === "text" && <label className="ce-f"><span className="ce-cap">Lesson content</span><textarea className="ce-in" rows={7} value={d.body} maxLength={20000} placeholder="Write the lesson. Leave a blank line between paragraphs." onChange={(e) => set({ body: e.target.value })} /></label>}
      {/* Notes and a file attachment can go with ANY lesson type; students see them under the lesson. */}
      {d.kind !== "text" && <label className="ce-f"><span className="ce-cap">{d.kind === "file" ? "Notes (optional)" : "Lesson notes (optional)"}</span><textarea className="ce-in" rows={4} value={d.body} maxLength={20000} placeholder="Text students read alongside this lesson. Leave a blank line between paragraphs." onChange={(e) => set({ body: e.target.value })} /></label>}
      {(
        <>
          <div className="ce-f"><span className="ce-cap">{d.kind === "file" ? "File" : "Attachment (optional)"}</span>
            {d.fileUrl.trim() ? (
              <div className="ce-filebox">
                <span className="ce-fileicon" aria-hidden="true">📄</span>
                <span className="ce-filename" title={d.fileName || d.fileUrl}>{d.fileName || d.fileUrl.split("/").pop()}</span>
                <a className="ce-btn" href={d.fileUrl} target="_blank" rel="noopener noreferrer">Open</a>
                <button type="button" className="ce-btn danger" onClick={() => { set({ fileUrl: "", fileName: "" }); setAuto("File removed — it is deleted for good when you click Save lesson."); }}>🗑 Remove</button>
              </div>
            ) : (
              <label className={`ce-drop${busy ? " busy" : ""}`}>
                <b>{busy ? "Uploading…" : "⬆ Upload file"}</b>
                <small>PDF, Word, Excel, PowerPoint, TXT, CSV or ZIP — up to 50MB</small>
                <input type="file" hidden disabled={busy} accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip" onChange={(e) => { void uploadDoc(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            )}
            <input className="ce-in" value={d.fileUrl} placeholder="…or paste a link (https://…)" inputMode="url" onChange={(e) => set({ fileUrl: e.target.value })} />
            {d.fileUrl && !/^(https?:\/\/|\/api\/uploads\/)/i.test(d.fileUrl.trim()) && <small className="ce-err">Links must start with https://</small>}
          </div>
          {d.fileUrl.trim() && <label className="ce-f"><span className="ce-cap">Download button label</span><input className="ce-in" value={d.fileName} maxLength={120} placeholder="Download worksheet" onChange={(e) => set({ fileName: e.target.value })} /></label>}
        </>
      )}

      <label className="ce-f"><span className="ce-cap">Description (optional)</span><textarea className="ce-in" rows={3} value={d.description} maxLength={2000} placeholder="Brief description..." onChange={(e) => set({ description: e.target.value })} /></label>

      <div className="ce-two">
        <label className="ce-f"><span className="ce-cap">Duration</span><input className="ce-in" value={d.duration} placeholder="e.g. 12:30" inputMode="numeric" maxLength={8} onChange={(e) => set({ duration: e.target.value })} />{badDuration && <small className="ce-err">Use 12:30 or 1:02:30</small>}</label>
        <label className="ce-f"><span className="ce-cap">Drip date</span><input className="ce-in" type="date" value={d.dripDate} onChange={(e) => set({ dripDate: e.target.value })} />{badDrip && <small className="ce-err">Pick a valid date</small>}</label>
      </div>
      {auto && <small className="ce-tip" role="status">{auto}</small>}
      {d.dripDate && !badDrip && <small className="ce-tip">Locked for everyone — even enrolled students — until {d.dripDate} (UTC).</small>}

      {err && <small className="ce-err" role="alert">{err}</small>}
      <div className="ce-actions">
        <button type="button" className={`ce-free${d.free ? " on" : ""}`} aria-pressed={d.free} onClick={() => set({ free: !d.free })}>◉ Free preview</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="ce-cancel" onClick={onCancel}>Cancel</button>
        <button type="button" className="ce-save-btn" disabled={invalid || busy} onClick={save}>Save lesson</button>
      </div>
    </div>
  );
}

const CSS = `
.ce-root{--bg:#07060f;--card:#0e0d1a;--card2:#161527;--line:rgba(255,255,255,.08);--g:#10b981;--muted:#8b8aa5;background:var(--bg);color:#f3f2ff;margin:-2rem;min-height:calc(100vh - 56px);font-size:13px}
.ce-root *{box-sizing:border-box}
.ce-top{position:sticky;top:56px;z-index:20;display:flex;align-items:center;gap:12px;padding:12px 18px;background:var(--bg);border-bottom:1px solid var(--line);flex-wrap:wrap}
.ce-back{width:34px;height:34px;display:grid;place-items:center;border:1px solid rgba(16,185,129,.4);border-radius:10px;color:var(--g);text-decoration:none;background:rgba(16,185,129,.08)}
.ce-top-title{flex:1;min-width:180px;display:flex;flex-direction:column}.ce-top-title strong{font-size:16px}
.ce-top-title a{font-size:11px;color:#6ee7b7;text-decoration:none;word-break:break-all}
.ce-save{font-size:11px;color:var(--muted)}
.ce-seg{display:inline-flex;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:3px;gap:2px}
.ce-seg button{background:transparent;border:0;color:var(--muted);border-radius:7px;padding:6px 10px;cursor:pointer;font-size:12px;font-weight:600;font-family:inherit}
.ce-seg button.on{background:rgba(16,185,129,.2);color:#fff}
.ce-status{font-size:11px;padding:5px 10px;border-radius:99px;background:var(--card2);color:var(--muted)}.ce-status.on{color:#4ade80;background:rgba(74,222,128,.12)}
.ce-publish{background:linear-gradient(135deg,#10b981,#059669);color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:800;cursor:pointer;font-family:inherit;font-size:13px}
.ce-warn-btn{margin-left:8px;background:rgba(245,158,11,.25);border:1px solid rgba(245,158,11,.6);color:#fff;border-radius:8px;padding:4px 10px;font-weight:700;font-size:12px;cursor:pointer;font-family:inherit}
.ce-url{text-decoration:none}
.ce-error{background:#7f1d1d55;color:#fca5a5;padding:8px 18px;font-size:12.5px;border-bottom:1px solid #ef444466}
.ce-warn{background:#78350f44;color:#fcd34d;padding:8px 18px;font-size:12.5px;border-bottom:1px solid #f59e0b55}
.ce-body{display:grid;grid-template-columns:340px minmax(0,1fr);align-items:start}
.ce-side{padding:14px;display:grid;gap:12px;border-right:1px solid var(--line);min-width:0}
.ce-card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;display:grid;gap:10px}
.ce-card h4{margin:0;font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;color:#a9a8c4}
.ce-f{display:grid;gap:6px;font-size:11.5px;font-weight:700;color:#c9c8e0}.ce-f>span:first-child{color:#c9c8e0}
.ce-in{width:100%;background:var(--card2);border:1px solid var(--line);color:#fff;border-radius:9px;padding:9px 11px;font-size:13px;outline:none;font-family:inherit;resize:vertical}
.ce-in:focus{border-color:var(--g)}
.ce-chips{display:flex;flex-wrap:wrap;gap:6px}.ce-chip{background:var(--card2);border:1px solid var(--line);color:#c9c8e0;border-radius:8px;padding:6px 11px;font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}
.ce-chip.on{background:rgba(16,185,129,.18);border-color:var(--g);color:#6ee7b7}
.ce-cover{aspect-ratio:16/7;border-radius:10px;background:#15142a center/cover;display:grid;place-items:center;color:var(--muted);border:1px solid var(--line)}
.ce-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.ce-btn{display:inline-flex;align-items:center;background:var(--card2);border:1px solid var(--line);color:#fff;border-radius:8px;padding:7px 12px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.ce-filebox{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:var(--card2);border:1px solid rgba(16,185,129,.35);border-radius:10px;padding:8px 10px}
.ce-filename{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;color:#fff}
.ce-drop{display:grid;gap:3px;justify-items:center;text-align:center;border:1.5px dashed rgba(16,185,129,.45);background:rgba(16,185,129,.06);border-radius:12px;padding:16px 10px;cursor:pointer;color:#6ee7b7}
.ce-drop small{color:var(--muted);font-weight:400;font-size:11px}.ce-drop.busy{opacity:.6;cursor:wait}
.ce-btn.danger{background:rgba(239,68,68,.08);border-color:rgba(239,68,68,.4);color:#f87171}
.ce-btn.ghost{background:transparent;color:var(--muted)}
.ce-tip{color:var(--muted);font-size:11px;line-height:1.45;margin:0;font-weight:400}.ce-err{color:#f87171;font-size:11.5px}
.ce-sec{border:1px solid var(--line);border-radius:11px;padding:8px;display:grid;gap:6px;background:#0b0a16}
.ce-sec-head{display:flex;align-items:center;gap:6px}
.ce-sec-title{flex:1;min-width:0;background:transparent;border:1px solid transparent;color:#fff;font-weight:800;font-size:13px;padding:4px 6px;border-radius:6px;font-family:inherit}
.ce-sec-title:hover,.ce-sec-title:focus{border-color:var(--line);outline:none}
.ce-count{font-size:10.5px;color:#34d399;background:rgba(16,185,129,.12);padding:2px 8px;border-radius:99px;white-space:nowrap}
.ce-loose-label{font-size:10.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em;padding:2px 4px}
.ce-lessons{display:grid;gap:6px;padding-left:4px}
.ce-lesson{display:flex;align-items:center;gap:6px;background:var(--card2);border:1px solid var(--line);border-radius:9px;padding:7px 8px;cursor:grab}
.ce-lesson:active{cursor:grabbing}
.ce-grip{color:#5b5a78;font-size:11px;letter-spacing:-2px;cursor:grab}
.ce-kind{font-size:10px;font-weight:800;padding:3px 7px;border-radius:99px;background:rgba(16,185,129,.14);color:#34d399;white-space:nowrap}.ce-kind.text{background:rgba(96,165,250,.14);color:#93c5fd}.ce-kind.file{background:rgba(251,191,36,.14);color:#fcd34d}
.ce-ltitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.ce-free{font-size:10px;font-weight:800;border-radius:99px;padding:3px 8px;border:1px solid var(--line);background:transparent;color:var(--muted);cursor:pointer;white-space:nowrap;font-family:inherit}
.ce-free.on{background:rgba(16,185,129,.15);color:#34d399;border-color:rgba(16,185,129,.4)}
.ce-ico{background:transparent;border:0;color:var(--muted);cursor:pointer;padding:4px 6px;border-radius:6px;font-size:13px;font-family:inherit}.ce-ico:hover{color:#fff;background:rgba(255,255,255,.07)}.ce-ico.del:hover{color:#f87171}
.ce-add{display:flex;justify-content:center;gap:6px;background:rgba(16,185,129,.08);border:1px solid rgba(16,185,129,.28);color:#34d399;border-radius:9px;padding:9px;font-weight:700;font-size:12.5px;cursor:pointer;font-family:inherit}
.ce-add.dashed{border-style:dashed;background:transparent}.ce-add.plain{background:transparent;border-color:var(--line);color:var(--muted)}.ce-add.small{padding:7px 12px;justify-self:start}
.ce-outcome{display:flex;gap:8px;align-items:center}.ce-outcome>span{color:var(--g);font-weight:800}
.ce-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.ce-slug{display:flex;align-items:center;gap:4px}.ce-slug em{font-style:normal;color:var(--muted);font-weight:400;white-space:nowrap;font-size:11px}
.ce-themes{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.ce-theme,.ce-layout{display:grid;gap:3px;text-align:left;background:var(--card2);border:1px solid var(--line);border-radius:10px;padding:0 0 8px;cursor:pointer;color:#fff;overflow:hidden;font-family:inherit}
.ce-theme.on,.ce-layout.on{border-color:#8b5cf6;box-shadow:0 0 0 1px #8b5cf6}.ce-layout.on{border-color:var(--g);box-shadow:0 0 0 1px var(--g)}
.ce-theme b,.ce-layout b{font-size:11.5px;padding:0 8px}.ce-theme small,.ce-layout small{font-size:9.5px;color:var(--muted);padding:0 8px;line-height:1.3}
.ce-swatch{height:44px;border-bottom:1px solid;padding:9px 8px;display:flex;gap:4px;align-items:flex-end}.ce-swatch i{display:block;height:5px;width:18px;border-radius:3px}
.ce-layouts{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.ce-lthumb{height:64px;margin:8px;border-radius:7px;background:#0b0a16;padding:6px;display:flex;gap:5px}
.ce-lthumb .v{display:block;background:#34d399;border-radius:4px;height:100%;width:100%}.ce-lthumb .bar{display:block;background:#4b4a66;border-radius:2px;height:6px}
.ce-lthumb .main{flex:1.6}.ce-lthumb .rail{flex:1;display:grid;gap:4px;align-content:start}
.ce-lthumb.theater,.ce-lthumb.grid{flex-direction:column}.ce-lthumb .wide{flex:1}.ce-lthumb .rows{display:grid;gap:4px}
.ce-lthumb .slim{width:22%;display:grid;gap:4px;align-content:start}.ce-lthumb .cards{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}
.ce-toggle{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:13px;gap:10px}
.ce-switch{width:42px;height:24px;border-radius:99px;border:0;background:#3b3a55;position:relative;cursor:pointer;flex-shrink:0}.ce-switch i{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .15s}
.ce-switch.on{background:var(--g)}.ce-switch.on i{left:21px}
.ce-delete{background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.35);color:#f87171;border-radius:10px;padding:10px 14px;font-weight:700;cursor:pointer;justify-self:start;font-family:inherit}
.ce-main{padding:16px;min-width:0;position:sticky;top:112px}
.ce-prevbar{display:flex;align-items:center;gap:10px;margin-bottom:10px;color:var(--muted);font-size:12px}
.ce-browser{border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#000;max-width:100%;margin:0 auto;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.ce-browser.mobile{width:390px}
.ce-chrome{display:flex;align-items:center;gap:6px;padding:9px 12px;background:#14131f;border-bottom:1px solid var(--line)}
.ce-chrome i{width:10px;height:10px;border-radius:50%;display:block}
.ce-live{margin-left:8px;font-size:9.5px;font-weight:800;letter-spacing:.06em;color:#34d399;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);padding:2px 8px;border-radius:99px;white-space:nowrap}
.ce-url{flex:1;min-width:0;margin-left:6px;font-size:11px;color:var(--muted);background:#0b0a14;border-radius:6px;padding:4px 10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ce-screen{max-height:calc(100vh - 230px);overflow:auto}
.ce-edit{border:1px solid rgba(16,185,129,.3);background:#0a1612;border-radius:12px;padding:12px;display:grid;gap:11px}
.ce-cap{font-size:9.5px;letter-spacing:.09em;text-transform:uppercase;color:#34d399;font-weight:800}
.ce-kinds{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.ce-kbtn{background:var(--card2);border:1px solid var(--line);color:#c9c8e0;border-radius:8px;padding:8px 6px;font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit}
.ce-kbtn.on{background:rgba(16,185,129,.18);border-color:var(--g);color:#6ee7b7}
.ce-how{border:1px solid rgba(16,185,129,.25);background:rgba(16,185,129,.07);border-radius:10px;padding:10px 12px;font-size:11px;line-height:1.5;color:#b7e8d5;font-weight:400}
.ce-how b{display:block;color:#6ee7b7;margin-bottom:4px}.ce-how ol{margin:0 0 6px;padding-left:16px}.ce-how p{margin:0;color:#8fc4ae}.ce-how strong{color:#fff}
.ce-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ce-cancel{background:transparent;border:0;color:var(--muted);font-weight:700;cursor:pointer;padding:8px 10px;font-family:inherit;font-size:12.5px}
.ce-save-btn{background:linear-gradient(135deg,#10b981,#059669);color:#fff;border:0;border-radius:9px;padding:9px 16px;font-weight:800;cursor:pointer;font-family:inherit;font-size:12.5px}
.ce-save-btn:disabled{opacity:.45;cursor:not-allowed}
.ce-hint{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;padding:8px 12px;border:1px solid rgba(245,158,11,.4);background:rgba(245,158,11,.1);color:#fcd34d;border-radius:10px;font-size:12px}
.ce-hint button{background:rgba(245,158,11,.2);border:1px solid rgba(245,158,11,.5);color:#fff;border-radius:8px;padding:5px 10px;font-weight:700;font-size:11.5px;cursor:pointer;font-family:inherit}
.ce-meta{color:var(--muted);font-size:10.5px;white-space:nowrap}
.ce-dh{display:flex;justify-content:space-between;align-items:center}.ce-dh h3{margin:0;font-size:17px}
@media (max-width:1000px){.ce-body{grid-template-columns:1fr}.ce-side{border-right:0}.ce-main{position:static;order:-1}.ce-top{position:static}.ce-browser.mobile{width:100%}}
`;
