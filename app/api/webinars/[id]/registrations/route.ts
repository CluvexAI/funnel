// GET /api/webinars/:id/registrations — owner list; ?format=csv downloads a CSV.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { getWebinar, listAttendees } from "@/lib/webinars/store";
import { ownerRoute } from "@/lib/workspace-guard";

const csvCell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

async function GET_(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const { id } = await params;
  const webinar = getWebinar(id);
  if (!webinar) return NextResponse.json({ ok: false, error: "Webinar not found." }, { status: 404 });
  const registrations = listAttendees(id);
  if (request.nextUrl.searchParams.get("format") === "csv") {
    const rows = [["Name", "Email", "Phone", "Registered at", "Joined", "Completed"], ...registrations.map((r) => [r.name, r.email, r.phone ?? "", new Date(r.createdAt).toISOString(), r.joined ? "yes" : "no", r.completed ? "yes" : "no"])];
    return new Response(rows.map((r) => r.map(csvCell).join(",")).join("\n"), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${webinar.slug}-registrations.csv"`,
      },
    });
  }
  return NextResponse.json({ ok: true, registrations });
}

export const GET = ownerRoute(GET_);
