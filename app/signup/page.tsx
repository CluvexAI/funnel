"use client";

// Public step-by-step signup for the reselling program: offer page -> 2 eligibility questions -> application form.
// Reached from a reseller's invite link: /signup?ref=<code>. Content lives in lib/signups/program.ts.

import { Fragment, Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PROGRAM, stackTotal } from "@/lib/signups/program";
import "./signup.css";

// Class names are prefixed "su-" in signup.css. (A CSS module can't be used here: next.config.ts routes every *.css
// file through the Tailwind loader as plain global CSS, so module class names would not exist.)
const s = new Proxy({} as Record<string, string>, { get: (_t, key) => `su-${String(key)}` });

type Step = "landing" | "q0" | "q1" | "form" | "done" | "notfit";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

const Svg = ({ children, size = 18 }: { children: React.ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const Check = ({ size }: { size?: number }) => <Svg size={size}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></Svg>;
const Cross = ({ size }: { size?: number }) => <Svg size={size}><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></Svg>;
const Arrow = () => <Svg><path d="M5 12h14M13 6l6 6-6 6" /></Svg>;
const Flame = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M12 3c1 3.5 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.2 1 2 2 2 0-3-1-5 1-8Z" /></Svg>;
const Clock = () => <Svg size={14}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>;
const Shield = () => <Svg size={16}><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></Svg>;
const Warn = () => <Svg size={16}><path d="M12 3 2 20h20L12 3Z" /><path d="M12 10v4M12 17h.01" /></Svg>;
const ICONS = [
  <Svg key="a"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></Svg>,
  <Svg key="b"><path d="M9.5 4a3.5 3.5 0 0 0-3.4 4.3A3.5 3.5 0 0 0 7 15a3.5 3.5 0 0 0 5 3V5.5A1.5 1.5 0 0 0 9.5 4ZM14.5 4a3.5 3.5 0 0 1 3.4 4.3A3.5 3.5 0 0 1 17 15a3.5 3.5 0 0 1-5 3" /></Svg>,
  <Svg key="c"><path d="m3 17 6-6 4 4 8-8M15 7h6v6" /></Svg>,
  <Svg key="d"><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 11a3 3 0 1 0 0-6M21 20c0-2.5-1.5-4.6-4-5.5" /></Svg>,
  <Svg key="e"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></Svg>,
];

/**
 * Counts down to the REAL deadline an admin set (served by /api/public/signup, measured against the server's clock).
 * "09:53" under an hour, "3:17:23" under a day, "2d 03:17:23" beyond. `closed` turns true the moment it reaches zero.
 */
function useCountdown(endsAt: number | null, offset: number): { text: string | null; closed: boolean } {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (endsAt === null) { setLeft(null); return; }
    const tick = () => setLeft(Math.max(0, endsAt - (Date.now() + offset)));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [endsAt, offset]);
  if (left === null) return { text: null, closed: false };
  if (left <= 0) return { text: null, closed: true };
  const sec = Math.floor(left / 1000);
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  const text = d > 0 ? `${d}d ${p(h)}:${p(m)}:${p(x)}` : h > 0 ? `${h}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`;
  return { text, closed: false };
}

/** Highlights "₹19,000" (white) and "free" (green) inside the intro sentence, like the design. */
function Intro({ text }: { text: string }) {
  return (
    <p className={s.lead}>
      {text.split(/(₹[\d,]+|\bfree\b)/g).map((part, i) =>
        /^₹/.test(part) ? <b key={i}>{part}</b> : part === "free" ? <span key={i} className={s.free}>{part}</span> : <Fragment key={i}>{part}</Fragment>,
      )}
    </p>
  );
}

function Signup() {
  const params = useSearchParams();
  const ref = (params.get("ref") ?? "").slice(0, 60);
  const [step, setStep] = useState<Step>("landing");
  const [inviter, setInviter] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", phone2: "", email: "", consent: false });
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const [offer, setOffer] = useState<{ endsAt: number | null; offset: number }>({ endsAt: null, offset: 0 });
  const { text: countdown, closed } = useCountdown(offer.endsAt, offer.offset);

  useEffect(() => {
    const sent = Date.now();
    fetch(`/api/public/signup?ref=${encodeURIComponent(ref)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { inviter?: { name: string } | null; offerEndsAt?: number | null; serverNow?: number }) => {
        setInviter(d.inviter?.name ?? null);
        // Clock offset = server time minus this device's time (halfway through the request), so the countdown is the same for everyone.
        const offset = typeof d.serverNow === "number" ? d.serverNow - (sent + Date.now()) / 2 : 0;
        setOffer({ endsAt: typeof d.offerEndsAt === "number" ? d.offerEndsAt : null, offset });
      })
      .catch(() => undefined);
  }, [ref]);

  // Each step starts at the top and moves keyboard focus there, so screen-reader and keyboard users follow along.
  useEffect(() => { window.scrollTo({ top: 0 }); topRef.current?.focus(); }, [step]);

  const who = inviter ?? PROGRAM.teamName;
  const q = (i: 0 | 1) => PROGRAM.questions[i];
  const answer = (i: 0 | 1, yes: boolean) => (!yes ? setStep("notfit") : setStep(i === 0 ? "q1" : "form"));

  const phoneOk = /^\+?(91)?[\s-]?0?[6-9]\d{4}[\s-]?\d{5}$/.test(form.phone.trim());
  const problems = {
    name: form.name.trim().length < 2 ? "Enter your full name." : "",
    phone: phoneOk ? "" : "Enter a valid 10-digit mobile number.",
    phone2: form.phone2 && form.phone2.replace(/\D/g, "").slice(-10) === form.phone.replace(/\D/g, "").slice(-10) ? "" : "The two numbers must match.",
    email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim()) ? "" : "Enter a valid email address.",
    consent: form.consent ? "" : "Please tick the box to continue.",
  };
  const firstProblem = Object.values(problems).find(Boolean) ?? "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (firstProblem) return setError(firstProblem);
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/public/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ref, commit: true, budget: true, name: form.name, phone: form.phone, phone2: form.phone2, email: form.email, whatsappConsent: form.consent, consentText: PROGRAM.consentText }),
      });
      const r = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string };
      if (r.code === "closed") { setOffer((o) => ({ endsAt: Date.now() + o.offset - 1, offset: o.offset })); return; } // deadline passed while filling the form
      if (!res.ok || !r.ok) return setError(r.error ?? "Something went wrong. Please try again.");
      setStep("done");
    } catch {
      setError("Network problem. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const bar = countdown ? (
    <div className={s.bar} role="timer" aria-label={`Offer expires in ${countdown}`}><Clock /> OFFER EXPIRES IN <b>{countdown}</b></div>
  ) : null;
  const head = <div ref={topRef} tabIndex={-1} style={{ outline: "none" }} />;

  // ── Offer ended: the deadline is real, so applications are closed too ──
  if (closed && step !== "done") {
    return (
      <main className={s.page}>
        <div className={`${s.wrap} ${s.center}`}>
          {head}
          <h1 className={s.q}>This offer has ended</h1>
          <p>The free batch closed when the timer reached zero. Ask {who === PROGRAM.teamName ? "us" : who} about the next batch.</p>
        </div>
      </main>
    );
  }

  // ── Questions ──
  if (step === "q0" || step === "q1") {
    const i = step === "q0" ? 0 : 1;
    const question = q(i as 0 | 1);
    return (
      <main className={s.page}>
        {bar}
        <div className={`${s.wrap} ${s.center} ${s.mid}`}>
          {head}
          <div className={s.progress} role="img" aria-label={`Question ${i + 1} of 2`}>
            <i className={i === 0 ? s.on : s.done} /><i className={i === 1 ? s.on : ""} />
          </div>
          <div className={s.eyebrow}>ELIGIBILITY CHECK · {i + 1} OF 2</div>
          <h1 className={s.q}>{question.title}</h1>
          <p className={s.hint}>{question.hint}</p>
          <div className={s.choices} role="group" aria-label={question.title}>
            <button className={`${s.choice} ${s.yes}`} onClick={() => answer(i as 0 | 1, true)}><Check size={22} /> {question.yes}</button>
            <button className={s.choice} onClick={() => answer(i as 0 | 1, false)}><Cross size={22} /> {question.no}</button>
          </div>
        </div>
      </main>
    );
  }

  // ── Not a fit ──
  if (step === "notfit") {
    return (
      <main className={s.page}>
        <div className={`${s.wrap} ${s.center}`}>
          {head}
          <h1 className={s.q}>{PROGRAM.notFitTitle}</h1>
          <p>{PROGRAM.notFitBody}</p>
          <button className={s.link} onClick={() => setStep("landing")}>Back to the start</button>
        </div>
      </main>
    );
  }

  // ── Done ──
  if (step === "done") {
    return (
      <main className={s.page}>
        <div className={`${s.wrap} ${s.center}`}>
          {head}
          <div className={s.emoji} aria-hidden="true">✅</div>
          <h1 className={s.q}>{PROGRAM.successTitle}</h1>
          <p role="status">{PROGRAM.successBody}</p>
          <p style={{ color: "#6f6d90", fontSize: "0.85rem" }}>We'll use the number ending {form.phone.replace(/\D/g, "").slice(-4)}.</p>
        </div>
      </main>
    );
  }

  // ── Application form ──
  if (step === "form") {
    const show = (k: keyof typeof problems) => (touched && problems[k] ? problems[k] : "");
    return (
      <main className={s.page}>
        {bar}
        <div className={`${s.wrap} ${s.narrow}`}>
          {head}
          <span className={s.qualified}><Shield /> You're Qualified! Claim Your Free Trial</span>
          <h1 className={s.q} style={{ fontSize: "clamp(1.8rem, 6vw, 2.4rem)" }}>{PROGRAM.formTitle}</h1>
          <p className={s.hint}>Enter your details below. <b style={{ color: "#c9c7de" }}>{who === PROGRAM.teamName ? "Our team" : who}</b> will call you to qualify and create your account.</p>
          <form className={s.form} onSubmit={submit} noValidate aria-busy={busy}>
            <div className={s.field}>
              <label htmlFor="su-name">Full Name <em>*</em></label>
              <input id="su-name" className={s.input} placeholder="e.g. Rahul Sharma" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" aria-invalid={!!show("name")} aria-describedby="su-name-e" required />
              {show("name") ? <p id="su-name-e" className={s.error} style={{ textAlign: "left" }}>{show("name")}</p> : null}
            </div>
            <div className={s.field}>
              <label htmlFor="su-phone">Phone Number <em>*</em></label>
              <input id="su-phone" className={s.input} placeholder="e.g. 9876543210" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" aria-invalid={!!show("phone")} aria-describedby="su-phone-h" required />
              <p id="su-phone-h" className={s.help} style={show("phone") ? { color: "#f87171" } : undefined}>{show("phone") || "We'll call you to confirm your seat for the next batch."}</p>
            </div>
            <div className={s.field}>
              <label htmlFor="su-phone2">Confirm Phone Number <em>*</em></label>
              <input id="su-phone2" className={s.input} placeholder="Re-enter your phone number" inputMode="tel" value={form.phone2} onChange={(e) => setForm({ ...form, phone2: e.target.value })} autoComplete="off" aria-invalid={!!show("phone2")} required />
              {show("phone2") ? <p className={s.error} style={{ textAlign: "left" }}>{show("phone2")}</p> : null}
            </div>
            <div className={s.field}>
              <label htmlFor="su-email">Email Address <em>*</em></label>
              <input id="su-email" className={s.input} type="email" placeholder="e.g. rahul@gmail.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" aria-invalid={!!show("email")} required />
              {show("email") ? <p className={s.error} style={{ textAlign: "left" }}>{show("email")}</p> : null}
            </div>
            <label className={s.consent}>
              <input type="checkbox" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} />
              <span>{PROGRAM.consentText}</span>
            </label>
            {error ? <p className={s.error} role="alert">{error}</p> : null}
            <button className={s.btn} type="submit" disabled={busy}>{busy ? "Submitting…" : <>Submit My Application <Arrow /></>}</button>
            <p style={{ textAlign: "center", color: "#4f4d6d", fontSize: "0.7rem", margin: 0 }}>{PROGRAM.fineprint}</p>
          </form>
        </div>
      </main>
    );
  }

  // ── Landing ──
  const h = PROGRAM.headline;
  const DAY_CLASS = [s.d0, s.d1, s.d2];
  return (
    <main className={s.page}>
      {bar}
      <div className={s.wrap}>
        {head}
        <div className={s.invite}><span className={s.avatar} aria-hidden="true">👋</span> Personal invite from {inviter ?? PROGRAM.teamName}</div>
        <span className={s.pill}>✦ {PROGRAM.badge}</span>
        <h1 className={s.h1}>{h.plain}<span className={s.accent}>{h.accent}</span><span className={s.rest}>{h.rest}</span></h1>
        <Intro text={PROGRAM.intro} />

        {PROGRAM.stats.length ? (
          <div className={s.stats}>{PROGRAM.stats.map((x) => <div key={x.label} className={s.stat}><b>{x.value}</b><span>{x.label}</span></div>)}</div>
        ) : null}

        <section className={s.card} aria-label="What you get">
          <div className={s.cardHead}><span>{PROGRAM.stackTitle}</span><span>Market Value</span></div>
          {PROGRAM.stack.map((item, i) => (
            <div key={item.title} className={s.row}>
              <div className={s.ico}>{ICONS[i % ICONS.length]}</div>
              <div className={s.rowText}><b>{item.title}</b><span>{item.detail}</span></div>
              <div className={s.price}><s>{inr(item.value)}</s><span>FREE</span></div>
            </div>
          ))}
          <div className={s.total}>
            <div><b>Total Value</b><small>Everything above — yours free for 15 days</small></div>
            <div className={s.big}><s>{inr(stackTotal())}</s><span>₹0</span></div>
          </div>
        </section>

        <section className={`${s.card} ${s.journeyCard}`} aria-label="Your 15-day journey">
          <div className={s.title}>YOUR 15-DAY AGENCY LAUNCH JOURNEY</div>
          <div className={s.journey}>
            {PROGRAM.journey.map((j, i) => <div key={j.day}><span className={`${s.day} ${DAY_CLASS[i % 3]}`}>{j.day}</span><b>{j.title}</b>{j.detail}</div>)}
          </div>
        </section>

        {PROGRAM.testimonials.length ? (
          <div className={s.quotes}>
            {PROGRAM.testimonials.map((t) => (
              <figure key={t.name} className={s.quote}>
                <div className={s.stars} aria-label="5 out of 5 stars">★★★★★</div>
                <blockquote>“{t.quote}”</blockquote>
                <figcaption className={s.who}><span className={s.avatarS} aria-hidden="true">{t.name.charAt(0)}</span><span><b>{t.name}</b> — {t.place}</span></figcaption>
              </figure>
            ))}
          </div>
        ) : null}

        <section className={s.warn} aria-label="Who this is for">
          <h3><span className={s.warnIco}><Warn /></span>{PROGRAM.notForTitle}</h3>
          <ul>
            {PROGRAM.notFor.map((x) => <li key={x}><span className={s.x}><Cross size={15} /></span>{x}</li>)}
            <li className={s.yes}><span className={s.ok}><Check size={15} /></span>{PROGRAM.notForYes}</li>
          </ul>
        </section>

        <section className={s.cta}>
          {countdown ? <div className={s.timer}><Clock /> Offer expires in {countdown}</div> : null}
          <h2>Ready to launch your agency?</h2>
          <p className={s.sub}>Answer 2 quick questions to confirm you're the right fit.</p>
          <button className={s.btn} onClick={() => setStep("q0")}><Flame size={18} /> Yes, I Want to Qualify — Check Me Now <Arrow /></button>
          <p className={s.fine}>No payment required. No spam. 2 questions only.</p>
        </section>
      </div>
    </main>
  );
}

export default function SignupPage() {
  return <Suspense fallback={null}><Signup /></Suspense>;
}
