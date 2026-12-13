"use client";

// Social Media app > Settings > Social accounts: the connected accounts with their status, type, days left on the connection and the "Sync posts" switch,
// platform filter tabs, and the account groups (named sets of accounts used in the composer).

import { useState } from "react";
import { PLATFORMS, platformInfo, type PlatformKey } from "@/lib/social/shared";
import { api } from "./api";
import { useSocial } from "./context";
import { PlatformDot, card, input, muted } from "./ui";
import { confirmDialog } from "@/components/ui/dialogs";

export function SocialSettings() {
  const { brand, accounts, groups, reload, openConnect, loading } = useSocial();
  const [filter, setFilter] = useState<PlatformKey | "all">("all");
  const [error, setError] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupIds, setGroupIds] = useState<string[]>([]);

  const shown = accounts.filter((a) => filter === "all" || a.platform === filter);
  const present = PLATFORMS.filter((p) => accounts.some((a) => a.platform === p.key));

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    const r = await fn();
    if (!r.ok) setError(r.error ?? "Something went wrong."); else setError("");
    await reload();
  };

  const remove = async (id: string, name: string) => {
    if (!brand || !(await confirmDialog(`Disconnect ${name}? Its scheduled posts go back to drafts.`))) return;
    void run(() => api.disconnect(brand.id, id));
  };

  const makeGroup = () => {
    if (!brand) return;
    void run(async () => {
      const r = await api.createGroup(brand.id, groupName, groupIds);
      if (r.ok) { setGroupName(""); setGroupIds([]); }
      return r;
    });
  };

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <section style={{ ...card, padding: "1rem 1.1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Social accounts</h2>
            <p style={{ ...muted, margin: "2px 0 0" }}>Accounts of {brand?.name ?? "this brand"}. Connected accounts post, collect comments and report results; test accounts keep posts inside Cluvex and send nothing.</p>
          </div>
          <button type="button" className="btn-primary" onClick={openConnect}>Connect Social</button>
        </div>

        {present.length > 1 ? (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
            {[{ key: "all" as const, label: "All" }, ...present].map((p) => (
              <button key={p.key} type="button" aria-pressed={filter === p.key} onClick={() => setFilter(p.key)}
                style={{ padding: "4px 12px", borderRadius: 999, cursor: "pointer", fontSize: "0.8rem", border: `1px solid ${filter === p.key ? "var(--accent)" : "var(--border)"}`, background: filter === p.key ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: "var(--text-primary)" }}>{p.label}</button>
            ))}
          </div>
        ) : null}

        {error ? <p role="alert" style={{ color: "#EF4444", margin: "0 0 8px" }}>{error}</p> : null}

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
            <thead>
              <tr style={{ textAlign: "left", ...muted }}>
                {["Social account", "Status", "Type", "Validity", "Sync posts", ""].map((h) => <th key={h} style={{ padding: "8px 10px", fontWeight: 600, borderBottom: "1px solid var(--border)" }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? <tr><td colSpan={6} style={{ padding: 22, textAlign: "center", ...muted }}>{loading || !brand ? "Loading…" : <>No accounts yet. Press <b>Connect Social</b>.</>}</td></tr> : null}
              {shown.map((a) => (
                <tr key={a.id} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <PlatformDot platform={a.platform} />
                      <div style={{ lineHeight: 1.3 }}>
                        <b style={{ fontSize: "0.88rem" }}>{a.name}</b>
                        <div style={{ ...muted, fontSize: "0.74rem" }}>{a.handle ? `${a.handle} · ` : ""}{a.mode === "sandbox" ? "test account" : [platformInfo(a.platform)?.publish ? "post" : "", platformInfo(a.platform)?.comments ? "comments" : "", platformInfo(a.platform)?.insights ? "analytics" : ""].filter(Boolean).join(" · ") || "connected"}</div>
                        {a.status !== "connected" && a.healthReason ? <div style={{ color: "#EF4444", fontSize: "0.74rem" }}>{a.healthReason}</div> : null}
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: "10px" }}>
                    <span style={{ fontSize: "0.74rem", fontWeight: 600, padding: "2px 10px", borderRadius: 999, color: a.status === "connected" ? "#22C55E" : "#EF4444", background: `color-mix(in srgb, ${a.status === "connected" ? "#22C55E" : "#EF4444"} 16%, transparent)` }}>{a.status === "connected" ? "Connected" : a.status === "expired" ? "Expired" : "Error"}</span>
                  </td>
                  <td style={{ padding: "10px", fontSize: "0.86rem" }}>{a.type}</td>
                  <td style={{ padding: "10px", fontSize: "0.86rem" }}>{a.validityDays === null ? "No expiry" : a.validityDays <= 0 ? "Expired" : `${a.validityDays} days`}</td>
                  <td style={{ padding: "10px" }}>
                    <input type="checkbox" role="switch" aria-label={`Sync posts of ${a.name}`} checked={a.syncPosts} onChange={(e) => brand && void run(() => api.setSync(brand.id, a.id, e.target.checked))} />
                  </td>
                  <td style={{ padding: "10px", textAlign: "right", whiteSpace: "nowrap" }}>
                    {a.status !== "connected" && a.mode !== "sandbox" ? <button type="button" className="btn-primary" style={{ padding: "2px 9px", fontSize: "0.74rem", marginRight: 6 }} onClick={openConnect}>Reconnect</button> : null}
                    <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem", color: "#EF4444" }} onClick={() => remove(a.id, a.name)}>Disconnect</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ ...muted, margin: "8px 0 0", fontSize: "0.76rem" }}>Disconnecting deletes Cluvex&apos;s saved sign-in for the account. To also remove Cluvex&apos;s access on the platform, remove the app in that platform&apos;s settings. &quot;Sync posts&quot; (importing posts made outside Cluvex) is not available yet.</p>
      </section>

      <section style={{ ...card, padding: "1rem 1.1rem" }}>
        <h2 style={{ margin: "0 0 2px", fontSize: "1.05rem" }}>Account groups</h2>
        <p style={{ ...muted, margin: "0 0 10px" }}>A group is a named set of accounts. Pick one in a new post to select all its accounts at once.</p>
        {groups.length ? (
          <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
            {groups.map((g) => (
              <div key={g.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px" }}>
                <span style={{ fontSize: "0.88rem" }}><b>{g.name}</b> <span style={muted}>· {g.accountIds.length} account{g.accountIds.length === 1 ? "" : "s"}</span></span>
                <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => brand && void run(() => api.deleteGroup(brand.id, g.id))}>Delete</button>
              </div>
            ))}
          </div>
        ) : null}
        <div style={{ display: "grid", gap: 8, maxWidth: 520 }}>
          <input aria-label="Group name" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={100} placeholder="New group name" style={input} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {accounts.map((a) => (
              <label key={a.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.82rem", border: "1px solid var(--border)", borderRadius: 999, padding: "3px 10px" }}>
                <input type="checkbox" checked={groupIds.includes(a.id)} onChange={() => setGroupIds((c) => (c.includes(a.id) ? c.filter((x) => x !== a.id) : [...c, a.id]))} />{a.name}
              </label>
            ))}
            {!accounts.length ? <span style={muted}>Connect an account first.</span> : null}
          </div>
          <div><button type="button" className="btn-secondary" disabled={!groupName.trim() || !groupIds.length} onClick={makeGroup}>Create group</button></div>
        </div>
      </section>
    </div>
  );
}
