"use client";

import { useState } from "react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/forgot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      const r = await res.json().catch(() => ({ ok: false, error: "Something went wrong." }));
      if (r.ok) setMessage(String(r.message)); else setError(String(r.error));
    } finally { setBusy(false); }
  };

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "1.5rem" }}>
      <form onSubmit={submit} className="card" style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: "0.9rem" }} aria-busy={busy}>
        <div>
          <h1 className="page-title" style={{ fontSize: "1.25rem" }}>Forgot your password?</h1>
          <p className="page-subtitle" style={{ fontSize: "0.8rem" }}>Enter your account email and we’ll send you a link to choose a new one.</p>
        </div>
        {message ? (
          <div role="status" style={{ fontSize: "0.85rem" }}>{message}</div>
        ) : (
          <>
            <input className="input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
            {error ? <div role="alert" style={{ fontSize: "0.8rem", color: "var(--danger, #f87171)" }}>{error}</div> : null}
            <button className="btn-primary" type="submit" disabled={busy} style={{ fontSize: "0.85rem" }}>{busy ? "Please wait…" : "Email me a reset link"}</button>
          </>
        )}
        <a href="/admin/login" style={{ fontSize: "0.78rem", color: "var(--accent-light)" }}>Back to sign in</a>
      </form>
    </main>
  );
}
