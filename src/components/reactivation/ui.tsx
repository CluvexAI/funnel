"use client";

export type Reply = { ok: boolean; error?: string } & Record<string, unknown>;

export async function api(path: string, method = "GET", body?: object): Promise<Reply> {
  const r = await fetch(`/api/reactivation${path}`, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as Reply | null;
  return j ?? { ok: false, error: "Could not reach the server. Try again." };
}

export const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: "1.1rem 1.2rem", minWidth: 0 };
export const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.8rem", lineHeight: 1.5, margin: 0 };
export const label: React.CSSProperties = { display: "grid", gap: "0.25rem", fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" };
export const row: React.CSSProperties = { display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" };

export function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <details open style={card}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>{title}</summary>
      <p style={muted}>{hint}</p>
      <div style={{ display: "grid", gap: "0.75rem", marginTop: "0.8rem" }}>{children}</div>
    </details>
  );
}
