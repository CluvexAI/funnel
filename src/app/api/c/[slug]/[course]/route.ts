// GET /api/c/:slug/:course?token= — public course. Locked lesson content is only included
// for free-preview lessons or when the token belongs to an enrollment in this course.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { courseGateways } from "@/lib/courses/payments";
import { toPublicCourse } from "@/lib/courses/shared";
import { currentStudent } from "@/lib/courses/session";
import { findEnrollmentByToken, findEnrollmentForStudent, getAcademyBySlug, getCourseBySlug, listCourseQuestions, recordView } from "@/lib/courses/store";
import { publicRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest, { params }: { params: Promise<{ slug: string; course: string }> }): Promise<Response> {
  await connection();
  const { slug, course: courseSlug } = await params;
  const a = getAcademyBySlug(slug);
  const sp = request.nextUrl.searchParams;
  const preview = sp.get("preview") === "1";
  if (!a || (a.status !== "live" && !preview)) return NextResponse.json({ ok: false, error: "This academy isn't available." }, { status: 404 });
  const c = getCourseBySlug(a.id, courseSlug);
  if (!c || (c.status !== "published" && !preview)) return NextResponse.json({ ok: false, error: "This course isn't available." }, { status: 404 });

  const gateways = courseGateways(a);
  // LMS mode: access comes from the signed-in student's enrollment. Otherwise the browser-held token.
  const me = a.studentLogin ? currentStudent(request, a) : null;
  const enrollment = a.studentLogin ? findEnrollmentForStudent(c.id, me?.id ?? "") : findEnrollmentByToken(c.id, sp.get("token") ?? "");
  const viewer = sp.get("v");
  if (viewer && !preview) recordView(c.id, viewer.slice(0, 60));
  return NextResponse.json({
    ok: true,
    academy: { id: a.id, slug: a.slug, name: a.name, tagline: a.tagline, logo: a.logo },
    course: toPublicCourse(c, Boolean(enrollment)),
    enrolled: Boolean(enrollment),
    lms: a.studentLogin,
    student: me ? { name: me.name, email: me.email } : null,
    completed: enrollment?.completed ?? [],
    paymentsReady: c.price <= 0 || gateways.choices.length > 0,
    gateways: gateways.choices,
    cod: gateways.cod,
    questions: c.qaEnabled && enrollment ? listCourseQuestions(c.id) : [],
  });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getAcademyBySlug(slug); };
export const GET = publicRoute(owning, GET_);
