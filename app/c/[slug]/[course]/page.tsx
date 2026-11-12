"use client";

// Public course page — /c/[slug]/[course]: themed player + playlist, enrolment (free or
// Razorpay or Stripe), progress and Q&A. A per-course token in localStorage unlocks lesson content.

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { CourseView, courseVars, type QA } from "@/components/courses/view";
import { visitorGet, visitorIdReady, visitorSet } from "@/lib/visitor/client";
import { courseTheme, formatPrice, newId, type PublicAcademy, type PublicCourse } from "@/lib/courses/shared";

interface Loaded { academy: PublicAcademy; course: PublicCourse; enrolled: boolean; lms?: boolean; student?: { name: string; email: string } | null; completed: string[]; paymentsReady: boolean; gateways?: ("razorpay" | "stripe" | "paypal" | "cod")[]; cod?: { label: string; instructions: string } | null; questions: QA[] }
type RzpWindow = Window & { Razorpay?: new (o: Record<string, unknown>) => { open: () => void; on: (e: string, f: (r: { error?: { description?: string } }) => void) => void } };

const tokenKey = (slug: string, course: string) => `cluvex:course-token:${slug}/${course}`;
// Per-visitor state (access token, prefilled name / email) is kept on the server, keyed by an anonymous cookie.
// An old localStorage value is migrated up the first time it is read, so existing students keep their access.
const vkey = (k: string) => k.replace(/^cluvex:/, "");
const read = (k: string): Promise<string> => visitorGet(vkey(k), k).then((v) => v ?? "");
const write = (k: string, v: string) => { void visitorSet(vkey(k), v); };

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as RzpWindow).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true); s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

function CourseContent() {
  const params = useParams();
  const search = useSearchParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const courseSlug = typeof params?.course === "string" ? params.course : "";
  const preview = search.get("preview") === "1";

  const [data, setData] = useState<Loaded | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: "", email: "" });
  const [formErr, setFormErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [gateway, setGateway] = useState<"razorpay" | "stripe" | "paypal" | "cod" | null>(null);
  const [placed, setPlaced] = useState<{ label: string; instructions: string } | null>(null);
  const sessionId = search.get("session_id") ?? "";
  const paypalOrder = search.get("paypal") === "1" ? search.get("token") ?? "" : "";
  const ppName = search.get("pn") ?? "";
  const ppEmail = search.get("pe") ?? "";

  useEffect(() => {
    let alive = true;
    void Promise.all([read(tokenKey(slug, courseSlug)), read("cluvex:student-name"), read("cluvex:student-email")]).then(([tk, name, email]) => {
      if (!alive) return;
      setToken(tk);
      setForm({ name, email });
    });
    return () => { alive = false; };
  }, [slug, courseSlug]);

  const load = useCallback(async (tk: string) => {
    const q = new URLSearchParams();
    if (tk) q.set("token", tk);
    if (preview) q.set("preview", "1"); else q.set("v", await visitorIdReady());
    try {
      const res = await fetch(`/api/c/${encodeURIComponent(slug)}/${encodeURIComponent(courseSlug)}?${q}`, { cache: "no-store" });
      const d = await res.json();
      if (!res.ok || !d.ok) { setError(d.error ?? "This course isn't available."); return; }
      setData(d);
    } catch { setError("Something went wrong loading this course."); }
  }, [slug, courseSlug, preview]);

  useEffect(() => { if (token !== null && slug && courseSlug) void load(token); }, [token, slug, courseSlug, load]);

  // LMS mode: the account is the buyer, so the form shows (and the server uses) the signed-in student.
  useEffect(() => { if (data?.student) setForm({ name: data.student.name, email: data.student.email }); }, [data?.student]);

  useEffect(() => { if (data?.gateways?.length) setGateway((g) => (g && data.gateways!.includes(g) ? g : data.gateways![0])); }, [data]);

  const act = async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/c/${encodeURIComponent(slug)}/${encodeURIComponent(courseSlug)}/act`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    return { ok: res.ok && d.ok, d } as { ok: boolean; d: Record<string, unknown> & { error?: string } };
  };

  const finishEnroll = (tk: string) => {
    write(tokenKey(slug, courseSlug), tk);
    write("cluvex:student-name", form.name.trim()); write("cluvex:student-email", form.email.trim());
    setToken(tk); setModal(false); setBusy(false);
  };

  // Back from Stripe Checkout: the server re-checks the payment, then unlocks the course.
  useEffect(() => {
    if (!sessionId || !slug || !courseSlug || preview) return;
    let off = false;
    setBusy(true);
    act({ action: "confirm", sessionId }).then((r) => {
      if (off) return;
      if (r.ok) { write(tokenKey(slug, courseSlug), String(r.d.token)); setToken(String(r.d.token)); window.history.replaceState(null, "", window.location.pathname); }
      else setFormErr(r.d.error ?? "We couldn't confirm your payment.");
      setBusy(false);
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per Stripe return
  }, [sessionId, slug, courseSlug, preview]);

  // Back from PayPal: capture + verify on the server, then unlock.
  useEffect(() => {
    if (!paypalOrder || !slug || !courseSlug || preview) return;
    let off = false;
    setBusy(true);
    act({ action: "paypal-confirm", orderId: paypalOrder, name: ppName, email: ppEmail }).then((r) => {
      if (off) return;
      if (r.ok) { write(tokenKey(slug, courseSlug), String(r.d.token)); setToken(String(r.d.token)); window.history.replaceState(null, "", window.location.pathname); }
      else setFormErr(r.d.error ?? "We couldn't confirm your PayPal payment.");
      setBusy(false);
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per PayPal return
  }, [paypalOrder, slug, courseSlug, preview]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setBusy(true); setFormErr("");
    const base = { name: form.name, email: form.email };
    if (data.course.price <= 0) {
      const r = await act({ action: "enroll", ...base });
      if (r.ok) finishEnroll(String(r.d.token)); else { setFormErr(r.d.error ?? "Couldn't enroll."); setBusy(false); }
      return;
    }
    if (gateway === "cod") {
      const r = await act({ action: "cod-order", ...base });
      if (r.ok) {
        // Keep the claim token: it starts working the moment the seller marks the order paid.
        write(tokenKey(slug, courseSlug), String(r.d.token));
        write("cluvex:student-name", form.name.trim()); write("cluvex:student-email", form.email.trim());
        setPlaced({ label: String(r.d.label ?? "Order placed"), instructions: String(r.d.instructions ?? "") });
      } else setFormErr(r.d.error ?? "Couldn't place the order.");
      setBusy(false); return;
    }
    if (gateway === "paypal") {
      const r = await act({ action: "paypal-checkout", ...base });
      if (r.ok && typeof r.d.url === "string") { write("cluvex:student-name", form.name.trim()); write("cluvex:student-email", form.email.trim()); window.location.assign(r.d.url); return; }
      setFormErr(r.d.error ?? "Couldn't start the PayPal payment."); setBusy(false); return;
    }
    if (gateway === "stripe") {
      const r = await act({ action: "checkout", ...base });
      if (r.ok && typeof r.d.url === "string") { write("cluvex:student-name", form.name.trim()); write("cluvex:student-email", form.email.trim()); window.location.assign(r.d.url); return; }
      setFormErr(r.d.error ?? "Couldn't start the payment."); setBusy(false); return;
    }
    const order = await act({ action: "order", ...base });
    if (!order.ok) { setFormErr(order.d.error ?? "Couldn't start the payment."); setBusy(false); return; }
    if (!(await loadRazorpay())) { setFormErr("Couldn't load the payment window. Check your connection."); setBusy(false); return; }
    const Rzp = (window as RzpWindow).Razorpay!;
    const rz = new Rzp({
      key: order.d.keyId, amount: order.d.amount, currency: order.d.currency, order_id: order.d.orderId,
      name: data.academy.name, description: data.course.title, prefill: { name: form.name, email: form.email },
      handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
        const v = await act({ action: "verify", ...base, orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature });
        if (v.ok) finishEnroll(String(v.d.token)); else { setFormErr(v.d.error ?? "Payment couldn't be verified."); setBusy(false); }
      },
      modal: { ondismiss: () => setBusy(false) },
    });
    rz.on("payment.failed", (r) => { setFormErr(r.error?.description ?? "Payment failed."); setBusy(false); });
    rz.open();
  };

  if (error) return <div style={{ minHeight: "100vh", background: "#0a0a0f", color: "#fff", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}><div><h1 style={{ fontSize: 20 }}>Course unavailable</h1><p style={{ color: "#9ca3af" }}>{error}</p></div></div>;
  if (!data) return <div style={{ minHeight: "100vh", background: "#0a0a0f", color: "#9ca3af", display: "grid", placeItems: "center" }}>Loading…</div>;

  const theme = courseTheme(data.course.theme);
  const needsPay = data.course.price > 0;
  return (
    <div style={{ background: theme.bg, minHeight: "100vh" }}>
      {preview && <div style={{ background: "#f59e0b", color: "#000", textAlign: "center", fontSize: 12, fontWeight: 700, padding: 6 }}>Preview mode — enrolment is disabled until you publish</div>}
      {data.lms && !preview && (
        <div style={{ ...courseVars(theme), maxWidth: 1240, margin: "0 auto", padding: "10px 24px 0", display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center", fontSize: 12.5, color: "var(--c-muted)", flexWrap: "wrap" }}>
          {data.student ? (<>
            <span>Signed in as <b style={{ color: "var(--c-text)" }}>{data.student.name}</b></span>
            <a href={`/c/${slug}/learn`} style={{ color: "var(--c-accent)", fontWeight: 700 }}>My learning</a>
            <button onClick={async () => { await fetch(`/api/c/${encodeURIComponent(slug)}/student`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "logout" }) }).catch(() => undefined); window.location.reload(); }} style={{ background: "none", border: 0, color: "var(--c-muted)", cursor: "pointer", textDecoration: "underline", fontSize: 12.5 }}>Sign out</button>
          </>) : <a href={`/c/${slug}/login?next=${encodeURIComponent(`/c/${slug}/${courseSlug}`)}`} style={{ color: "var(--c-accent)", fontWeight: 700 }}>Sign in to access your courses</a>}
        </div>
      )}
      <div style={{ maxWidth: 1240, margin: "0 auto" }}>
        <CourseView
          academy={data.academy} course={data.course} enrolled={data.enrolled} completed={data.completed} questions={data.questions}
          backHref={`/c/${slug}${preview ? "?preview=1" : ""}`}
          onEnroll={preview ? undefined : () => {
            if (data.lms && !data.student) { window.location.assign(`/c/${slug}/login?next=${encodeURIComponent(`/c/${slug}/${courseSlug}`)}`); return; }
            setFormErr(""); setModal(true);
          }}
          onToggleDone={async (lessonId, done) => { const r = await act({ action: "progress", token, lessonId, done }); if (r.ok) setData((d) => (d ? { ...d, completed: r.d.completed as string[] } : d)); }}
          onAsk={async (text, lessonId) => {
            const r = await act({ action: "ask", token, text, lessonId });
            if (!r.ok) return r.d.error ?? "Couldn't send your question.";
            setData((d) => (d ? { ...d, questions: [r.d.question as QA, ...d.questions] } : d));
          }}
        />
      </div>
      {modal && (
        <div role="dialog" aria-modal="true" aria-label="Enroll" onClick={() => !busy && setModal(false)} style={{ ...courseVars(theme), position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,.65)", display: "grid", placeItems: "center", padding: 16 }}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ background: "var(--c-panel)", color: "var(--c-text)", border: "1px solid var(--c-border)", borderRadius: 18, padding: 22, width: "100%", maxWidth: 400, display: "grid", gap: 12 }}>
            {placed ? (
              <div style={{ display: "grid", gap: 10, textAlign: "center" }}>
                <div style={{ fontSize: 30 }}>⏳</div>
                <h2 style={{ margin: 0, fontSize: 19 }}>Order received</h2>
                <p style={{ margin: 0, color: "var(--c-muted)", fontSize: 13 }}>{data.course.title} · {placed.label}</p>
                {placed.instructions && <p style={{ margin: 0, whiteSpace: "pre-wrap", textAlign: "left", fontSize: 14, background: "var(--c-panel2)", borderRadius: 10, padding: 12 }}>{placed.instructions}</p>}
                <p style={{ margin: 0, color: "var(--c-muted)", fontSize: 13 }}>Your access unlocks as soon as the seller confirms your payment. Come back to this page on this device.</p>
                <button type="button" onClick={() => { setPlaced(null); setModal(false); }} style={{ background: "var(--c-accent)", color: "var(--c-accent-text)", border: 0, borderRadius: 10, padding: 12, fontWeight: 800, cursor: "pointer" }}>Got it</button>
              </div>
            ) : (<>
            <h2 style={{ margin: 0, fontSize: 19 }}>{needsPay ? `Enroll — ${formatPrice(data.course.price)}` : "Enroll for free"}</h2>
            <p style={{ margin: 0, color: "var(--c-muted)", fontSize: 13 }}>{data.course.title}</p>
            {needsPay && !data.paymentsReady && <p role="alert" style={{ margin: 0, color: "#f87171", fontSize: 13 }}>Payments aren&apos;t set up for this academy yet. Please check back soon.</p>}
            <input required value={form.name} readOnly={Boolean(data.student)} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" aria-label="Your name" style={field} />
            <input required type="email" value={form.email} readOnly={Boolean(data.student)} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Your email" aria-label="Your email" style={field} />
            {needsPay && (data.gateways?.length ?? 0) > 1 && (
              <div role="radiogroup" aria-label="Payment method" style={{ display: "grid", gap: 6 }}>
                {data.gateways!.map((g) => (
                  <label key={g} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, padding: "8px 10px", borderRadius: 10, border: `1px solid ${gateway === g ? "var(--c-accent)" : "var(--c-border)"}`, cursor: "pointer" }}>
                    <input type="radio" name="gateway" checked={gateway === g} onChange={() => setGateway(g)} /> {g === "razorpay" ? "UPI / Cards / Netbanking" : g === "stripe" ? "Credit / Debit card" : g === "paypal" ? "PayPal" : data.cod?.label || "Cash on Delivery"}
                  </label>
                ))}
              </div>
            )}
            {formErr && <div role="alert" style={{ color: "#f87171", fontSize: 13 }}>{formErr}</div>}
            <button type="submit" disabled={busy || (needsPay && !data.paymentsReady)} style={{ background: "var(--c-accent)", color: "var(--c-accent-text)", border: 0, borderRadius: 10, padding: "12px", fontWeight: 800, cursor: "pointer", opacity: busy || (needsPay && !data.paymentsReady) ? 0.6 : 1 }}>{busy ? "Please wait…" : needsPay ? (gateway === "cod" ? "Place order" : `Pay ${formatPrice(data.course.price)}`) : "Enroll now"}</button>
            </>)}
          </form>
        </div>
      )}
    </div>
  );
}

const field: React.CSSProperties = { background: "var(--c-panel2)", color: "var(--c-text)", border: "1px solid var(--c-border)", borderRadius: 10, padding: "11px 12px", fontSize: 14, outline: "none" };

export default function PublicCoursePage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#0a0a0f" }} />}><CourseContent /></Suspense>;
}
