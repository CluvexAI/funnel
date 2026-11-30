// GET /api/courses/:id/enrollments — owner list; ?format=csv to download.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { getAcademy, listEnrollments } from "@/lib/courses/store";
import { ownerRoute } from "@/lib/workspace-guard";

const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

async function GET_(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const { id } = await params;
  const a = getAcademy(id);
  if (!a) return NextResponse.json({ ok: false, error: "Academy not found." }, { status: 404 });
  const rows = listEnrollments(id);
  if (request.nextUrl.searchParams.get("format") === "csv") {
    const lines = [["Name", "Email", "Course", "Paid (INR)", "Enrolled at"], ...rows.map((r) => [r.name, r.email, r.courseTitle, String(r.paid), new Date(r.createdAt).toISOString()])];
    return new Response(lines.map((l) => l.map(cell).join(",")).join("\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${a.slug}-enrollments.csv"` },
    });
  }
  return NextResponse.json({ ok: true, enrollments: rows });
}

export const GET = ownerRoute(GET_);
