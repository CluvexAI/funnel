"use client";

// "My MCP servers" in the AI Coding Agent's Projects column: the reseller adds remote MCP servers (public https addresses)
// and the agent can use their tools in edit runs. Keys are sent once and never shown again; the list only says "key saved".
// Shown only when the admin has switched the extra on (status.userMcp).

import { useCallback, useEffect, useState } from "react";

interface Server { id: string; name: string; url: string; headerName?: string; hasKey: boolean; enabled: boolean }
interface Reply { ok: boolean; error?: string; [k: string]: unknown }

const call = async (path: string, init?: RequestInit): Promise<Reply> => {
  try {
    const res = await fetch(path, { ...init, headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers } });
    const body = (await res.json().catch(() => ({}))) as Reply;
    return res.ok ? { ...body, ok: body.ok !== false } : { ...body, ok: false, error: typeof body.error === "string" ? body.error : "Something went wrong." };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
};

const small: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };
const field: React.CSSProperties = { width: "100%", padding: "7px 9px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", fontSize: 12, boxSizing: "border-box" };
const mini: React.CSSProperties = { padding: "4px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)" };

const hostOf = (url: string): string => { try { return new URL(url).host; } catch { return url; } };

export function McpServers({ max = 5 }: { max?: number }) {
  const [servers, setServers] = useState<Server[]>([]);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [headerName, setHeaderName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await call("/api/ai-coding/mcp");
    if (r.ok) setServers(r.servers as Server[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add() {
    setBusy(true);
    setMsg("");
    const r = await call("/api/ai-coding/mcp", { method: "POST", body: JSON.stringify({ name, url, ...(secret ? { secret, ...(headerName.trim() ? { headerName } : {}) } : {}) }) });
    setBusy(false);
    if (!r.ok) return setMsg(String(r.error ?? "Could not add it."));
    setName(""); setUrl(""); setSecret(""); setHeaderName(""); setAdding(false);
    setMsg("Added. The agent can use its tools in your next edit run.");
    await load();
  }
  async function toggle(s: Server) {
    const r = await call(`/api/ai-coding/mcp/${s.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !s.enabled }) });
    setMsg(r.ok ? "" : String(r.error ?? "Could not change it."));
    await load();
  }
  async function remove(s: Server) {
    const r = await call(`/api/ai-coding/mcp/${s.id}`, { method: "DELETE" });
    setMsg(r.ok ? `Removed ${s.name} and its key.` : String(r.error ?? "Could not remove it."));
    await load();
  }

  return (
    <section aria-label="My MCP servers" style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <button style={{ ...mini, alignSelf: "stretch", textAlign: "left", display: "flex", justifyContent: "space-between" }} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span>My MCP servers{servers.length ? ` (${servers.length})` : ""}</span><span aria-hidden>{open ? "–" : "+"}</span>
      </button>
      {open && (
        <>
          <span style={small}>Remote servers whose tools the agent may use in edit runs (not in plan-only runs). Public https addresses only; a private or Tailscale address is refused.</span>
          {servers.length === 0 && <span style={small}>None yet.</span>}
          {servers.map((s) => (
            <div key={s.id} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 10px", borderRadius: 12, border: "1px solid var(--border)", opacity: s.enabled ? 1 : 0.6 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>{s.name}</div>
              <div style={{ ...small, wordBreak: "break-all" }}>{hostOf(s.url)}{s.hasKey ? " · key saved" : ""}</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button style={mini} onClick={() => void toggle(s)}>{s.enabled ? "Switch off" : "Switch on"}</button>
                <button style={mini} onClick={() => void remove(s)}>Remove</button>
              </div>
            </div>
          ))}
          {servers.length < max && !adding && <button style={mini} onClick={() => { setAdding(true); setMsg(""); }}>Add a server</button>}
          {adding && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <input style={field} aria-label="Server name" placeholder="Name (for example docs)" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
              <input style={field} aria-label="Server address" placeholder="https://mcp.example.com/mcp" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} />
              <input style={field} aria-label="Key (optional)" type="password" autoComplete="off" placeholder="Key or token (optional)" value={secret} maxLength={2000} onChange={(e) => setSecret(e.target.value)} />
              {secret && <input style={field} aria-label="Header name" placeholder="Header (default Authorization)" value={headerName} maxLength={40} onChange={(e) => setHeaderName(e.target.value)} />}
              <div style={{ display: "flex", gap: 6 }}>
                <button style={{ ...mini, background: "var(--accent)", color: "#fff", border: "none" }} onClick={() => void add()} disabled={busy || !name.trim() || !url.trim()}>Add</button>
                <button style={mini} onClick={() => { setAdding(false); setSecret(""); setMsg(""); }}>Cancel</button>
              </div>
            </div>
          )}
          {msg && <span role="status" style={small}>{msg}</span>}
        </>
      )}
    </section>
  );
}
