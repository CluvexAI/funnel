// Courses — file-backed persistence (same approach as the webinars / client-portals stores).

import { ambientDoc, collectElsewhere } from "@/lib/workspace-context";
import {
  RESERVED_COURSE_SLUGS, allLessons, blankLesson, newId, slugify,
  type Academy, type Course, type CourseStats, type Enrollment, type Question, type Student, type StudentSession, type StudentStatus,
} from "./shared";
import { normalizeEmail } from "./students";

interface CoursesDb {
  version: 1;
  academies: Academy[];
  courses: Course[];
  enrollments: Enrollment[];
  questions: Question[];
  students: Student[];
  sessions: StudentSession[];
  /** courseId → unique viewer ids */
  views: Record<string, string[]>;
}

// COURSES_STORE_FILE lets tests and throw-away servers use their own file instead of the real data.
const io = ambientDoc("courses", "COURSES_STORE_FILE", "courses-store.json");

const empty = (): CoursesDb => ({ version: 1, academies: [], courses: [], enrollments: [], questions: [], students: [], sessions: [], views: {} });

function read(): CoursesDb {
  try {
    const raw = io.read();
    if (raw == null) return empty();
    const p = raw as Partial<CoursesDb>;
    return {
      version: 1,
      // Academies saved before LMS mode existed: student login off, sign-up open if it is ever switched on.
      academies: (p.academies ?? []).map((a) => ({ ...a, studentLogin: a.studentLogin ?? false, openSignup: a.openSignup ?? true, requireApproval: a.requireApproval ?? false })),
      courses: p.courses ?? [], enrollments: p.enrollments ?? [],
      questions: p.questions ?? [], students: p.students ?? [], sessions: p.sessions ?? [], views: p.views ?? {},
    };
  } catch { return empty(); }
}

function write(db: CoursesDb): void {
  io.write(db);
}

function mutate<T>(fn: (db: CoursesDb) => T): T {
  const db = read();
  const before = JSON.stringify(db);
  const r = fn(db);
  // Don't touch the file when nothing changed (e.g. a repeat page view): in dev, Turbopack watches files
  // that server code reads, so a no-op rewrite triggers a recompile + page refresh → another view → loop.
  if (JSON.stringify(db) !== before) write(db);
  return r;
}

function unique(taken: string[], wanted: string, fallback: string): string {
  const base = wanted || fallback;
  if (!taken.includes(base)) return base;
  let i = 2;
  while (taken.includes(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

const statsFor = (db: CoursesDb, c: Course): CourseStats => ({
  lessons: allLessons(c).length,
  enrollments: db.enrollments.filter((e) => e.courseId === c.id).length,
  views: (db.views[c.id] ?? []).length,
});

// ─── Academies ───────────────────────────────────────────────────────────────

export function listAcademies() {
  const db = read();
  return db.academies.map((a) => ({
    ...a,
    courseCount: db.courses.filter((c) => c.academyId === a.id).length,
    enrollmentCount: db.enrollments.filter((e) => e.academyId === a.id).length,
  })).sort((x, y) => y.updatedAt - x.updatedAt);
}

export const getAcademy = (id: string) => read().academies.find((a) => a.id === id) ?? null;
export const getAcademyBySlug = (slug: string) => read().academies.find((a) => a.slug === slug) ?? null;

export function createAcademy(name: string): Academy {
  return mutate((db) => {
    const now = Date.now();
    const a: Academy = {
      id: newId("acad"),
      slug: unique([...db.academies.map((x) => x.slug), ...collectElsewhere(() => read().academies.map((x) => x.slug))], slugify(name), "academy"),
      name: name.trim() || "My Academy",
      tagline: "Host free or paid video courses with a clean, branded player.",
      logo: "", status: "draft", razorpayKeyId: "", razorpayKeySecret: "", studentLogin: true, openSignup: true, requireApproval: false, createdAt: now, updatedAt: now,
    };
    db.academies.push(a);
    return a;
  });
}

export function updateAcademy(id: string, patch: Partial<Academy>): Academy | null {
  return mutate((db) => {
    const a = db.academies.find((x) => x.id === id);
    if (!a) return null;
    const { slug, ...rest } = patch;
    Object.assign(a, rest);
    if (slug) a.slug = unique([...db.academies.filter((x) => x.id !== id).map((x) => x.slug), ...collectElsewhere(() => read().academies.map((x) => x.slug))], slug, a.slug);
    a.updatedAt = Date.now();
    return { ...a };
  });
}

export function deleteAcademy(id: string): boolean {
  return mutate((db) => {
    const n = db.academies.length;
    db.academies = db.academies.filter((a) => a.id !== id);
    const gone = new Set(db.courses.filter((c) => c.academyId === id).map((c) => c.id));
    db.courses = db.courses.filter((c) => c.academyId !== id);
    db.enrollments = db.enrollments.filter((e) => e.academyId !== id);
    db.questions = db.questions.filter((q) => q.academyId !== id);
    db.students = db.students.filter((x) => x.academyId !== id);
    db.sessions = db.sessions.filter((x) => x.academyId !== id);
    for (const cid of gone) delete db.views[cid];
    return db.academies.length < n;
  });
}

// ─── Courses ─────────────────────────────────────────────────────────────────

export const listCourses = (academyId: string) => {
  const db = read();
  return db.courses.filter((c) => c.academyId === academyId).sort((a, b) => b.createdAt - a.createdAt)
    .map((c) => ({ ...c, stats: statsFor(db, c) }));
};
export const getCourse = (id: string) => read().courses.find((c) => c.id === id) ?? null;
export const getCourseBySlug = (academyId: string, slug: string) =>
  read().courses.find((c) => c.academyId === academyId && c.slug === slug) ?? null;

export function createCourse(academyId: string): Course | null {
  return mutate((db) => {
    if (!db.academies.some((a) => a.id === academyId)) return null;
    const now = Date.now();
    const c: Course = {
      id: newId("crs"), academyId,
      slug: unique([...db.courses.filter((x) => x.academyId === academyId).map((x) => x.slug), ...RESERVED_COURSE_SLUGS], "new-course", "course"),
      title: "New course", subtitle: "", difficulty: "Beginner", description: "", coverImage: "",
      sections: [], looseLessons: [{ ...blankLesson("Lesson 1"), free: true }], outcomes: [],
      price: 0, compareAt: 0, theme: "spotlight", layout: "classroom", featured: false, qaEnabled: true,
      status: "draft", createdAt: now, updatedAt: now,
    };
    db.courses.push(c);
    return c;
  });
}

export function updateCourse(id: string, patch: Partial<Course>): Course | null {
  return mutate((db) => {
    const c = db.courses.find((x) => x.id === id);
    if (!c) return null;
    const { slug, ...rest } = patch;
    Object.assign(c, rest);
    if (slug) c.slug = unique([...db.courses.filter((x) => x.academyId === c.academyId && x.id !== id).map((x) => x.slug), ...RESERVED_COURSE_SLUGS], slug, c.slug);
    c.updatedAt = Date.now();
    return { ...c };
  });
}

export function deleteCourse(id: string): boolean {
  return mutate((db) => {
    const n = db.courses.length;
    db.courses = db.courses.filter((c) => c.id !== id);
    db.enrollments = db.enrollments.filter((e) => e.courseId !== id);
    db.questions = db.questions.filter((q) => q.courseId !== id);
    delete db.views[id];
    return db.courses.length < n;
  });
}

export function recordView(courseId: string, viewer: string): void {
  mutate((db) => {
    const list = (db.views[courseId] ??= []);
    if (!list.includes(viewer)) list.push(viewer);
    if (list.length > 50000) list.shift();
  });
}

export const courseStats = (courseId: string): CourseStats => {
  const db = read();
  const c = db.courses.find((x) => x.id === courseId);
  return c ? statsFor(db, c) : { lessons: 0, enrollments: 0, views: 0 };
};

// ─── Enrollments ─────────────────────────────────────────────────────────────

export const listEnrollments = (academyId: string) => {
  const db = read();
  const titles = new Map(db.courses.map((c) => [c.id, c.title]));
  return db.enrollments.filter((e) => e.academyId === academyId).sort((a, b) => b.createdAt - a.createdAt)
    .map(({ token: _t, ...e }) => { void _t; return { ...e, courseTitle: titles.get(e.courseId) ?? "(deleted course)" }; });
};

export const findEnrollmentByToken = (courseId: string, token: string) =>
  token ? read().enrollments.find((e) => e.courseId === courseId && e.token === token) ?? null : null;

export function enroll(academyId: string, courseId: string, name: string, email: string, paid = 0, paymentId = "", token = "", studentId = ""): Enrollment {
  return mutate((db) => {
    const existing = db.enrollments.find((e) => e.courseId === courseId && e.email.toLowerCase() === email.toLowerCase());
    if (existing) {
      if (paid > 0 && existing.paid === 0) { existing.paid = paid; existing.paymentId = paymentId; }
      if (studentId && !existing.studentId) existing.studentId = studentId;
      return { ...existing };
    }
    const e: Enrollment = { id: newId("enr"), academyId, courseId, name, email, token: token || newId("tok") + newId("k"), paid, paymentId, completed: [], ...(studentId ? { studentId } : {}), createdAt: Date.now() };
    db.enrollments.push(e);
    return { ...e };
  });
}

export function removeEnrollment(academyId: string, courseId: string, studentId: string): boolean {
  return mutate((db) => {
    const n = db.enrollments.length;
    db.enrollments = db.enrollments.filter((e) => !(e.academyId === academyId && e.courseId === courseId && e.studentId === studentId));
    return db.enrollments.length < n;
  });
}

export const findEnrollmentForStudent = (courseId: string, studentId: string) =>
  studentId ? read().enrollments.find((e) => e.courseId === courseId && e.studentId === studentId) ?? null : null;

export function setProgressFor(enrollmentId: string, lessonId: string, done: boolean): string[] | null {
  return mutate((db) => {
    const e = db.enrollments.find((x) => x.id === enrollmentId);
    if (!e) return null;
    const set = new Set(e.completed);
    if (done) set.add(lessonId); else set.delete(lessonId);
    e.completed = [...set];
    return e.completed;
  });
}

export function setProgress(token: string, courseId: string, lessonId: string, done: boolean): string[] | null {
  return mutate((db) => {
    const e = db.enrollments.find((x) => x.courseId === courseId && x.token === token);
    if (!e) return null;
    const set = new Set(e.completed);
    if (done) set.add(lessonId); else set.delete(lessonId);
    e.completed = [...set];
    return e.completed;
  });
}

// ─── Q&A ─────────────────────────────────────────────────────────────────────

export const listQuestions = (academyId: string) => {
  const db = read();
  const titles = new Map(db.courses.map((c) => [c.id, c.title]));
  return db.questions.filter((q) => q.academyId === academyId).sort((a, b) => b.createdAt - a.createdAt)
    .map((q) => ({ ...q, courseTitle: titles.get(q.courseId) ?? "(deleted course)" }));
};

export const listCourseQuestions = (courseId: string) =>
  read().questions.filter((q) => q.courseId === courseId).sort((a, b) => b.createdAt - a.createdAt)
    .map(({ email: _e, ...q }) => { void _e; return q; });

export function addQuestion(e: Enrollment, lessonId: string, text: string): Question {
  return mutate((db) => {
    const q: Question = { id: newId("q"), academyId: e.academyId, courseId: e.courseId, lessonId, name: e.name, email: e.email, text, answer: "", answeredAt: 0, createdAt: Date.now() };
    db.questions.push(q);
    return q;
  });
}

export function answerQuestion(academyId: string, questionId: string, answer: string): Question | null {
  return mutate((db) => {
    const q = db.questions.find((x) => x.id === questionId && x.academyId === academyId);
    if (!q) return null;
    q.answer = answer; q.answeredAt = answer ? Date.now() : 0;
    return { ...q };
  });
}

// ─── Student accounts (LMS mode) ─────────────────────────────────────────────

export const getStudent = (id: string) => read().students.find((x) => x.id === id) ?? null;
export const findStudentByEmail = (academyId: string, email: string) =>
  read().students.find((x) => x.academyId === academyId && x.email === normalizeEmail(email)) ?? null;

export function createStudent(academyId: string, name: string, email: string, passHash: string, status: StudentStatus = "active"): Student | null {
  return mutate((db) => {
    const clean = normalizeEmail(email);
    if (db.students.some((x) => x.academyId === academyId && x.email === clean)) return null;
    const st: Student = { id: newId("stu"), academyId, name: name.trim(), email: clean, passHash, status, createdAt: Date.now(), lastLoginAt: 0 };
    db.students.push(st);
    return { ...st };
  });
}

/** Owner action only: attach this academy's existing, not-yet-linked enrollments that use the learner's email. */
export function adoptEnrollments(academyId: string, studentId: string): number {
  return mutate((db) => {
    const st = db.students.find((x) => x.id === studentId && x.academyId === academyId);
    if (!st) return 0;
    let n = 0;
    for (const e of db.enrollments) if (e.academyId === academyId && !e.studentId && e.email.toLowerCase() === st.email) { e.studentId = st.id; n++; }
    return n;
  });
}

export function setStudentPassword(id: string, passHash: string): boolean {
  return mutate((db) => {
    const st = db.students.find((x) => x.id === id);
    if (!st) return false;
    st.passHash = passHash;
    db.sessions = db.sessions.filter((x) => x.studentId !== id); // changing a password signs every device out
    return true;
  });
}

export function setStudentStatus(academyId: string, id: string, status: StudentStatus): boolean {
  return mutate((db) => {
    const st = db.students.find((x) => x.id === id && x.academyId === academyId);
    if (!st) return false;
    st.status = status;
    if (status !== "active") db.sessions = db.sessions.filter((x) => x.studentId !== id);
    return true;
  });
}

export function deleteStudent(academyId: string, id: string): boolean {
  return mutate((db) => {
    const n = db.students.length;
    db.students = db.students.filter((x) => !(x.id === id && x.academyId === academyId));
    db.sessions = db.sessions.filter((x) => x.studentId !== id);
    for (const e of db.enrollments) if (e.studentId === id) delete e.studentId; // keep the purchase record
    return db.students.length < n;
  });
}

export function startSession(studentId: string, academyId: string, hash: string, expiresAt: number): void {
  mutate((db) => {
    const now = Date.now();
    db.sessions = db.sessions.filter((x) => x.expiresAt > now);
    db.sessions.push({ hash, studentId, academyId, expiresAt });
    const st = db.students.find((x) => x.id === studentId);
    if (st) st.lastLoginAt = now;
  });
}

export const endSession = (hash: string) => mutate((db) => { db.sessions = db.sessions.filter((x) => x.hash !== hash); });

/** Read-only on purpose: a page view must never rewrite the data file. */
export function studentForSession(academyId: string, hash: string, now = Date.now()): Student | null {
  if (!hash) return null;
  const db = read();
  const s = db.sessions.find((x) => x.hash === hash && x.academyId === academyId && x.expiresAt > now);
  const st = s ? db.students.find((x) => x.id === s.studentId) ?? null : null;
  return st && (st.status ?? "active") === "active" ? st : null; // pending / suspended accounts have no access, even with a live cookie
}

export function listStudents(academyId: string) {
  const db = read();
  const titles = new Map(db.courses.map((c) => [c.id, c.title]));
  return db.students.filter((x) => x.academyId === academyId).sort((a, b) => b.createdAt - a.createdAt).map((st) => ({
    id: st.id, name: st.name, email: st.email, status: (st.status ?? "active") as StudentStatus, createdAt: st.createdAt, lastLoginAt: st.lastLoginAt,
    courses: db.enrollments.filter((e) => e.studentId === st.id).map((e) => ({ courseId: e.courseId, title: titles.get(e.courseId) ?? "(deleted course)", done: e.completed.length })),
  }));
}

/** A student's enrollments joined with the published courses they can open. */
export function studentLibrary(studentId: string) {
  const db = read();
  return db.enrollments.filter((e) => e.studentId === studentId).flatMap((e) => {
    const c = db.courses.find((x) => x.id === e.courseId && x.status === "published");
    if (!c) return [];
    const lessons = allLessons(c);
    const ids = new Set(lessons.map((l) => l.id));
    const done = e.completed.filter((id) => ids.has(id)).length;
    const next = lessons.find((l) => !e.completed.includes(l.id));
    return [{ course: c, lessons: lessons.length, done, nextLessonTitle: next?.title ?? "", enrolledAt: e.createdAt }];
  });
}
