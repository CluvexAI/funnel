"use client";

import { useState } from "react";
import { DataTable, PageHead, StatusBadge, api, td, tdStrong, useApi } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import { confirmDialog } from "@/components/ui/dialogs";

interface User { id: string; kind: "admin" | "reseller" | "client"; email: string; name: string; status: "active" | "disabled"; totpEnabled: boolean; mustChangePassword: boolean }

/** Admin > Admin users: everyone who can sign in to this Admin Dashboard, and a form to add another admin. A new admin gets a temporary
 *  password (shown here once), chooses their own at first sign-in, and signs in in two steps: password, then a code emailed to them. */
export function AdminsScreen() {
  const list = useApi<{ users: User[] }>("/api/admin/users");
  const me = useApi<{ user: { id: string } | null }>("/api/auth/me");
  const [form, setForm] = useState({ name: "", email: "" });
  const [busy, setBusy] = useState("");
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const admins = (list.data?.users ?? []).filter((u) => u.kind === "admin");
  const meId = me.data?.user?.id ?? "";

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("add");
    const r = await api("/api/admin/users", { kind: "admin", name: form.name.trim(), email: form.email.trim() });
    setBusy("");
    if (!r.ok) return toast(String(r.error ?? "Could not add the admin."), "error");
    setIssued({ email: form.email.trim(), password: String(r.temporaryPassword) });
    setForm({ name: "", email: "" });
    list.reload();
  };

  const act = async (u: User, action: string, okText: string) => {
    if (action === "disable" && !(await confirmDialog(`Disable ${u.email}? They are signed out everywhere and can't sign in until enabled again.`))) return;
    setBusy(`${u.id}:${action}`);
    const r = await api(`/api/admin/users/${u.id}`, { action });
    setBusy("");
    if (!r.ok) return toast(String(r.error ?? "That didn't work."), "error");
    if (r.temporaryPassword) setIssued({ email: u.email, password: String(r.temporaryPassword) });
    else toast(`${u.email}: ${okText}.`, "success");
    list.reload();
  };

  const small = { fontSize: "0.72rem", padding: "0.25rem 0.6rem" } as const;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <PageHead title="Admin users" subtitle="Everyone who can sign in to this Admin Dashboard. Admins sign in with their password, then a code sent to their email." />

      {issued ? (
        <div role="status" className="card" style={{ border: "1px solid var(--border-accent)", fontSize: "0.85rem", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          <div>Temporary password for <b>{issued.email}</b>: <code style={{ fontSize: "1rem", userSelect: "all" }}>{issued.password}</code></div>
          <div style={{ color: "var(--text-muted)" }}>Shown once: copy it now and give it to them privately. They sign in at /admin/login, choose their own password, and get a sign-in code by email each time.</div>
          <div><button className="btn-ghost" style={small} onClick={() => setIssued(null)}>Dismiss</button></div>
        </div>
      ) : null}

      <form onSubmit={add} className="card" style={{ display: "grid", gap: "0.6rem", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", alignItems: "end" }}>
        <div style={{ gridColumn: "1 / -1", fontWeight: 700, fontSize: "0.9rem" }}>Add an admin</div>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.78rem" }}>Name
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={100} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.78rem" }}>Email
          <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required maxLength={200} />
        </label>
        <button className="btn-primary" type="submit" disabled={busy === "add"}>{busy === "add" ? "Adding…" : "+ Add admin"}</button>
        <div style={{ gridColumn: "1 / -1", fontSize: "0.75rem", color: "var(--text-muted)" }}>An admin can do everything in this dashboard, including adding and disabling other admins.</div>
      </form>

      {list.error ? <p role="alert" style={{ color: "var(--danger, #ef4444)" }}>{list.error}</p> : null}
      <DataTable head={["Admin", "Status", "Sign-in", "Actions"]} empty={list.loading ? "Loading…" : "No admins yet."}>
        {admins.map((u) => (
          <tr key={u.id} style={{ opacity: u.status === "disabled" ? 0.6 : 1 }}>
            <td style={tdStrong}>{u.name}{u.id === meId ? <span style={{ color: "var(--text-muted)", fontWeight: 400 }}> (you)</span> : null}<div style={{ color: "var(--text-muted)", fontWeight: 400, fontSize: "0.75rem" }}>{u.email}</div></td>
            <td style={td}><StatusBadge value={u.status} /></td>
            <td style={td}>{u.mustChangePassword ? "Not signed in yet" : u.totpEnabled ? "Password + authenticator" : "Password + email code"}</td>
            <td style={td}>
              <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                <button className="btn-secondary" style={small} disabled={!!busy} onClick={() => act(u, "reset-password", "password reset")}>Reset password</button>
                {u.totpEnabled ? <button className="btn-ghost" style={small} disabled={!!busy} onClick={() => act(u, "reset-totp", "authenticator removed")}>Remove authenticator</button> : null}
                {u.id !== meId ? (
                  <button className="btn-ghost" style={small} disabled={!!busy} onClick={() => act(u, u.status === "active" ? "disable" : "enable", u.status === "active" ? "disabled" : "enabled")}>
                    {u.status === "active" ? "Disable" : "Enable"}
                  </button>
                ) : null}
              </div>
            </td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
