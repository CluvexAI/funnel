// AI Ads Portal — Account Settings: your profile, and set / change the sign-in password.

"use client";

import { useEffect, useState } from "react";
import { Box, bareInput } from "./account-gate";
import { toast } from "@/components/pipeline/ui";

interface Profile {
  firstName: string; lastName: string; email: string; phone: string; hasPassword: boolean;
  business: { name: string; niche: string };
}

export function AccountSettings({ onBack }: { onBack: () => void }) {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/ai-ads/account", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ account?: Profile | null }>)
      .then((j) => alive && setProfile(j.account ?? null))
      .catch(() => alive && setProfile(null));
    return () => { alive = false; };
  }, []);

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (next.length < 8) return setError("New password must be at least 8 characters.");
    if (next !== confirm) return setError("The two new passwords don't match.");
    if (profile?.hasPassword && !current) return setError("Enter your current password.");
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/ai-ads/account", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "password", currentPassword: current, newPassword: next }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || j.ok === false) return setError(j.error ?? "Could not save the password.");
      setCurrent(""); setNext(""); setConfirm("");
      setProfile((p) => (p ? { ...p, hasPassword: true } : p));
      toast("Password saved", "success");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const row = (label: string, value: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.5rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.85rem" }}>
      <span style={{ color: "var(--text-muted)" }}>{label}</span>
      <span style={{ color: "var(--text-primary)", textAlign: "right" }}>{value || "—"}</span>
    </div>
  );

  return (
    <div style={{ maxWidth: 520, margin: "0 auto" }}>
      <button type="button" className="btn-ghost" id="ads-settings-back" onClick={onBack} style={{ fontSize: "0.8rem", marginBottom: "0.6rem" }}>← Back to AI Ads Portal</button>
      <h2 style={{ fontSize: "1.3rem", fontWeight: 600, margin: "0 0 1rem" }}>Account Settings</h2>

      {profile === undefined ? <div style={{ minHeight: "20vh" }} /> : null}
      {profile === null ? (
        <div className="card" style={{ padding: "1.1rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
          Your account isn&apos;t saved on the server yet. Open the <strong>Inserts</strong> tab once to save it, then come back here.
        </div>
      ) : null}

      {profile ? (
        <>
          <section className="card" style={{ padding: "1.1rem 1.25rem", marginBottom: "1rem" }}>
            <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: "0 0 0.4rem" }}>Profile</h3>
            {row("Name", `${profile.firstName} ${profile.lastName}`.trim())}
            {row("Email", profile.email)}
            {row("Phone", profile.phone)}
            {row("Business", profile.business.name)}
            {row("Niche", profile.business.niche)}
            <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0.7rem 0 0" }}>Edit business details, website and testimonial in the <strong>Inserts</strong> tab.</p>
          </section>

          <section className="card" style={{ padding: "1.1rem 1.25rem" }}>
            <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: "0 0 0.3rem" }}>{profile.hasPassword ? "Change password" : "Set a password"}</h3>
            {!profile.hasPassword ? (
              <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0 0 0.8rem", lineHeight: 1.5 }}>
                Your account has no password yet. Set one so you can log in again after signing out.
              </p>
            ) : null}
            <form onSubmit={savePassword} style={{ display: "flex", flexDirection: "column", gap: "0.7rem", marginTop: "0.6rem" }} noValidate>
              {profile.hasPassword ? (
                <Box id="ads-pw-current" label="Current password">
                  <input id="ads-pw-current" type="password" style={bareInput} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
                </Box>
              ) : null}
              <Box id="ads-pw-new" label="New password">
                <input id="ads-pw-new" type="password" style={bareInput} placeholder="At least 8 characters" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
              </Box>
              <Box id="ads-pw-confirm" label="Confirm new password">
                <input id="ads-pw-confirm" type="password" style={bareInput} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
              </Box>
              {error ? <div role="alert" style={{ fontSize: "0.78rem", color: "#EF4444", background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 10, padding: "0.5rem 0.75rem" }}>{error}</div> : null}
              <button type="submit" className="btn-primary" id="ads-pw-save" disabled={busy} style={{ alignSelf: "flex-start", padding: "0.7rem 1.6rem" }}>{busy ? "Saving…" : "Save password"}</button>
            </form>
          </section>
        </>
      ) : null}
    </div>
  );
}
