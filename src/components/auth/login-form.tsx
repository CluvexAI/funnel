"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CodeInput } from "@/components/auth/code-input";
import "@/app/login/login.css";

// email  = resellers type their email; otp = the 6-digit code we mailed; password = admins (password + authenticator).
// admincode = the 6-digit code emailed to an admin after the password (two-step admin sign-in).
type Step = "loading" | "signedin" | "setup" | "email" | "otp" | "password" | "mfa" | "admincode";

const HOME: Record<string, string> = { admin: "/control", reseller: "/", client: "/account" };

async function post(url: string, body: object): Promise<{ ok: boolean; [k: string]: unknown }> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ ok: false, error: "Something went wrong." }));
}

/**
 * Two sign-in pages share this form: `/login` and `/reseller/login` (email + code, no admin option) and
 * `/admin/login` (`adminOnly`: password, then a code emailed to the admin or their authenticator, plus first-admin setup on a fresh install).
 */
export function LoginForm({ resellerOnly = false, adminOnly = false }: { resellerOnly?: boolean; adminOnly?: boolean }) {
  const home: Step = adminOnly ? "password" : "email";
  const params = useSearchParams();
  const [step, setStep] = useState<Step>("loading");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState("");
  const [current, setCurrent] = useState<{ kind: string; email: string } | null>(null);
  const [sentTo, setSentTo] = useState("");

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((me: { setupNeeded?: boolean; user?: { kind: string; email: string } | null }) => {
        // Already signed in on this browser: say so instead of silently jumping to another page.
        // The reseller page only recognises a reseller session; an admin or client session there is ignored (they use their own pages).
        if (me.user && (!resellerOnly || me.user.kind === "reseller")) { setCurrent(me.user); setStep("signedin"); return; }
        setStep(adminOnly ? (me.setupNeeded ? "setup" : "password") : "email");
      })
      .catch(() => setStep(home));
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const finish = (kind: string) => {
    // The reselling store caches the last database in this browser; never carry one person's into another's session.
    try { window.localStorage.removeItem("cluvex:reselling-v1"); } catch { /* ignore */ }
    const next = params.get("next");
    // A relative address on this site only (never another site), so a reseller coming from an offer page goes back to it after signing in.
    const safe = next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "";
    window.location.assign((kind === "admin" || kind === "reseller") && safe ? safe : HOME[kind] ?? "/");
  };

  const sendCode = async (): Promise<boolean> => {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const r = await post("/api/auth/otp/request", { email });
      if (!r.ok) { setError(String(r.error ?? "Could not send the code.")); return false; }
      setCooldown(60);
      return true;
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await post("/api/auth/otp/verify", { email, code: value, remember });
      if (!r.ok) { setOtp(""); setError(String(r.error ?? "That code isn't right.")); return; }
      if (r.step === "mfa") { setMfaToken(String(r.mfaToken)); setCode(""); setStep("mfa"); return; }
      finish((r.user as { kind: string }).kind);
    } finally {
      setBusy(false);
    }
  };

  const toAdminCode = (r: Record<string, unknown>) => { setMfaToken(String(r.mfaToken)); setSentTo(String(r.sentTo ?? "")); setOtp(""); setNotice(""); setCooldown(60); setStep("admincode"); };

  const verifyAdminCode = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await post("/api/auth/admin-otp", { mfaToken, code: value, remember });
      if (!r.ok) {
        setOtp("");
        if (r.code === "mfa_expired") { setStep(home); setPassword(""); }
        setError(String(r.error ?? "That code isn't right."));
        return;
      }
      finish((r.user as { kind: string }).kind);
    } finally {
      setBusy(false);
    }
  };

  const resendAdminCode = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await post("/api/auth/admin-otp", { mfaToken, resend: true });
      if (!r.ok) {
        if (r.code === "mfa_expired") { setStep(home); setPassword(""); }
        setError(String(r.error ?? "Could not send a new code."));
        return;
      }
      toAdminCode(r);
      setNotice("A new code is on its way.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === "email") {
      if (await sendCode()) { setOtp(""); setStep("otp"); }
      return;
    }
    if (step === "otp") {
      if (otp.length === 6) await verifyCode(otp);
      return;
    }
    if (step === "admincode") {
      if (otp.length === 6) await verifyAdminCode(otp);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (step === "setup") {
        const r = await post("/api/auth/bootstrap", { email, name, password, token });
        if (!r.ok) return setError(String(r.error ?? "Could not create the admin."));
        return finish("admin");
      }
      if (step === "password") {
        const r = await post("/api/auth/login", { email, password, remember });
        if (!r.ok) return setError(String(r.error ?? "Sign-in failed."));
        if (r.step === "mfa") { setMfaToken(String(r.mfaToken)); setCode(""); setStep("mfa"); return; }
        if (r.step === "email-code") { toAdminCode(r); return; }
        return finish((r.user as { kind: string }).kind);
      }
      const r = await post("/api/auth/mfa", { mfaToken, code, remember });
      if (!r.ok) {
        if (r.code === "mfa_expired") { setStep(home); setPassword(""); }
        return setError(String(r.error ?? "That code isn't right."));
      }
      finish((r.user as { kind: string }).kind);
    } finally {
      setBusy(false);
    }
  };

  const title =
    step === "setup" ? "Create the first admin"
    : step === "signedin" ? "You are signed in"
    : step === "mfa" ? "Two-step verification"
    : step === "otp" || step === "admincode" ? "Check your email"
    : step === "email" ? (resellerOnly ? "Reseller sign in" : "Log in or Sign up")
    : step === "password" ? "Admin sign in"
    // "loading": the page is still asking who is signed in. Show the title of THIS page, never another one's.
    : adminOnly ? "Admin sign in" : "Reseller sign in";
  const subtitle =
    step === "setup" ? "No accounts exist yet. This account will manage everything."
    : step === "mfa" ? "Enter the 6-digit code from your authenticator app, or a recovery code."
    : step === "otp" ? ""
    : step === "admincode" ? `Two-step verification: enter the 6-digit code we emailed to ${sentTo || "you"}.`
    : step === "email" || step === "loading" ? (adminOnly ? "Cluvex console" : "Enter your email and we'll send you a sign-in code.")
    : "Cluvex console";

  return (
    <main className="lg-page">
      <div className="lg-logo" aria-label="Dashboard">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/login-logo.png" width={56} height={56} alt="" style={{ objectFit: "contain" }} />
        <span className="lg-logo-word">Dashboard</span>
      </div>

      <form onSubmit={submit} className="lg-card" aria-busy={busy}>
        <h1 className="lg-title">{title}</h1>
        {step === "otp" ? (
          <p className="lg-sub">Code sent to <b>{email}</b>{" "}<button type="button" className="lg-link" onClick={() => { setStep("email"); setOtp(""); setError(""); setNotice(""); }}>Edit</button></p>
        ) : subtitle ? <p className="lg-sub">{subtitle}</p> : null}

        {step === "loading" ? <p className="lg-note">Loading…</p> : null}

        {step === "signedin" && current ? (
          <>
            <p className="lg-sub">Signed in as <b>{current.email}</b> ({current.kind}).</p>
            <button type="button" className="lg-btn" onClick={() => finish(current.kind)}>Continue</button>
            <button
              type="button"
              className="lg-btn-alt"
              onClick={async () => {
                await post("/api/auth/logout", {});
                try { window.localStorage.removeItem("cluvex:reselling-v1"); } catch { /* ignore */ }
                setCurrent(null);
                setStep("email");
              }}
            >
              Sign out and use a different account
            </button>
          </>
        ) : null}

        {step === "email" ? (
          <>
            <div>
              <label className="lg-label" htmlFor="lg-email">Email</label>
              <input id="lg-email" className="lg-input" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
            </div>
            <label className="lg-check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed in on this device (14 days)</label>
          </>
        ) : null}

        {step === "otp" ? (
          <>
            <CodeInput value={otp} onChange={setOtp} onComplete={(c) => void verifyCode(c)} disabled={busy} />
            <div className="lg-row">
              <span className="lg-note" style={{ textAlign: "left" }}>Expires in 10 minutes</span>
              <button type="button" className="lg-link" disabled={cooldown > 0 || busy}
                onClick={async () => { if (await sendCode()) { setOtp(""); setNotice("If that email has an account, a new code is on its way."); } }}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </button>
            </div>
            {notice ? <div role="status" className="lg-note">{notice}</div> : null}
          </>
        ) : null}

        {step === "admincode" ? (
          <>
            <CodeInput value={otp} onChange={setOtp} onComplete={(c) => void verifyAdminCode(c)} disabled={busy} />
            <div className="lg-row">
              <span className="lg-note" style={{ textAlign: "left" }}>Expires in 10 minutes</span>
              <button type="button" className="lg-link" disabled={cooldown > 0 || busy} onClick={() => void resendAdminCode()}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </button>
            </div>
            {notice ? <div role="status" className="lg-note">{notice}</div> : null}
          </>
        ) : null}

        {step === "setup" || step === "password" ? (
          <>
            {step === "setup" ? <input className="lg-input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required /> : null}
            <input className="lg-input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
            <input className="lg-input" type="password" placeholder={step === "setup" ? "Password (10+ characters)" : "Password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={step === "setup" ? "new-password" : "current-password"} required />
            {step === "setup" ? (
              <input className="lg-input" type="password" placeholder="Setup token (ADMIN_BOOTSTRAP_TOKEN, if set)" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
            ) : (
              <label className="lg-check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed in on this device (14 days)</label>
            )}
          </>
        ) : null}

        {step === "mfa" ? (
          <input className="lg-input" inputMode="text" placeholder="123456 or recovery code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" required autoFocus />
        ) : null}

        {error ? <div role="alert" className="lg-error">{error}</div> : null}

        {step !== "loading" && step !== "signedin" ? (
          <button className="lg-btn" type="submit" disabled={busy || ((step === "otp" || step === "admincode") && otp.length !== 6)}>
            {busy ? "Please wait…" : step === "setup" ? "Create admin & sign in" : step === "mfa" ? "Verify" : step === "email" ? "Send sign-in code" : step === "otp" || step === "admincode" ? "Verify code" : "Sign in"}
          </button>
        ) : null}

        {step === "email" ? (
          <>
            <p className="lg-foot">Not a reseller yet? <a href="/signup">Apply</a></p>
          </>
        ) : null}
        {step === "password" ? (
          <>
            <p className="lg-foot"><a href="/forgot-password">Forgot password?</a></p>
            {adminOnly ? null : <button type="button" className="lg-btn-alt" onClick={() => { setStep("email"); setPassword(""); setError(""); }}>Back to email code sign-in</button>}
          </>
        ) : null}
        {step === "mfa" || step === "admincode" ? <button type="button" className="lg-btn-alt" onClick={() => { setStep(home); setPassword(""); setOtp(""); setError(""); setNotice(""); }}>Back</button> : null}
      </form>
    </main>
  );
}
