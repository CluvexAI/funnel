// Owner-side student management for an academy.
//   GET    /api/courses/:id/students                       → list
//   POST   { name, email, password?, courseIds? }          → add a student (and enroll them); a generated password is returned once
//   PATCH  { studentId, action: "reset-password", password? } | { studentId, action: "grant", courseIds } | { studentId, action: "revoke", courseId }
//   DELETE ?studentId=…                                    → remove the account (purchase records stay)
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sameSiteJson } from "@/lib/twilio/http";
import {
  adoptEnrollments, createStudent, deleteStudent, enroll, findStudentByEmail, getAcademy, getCourse, getStudent,
  listStudents, removeEnrollment, setStudentPassword, setStudentStatus,
} from "@/lib/courses/store";
import { EMAIL_RE, checkPassword, generatePassword, hashPassword, normalizeEmail } from "@/lib/courses/students";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

async function body(request: NextRequest): Promise<Record<string, unknown>> {
  try { return (await request.json()) as Record<string, unknown>; } catch { return {}; }
}

/** Enroll the student in each of these courses (ids from another academy are ignored). */
function grant(academyId: string, studentId: string, courseIds: unknown): number {
  const st = getStudent(studentId);
  if (!st || !Array.isArray(courseIds)) return 0;
  let n = 0;
  for (const id of courseIds.slice(0, 100)) {
    const c = typeof id === "string" ? getCourse(id) : null;
    if (!c || c.academyId !== academyId) continue;
    enroll(academyId, c.id, st.name, st.email, 0, "owner_grant", "", st.id);
    n++;
  }
  return n;
}

async function GET_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  if (!getAcademy(id)) return bad("Academy not found.", 404);
  return NextResponse.json({ ok: true, students: listStudents(id) });
}

async function POST_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const blocked = sameSiteJson(request); if (blocked) return blocked;
  const { id } = await params;
  if (!getAcademy(id)) return bad("Academy not found.", 404);
  const b = await body(request);
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  const email = normalizeEmail(typeof b.email === "string" ? b.email.slice(0, 200) : "");
  if (!name) return bad("Enter the student's name.");
  if (!EMAIL_RE.test(email)) return bad("Enter a valid email.");
  const supplied = typeof b.password === "string" && b.password ? b.password : "";
  if (supplied) { const weak = checkPassword(supplied); if (weak) return bad(weak); }
  if (findStudentByEmail(id, email)) return bad("A student with this email already exists.", 409);
  const password = supplied || generatePassword();
  const st = createStudent(id, name, email, hashPassword(password));
  if (!st) return bad("A student with this email already exists.", 409);
  const adopted = adoptEnrollments(id, st.id); // purchases already recorded under this email
  const granted = grant(id, st.id, b.courseIds);
  return NextResponse.json({ ok: true, student: { id: st.id, name: st.name, email: st.email }, password, generated: !supplied, adopted, granted }, { status: 201 });
}

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const blocked = sameSiteJson(request); if (blocked) return blocked;
  const { id } = await params;
  if (!getAcademy(id)) return bad("Academy not found.", 404);
  const b = await body(request);
  const st = typeof b.studentId === "string" ? getStudent(b.studentId) : null;
  if (!st || st.academyId !== id) return bad("Student not found.", 404);

  if (b.action === "reset-password") {
    const supplied = typeof b.password === "string" && b.password ? b.password : "";
    if (supplied) { const weak = checkPassword(supplied); if (weak) return bad(weak); }
    const password = supplied || generatePassword();
    setStudentPassword(st.id, hashPassword(password));
    return NextResponse.json({ ok: true, password, generated: !supplied });
  }
  if (b.action === "approve" || b.action === "reactivate") { setStudentStatus(id, st.id, "active"); return NextResponse.json({ ok: true }); }
  if (b.action === "suspend") { setStudentStatus(id, st.id, "suspended"); return NextResponse.json({ ok: true }); }
  if (b.action === "grant") return NextResponse.json({ ok: true, granted: grant(id, st.id, b.courseIds) });
  if (b.action === "revoke") {
    const courseId = typeof b.courseId === "string" ? b.courseId : "";
    return removeEnrollment(id, courseId, st.id) ? NextResponse.json({ ok: true }) : bad("That course wasn't assigned to this student.", 404);
  }
  return bad("Unknown action.");
}

async function DELETE_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const blocked = sameSiteJson(request); if (blocked) return blocked;
  const { id } = await params;
  const studentId = request.nextUrl.searchParams.get("studentId") ?? "";
  return deleteStudent(id, studentId) ? NextResponse.json({ ok: true }) : bad("Student not found.", 404);
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
