// GET /api/c/:slug — public academy + its published courses.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { currentStudent } from "@/lib/courses/session";
import { allLessons } from "@/lib/courses/shared";
import { getAcademyBySlug, listCourses } from "@/lib/courses/store";
import { publicRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await params;
  const a = getAcademyBySlug(slug);
  const preview = request.nextUrl.searchParams.get("preview") === "1";
  if (!a || (a.status !== "live" && !preview)) return NextResponse.json({ ok: false, error: "This academy isn't available." }, { status: 404 });
  const courses = listCourses(a.id).filter((c) => c.status === "published" || preview).map((c) => ({
    id: c.id, slug: c.slug, title: c.title, subtitle: c.subtitle, coverImage: c.coverImage, price: c.price, compareAt: c.compareAt,
    difficulty: c.difficulty, featured: c.featured, theme: c.theme, lessons: allLessons(c).length, published: c.status === "published",
  })).sort((x, y) => Number(y.featured) - Number(x.featured));
  const me = a.studentLogin ? currentStudent(request, a) : null;
  return NextResponse.json({
    ok: true, academy: { id: a.id, slug: a.slug, name: a.name, tagline: a.tagline, logo: a.logo }, courses,
    lms: a.studentLogin, student: me ? { name: me.name } : null,
  });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getAcademyBySlug(slug); };
export const GET = publicRoute(owning, GET_);
