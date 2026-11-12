// GET/PATCH/DELETE /api/courses/:id/courses/:courseId — one course (owner).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { allLessons, sanitizeCoursePatch } from "@/lib/courses/shared";
import { courseGateways } from "@/lib/courses/payments";
import { removeOrphanedVideos, uploadedVideos } from "@/lib/courses/uploads";
import { courseStats, deleteCourse, getAcademy, getCourse, updateCourse } from "@/lib/courses/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string; courseId: string }> };
const nf = () => NextResponse.json({ ok: false, error: "Course not found." }, { status: 404 });

async function GET_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id, courseId } = await params;
  const c = getCourse(courseId);
  const a = getAcademy(id);
  if (!c || !a || c.academyId !== id) return nf();
  return NextResponse.json({ ok: true, course: c, academy: { id: a.id, slug: a.slug, name: a.name, status: a.status, hasRazorpay: courseGateways(a).choices.length > 0 }, stats: courseStats(courseId) });
}

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id, courseId } = await params;
  const cur = getCourse(courseId);
  if (!cur || cur.academyId !== id) return nf();
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const patch = sanitizeCoursePatch(body);
  if (patch.status === "published") {
    const merged = { ...cur, ...patch };
    if (!merged.title.trim()) return NextResponse.json({ ok: false, error: "Add a course title before publishing." }, { status: 400 });
    if (allLessons(merged).length === 0) return NextResponse.json({ ok: false, error: "Add at least one lesson before publishing." }, { status: 400 });
  }
  const c = updateCourse(courseId, patch);
  // A video that was removed from its lesson (or whose lesson was deleted) is deleted from the server too.
  if (c) removeOrphanedVideos(uploadedVideos(cur), uploadedVideos(c));
  return c ? NextResponse.json({ ok: true, course: c }) : nf();
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id, courseId } = await params;
  const cur = getCourse(courseId);
  if (!cur || cur.academyId !== id) return nf();
  const ok = deleteCourse(courseId);
  if (ok) removeOrphanedVideos(uploadedVideos(cur), new Set());
  return ok ? NextResponse.json({ ok: true }) : nf();
}

export const GET = ownerRoute(GET_);
export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
