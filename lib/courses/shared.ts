// Courses — client-safe types, themes, layouts, sanitisers and helpers.
// No Node imports: used by the editor, the public pages and the API routes.

import { newId, parseYouTubeId, slugify } from "../webinars/shared";
export { newId, parseYouTubeId, slugify };

export type LessonKind = "video" | "text" | "file";
export type Difficulty = "Beginner" | "Intermediate" | "Advanced" | "All levels";
export const DIFFICULTIES: Difficulty[] = ["Beginner", "Intermediate", "Advanced", "All levels"];

export interface Lesson {
  id: string;
  title: string;
  kind: LessonKind;
  /** Free preview — visible without enrolling. */
  free: boolean;
  /** video: YouTube / Vimeo / direct file URL. */
  videoUrl: string;
  /** text: lesson body (plain text, blank line = new paragraph). */
  body: string;
  /** file: downloadable resource. */
  fileUrl: string;
  fileName: string;
  /** Optional blurb shown under the lesson title. */
  description: string;
  /** Display length, "12:30" or "1:02:30". Empty = not shown. */
  duration: string;
  /** Drip date (YYYY-MM-DD, UTC): the lesson stays locked for everyone until that day. Empty = available now. */
  dripDate: string;
}

export interface Section {
  id: string;
  title: string;
  lessons: Lesson[];
}

export type CourseThemeId =
  | "spotlight" | "academy" | "grove" | "paper" | "blush" | "midnight"
  | "ember" | "slate" | "lagoon" | "royal" | "notebook";
export type CourseLayoutId = "classroom" | "theater" | "spotlight" | "grid";

export interface Course {
  id: string;
  academyId: string;
  slug: string;
  title: string;
  subtitle: string;
  difficulty: Difficulty;
  description: string;
  coverImage: string;
  /** Lessons grouped into sections. */
  sections: Section[];
  /** Lessons that sit outside any section. */
  looseLessons: Lesson[];
  outcomes: string[];
  /** Price in ₹. 0 = free. */
  price: number;
  compareAt: number;
  theme: CourseThemeId;
  layout: CourseLayoutId;
  featured: boolean;
  qaEnabled: boolean;
  status: "draft" | "published";
  createdAt: number;
  updatedAt: number;
}

export interface Academy {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  logo: string;
  status: "draft" | "live";
  razorpayKeyId: string;
  /** Never sent to the browser — see `ownerAcademy`. */
  razorpayKeySecret: string;
  /** LMS mode: learners must sign in (email + password) to enroll and to open course content. */
  studentLogin: boolean;
  /** In LMS mode: may anyone create an account (true), or only students the owner adds (false)? */
  openSignup: boolean;
  /** In LMS mode: new sign-ups wait as "pending" until the owner approves them. */
  requireApproval: boolean;
  createdAt: number;
  updatedAt: number;
}

/** A learner's account in one academy. `passHash` never leaves the server. */
export interface Student {
  id: string;
  academyId: string;
  name: string;
  email: string;
  passHash: string;
  /** Missing on accounts made before approvals existed — those count as active. */
  status?: StudentStatus;
  createdAt: number;
  lastLoginAt: number;
}

export type StudentStatus = "active" | "pending" | "suspended";

/** A signed-in browser. Only a hash of the cookie value is stored. */
export interface StudentSession { hash: string; studentId: string; academyId: string; expiresAt: number }

export interface Enrollment {
  id: string;
  academyId: string;
  courseId: string;
  name: string;
  email: string;
  /** Secret held by the student's browser; unlocks lesson content. */
  token: string;
  paid: number;
  paymentId: string;
  completed: string[];
  /** Set when the enrollment belongs to a student account (LMS mode). */
  studentId?: string;
  createdAt: number;
}

export interface Question {
  id: string;
  academyId: string;
  courseId: string;
  lessonId: string;
  name: string;
  email: string;
  text: string;
  answer: string;
  answeredAt: number;
  createdAt: number;
}

export interface CourseThemeDef {
  id: CourseThemeId;
  name: string;
  blurb: string;
  dark: boolean;
  bg: string;
  panel: string;
  panel2: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  gradient: string;
}

export const COURSE_THEMES: CourseThemeDef[] = [
  { id: "spotlight", name: "Spotlight", blurb: "Purple glow, cinematic", dark: true, bg: "#0b0615", panel: "#150d27", panel2: "#1e1338", border: "rgba(170,120,255,.18)", text: "#f6f0ff", muted: "#a591c9", accent: "#8b5cf6", accentText: "#fff", gradient: "linear-gradient(160deg,#1d0f3a,#07030f)" },
  { id: "academy", name: "Academy", blurb: "Deep blue, focused", dark: true, bg: "#050d1f", panel: "#0b1830", panel2: "#112342", border: "rgba(90,150,255,.18)", text: "#eef4ff", muted: "#8ba3c9", accent: "#3b82f6", accentText: "#fff", gradient: "linear-gradient(160deg,#0c1f45,#040a18)" },
  { id: "grove", name: "Grove", blurb: "Calm forest green", dark: true, bg: "#05140c", panel: "#0b2216", panel2: "#112f1f", border: "rgba(80,200,130,.18)", text: "#effff5", muted: "#86b79b", accent: "#10b981", accentText: "#03211a", gradient: "linear-gradient(160deg,#0d3320,#04100a)" },
  { id: "paper", name: "Paper", blurb: "Clean light editorial", dark: false, bg: "#fbf8f1", panel: "#ffffff", panel2: "#f4efe3", border: "rgba(120,90,40,.16)", text: "#2a2114", muted: "#85755b", accent: "#c2570c", accentText: "#fff", gradient: "linear-gradient(160deg,#ffffff,#f4efe3)" },
  { id: "blush", name: "Blush", blurb: "Soft warm rose", dark: false, bg: "#fff5f8", panel: "#ffffff", panel2: "#ffe8ef", border: "rgba(200,60,110,.16)", text: "#3d1626", muted: "#a0677c", accent: "#ec4899", accentText: "#fff", gradient: "linear-gradient(160deg,#ffffff,#ffe4ee)" },
  { id: "midnight", name: "Midnight", blurb: "Neon cyan, techy", dark: true, bg: "#030b12", panel: "#08161f", panel2: "#0d212e", border: "rgba(40,210,235,.18)", text: "#e9fbff", muted: "#7db2c0", accent: "#06b6d4", accentText: "#021b21", gradient: "linear-gradient(160deg,#08202c,#02070b)" },
  { id: "ember", name: "Ember", blurb: "Bold sunset orange", dark: true, bg: "#120803", panel: "#1e1008", panel2: "#2a170b", border: "rgba(255,130,50,.2)", text: "#fff3ea", muted: "#c79569", accent: "#f97316", accentText: "#1a0b00", gradient: "linear-gradient(160deg,#2f1507,#0e0602)" },
  { id: "slate", name: "Slate", blurb: "Minimal light grey", dark: false, bg: "#f3f4f6", panel: "#ffffff", panel2: "#eceef2", border: "rgba(20,30,60,.12)", text: "#111827", muted: "#6b7280", accent: "#111827", accentText: "#fff", gradient: "linear-gradient(160deg,#ffffff,#e9ebef)" },
  { id: "lagoon", name: "Lagoon", blurb: "Fresh mint editorial", dark: false, bg: "#effcf8", panel: "#ffffff", panel2: "#dcf7ef", border: "rgba(10,130,110,.16)", text: "#0b2e27", muted: "#52877b", accent: "#0d9488", accentText: "#fff", gradient: "linear-gradient(160deg,#ffffff,#d8f6ec)" },
  { id: "royal", name: "Royal", blurb: "Luxe black & gold", dark: true, bg: "#0a0803", panel: "#15110a", panel2: "#1f1910", border: "rgba(230,190,70,.2)", text: "#fff8e6", muted: "#bfa86a", accent: "#e6b422", accentText: "#1a1300", gradient: "linear-gradient(160deg,#241c0a,#080602)" },
  { id: "notebook", name: "Notebook", blurb: "Cream grid paper, lime highlighter", dark: false, bg: "#faf8ee", panel: "#fffef7", panel2: "#f1eed6", border: "rgba(90,90,40,.2)", text: "#26260f", muted: "#76764a", accent: "#65a30d", accentText: "#fff", gradient: "linear-gradient(160deg,#fffef7,#f1eed6)" },
];

export function courseTheme(id: string | undefined): CourseThemeDef {
  return COURSE_THEMES.find((t) => t.id === id) ?? COURSE_THEMES[0];
}

export const COURSE_LAYOUTS: { id: CourseLayoutId; name: string; blurb: string }[] = [
  { id: "classroom", name: "Classroom", blurb: "Video left, tabbed lesson playlist on the right." },
  { id: "theater", name: "Theater", blurb: "Big cinematic video with lessons stacked below." },
  { id: "spotlight", name: "Spotlight", blurb: "Focused player with a slim sidebar of lessons." },
  { id: "grid", name: "Grid", blurb: "Player on top, lessons shown as a card grid." },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function blankLesson(title = "New lesson"): Lesson {
  return { id: newId("les"), title, kind: "video", free: false, videoUrl: "", body: "", fileUrl: "", fileName: "", description: "", duration: "", dripDate: "" };
}

/** "12:30" / "1:02:30" → itself (normalised); anything else → "". */
export function cleanDuration(v: unknown): string {
  if (typeof v !== "string") return "";
  const m = v.trim().match(/^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/);
  if (!m) return "";
  if (m[1] !== undefined && Number(m[2]) > 59) return "";
  return `${m[1] !== undefined ? `${Number(m[1])}:` : ""}${m[1] !== undefined ? m[2].padStart(2, "0") : String(Number(m[2]))}:${m[3]}`;
}

/** Seconds → "12:30" / "1:02:30" (the format `cleanDuration` accepts). "" for non-finite or <1s. */
export function formatDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 1) return "";
  const t = Math.round(totalSec);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Valid calendar date as YYYY-MM-DD, else "". */
export function cleanDripDate(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? "" : s;
}

/** Epoch ms when a drip date opens (00:00 UTC), or null when the lesson isn't dripped. */
export function dripOpensAt(dripDate: string | undefined): number | null {
  const s = cleanDripDate(dripDate ?? "");
  return s ? new Date(`${s}T00:00:00Z`).getTime() : null;
}

export function allLessons(c: Pick<Course, "sections" | "looseLessons">): Lesson[] {
  return [...c.sections.flatMap((s) => s.lessons), ...c.looseLessons];
}

export function formatPrice(n: number): string {
  return n <= 0 ? "Free" : `₹${n.toLocaleString("en-IN")}`;
}

export type VideoSource =
  | { type: "youtube"; src: string }
  | { type: "vimeo"; src: string }
  | { type: "file"; src: string }
  | null;

export function videoSource(url: string): VideoSource {
  const u = (url ?? "").trim();
  if (!u) return null;
  const yt = parseYouTubeId(u);
  if (yt) return { type: "youtube", src: `https://www.youtube-nocookie.com/embed/${yt}?rel=0&modestbranding=1&playsinline=1` };
  const vm = u.match(/vimeo\.com\/(?:video\/)?(\d{6,12})/);
  if (vm) return { type: "vimeo", src: `https://player.vimeo.com/video/${vm[1]}?dnt=1` };
  if (/^(https?:\/\/|\/api\/uploads\/)/i.test(u)) return { type: "file", src: u };
  return null;
}

export function safeUrl(u: string): string {
  const s = (u ?? "").trim();
  return /^(https?:\/\/|\/api\/uploads\/)/i.test(s) ? s : "";
}

// ─── Public (visitor-safe) shapes ────────────────────────────────────────────

export interface PublicLesson extends Omit<Lesson, "videoUrl" | "body" | "fileUrl" | "fileName"> {
  /** Present only when the viewer may open the lesson. */
  videoUrl?: string;
  body?: string;
  fileUrl?: string;
  fileName?: string;
  locked: boolean;
  /** Set when the lesson is locked only because its drip date hasn't arrived yet (YYYY-MM-DD). */
  dripsOn?: string;
}
export interface PublicSection { id: string; title: string; lessons: PublicLesson[] }
export type PublicCourse = Omit<Course, "sections" | "looseLessons" | "academyId" | "createdAt" | "updatedAt" | "status"> & {
  sections: PublicSection[];
  looseLessons: PublicLesson[];
};
export type PublicAcademy = Pick<Academy, "id" | "slug" | "name" | "tagline" | "logo">;

export function toPublicCourse(c: Course, unlocked: boolean, now = Date.now()): PublicCourse {
  const shape = (l: Lesson): PublicLesson => {
    const opensAt = dripOpensAt(l.dripDate);
    const waiting = opensAt !== null && now < opensAt; // drip beats enrolment and free preview
    const open = (unlocked || l.free) && !waiting;
    const { videoUrl, body, fileUrl, fileName, description, duration, dripDate, ...rest } = l;
    const meta = { description: description ?? "", duration: duration ?? "", dripDate: dripDate ?? "" };
    if (open) return { ...rest, ...meta, videoUrl, body, fileUrl, fileName, locked: false };
    return { ...rest, ...meta, locked: true, ...(waiting ? { dripsOn: dripDate } : {}) };
  };
  const { academyId: _a, createdAt: _c, updatedAt: _u, status: _s, sections, looseLessons, ...rest } = c;
  void _a; void _c; void _u; void _s;
  return { ...rest, sections: sections.map((s) => ({ id: s.id, title: s.title, lessons: s.lessons.map(shape) })), looseLessons: looseLessons.map(shape) };
}

export function ownerAcademy(a: Academy): Omit<Academy, "razorpayKeySecret"> & { hasRazorpaySecret: boolean } {
  const { razorpayKeySecret, ...rest } = a;
  return { ...rest, hasRazorpaySecret: Boolean(razorpayKeySecret) };
}

// ─── Sanitisers ──────────────────────────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
const num = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined;

function sanitizeLesson(v: unknown): Lesson | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const kind: LessonKind = r.kind === "text" || r.kind === "file" ? r.kind : "video";
  return {
    id: str(r.id, 40) || newId("les"),
    title: (str(r.title, 160) ?? "").trim() || "Untitled lesson",
    kind,
    free: r.free === true,
    videoUrl: safeUrl(str(r.videoUrl, 500) ?? ""),
    body: str(r.body, 20000) ?? "",
    fileUrl: safeUrl(str(r.fileUrl, 500) ?? ""),
    fileName: str(r.fileName, 120) ?? "",
    description: str(r.description, 2000) ?? "",
    duration: cleanDuration(r.duration),
    dripDate: cleanDripDate(r.dripDate),
  };
}

export function sanitizeCoursePatch(input: unknown): Partial<Course> {
  if (!input || typeof input !== "object") return {};
  const o = input as Record<string, unknown>;
  const out: Partial<Course> = {};
  const title = str(o.title, 160); if (title !== undefined) out.title = title;
  const sub = str(o.subtitle, 200); if (sub !== undefined) out.subtitle = sub;
  const desc = str(o.description, 5000); if (desc !== undefined) out.description = desc;
  if (typeof o.slug === "string") { const s = slugify(o.slug); if (s) out.slug = s; }
  if (typeof o.coverImage === "string") out.coverImage = safeUrl(o.coverImage);
  if (DIFFICULTIES.includes(o.difficulty as Difficulty)) out.difficulty = o.difficulty as Difficulty;
  const price = num(o.price, 0, 10_000_000); if (price !== undefined) out.price = price;
  const cmp = num(o.compareAt, 0, 10_000_000); if (cmp !== undefined) out.compareAt = cmp;
  if (COURSE_THEMES.some((t) => t.id === o.theme)) out.theme = o.theme as CourseThemeId;
  if (COURSE_LAYOUTS.some((l) => l.id === o.layout)) out.layout = o.layout as CourseLayoutId;
  if (typeof o.featured === "boolean") out.featured = o.featured;
  if (typeof o.qaEnabled === "boolean") out.qaEnabled = o.qaEnabled;
  if (o.status === "draft" || o.status === "published") out.status = o.status;
  if (Array.isArray(o.outcomes)) out.outcomes = o.outcomes.slice(0, 30).map((x) => (typeof x === "string" ? x.slice(0, 200) : "")).filter((x) => x.trim());
  if (Array.isArray(o.sections)) {
    out.sections = o.sections.slice(0, 60).flatMap((s): Section[] => {
      if (!s || typeof s !== "object") return [];
      const r = s as Record<string, unknown>;
      const lessons = Array.isArray(r.lessons) ? r.lessons.slice(0, 200).map(sanitizeLesson).filter((x): x is Lesson => x !== null) : [];
      return [{ id: str(r.id, 40) || newId("sec"), title: (str(r.title, 120) ?? "").trim() || "Untitled section", lessons }];
    });
  }
  if (Array.isArray(o.looseLessons)) out.looseLessons = o.looseLessons.slice(0, 200).map(sanitizeLesson).filter((x): x is Lesson => x !== null);
  return out;
}

export function sanitizeAcademyPatch(input: unknown): Partial<Academy> {
  if (!input || typeof input !== "object") return {};
  const o = input as Record<string, unknown>;
  const out: Partial<Academy> = {};
  const name = str(o.name, 80); if (name !== undefined && name.trim()) out.name = name.trim();
  const tag = str(o.tagline, 200); if (tag !== undefined) out.tagline = tag;
  if (typeof o.slug === "string") { const s = slugify(o.slug); if (s) out.slug = s; }
  if (typeof o.logo === "string") out.logo = safeUrl(o.logo);
  if (o.status === "draft" || o.status === "live") out.status = o.status;
  if (typeof o.studentLogin === "boolean") out.studentLogin = o.studentLogin;
  if (typeof o.openSignup === "boolean") out.openSignup = o.openSignup;
  if (typeof o.requireApproval === "boolean") out.requireApproval = o.requireApproval;
  const kid = str(o.razorpayKeyId, 80); if (kid !== undefined) out.razorpayKeyId = kid.trim();
  // An empty secret means "unchanged" so the masked field never wipes it.
  const sec = str(o.razorpayKeySecret, 120); if (sec !== undefined && sec.trim()) out.razorpayKeySecret = sec.trim();
  return out;
}

/** Course slugs that would be shadowed by the fixed learner pages (/c/:academy/login, /learn). */
export const RESERVED_COURSE_SLUGS = ["login", "learn", "student"];

/** Where to send a learner after signing in: only ever a page of this academy. */
export function safeNext(next: string | null | undefined, slug: string): string {
  const fallback = `/c/${slug}/learn`;
  if (!next || !(next === `/c/${slug}` || next.startsWith(`/c/${slug}/`) || next.startsWith(`/c/${slug}?`))) return fallback;
  if (next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}

export interface CourseStats { lessons: number; enrollments: number; views: number }
