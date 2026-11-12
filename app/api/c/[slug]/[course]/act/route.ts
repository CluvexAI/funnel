// POST /api/c/:slug/:course/act — student actions: enroll (free), progress, ask, order + verify (Razorpay) or checkout + confirm (Stripe).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { capturePaypalOrder, createPaypalOrder, createRazorpayOrder, createStripeSession, fetchRazorpayOrder, paypalMatches, retrieveStripeSession, verifyRazorpaySignature } from "@/lib/payments/gateways";
import { toMinor } from "@/lib/payments/shared";
import { findPendingManual, recordTransaction } from "@/lib/payments/store";
import { newId } from "@/lib/webinars/shared";
import { courseGateways } from "@/lib/courses/payments";
import { allLessons } from "@/lib/courses/shared";
import { currentStudent } from "@/lib/courses/session";
import { addQuestion, enroll, findEnrollmentByToken, findEnrollmentForStudent, getAcademyBySlug, getCourseBySlug, setProgress, setProgressFor } from "@/lib/courses/store";
import { publicRoute } from "@/lib/workspace-guard";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

async function POST_(request: NextRequest, { params }: { params: Promise<{ slug: string; course: string }> }): Promise<Response> {
  await connection();
  const { slug, course: courseSlug } = await params;
  const a = getAcademyBySlug(slug);
  if (!a || a.status !== "live") return bad("This academy isn't available.", 404);
  const c = getCourseBySlug(a.id, courseSlug);
  if (!c || c.status !== "published") return bad("This course isn't available.", 404);

  let b: Record<string, unknown> = {};
  try { b = await request.json(); } catch { /* empty */ }
  const action = b.action;
  // LMS mode: the signed-in student IS the buyer; whatever name/email the form sent is ignored.
  const me = a.studentLogin ? currentStudent(request, a) : null;
  const name = me ? me.name : typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  const email = me ? me.email : typeof b.email === "string" ? b.email.trim().slice(0, 200) : "";
  const sid = me?.id ?? "";
  const needsSignIn = ["enroll", "order", "verify", "checkout", "confirm", "paypal-checkout", "paypal-confirm", "cod-order"].includes(String(action));
  if (a.studentLogin && !me && needsSignIn) return bad("Please sign in to enroll.", 401);
  const identity = () => (!name ? "Please enter your name." : !EMAIL.test(email) ? "Please enter a valid email." : "");

  if (action === "enroll") {
    if (c.price > 0) return bad("This is a paid course.", 402);
    const err = identity(); if (err) return bad(err);
    const e = enroll(a.id, c.id, name, email, 0, "", "", sid);
    return NextResponse.json({ ok: true, token: e.token });
  }

  if (action === "progress") {
    const lessonId = typeof b.lessonId === "string" ? b.lessonId : "";
    if (!allLessons(c).some((l) => l.id === lessonId)) return bad("Unknown lesson.");
    const own = a.studentLogin ? findEnrollmentForStudent(c.id, me?.id ?? "") : findEnrollmentByToken(c.id, typeof b.token === "string" ? b.token : "");
    const done = own ? setProgressFor(own.id, lessonId, b.done !== false) : null;
    return done ? NextResponse.json({ ok: true, completed: done }) : bad("Please enroll first.", 401);
  }

  if (action === "ask") {
    if (!c.qaEnabled) return bad("Questions are turned off for this course.", 403);
    const e = a.studentLogin ? findEnrollmentForStudent(c.id, me?.id ?? "") : findEnrollmentByToken(c.id, typeof b.token === "string" ? b.token : "");
    if (!e) return bad(a.studentLogin && !me ? "Please sign in first." : "Please enroll first.", 401);
    const text = typeof b.text === "string" ? b.text.trim().slice(0, 1000) : "";
    if (!text) return bad("Write your question first.");
    const q = addQuestion(e, typeof b.lessonId === "string" ? b.lessonId.slice(0, 40) : "", text);
    return NextResponse.json({ ok: true, question: { id: q.id, courseId: q.courseId, lessonId: q.lessonId, name: q.name, text: q.text, answer: "", answeredAt: 0, createdAt: q.createdAt } });
  }

  // ── Paid courses: Razorpay (order → verify) or Stripe (checkout → confirm) ──────────────
  const gw = courseGateways(a);
  const pay = { refId: c.id, kind: "course" as const, title: c.title, amount: c.price, currency: "INR" };

  if (action === "order") {
    if (c.price <= 0) return bad("This course is free.");
    if (!gw.razorpay) return bad("Card / UPI payments aren't set up for this academy yet.", 503);
    const err = identity(); if (err) return bad(err);
    const o = await createRazorpayOrder(gw.razorpay, { amountMinor: toMinor(c.price), currency: "INR", receipt: c.id, notes: { courseId: c.id, email } });
    if ("error" in o) return bad(o.error, 502);
    return NextResponse.json({ ok: true, orderId: o.id, keyId: gw.razorpay.keyId, amount: toMinor(c.price), currency: "INR", title: c.title });
  }

  if (action === "verify") {
    if (!gw.razorpay) return bad("Payments aren't set up.", 503);
    const err = identity(); if (err) return bad(err);
    const orderId = typeof b.orderId === "string" ? b.orderId : "";
    const paymentId = typeof b.paymentId === "string" ? b.paymentId : "";
    const signature = typeof b.signature === "string" ? b.signature : "";
    if (!verifyRazorpaySignature(gw.razorpay.keySecret, orderId, paymentId, signature)) return bad("Payment couldn't be verified.", 400);
    // The signature proves the order is ours; also confirm it was for THIS course at THIS price.
    const order = await fetchRazorpayOrder(gw.razorpay, orderId);
    if (!order) return bad("Couldn't confirm the payment. Contact support with your payment id: " + paymentId, 502);
    if (order.receipt !== c.id.slice(0, 40) || order.amount !== toMinor(c.price) || (order.amount_paid ?? 0) < toMinor(c.price)) return bad("Payment doesn't match this course.", 400);
    const e = enroll(a.id, c.id, name, email, c.price, paymentId, "", sid);
    recordTransaction({ ...pay, gateway: "razorpay", customerName: name, customerEmail: email, providerPaymentId: paymentId });
    return NextResponse.json({ ok: true, token: e.token });
  }

  if (action === "checkout") {
    if (c.price <= 0) return bad("This course is free.");
    if (!gw.stripeSecret) return bad("Card payments aren't set up for this academy yet.", 503);
    const err = identity(); if (err) return bad(err);
    const base = `${request.nextUrl.origin}/c/${a.slug}/${c.slug}`;
    const session = await createStripeSession(gw.stripeSecret, {
      amountMinor: toMinor(c.price), currency: "INR", name: c.title, description: c.subtitle,
      successUrl: `${base}?session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${base}?cancelled=1`,
      customerEmail: email, metadata: { courseId: c.id, name, email },
    });
    return "error" in session ? bad(session.error, 502) : NextResponse.json({ ok: true, url: session.url });
  }

  if (action === "confirm") {
    if (!gw.stripeSecret) return bad("Payments aren't set up.", 503);
    const session = await retrieveStripeSession(gw.stripeSecret, typeof b.sessionId === "string" ? b.sessionId : "");
    if (!session) return bad("Couldn't find that payment.", 404);
    if (session.metadata?.courseId !== c.id || session.amount_total !== toMinor(c.price) || session.currency?.toUpperCase() !== "INR") return bad("Payment doesn't match this course.", 400);
    if (session.payment_status !== "paid") return bad("This payment hasn't been completed.", 402);
    const buyerName = me ? me.name : (session.metadata?.name || session.customer_details?.name || "Student").slice(0, 80);
    const buyerEmail = me ? me.email : session.metadata?.email || session.customer_details?.email || "";
    if (!EMAIL.test(buyerEmail)) return bad("Couldn't read the buyer's email from this payment.", 400);
    // The checkout was started by a signed-in student, so only that student can claim it.
    if (me && session.metadata?.email && session.metadata.email.toLowerCase() !== me.email) return bad("This payment was made from a different account.", 403);
    const paymentId = session.payment_intent || session.id;
    const e = enroll(a.id, c.id, buyerName, buyerEmail, c.price, paymentId, "", sid);
    recordTransaction({ ...pay, gateway: "stripe", customerName: buyerName, customerEmail: buyerEmail, providerPaymentId: paymentId });
    return NextResponse.json({ ok: true, token: e.token, name: buyerName, email: buyerEmail });
  }

  if (action === "paypal-checkout") {
    if (c.price <= 0) return bad("This course is free.");
    if (!gw.paypal) return bad("PayPal isn't set up for this academy yet.", 503);
    const err = identity(); if (err) return bad(err);
    const base = `${request.nextUrl.origin}/c/${a.slug}/${c.slug}`;
    const o = await createPaypalOrder(gw.paypal, {
      amount: c.price, currency: "INR", referenceId: c.id, description: c.title,
      returnUrl: `${base}?paypal=1&pn=${encodeURIComponent(name)}&pe=${encodeURIComponent(email)}`, cancelUrl: `${base}?cancelled=1`,
    });
    return "error" in o ? bad(o.error, 502) : NextResponse.json({ ok: true, url: o.approveUrl });
  }

  if (action === "paypal-confirm") {
    if (!gw.paypal) return bad("Payments aren't set up.", 503);
    const r = await capturePaypalOrder(gw.paypal, typeof b.orderId === "string" ? b.orderId : "");
    if ("error" in r) return bad(r.error, 502);
    if (!paypalMatches(r, { referenceId: c.id, amount: c.price, currency: "INR" })) return bad("Payment doesn't match this course, or wasn't completed.", 402);
    const buyerName = (name || r.payerName || "Student").slice(0, 80);
    const buyerEmail = me ? me.email : EMAIL.test(email) ? email : r.payerEmail;
    if (!EMAIL.test(buyerEmail)) return bad("Couldn't read the buyer's email from this payment.", 400);
    const e = enroll(a.id, c.id, buyerName, buyerEmail, c.price, r.captureId, "", sid);
    recordTransaction({ ...pay, gateway: "paypal", customerName: buyerName, customerEmail: buyerEmail, providerPaymentId: r.captureId });
    return NextResponse.json({ ok: true, token: e.token, name: buyerName, email: buyerEmail });
  }

  // Manual payment (COD): record a pending order; access unlocks only when the owner marks it paid.
  if (action === "cod-order") {
    if (c.price <= 0) return bad("This course is free.");
    if (!gw.cod) return bad("This payment method isn't available.", 503);
    const err = identity(); if (err) return bad(err);
    const existing = findPendingManual(c.id, email);
    const claimToken = existing?.claimToken || newId("tok") + newId("k");
    if (!existing) recordTransaction({ ...pay, gateway: "cod", status: "pending", claimToken, academyId: a.id, customerName: name, customerEmail: email, providerPaymentId: "" });
    return NextResponse.json({ ok: true, pending: true, token: claimToken, label: gw.cod.label, instructions: gw.cod.instructions });
  }

  return bad("Unknown action.");
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getAcademyBySlug(slug); };
export const POST = publicRoute(owning, POST_);
