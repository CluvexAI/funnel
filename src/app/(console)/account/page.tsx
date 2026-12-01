"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clientLoginPath } from "@/components/auth/account-menu";
import { QrCode } from "@/components/auth/qr-code";
import { purgeBrowserData } from "@/lib/browser-reset";
import { Field, toast } from "@/components/pipeline/ui";
import { KycCard, KycReviewCard } from "./kyc";
import { VerifyEmailCard } from "./verify-email";

interface Me { id: string; kind: "admin" | "reseller" | "client"; email: string; name: string; totpEnabled: boolean; mustChangePassword: boolean; portalId?: string | null; mustSetUpTwoStep: boolean; twoStepRequired: boolean; mustVerifyEmail?: boolean; emailVerified?: boolean }
interface AdminUser extends Me { status: "active" | "disabled"; resellerId: string | null; portalId: string | null; lastLoginAt: number | null }

async function call(url: string, body?: object): Promise<{ ok: boolean; [k: string]: unknown }> {
  const res = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  return res.json().catch(() => ({ ok: false, error: "Something went wrong." }));
}

export default function AccountPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [enforced, setEnforced] = useState(true);
  const [users, setUsers] = useState<AdminUser[]>([]);

  const load = useCallback(async () => {
    const r = await call("/api/auth/me");
    setMe((r.user as Me | null) ?? null);
    setEnforced(r.enforced === true);
    if ((r.user as Me | null)?.kind === "admin") {
      const u = await call("/api/admin/users");
      if (u.ok) setUsers(u.users as AdminUser[]);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const signOut = async () => {
    // A white-label client goes back to its own login page; everyone else to the general sign-in, as before.
    const own = me?.kind === "reseller" ? await clientLoginPath() : null;
    await call("/api/auth/logout", {});
    try { window.localStorage.removeItem("cluvex:reselling-v1"); } catch { /* ignore */ }
    if (own) purgeBrowserData();
    window.location.assign(own ?? "/login");
  };

  const openPortal = async () => {
    const r = await call("/api/auth/portal-session", {});
    if (r.ok && typeof r.slug === "string") window.location.assign(`/p/${r.slug}`);
    else toast(String(r.error ?? "Could not open your portal."), "error");
  };

  if (!me) {
    return (
      <div className="card" style={{ maxWidth: 520 }}>
        <h1 className="page-title">Account</h1>
        <p className="page-subtitle">
          {enforced ? "Sign in to manage your account." : "Sign-in is not switched on yet. Create the first admin to turn it on."}
        </p>
        <a className="btn-primary" style={{ display: "inline-block", marginTop: "1rem", fontSize: "0.85rem" }} href={enforced ? "/login" : "/admin/login"}>{enforced ? "Sign in" : "Create the first admin"}</a>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem", maxWidth: 820 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Account</h1>
          <p className="page-subtitle">{me.name} · {me.email} · {me.kind}</p>
        </div>
        <button className="btn-secondary" style={{ fontSize: "0.8rem" }} onClick={signOut}>Sign out</button>
      </div>

      {me.kind === "client" && me.portalId && !me.mustChangePassword ? (
        <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
          <div><b>Your portal</b><p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: 0 }}>Open your workspace; you’re already signed in, so there’s no access code to enter.</p></div>
          <button className="btn-primary" style={{ fontSize: "0.85rem" }} onClick={openPortal}>Open my portal</button>
        </div>
      ) : null}

      {me.mustChangePassword ? (
        <div className="card" role="status" style={{ borderColor: "var(--border-accent)" }}>
          You are using a temporary password. Choose your own below to continue.
        </div>
      ) : null}

      {me.mustVerifyEmail ? <VerifyEmailCard email={me.email} onDone={load} /> : null}

      {me.mustSetUpTwoStep ? (
        <div className="card" role="alert" style={{ borderColor: "var(--border-accent)" }}>
          <b>Turn on two-step sign-in to continue.</b> Admin accounts must use it. Scan the code below with an authenticator app, enter the 6-digit code, and
          the rest of the console unlocks.
        </div>
      ) : null}

      <PasswordCard onDone={load} />
      <TotpCard me={me} onChange={load} />
      {me.kind === "reseller" ? <KycCard /> : null}
      {me.kind === "admin" ? <KycReviewCard /> : null}
      {me.kind === "admin" ? <UsersCard users={users} meId={me.id} reload={load} /> : null}
    </div>
  );
}

function PasswordCard({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await call("/api/auth/password", { current, next });
    if (!r.ok) return toast(String(r.error), "error");
    toast("Password changed. Other devices were signed out.", "success");
    setCurrent(""); setNext("");
    onDone();
    if (window.location.pathname === "/account") window.location.reload();
  };
  return (
    <form onSubmit={submit} className="card" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>Password</h3>
      <Field label="Current password" htmlFor="pw-current"><input id="pw-current" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
      <Field label="New password" htmlFor="pw-next" hint="At least 10 characters. A passphrase works well."><input id="pw-next" className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></Field>
      <div><button className="btn-primary" type="submit" style={{ fontSize: "0.8rem" }}>Change password</button></div>
    </form>
  );
}

function TotpCard({ me, onChange }: { me: Me; onChange: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const autoStarted = useRef(false);

  const begin = async () => {
    const r = await call("/api/auth/totp", { action: "begin" });
    if (!r.ok) return toast(String(r.error), "error");
    setSetup({ secret: String(r.secret), uri: String(r.uri) });
  };
  // An admin who still has to enrol goes straight to the QR code instead of having to find the button.
  useEffect(() => {
    if (me.mustSetUpTwoStep && !setup && !recovery && !autoStarted.current) {
      autoStarted.current = true;
      void begin();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.mustSetUpTwoStep]);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await call("/api/auth/totp", { action: "confirm", code });
    if (!r.ok) return toast(String(r.error), "error");
    setRecovery(r.recoveryCodes as string[]); setSetup(null); setCode("");
    onChange();
  };
  const disable = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await call("/api/auth/totp", { action: "disable", password, code });
    if (!r.ok) return toast(String(r.error), "error");
    toast("Two-step sign-in turned off.", "info");
    setPassword(""); setCode(""); onChange();
  };

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>Two-step sign-in (authenticator app)</h3>

      {recovery ? (
        <div role="status">
          <p style={{ fontSize: "0.8rem", marginBottom: "0.5rem" }}>Two-step sign-in is on. Save these recovery codes somewhere safe. Each works once and they are not shown again.</p>
          <pre style={{ fontSize: "0.85rem", background: "var(--bg-hover)", padding: "0.75rem", borderRadius: "var(--radius-md)", columns: 2 }}>{recovery.join("\n")}</pre>
          <button className="btn-secondary" style={{ fontSize: "0.78rem", marginTop: "0.5rem" }} onClick={() => { setRecovery(null); if (me.kind === "admin") window.location.assign("/"); }}>I saved them</button>
        </div>
      ) : me.totpEnabled && me.twoStepRequired ? (
        <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
          On, and required for admin accounts, so it can’t be turned off here. If you lose your authenticator, sign in with a recovery code, or ask another admin to reset it.
        </p>
      ) : me.totpEnabled ? (
        <form onSubmit={disable} style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>On. To turn it off, confirm your password and a current code.</p>
          <input className="input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          <input className="input" placeholder="6-digit code or recovery code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" required />
          <div><button className="btn-secondary" type="submit" style={{ fontSize: "0.8rem" }}>Turn off</button></div>
        </form>
      ) : setup ? (
        <form onSubmit={confirm} style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>Open your authenticator app (Google Authenticator, Authy, 1Password…), scan this code, then enter the 6-digit code it shows.</p>
          <QrCode value={setup.uri} size={196} label="QR code for your authenticator app" />
          <p style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Can’t scan? Choose “enter a setup key” in the app and type:</p>
          <code style={{ fontSize: "0.95rem", letterSpacing: "0.08em", wordBreak: "break-all", background: "var(--bg-hover)", padding: "0.6rem", borderRadius: "var(--radius-md)" }}>{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          <a href={setup.uri} style={{ fontSize: "0.75rem", color: "var(--accent-light)" }}>On this phone? Open in authenticator app</a>
          <input className="input" inputMode="numeric" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" required />
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button className="btn-primary" type="submit" style={{ fontSize: "0.8rem" }}>Turn on</button>
            <button className="btn-ghost" type="button" style={{ fontSize: "0.8rem" }} onClick={() => setSetup(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>Off. Add a second step so a stolen password alone can’t open your account.{me.kind === "admin" ? " Strongly recommended for admins." : ""}</p>
          <div><button className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={begin}>Set up</button></div>
        </>
      )}
    </div>
  );
}

function UsersCard({ users, meId, reload }: { users: AdminUser[]; meId: string; reload: () => void }) {
  const [form, setForm] = useState({ kind: "reseller", email: "", name: "", resellerId: "", portalId: "" });
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await call("/api/admin/users", form);
    if (!r.ok) return toast(String(r.error), "error");
    setIssued({ email: form.email, password: String(r.temporaryPassword) });
    setForm({ ...form, email: "", name: "" });
    reload();
  };
  const act = async (u: AdminUser, action: string, label: string) => {
    const r = await call(`/api/admin/users/${u.id}`, { action });
    if (!r.ok) return toast(String(r.error), "error");
    if (r.temporaryPassword) setIssued({ email: u.email, password: String(r.temporaryPassword) });
    else toast(`${u.email}: ${label}.`, "success");
    reload();
  };

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>People with access</h3>

      {issued ? (
        <div role="status" style={{ border: "1px solid var(--border-accent)", borderRadius: "var(--radius-md)", padding: "0.75rem", fontSize: "0.8rem" }}>
          Temporary password for <b>{issued.email}</b>: <code style={{ fontSize: "0.95rem" }}>{issued.password}</code>
          <div style={{ color: "var(--text-muted)", marginTop: "0.25rem" }}>Shown once. They must choose their own password at first sign-in.</div>
          <button className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={() => setIssued(null)}>Dismiss</button>
        </div>
      ) : null}

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
          <thead>
            <tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.68rem", textTransform: "uppercase" }}>
              <th style={{ padding: "0.4rem 0.6rem" }}>Person</th><th style={{ padding: "0.4rem 0.6rem" }}>Role</th>
              <th style={{ padding: "0.4rem 0.6rem" }}>2-step</th><th style={{ padding: "0.4rem 0.6rem" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={{ borderTop: "1px solid var(--border)", opacity: u.status === "disabled" ? 0.55 : 1 }}>
                <td style={{ padding: "0.5rem 0.6rem" }}><div style={{ fontWeight: 600 }}>{u.name}</div><div style={{ color: "var(--text-muted)", fontSize: "0.7rem" }}>{u.email}</div></td>
                <td style={{ padding: "0.5rem 0.6rem" }}>{u.kind}{u.resellerId ? ` · ${u.resellerId}` : ""}{u.portalId ? ` · ${u.portalId}` : ""}</td>
                <td style={{ padding: "0.5rem 0.6rem" }}>{u.totpEnabled ? "on" : "off"}</td>
                <td style={{ padding: "0.5rem 0.6rem" }}>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    <button className="btn-secondary" style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem" }} onClick={() => act(u, "reset-password", "password reset")}>Reset password</button>
                    {u.totpEnabled ? <button className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem" }} onClick={() => act(u, "reset-totp", "two-step cleared")}>Reset 2-step</button> : null}
                    {u.id !== meId ? (
                      <button className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem" }} onClick={() => act(u, u.status === "active" ? "disable" : "enable", u.status === "active" ? "disabled" : "re-enabled")}>
                        {u.status === "active" ? "Disable" : "Enable"}
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={create} style={{ display: "grid", gap: "0.5rem", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", alignItems: "end" }}>
        <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="Role">
          <option value="reseller">Reseller</option><option value="client">Client</option><option value="admin">Admin</option>
        </select>
        <input className="input" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input className="input" type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        {form.kind === "reseller" ? <input className="input" placeholder="Reseller id (e.g. rs-root)" value={form.resellerId} onChange={(e) => setForm({ ...form, resellerId: e.target.value })} required /> : null}
        {form.kind === "client" ? <input className="input" placeholder="Client portal id" value={form.portalId} onChange={(e) => setForm({ ...form, portalId: e.target.value })} required /> : null}
        <button className="btn-primary" type="submit" style={{ fontSize: "0.8rem" }}>+ Add person</button>
      </form>
    </div>
  );
}
