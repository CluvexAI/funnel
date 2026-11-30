import { mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let dir = "";
let S: typeof import("../store");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "lms-"));
  process.env.COURSES_STORE_FILE = path.join(dir, "courses.json"); // never the real data
  S = await import("../store");
});
afterAll(() => { delete process.env.COURSES_STORE_FILE; rmSync(dir, { recursive: true, force: true }); });

let academyId = "", courseId = "";
beforeEach(() => {
  const a = S.createAcademy(`Acme ${Math.random()}`);
  academyId = a.id;
  courseId = S.createCourse(a.id)!.id;
});

describe("student accounts", () => {
  it("creates one account per email per academy (case-insensitive)", () => {
    expect(S.createStudent(academyId, "Asha", "Asha@Example.com", "h")).not.toBeNull();
    expect(S.createStudent(academyId, "Other", "asha@example.com", "h")).toBeNull();
    const second = S.createAcademy("Second");
    expect(S.createStudent(second.id, "Asha", "asha@example.com", "h")).not.toBeNull(); // different academy
    expect(S.findStudentByEmail(academyId, "ASHA@example.com")?.name).toBe("Asha");
  });

  it("a session only works for its own academy, until it expires, and after logout it is gone", () => {
    const st = S.createStudent(academyId, "A", "a@x.io", "h")!;
    S.startSession(st.id, academyId, "hash1", Date.now() + 60_000);
    expect(S.studentForSession(academyId, "hash1")?.id).toBe(st.id);
    expect(S.studentForSession(S.createAcademy("Elsewhere").id, "hash1")).toBeNull();
    expect(S.studentForSession(academyId, "hash1", Date.now() + 120_000)).toBeNull(); // expired
    expect(S.studentForSession(academyId, "")).toBeNull();
    S.endSession("hash1");
    expect(S.studentForSession(academyId, "hash1")).toBeNull();
  });

  it("changing a password signs out every device", () => {
    const st = S.createStudent(academyId, "A", "a@x.io", "old")!;
    S.startSession(st.id, academyId, "h-a", Date.now() + 60_000);
    S.startSession(st.id, academyId, "h-b", Date.now() + 60_000);
    S.setStudentPassword(st.id, "new");
    expect(S.studentForSession(academyId, "h-a")).toBeNull();
    expect(S.studentForSession(academyId, "h-b")).toBeNull();
    expect(S.getStudent(st.id)?.passHash).toBe("new");
  });

  it("removing a student ends their sessions but keeps the purchase record", () => {
    const st = S.createStudent(academyId, "A", "a@x.io", "h")!;
    S.startSession(st.id, academyId, "h1", Date.now() + 60_000);
    S.enroll(academyId, courseId, "A", "a@x.io", 499, "pay_1", "", st.id);
    expect(S.deleteStudent(academyId, st.id)).toBe(true);
    expect(S.studentForSession(academyId, "h1")).toBeNull();
    const rows = S.listEnrollments(academyId);
    expect(rows).toHaveLength(1);
    expect(rows[0].paid).toBe(499);
    expect(S.findEnrollmentForStudent(courseId, st.id)).toBeNull();
  });

  it("will not remove a student through another academy", () => {
    const st = S.createStudent(academyId, "A", "a@x.io", "h")!;
    expect(S.deleteStudent(S.createAcademy("Attacker").id, st.id)).toBe(false);
    expect(S.getStudent(st.id)).not.toBeNull();
  });
});

describe("access follows the account, not the email", () => {
  it("only the enrolled student finds the enrollment", () => {
    const a = S.createStudent(academyId, "A", "a@x.io", "h")!;
    const b = S.createStudent(academyId, "B", "b@x.io", "h")!;
    S.enroll(academyId, courseId, "A", "a@x.io", 0, "", "", a.id);
    expect(S.findEnrollmentForStudent(courseId, a.id)).not.toBeNull();
    expect(S.findEnrollmentForStudent(courseId, b.id)).toBeNull();
    expect(S.findEnrollmentForStudent(courseId, "")).toBeNull();
  });

  it("signing up with someone else's email does not link their existing purchase", () => {
    S.enroll(academyId, courseId, "Victim", "victim@x.io", 999, "pay_9"); // bought before accounts existed
    const attacker = S.createStudent(academyId, "Mallory", "victim@x.io", "h")!;
    expect(S.findEnrollmentForStudent(courseId, attacker.id)).toBeNull(); // account creation alone gives nothing
  });

  it("the owner can attach earlier purchases when adding the student themselves", () => {
    S.enroll(academyId, courseId, "Asha", "asha@x.io", 999, "pay_9");
    const st = S.createStudent(academyId, "Asha", "asha@x.io", "h")!;
    expect(S.adoptEnrollments(academyId, st.id)).toBe(1);
    expect(S.findEnrollmentForStudent(courseId, st.id)?.paid).toBe(999);
    expect(S.adoptEnrollments(S.createAcademy("Other").id, st.id)).toBe(0); // wrong academy
  });

  it("progress is saved on the student's own enrollment", () => {
    const st = S.createStudent(academyId, "A", "a@x.io", "h")!;
    const e = S.enroll(academyId, courseId, "A", "a@x.io", 0, "", "", st.id);
    expect(S.setProgressFor(e.id, "les_1", true)).toEqual(["les_1"]);
    expect(S.setProgressFor(e.id, "les_1", false)).toEqual([]);
    expect(S.setProgressFor("enr_missing", "les_1", true)).toBeNull();
  });

  it("revoking removes only that student's access to that course", () => {
    const a = S.createStudent(academyId, "A", "a@x.io", "h")!;
    const b = S.createStudent(academyId, "B", "b@x.io", "h")!;
    S.enroll(academyId, courseId, "A", "a@x.io", 0, "", "", a.id);
    S.enroll(academyId, courseId, "B", "b@x.io", 0, "", "", b.id);
    expect(S.removeEnrollment(academyId, courseId, a.id)).toBe(true);
    expect(S.findEnrollmentForStudent(courseId, a.id)).toBeNull();
    expect(S.findEnrollmentForStudent(courseId, b.id)).not.toBeNull();
  });
});

describe("approval", () => {
  it("a pending student has no access, even with a live session", () => {
    const st = S.createStudent(academyId, "P", "p@x.io", "h", "pending")!;
    S.startSession(st.id, academyId, "hp", Date.now() + 60_000);
    expect(S.studentForSession(academyId, "hp")).toBeNull();
    expect(S.listStudents(academyId).find((s) => s.id === st.id)?.status).toBe("pending");
  });
  it("approving opens access; suspending closes it again and ends sessions", () => {
    const st = S.createStudent(academyId, "P", "p@x.io", "h", "pending")!;
    expect(S.setStudentStatus(academyId, st.id, "active")).toBe(true);
    S.startSession(st.id, academyId, "ha", Date.now() + 60_000);
    expect(S.studentForSession(academyId, "ha")?.id).toBe(st.id);
    S.setStudentStatus(academyId, st.id, "suspended");
    expect(S.studentForSession(academyId, "ha")).toBeNull();
    S.setStudentStatus(academyId, st.id, "active");
    expect(S.studentForSession(academyId, "ha")).toBeNull(); // the old session stays dead; they sign in again
  });
  it("accounts made before approvals existed count as active", () => {
    const st = S.createStudent(academyId, "Old", "old@x.io", "h")!;
    expect(S.listStudents(academyId).find((s) => s.id === st.id)?.status).toBe("active");
  });
  it("another academy cannot change a student's status", () => {
    const st = S.createStudent(academyId, "P", "p@x.io", "h", "pending")!;
    expect(S.setStudentStatus(S.createAcademy("Other").id, st.id, "active")).toBe(false);
  });
});

describe("library and listing", () => {
  it("shows only published courses, with progress and the next lesson", () => {
    const st = S.createStudent(academyId, "A", "a@x.io", "h")!;
    const course = S.getCourse(courseId)!;
    const first = course.looseLessons[0];
    S.updateCourse(courseId, { looseLessons: [first, { ...first, id: "les_two", title: "Second" }] });
    const e = S.enroll(academyId, courseId, "A", "a@x.io", 0, "", "", st.id);
    expect(S.studentLibrary(st.id)).toHaveLength(0); // still a draft
    S.updateCourse(courseId, { status: "published" });
    S.setProgressFor(e.id, first.id, true);
    const lib = S.studentLibrary(st.id);
    expect(lib).toHaveLength(1);
    expect(lib[0]).toMatchObject({ lessons: 2, done: 1, nextLessonTitle: "Second" });
    expect(S.listStudents(academyId)[0].courses[0]).toMatchObject({ courseId, done: 1 });
  });
});

describe("course slugs and storage", () => {
  it("never lets a course take a slug that a learner page already uses", () => {
    for (const reserved of ["login", "learn", "student"]) {
      const c = S.updateCourse(courseId, { slug: reserved })!;
      expect(c.slug).not.toBe(reserved);
    }
  });

  it("new academies start with student login on and no approval step", () => {
    const a = S.getAcademy(academyId)!;
    expect(a).toMatchObject({ studentLogin: true, openSignup: true, requireApproval: false });
  });

  it("reading and signing in checks do not rewrite the file", () => {
    const st = S.createStudent(academyId, "A", "a@x.io", "h")!;
    S.startSession(st.id, academyId, "hh", Date.now() + 60_000);
    const file = process.env.COURSES_STORE_FILE!;
    const before = statSync(file).mtimeMs, text = readFileSync(file, "utf8");
    for (let i = 0; i < 5; i++) { S.studentForSession(academyId, "hh"); S.studentLibrary(st.id); S.listStudents(academyId); S.findEnrollmentForStudent(courseId, st.id); }
    expect(statSync(file).mtimeMs).toBe(before);
    expect(readFileSync(file, "utf8")).toBe(text);
  });
});
