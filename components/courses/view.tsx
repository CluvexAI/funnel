"use client";

// Course page view — the themed player + playlist used by the public course page and by
// the editor's live preview. Presentational: the caller owns enrolment, progress and Q&A.

import { visitorGet, visitorSet } from "@/lib/visitor/client";
import { useEffect, useMemo, useState } from "react";
import {
  COURSE_THEMES, courseTheme, formatPrice, videoSource,
  type CourseThemeDef, type PublicAcademy, type PublicCourse, type PublicLesson,
} from "@/lib/courses/shared";

export interface QA { id: string; lessonId: string; name: string; text: string; answer: string; createdAt: number }

export interface CourseViewProps {
  academy: PublicAcademy;
  course: PublicCourse;
  enrolled: boolean;
  completed?: string[];
  mobile?: boolean;
  questions?: QA[];
  onEnroll?: () => void;
  onToggleDone?: (lessonId: string, done: boolean) => void;
  onAsk?: (text: string, lessonId: string) => Promise<string | void>;
  backHref?: string;
  /** Jump the player to this lesson (the editor passes the lesson being edited). */
  focusLessonId?: string;
}

export function courseVars(t: CourseThemeDef): React.CSSProperties {
  return {
    "--c-bg": t.bg, "--c-panel": t.panel, "--c-panel2": t.panel2, "--c-border": t.border, "--c-text": t.text,
    "--c-muted": t.muted, "--c-accent": t.accent, "--c-accent-text": t.accentText, "--c-grad": t.gradient,
  } as React.CSSProperties;
}

type Tab = "videos" | "resources" | "qa";

export function CourseView(props: CourseViewProps) {
  const { academy, course, enrolled, completed = [], mobile, questions = [], onEnroll, onToggleDone, onAsk, backHref, focusLessonId } = props;
  const theme = courseTheme(course.theme);

  const flat: PublicLesson[] = useMemo(() => [...course.sections.flatMap((s) => s.lessons), ...course.looseLessons], [course.sections, course.looseLessons]);
  const numbering = useMemo(() => new Map(flat.map((l, i) => [l.id, i + 1])), [flat]);
  const [selectedId, setSelectedId] = useState<string>(flat[0]?.id ?? "");
  const [tab, setTab] = useState<Tab>("videos");
  const [fav, setFav] = useState(false);
  const [askText, setAskText] = useState("");
  const [askMsg, setAskMsg] = useState("");
  const [asking, setAsking] = useState(false);

  useEffect(() => { if (focusLessonId && flat.some((l) => l.id === focusLessonId)) setSelectedId(focusLessonId); }, [focusLessonId]); // eslint-disable-line react-hooks/exhaustive-deps -- only jump when the focus changes, not on every re-render
  useEffect(() => { if (!flat.some((l) => l.id === selectedId)) setSelectedId(flat[0]?.id ?? ""); }, [flat, selectedId]);
  useEffect(() => {
    // Favourites are remembered on the server (per anonymous visitor), not in the browser.
    let alive = true;
    void visitorGet(`fav:${course.id}`, `cluvex:fav:${course.id}`).then((v) => { if (alive) setFav(v === "1"); });
    return () => { alive = false; };
  }, [course.id]);
  const toggleFav = () => {
    setFav((v) => { const n = !v; void visitorSet(`fav:${course.id}`, n ? "1" : "0"); return n; });
  };

  const lesson = flat.find((l) => l.id === selectedId) ?? null;
  const doneSet = new Set(completed);
  // Resources = every lesson with a downloadable file (File lessons and attachments on other lesson types).
  const resources = flat.filter((l) => l.kind === "file" || Boolean(l.fileUrl));
  const progressPct = flat.length ? Math.round((flat.filter((l) => doneSet.has(l.id)).length / flat.length) * 100) : 0;
  const idx = lesson ? flat.findIndex((l) => l.id === lesson.id) : -1;
  const next = idx >= 0 ? flat[idx + 1] : undefined;

  const ask = async () => {
    const text = askText.trim();
    if (!text || !onAsk) return;
    setAsking(true); setAskMsg("");
    try { const err = await onAsk(text, selectedId); if (typeof err === "string" && err) setAskMsg(err); else setAskText(""); }
    finally { setAsking(false); }
  };

  const renderPlayer = () => {
    if (!lesson) return <Empty title="No lessons yet" text="Lessons you add will appear here." />;
    if (lesson.locked && lesson.dripsOn) return <Empty lock title="Coming soon" text={`This lesson unlocks on ${formatDrip(lesson.dripsOn)}.`} />;
    if (lesson.locked) return <Empty lock title="This lesson is locked" text={onEnroll ? `Enroll${course.price > 0 ? ` for ${formatPrice(course.price)}` : " for free"} to unlock all ${flat.length} lessons.` : "Enroll to unlock this lesson."} action={onEnroll ? { label: course.price > 0 ? `Enroll — ${formatPrice(course.price)}` : "Enroll free", run: onEnroll } : undefined} />;
    if (lesson.kind === "video") {
      const src = videoSource(lesson.videoUrl ?? "");
      if (!src) return <Empty lock title="No video yet" text="This lesson has no video yet." />;
      return src.type === "file"
        ? <video key={lesson.id} src={src.src} controls playsInline controlsList="nodownload" style={{ width: "100%", height: "100%", background: "#000" }} />
        : <iframe key={lesson.id} src={src.src} title={lesson.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />;
    }
    if (lesson.kind === "text") {
      return <div className="cv-article">{(lesson.body ?? "").trim() ? (lesson.body ?? "").split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>) : <p style={{ opacity: 0.6 }}>This lesson has no content yet.</p>}</div>;
    }
    return lesson.fileUrl
      ? <Empty title={lesson.fileName || lesson.title} text="A downloadable resource for this lesson." action={{ label: "Download", href: lesson.fileUrl }} />
      : <Empty lock title="No file yet" text="This lesson has no file yet." />;
  };

  const playlist = (
    <aside className="cv-side">
      <div className="cv-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "videos"} className={tab === "videos" ? "on" : ""} onClick={() => setTab("videos")}>All Videos</button>
        <button role="tab" aria-selected={tab === "resources"} className={tab === "resources" ? "on" : ""} onClick={() => setTab("resources")}>Resources</button>
        {course.qaEnabled && <button role="tab" aria-selected={tab === "qa"} className={tab === "qa" ? "on" : ""} onClick={() => setTab("qa")}>Q&amp;A</button>}
      </div>
      {tab === "videos" && (
        <div className="cv-list">
          {course.sections.map((s) => (
            <div key={s.id}>
              <div className="cv-sec">{s.title}</div>
              {s.lessons.map((l) => <LessonRow key={l.id} l={l} n={numbering.get(l.id) ?? 0} active={l.id === selectedId} done={doneSet.has(l.id)} onClick={() => setSelectedId(l.id)} />)}
            </div>
          ))}
          {course.looseLessons.map((l) => <LessonRow key={l.id} l={l} n={numbering.get(l.id) ?? 0} active={l.id === selectedId} done={doneSet.has(l.id)} onClick={() => setSelectedId(l.id)} />)}
          {flat.length === 0 && <p className="cv-muted">No lessons yet.</p>}
        </div>
      )}
      {tab === "resources" && (
        <div className="cv-list">
          {resources.length === 0 && <p className="cv-muted">No downloadable resources.</p>}
          {resources.map((l) => l.locked
            ? <div key={l.id} className="cv-res locked">🔒 {l.title}</div>
            : <a key={l.id} className="cv-res" href={l.fileUrl || undefined} target="_blank" rel="noopener noreferrer">⬇ {l.fileName || l.title}</a>)}
        </div>
      )}
      {tab === "qa" && (
        <div className="cv-list">
          {enrolled && onAsk ? (
            <div className="cv-ask">
              <textarea value={askText} onChange={(e) => setAskText(e.target.value)} maxLength={1000} rows={3} placeholder={`Ask about “${lesson?.title ?? "this course"}”…`} />
              {askMsg && <small role="alert" style={{ color: "#f87171" }}>{askMsg}</small>}
              <button className="cv-btn" disabled={asking || !askText.trim()} onClick={ask}>{asking ? "Sending…" : "Ask question"}</button>
            </div>
          ) : <p className="cv-muted">{enrolled ? "Questions are read-only here." : "Enroll to ask the instructor questions."}</p>}
          {questions.map((q) => (
            <div key={q.id} className="cv-q"><b>{q.name}</b><p>{q.text}</p>{q.answer ? <div className="cv-a"><b>Instructor</b><p>{q.answer}</p></div> : <small className="cv-muted">Awaiting answer</small>}</div>
          ))}
        </div>
      )}
    </aside>
  );

  const info = (
    <div className="cv-info">
      <div className="cv-meta">{course.difficulty} · {flat.length} class{flat.length === 1 ? "" : "es"}{enrolled && flat.length ? ` · ${progressPct}% complete` : ""}</div>
      <div className="cv-actions">
        {enrolled
          ? <span className="cv-pill on">✓ Enrolled</span>
          : <button className="cv-btn" onClick={onEnroll} disabled={!onEnroll}>{course.price > 0 ? `Enroll — ${formatPrice(course.price)}` : "Enroll free"}</button>}
        {!enrolled && course.price > 0 && course.compareAt > course.price && <span className="cv-compare">₹{course.compareAt.toLocaleString("en-IN")}</span>}
        <button className={`cv-pill${fav ? " on" : ""}`} onClick={toggleFav} aria-pressed={fav}>{fav ? "♥ Favourited" : "♡ Add to Favourite"}</button>
      </div>
      {lesson && <h2 className="cv-lesson-title">{lesson.title}</h2>}
      {lesson && (lesson.duration || lesson.dripsOn) && <div className="cv-meta">{[lesson.duration ? `⏱ ${lesson.duration}` : "", lesson.dripsOn ? `📅 Unlocks ${formatDrip(lesson.dripsOn)}` : ""].filter(Boolean).join(" · ")}</div>}
      {lesson?.description && <p className="cv-desc">{lesson.description}</p>}
      {lesson && !lesson.locked && lesson.kind !== "text" && (lesson.body ?? "").trim() && (
        <div className="cv-notes"><h3>Lesson notes</h3>{(lesson.body ?? "").split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
      )}
      {lesson && !lesson.locked && lesson.kind !== "file" && lesson.fileUrl && (
        <a className="cv-attach" href={lesson.fileUrl} target="_blank" rel="noopener noreferrer">⬇ {lesson.fileName || "Download attachment"}</a>
      )}
      {lesson && enrolled && !lesson.locked && onToggleDone && (
        <div className="cv-actions">
          <button className="cv-pill" onClick={() => onToggleDone(lesson.id, !doneSet.has(lesson.id))}>{doneSet.has(lesson.id) ? "✓ Completed — undo" : "Mark as complete"}</button>
          {next && !next.locked && <button className="cv-pill" onClick={() => setSelectedId(next.id)}>Next lesson →</button>}
        </div>
      )}
      {course.subtitle && <p className="cv-sub">{course.subtitle}</p>}
      {course.description && <p className="cv-desc">{course.description}</p>}
      {course.outcomes.length > 0 && (
        <div className="cv-outcomes"><h3>What you&apos;ll learn</h3><ul>{course.outcomes.map((o, i) => <li key={i}>{o}</li>)}</ul></div>
      )}
    </div>
  );

  const player = <div className="cv-player">{renderPlayer()}</div>;
  const layout = course.layout;

  return (
    <div className={`cv-root${mobile ? " mobile" : ""} L-${layout}`} style={courseVars(theme)} data-theme={theme.id}>
      <style>{VIEW_CSS}</style>
      <div className="cv-crumb">
        {backHref ? <a href={backHref}>Courses</a> : <span>Courses</span>}<span>›</span><b>{course.title || "Untitled course"}</b>
        <span className="cv-academy">{academy.name}</span>
      </div>
      {layout === "classroom" && <div className="cv-grid"><div className="cv-col">{player}{info}</div>{playlist}</div>}
      {layout === "spotlight" && <div className="cv-grid slim"><div className="cv-col">{player}{info}</div>{playlist}</div>}
      {layout === "theater" && <div className="cv-col">{player}{info}<div className="cv-below">{playlist}</div></div>}
      {layout === "grid" && (
        <div className="cv-col">
          {player}{info}
          <div className="cv-cards">
            {flat.map((l) => (
              <button key={l.id} className={`cv-card${l.id === selectedId ? " on" : ""}`} onClick={() => setSelectedId(l.id)}>
                <i>{doneSet.has(l.id) ? "✓" : numbering.get(l.id)}</i>
                <span>{l.title}</span>
                <small>{l.locked ? "🔒 Locked" : l.free ? "Free preview" : l.kind}</small>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function LessonRow({ l, n, active, done, onClick }: { l: PublicLesson; n: number; active: boolean; done: boolean; onClick: () => void }) {
  return (
    <button className={`cv-row${active ? " on" : ""}`} onClick={onClick}>
      <i>{done ? "✓" : n}</i>
      <span>{l.title}</span>
      {l.duration && <small className="cv-dur">{l.duration}</small>}
      <em>{l.locked ? "🔒" : l.free ? "FREE" : l.kind === "video" ? "▶" : l.kind === "file" ? "⬇" : "≡"}</em>
    </button>
  );
}

function formatDrip(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function Empty({ title, text, lock, action }: { title: string; text: string; lock?: boolean; action?: { label: string; run?: () => void; href?: string } }) {
  return (
    <div className="cv-empty">
      {lock && <svg width="34" height="34" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4"><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>}
      <b>{title}</b>
      <span>{text}</span>
      {action && (action.href ? <a className="cv-btn" href={action.href} target="_blank" rel="noopener noreferrer">{action.label}</a> : <button className="cv-btn" onClick={action.run}>{action.label}</button>)}
    </div>
  );
}

export { COURSE_THEMES };

/** Stacked (single-column) rules — applied by media query on real phones and by `.mobile` in the editor's mobile preview. */
const stack = (p: string) =>
  `${p}.cv-grid,${p}.cv-grid.slim{grid-template-columns:minmax(0,1fr)}` +
  `${p}.cv-list{max-height:340px}${p}.cv-cards{grid-template-columns:1fr 1fr}` +
  `${p}.cv-lesson-title{font-size:19px}${p}.cv-player{aspect-ratio:16/9!important}`;

const VIEW_CSS = `
.cv-root{background:var(--c-bg);color:var(--c-text);padding:20px 24px;min-height:100%;font-size:14px}
.cv-root *{box-sizing:border-box}
.cv-crumb{display:flex;gap:8px;align-items:center;font-size:12px;color:var(--c-muted);margin-bottom:14px;flex-wrap:wrap}
.cv-crumb a{color:var(--c-muted);text-decoration:none}.cv-crumb b{color:var(--c-text)}
.cv-academy{margin-left:auto;font-weight:700;color:var(--c-accent)}
.cv-grid{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:18px;align-items:start}
.cv-grid.slim{grid-template-columns:minmax(0,1fr) 240px}
.cv-col{min-width:0}
.cv-player{position:relative;aspect-ratio:16/9;background:#000;border:1px solid var(--c-border);border-radius:14px;overflow:hidden}
.L-theater .cv-player{aspect-ratio:21/9;max-height:520px;width:100%}
.cv-player iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.cv-player video{position:absolute;inset:0}
.cv-empty{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:8px;text-align:center;padding:20px;color:#cfcfe0;background:radial-gradient(circle at 50% 0%,rgba(255,255,255,.06),transparent 60%),#05050a}
.cv-empty b{font-size:17px;color:#fff}.cv-empty span{font-size:12.5px;opacity:.75;max-width:340px}
.cv-article{position:absolute;inset:0;overflow:auto;padding:22px 26px;background:var(--c-panel);color:var(--c-text);line-height:1.65;font-size:14.5px}
.cv-article p{margin:0 0 14px;white-space:pre-wrap}
.cv-info{margin-top:14px;display:grid;gap:10px}
.cv-meta{font-size:12px;color:var(--c-muted)}
.cv-actions{display:flex;gap:9px;flex-wrap:wrap;align-items:center}
.cv-btn{display:inline-flex;align-items:center;justify-content:center;background:var(--c-accent);color:var(--c-accent-text);border:0;border-radius:10px;padding:10px 18px;font-weight:800;font-size:13px;cursor:pointer;text-decoration:none;font-family:inherit}
.cv-btn:disabled{opacity:.55;cursor:default}
.cv-pill{background:transparent;color:var(--c-text);border:1px solid var(--c-border);border-radius:10px;padding:9px 14px;font-weight:700;font-size:12.5px;cursor:pointer;font-family:inherit}
.cv-pill.on{border-color:var(--c-accent);color:var(--c-accent);background:color-mix(in srgb,var(--c-accent) 12%,transparent)}
.cv-compare{text-decoration:line-through;color:var(--c-muted);font-size:13px}
.cv-lesson-title{margin:6px 0 0;font-size:22px;font-weight:800}
.cv-sub{margin:0;color:var(--c-accent);font-weight:600}.cv-desc{margin:0;color:var(--c-muted);line-height:1.6;white-space:pre-wrap}
.cv-outcomes h3{margin:8px 0 6px;font-size:14px}.cv-outcomes ul{margin:0;padding:0;list-style:none;display:grid;gap:6px}
.cv-outcomes li{padding-left:22px;position:relative;color:var(--c-muted)}.cv-outcomes li:before{content:"✓";position:absolute;left:0;color:var(--c-accent);font-weight:800}
.cv-side{background:var(--c-panel);border:1px solid var(--c-border);border-radius:14px;overflow:hidden;min-width:0}
.cv-tabs{display:flex;gap:4px;padding:8px;border-bottom:1px solid var(--c-border);overflow-x:auto}
.cv-tabs button{background:transparent;border:0;color:var(--c-muted);padding:7px 11px;border-radius:9px;font-weight:700;font-size:12px;cursor:pointer;white-space:nowrap;font-family:inherit}
.cv-tabs button.on{background:var(--c-accent);color:var(--c-accent-text)}
.cv-list{padding:8px;display:grid;gap:6px;max-height:520px;overflow:auto}
.cv-sec{padding:10px 8px 4px;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--c-muted)}
.cv-row{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:var(--c-panel2);border:1px solid transparent;color:var(--c-text);border-radius:10px;padding:10px;cursor:pointer;font-family:inherit;font-size:13px}
.cv-row:hover{border-color:var(--c-border)}.cv-row.on{border-color:var(--c-accent)}
.cv-row i{flex-shrink:0;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:800;background:var(--c-border);color:var(--c-text)}
.cv-row.on i{background:var(--c-accent);color:var(--c-accent-text)}
.cv-row span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cv-row em{font-style:normal;font-size:10px;font-weight:800;color:var(--c-accent)}
.cv-notes{background:var(--c-panel);border:1px solid var(--c-border);border-radius:12px;padding:12px 16px;line-height:1.65}
.cv-notes h3{margin:0 0 6px;font-size:13px;color:var(--c-muted);text-transform:uppercase;letter-spacing:.06em}.cv-notes p{margin:0 0 10px;white-space:pre-wrap}
.cv-attach{display:inline-flex;align-items:center;gap:8px;justify-self:start;background:var(--c-panel2);border:1px solid var(--c-border);color:var(--c-text);text-decoration:none;border-radius:10px;padding:10px 14px;font-weight:700;font-size:13px}
.cv-attach:hover{border-color:var(--c-accent)}
.cv-dur{color:var(--c-muted);font-size:11px;white-space:nowrap}
.cv-muted{color:var(--c-muted);font-size:12.5px;margin:6px 4px}
.cv-res{display:block;padding:10px;border-radius:10px;background:var(--c-panel2);color:var(--c-text);text-decoration:none;font-size:13px}.cv-res.locked{opacity:.6}
.cv-ask{display:grid;gap:8px}.cv-ask textarea{width:100%;background:var(--c-panel2);color:var(--c-text);border:1px solid var(--c-border);border-radius:10px;padding:9px;font-family:inherit;font-size:13px;resize:vertical}
.cv-q{background:var(--c-panel2);border-radius:10px;padding:10px;font-size:13px}.cv-q p{margin:3px 0 0}
.cv-a{margin-top:8px;padding:8px 10px;border-left:3px solid var(--c-accent);background:color-mix(in srgb,var(--c-accent) 10%,transparent);border-radius:6px}
.cv-below .cv-list{max-height:none}.cv-below{margin-top:16px}
.cv-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px;margin-top:16px}
.cv-card{display:grid;gap:4px;text-align:left;background:var(--c-panel);border:1px solid var(--c-border);color:var(--c-text);border-radius:12px;padding:12px;cursor:pointer;font-family:inherit}
.cv-card.on{border-color:var(--c-accent)}.cv-card i{font-style:normal;width:26px;height:26px;border-radius:50%;background:var(--c-accent);color:var(--c-accent-text);display:grid;place-items:center;font-size:12px;font-weight:800}
.cv-card span{font-weight:700;font-size:13px}.cv-card small{color:var(--c-muted)}
.cv-root[data-theme="notebook"],.cv-root[data-theme="paper"]{background-image:linear-gradient(var(--c-border) 1px,transparent 1px),linear-gradient(90deg,var(--c-border) 1px,transparent 1px);background-size:24px 24px}
@media (max-width:860px){.cv-root{padding:12px}${stack("")}}
.cv-root.mobile{padding:12px}
${stack(".cv-root.mobile ")}
`;
