// /api/c/:slug/student — learner accounts for an academy in LMS mode.
//   GET  → who is signed in + the courses they own (with progress)
//   POST → { action: "signup" | "login" | "logout" | "password" }
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sameSiteJson } from "@/lib/twilio/http";
import { clearSessionCookie, callerAddress, currentStudent, sessionHash, setSessionCookie } from "@/lib/courses/session";
import { createStudent, endSession, findStudentByEmail, getAcademyBySlug, setStudentPassword, startSession, studentLibrary } from "@/lib/courses/store";
import {
  EMAIL_RE, SESSION_DAYS, burnPasswordCheck, checkPassword, hashPassword, hashToken, loginByAccount, loginByAddress,
  newSessionToken, normalizeEmail, signupByAddress, verifyPassword,
} from "@/lib/courses/students";
import { publicRoute } from "@/lib/workspace-guard";

const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function GET_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await params;
  const a = getAcademyBySlug(slug);
  const preview = request.nextUrl.searchParams.get("preview") === "1";
  if (!a || (a.status !== "live" && !preview)) return bad("This academy isn't available.", 404);
  const me = a.studentLogin ? currentStudent(request, a) : null;
  return NextResponse.json({
    ok: true,
    academy: { name: a.name, tagline: a.tagline, logo: a.logo, slug: a.slug },
    lms: a.studentLogin, openSignup: a.openSignup, requireApproval: a.requireApproval,
    student: me ? { name: me.name, email: me.email } : null,
    courses: me ? studentLibrary(me.id).map((l) => ({
      slug: l.course.slug, title: l.course.title, subtitle: l.course.subtitle, coverImage: l.course.coverImage, theme: l.course.theme,
      difficulty: l.course.difficulty, lessons: l.lessons, done: l.done, nextLessonTitle: l.nextLessonTitle,
    })) : [],
  });
}

async function POST_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const blocked = sameSiteJson(request);
  if (blocked) return blocked;
  const { slug } = await params;
  const a = getAcademyBySlug(slug);
  if (!a || a.status !== "live") return bad("This academy isn't available.", 404);
  if (!a.studentLogin) return bad("Student accounts aren't turned on for this academy.", 403);

  let b: Record<string, unknown> = {};
  try { b = await request.json(); } catch { /* empty */ }
  const address = callerAddress(request);

  const signIn = (studentId: string, name: string, email: string, status = 200) => {
    const token = newSessionToken();
    startSession(studentId, a.id, hashToken(token), Date.now() + SESSION_DAYS * 86_400_000);
    const res = NextResponse.json({ ok: true, student: { name, email } }, { status });
    setSessionCookie(res, request, a, token);
    return res;
  };

  if (b.action === "signup") {
    if (!a.openSignup) return bad("New accounts are created by the academy owner. Ask them to add you.", 403);
    const wait = signupByAddress.wait(address);
    if (wait) return bad("Too many accounts created from here. Try again later.", 429, { retryAfter: wait });
    const name = str(b.name, 80), email = normalizeEmail(str(b.email, 200)), password = typeof b.password === "string" ? b.password : "";
    if (!name) return bad("Please enter your name.");
    if (!EMAIL_RE.test(email)) return bad("Please enter a valid email.");
    const weak = checkPassword(password); if (weak) return bad(weak);
    signupByAddress.hit(address);
    const st = createStudent(a.id, name, email, hashPassword(password), a.requireApproval ? "pending" : "active");
    if (!st) return bad("An account with this email already exists. Sign in instead.", 409);
    // Waiting for the owner: no session, so nothing opens until they approve.
    if (a.requireApproval) return NextResponse.json({ ok: true, pending: true, message: "Thanks! Your account is waiting for approval. You can sign in once the academy approves it." }, { status: 202 });
    return signIn(st.id, st.name, st.email, 201);
  }

  if (b.action === "login") {
    const email = normalizeEmail(str(b.email, 200)), password = typeof b.password === "string" ? b.password.slice(0, 200) : "";
    const accountKey = `${a.id}:${email}`;
    const wait = Math.max(loginByAccount.wait(accountKey), loginByAddress.wait(address));
    if (wait) return bad(`Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 90 ? "s" : ""}.`, 429, { retryAfter: wait });
    const st = findStudentByEmail(a.id, email);
    const ok = st ? verifyPassword(password, st.passHash) : (burnPasswordCheck(password), false);
    if (!st || !ok) {
      loginByAccount.hit(accountKey); loginByAddress.hit(address);
      return bad("Incorrect email or password.", 401);
    }
    loginByAccount.reset(accountKey);
    // Said only after the right password, so this can't be used to find out who has an account.
    if (st.status === "pending") return bad("Your account is waiting for approval from the academy.", 403, { pending: true });
    if (st.status === "suspended") return bad("This account has been suspended. Contact the academy.", 403);
    return signIn(st.id, st.name, st.email);
  }

  if (b.action === "logout") {
    const h = sessionHash(request, a);
    if (h) endSession(h);
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res, request, a);
    return res;
  }

  if (b.action === "password") {
    const me = currentStudent(request, a);
    if (!me) return bad("Please sign in first.", 401);
    const wait = loginByAccount.wait(`${a.id}:${me.email}`);
    if (wait) return bad("Too many attempts. Try again later.", 429);
    if (!verifyPassword(typeof b.current === "string" ? b.current.slice(0, 200) : "", me.passHash)) {
      loginByAccount.hit(`${a.id}:${me.email}`);
      return bad("Your current password isn't right.", 401);
    }
    const weak = checkPassword(b.next); if (weak) return bad(weak);
    setStudentPassword(me.id, hashPassword(b.next as string)); // signs out every device, including this one…
    return signIn(me.id, me.name, me.email); // …so start a fresh session here
  }

  return bad("Unknown action.");
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getAcademyBySlug(slug); };
export const GET = publicRoute(owning, GET_);
export const POST = publicRoute(owning, POST_);
