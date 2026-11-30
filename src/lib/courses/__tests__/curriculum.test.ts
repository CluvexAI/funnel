import { describe, expect, it } from "vitest";
import { LOOSE, moveLesson, moveSection, removeLesson } from "../curriculum";
import { blankLesson, cleanDuration, formatDuration, sanitizeCoursePatch, toPublicCourse, type Course } from "../shared";

const L = (id: string, free = false) => ({ ...blankLesson(id), id, free });
const base = () => ({
  sections: [{ id: "A", title: "A", lessons: [L("1"), L("2"), L("3")] }, { id: "B", title: "B", lessons: [L("4")] }],
  looseLessons: [L("5")],
});
const ids = (c: ReturnType<typeof base>) => [c.sections[0].lessons.map((l) => l.id).join(""), c.sections[1].lessons.map((l) => l.id).join(""), c.looseLessons.map((l) => l.id).join("")];

describe("curriculum moves", () => {
  it("reorders within a section (down and up)", () => {
    expect(ids(moveLesson(base(), "1", "A", 3))).toEqual(["231", "4", "5"]);
    expect(ids(moveLesson(base(), "3", "A", 0))).toEqual(["312", "4", "5"]);
  });
  it("moves across sections and to/from the loose list", () => {
    expect(ids(moveLesson(base(), "2", "B", 0))).toEqual(["13", "24", "5"]);
    expect(ids(moveLesson(base(), "5", "A", 1))).toEqual(["1523", "4", ""]);
    expect(ids(moveLesson(base(), "4", LOOSE, 1))).toEqual(["123", "", "54"]);
  });
  it("is a no-op for unknown ids or destinations", () => {
    const b = base();
    expect(moveLesson(b, "zz", "A", 0)).toBe(b);
    expect(moveLesson(b, "1", "nope", 0)).toBe(b);
  });
  it("moves sections and removes lessons", () => {
    expect(moveSection(base().sections, "B", 0).map((s) => s.id)).toEqual(["B", "A"]);
    expect(moveSection(base().sections, "A", 2).map((s) => s.id)).toEqual(["B", "A"]);
    expect(ids(removeLesson(base(), "2"))).toEqual(["13", "4", "5"]);
  });
});

describe("course privacy & sanitising", () => {
  const course = { ...base(), id: "c", academyId: "a", slug: "s", title: "T", subtitle: "", difficulty: "Beginner", description: "", coverImage: "", outcomes: [], price: 99, compareAt: 0, theme: "spotlight", layout: "classroom", featured: false, qaEnabled: true, status: "published", createdAt: 0, updatedAt: 0 } as unknown as Course;
  course.sections[0].lessons[0] = { ...L("1", true), videoUrl: "https://youtu.be/dQw4w9WgXcQ" };
  course.sections[0].lessons[1] = { ...L("2"), videoUrl: "https://youtu.be/SECRETSECRE" };
  it("strips locked lesson content for non-enrolled viewers", () => {
    const pub = toPublicCourse(course, false);
    expect(pub.sections[0].lessons[0].videoUrl).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(pub.sections[0].lessons[1].videoUrl).toBe(undefined);
    expect(pub.sections[0].lessons[1].locked).toBe(true);
    expect(JSON.stringify(pub)).not.toContain("SECRETSECRE");
    expect(toPublicCourse(course, true).sections[0].lessons[1].videoUrl).toBe("https://youtu.be/SECRETSECRE");
  });
  it("keeps a dripped lesson locked for everyone until its date, then opens it", () => {
    const c = { ...course, sections: [{ id: "A", title: "A", lessons: [{ ...L("1", true), videoUrl: "https://youtu.be/dQw4w9WgXcQ", dripDate: "2030-01-10", duration: "5:00" }] }], looseLessons: [] } as Course;
    const before = Date.parse("2030-01-09T23:59:59Z");
    const after = Date.parse("2030-01-10T00:00:00Z");
    for (const enrolled of [false, true]) {
      const l = toPublicCourse(c, enrolled, before).sections[0].lessons[0];
      expect(l.locked).toBe(true);
      expect(l.dripsOn).toBe("2030-01-10");
      expect(l.videoUrl).toBeUndefined();
    }
    const open = toPublicCourse(c, true, after).sections[0].lessons[0];
    expect(open.locked).toBe(false);
    expect(open.videoUrl).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(open.duration).toBe("5:00");
  });
  it("sanitises description, duration and drip date", () => {
    const ok = sanitizeCoursePatch({ sections: [{ id: "x", title: "S", lessons: [{ title: "L", description: "Intro", duration: "12:30", dripDate: "2030-02-28" }] }] }).sections![0].lessons[0];
    expect(ok).toMatchObject({ description: "Intro", duration: "12:30", dripDate: "2030-02-28" });
    const bad = sanitizeCoursePatch({ sections: [{ id: "x", title: "S", lessons: [{ title: "L", duration: "abc", dripDate: "2030-02-31" }] }] }).sections![0].lessons[0];
    expect(bad).toMatchObject({ duration: "", dripDate: "" });
    expect(cleanDuration("1:02:30")).toBe("1:02:30");
    expect(cleanDuration("90:00")).toBe("90:00");
    expect(cleanDuration("1:75:00")).toBe("");
    expect(cleanDuration("12:60")).toBe("");
  });
  it("formats a video length so cleanDuration accepts it", () => {
    expect(formatDuration(750)).toBe("12:30");
    expect(formatDuration(59.6)).toBe("1:00");
    expect(formatDuration(3750)).toBe("1:02:30");
    expect(formatDuration(0.3)).toBe("");
    expect(formatDuration(NaN)).toBe("");
    for (const s of [5, 750, 3750, 36000]) expect(cleanDuration(formatDuration(s))).toBe(formatDuration(s));
  });
  it("rejects unsafe URLs and clamps price", () => {
    const p = sanitizeCoursePatch({ coverImage: "javascript:alert(1)", price: -5, sections: [{ id: "x", title: "S", lessons: [{ title: "L", videoUrl: "data:text/html,x", fileUrl: "https://ok.com/a.pdf" }] }] });
    expect(p.coverImage).toBe("");
    expect(p.price).toBe(0);
    expect(p.sections?.[0].lessons[0].videoUrl).toBe("");
    expect(p.sections?.[0].lessons[0].fileUrl).toBe("https://ok.com/a.pdf");
  });
});
