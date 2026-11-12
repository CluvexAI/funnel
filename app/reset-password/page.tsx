"use client";

import { useEffect, useState } from "react";

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState(false);

  // The token travels in the URL fragment, so it never reaches server logs or Referer headers.
  useEffect(() => {
    const t = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token") ?? "";
    // React runs this effect twice in development: the second pass finds the fragment already removed, so it must not overwrite the token.
    setToken((prev) => t || prev || "");
    if (t) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError("The two passwords don’t match.");
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, password }) });
      const r = await res.json().catch(() => ({ ok: false, error: "Something went wrong." }));
      if (r.ok) setFinished(true); else setError(String(r.error));
    } finally { setBusy(false); }
  };

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "1.5rem" }}>
      <form onSubmit={submit} className="card" style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: "0.9rem" }} aria-busy={busy}>
        <div>
          <h1 className="page-title" style={{ fontSize: "1.25rem" }}>Choose a new password</h1>
          <p className="page-subtitle" style={{ fontSize: "0.8rem" }}>You’ll be signed out everywhere else. Two-step sign-in, if you use it, stays on.</p>
        </div>
        {finished ? (
          <>
            <div role="status" style={{ fontSize: "0.85rem" }}>Password changed. You can sign in now.</div>
            <a className="btn-primary" href="/admin/login" style={{ fontSize: "0.85rem", textAlign: "center" }}>Sign in</a>
          </>
        ) : token === "" ? (
          <>
            <div role="alert" style={{ fontSize: "0.85rem" }}>This link is missing its token. Open the link from the email again, or request a new one.</div>
            <a href="/forgot-password" style={{ fontSize: "0.78rem", color: "var(--accent-light)" }}>Request a new link</a>
          </>
        ) : (
          <>
            <input className="input" type="password" placeholder="New password (10+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required autoFocus />
            <input className="input" type="password" placeholder="Repeat new password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required />
            {error ? <div role="alert" style={{ fontSize: "0.8rem", color: "var(--danger, #f87171)" }}>{error}</div> : null}
            <button className="btn-primary" type="submit" disabled={busy || token === null} style={{ fontSize: "0.85rem" }}>{busy ? "Please wait…" : "Change password"}</button>
          </>
        )}
      </form>
    </main>
  );
}
