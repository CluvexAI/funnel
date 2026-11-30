// Pure curriculum operations (drag & drop moves) — kept free of React so they can be unit-tested.
import type { Course, Lesson, Section } from "./shared";

type Cur = Pick<Course, "sections" | "looseLessons">;
/** "" addresses the loose (section-less) lesson list. */
export const LOOSE = "";

function listOf(c: Cur, sec: string): Lesson[] | null {
  if (sec === LOOSE) return c.looseLessons;
  return c.sections.find((s) => s.id === sec)?.lessons ?? null;
}

export function findLesson(c: Cur, lessonId: string): { sec: string; idx: number } | null {
  const li = c.looseLessons.findIndex((l) => l.id === lessonId);
  if (li >= 0) return { sec: LOOSE, idx: li };
  for (const s of c.sections) {
    const i = s.lessons.findIndex((l) => l.id === lessonId);
    if (i >= 0) return { sec: s.id, idx: i };
  }
  return null;
}

/** Moves a lesson so it ends up at `toIdx` of the destination list (index in the list *before* removal). */
export function moveLesson(c: Cur, lessonId: string, toSec: string, toIdx: number): Cur {
  const from = findLesson(c, lessonId);
  if (!from) return c;
  const next: Cur = { sections: c.sections.map((s) => ({ ...s, lessons: [...s.lessons] })), looseLessons: [...c.looseLessons] };
  const src = listOf(next, from.sec)!;
  const dst = listOf(next, toSec);
  if (!dst) return c;
  const [item] = src.splice(from.idx, 1);
  let at = Math.max(0, Math.min(toIdx, dst.length + (src === dst ? 1 : 0)));
  if (src === dst && from.idx < at) at -= 1;
  dst.splice(Math.min(at, dst.length), 0, item);
  return next;
}

export function moveSection(sections: Section[], secId: string, toIdx: number): Section[] {
  const from = sections.findIndex((s) => s.id === secId);
  if (from < 0) return sections;
  const next = [...sections];
  const [item] = next.splice(from, 1);
  let at = Math.max(0, Math.min(toIdx, sections.length));
  if (from < at) at -= 1;
  next.splice(at, 0, item);
  return next;
}

export function mapLesson(c: Cur, lessonId: string, fn: (l: Lesson) => Lesson): Cur {
  return {
    sections: c.sections.map((s) => ({ ...s, lessons: s.lessons.map((l) => (l.id === lessonId ? fn(l) : l)) })),
    looseLessons: c.looseLessons.map((l) => (l.id === lessonId ? fn(l) : l)),
  };
}

export function removeLesson(c: Cur, lessonId: string): Cur {
  return {
    sections: c.sections.map((s) => ({ ...s, lessons: s.lessons.filter((l) => l.id !== lessonId) })),
    looseLessons: c.looseLessons.filter((l) => l.id !== lessonId),
  };
}
