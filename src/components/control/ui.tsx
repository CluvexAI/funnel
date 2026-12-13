"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Modal, toast } from "@/components/pipeline/ui";

export type Json = { ok?: boolean; error?: string; [k: string]: unknown };

export async function api(url: string, body?: object): Promise<Json> {
  try {
    const res = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    // An expired admin session: say so and go to the admin sign-in (then come back), instead of a bare "Sign in required."
    if (res.status === 401 && url.startsWith("/api/control") && typeof window !== "undefined") {
      setTimeout(() => { window.location.href = `/admin/login?next=${encodeURIComponent(window.location.pathname)}`; }, 1500);
      return { ok: false, error: "Your session has expired. Taking you to the sign-in page…" };
    }
    try { return await res.json(); } catch { return { ok: false, error: `The server answered ${res.status} without data. Reload the page and try again.` }; }
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

/** Loads a GET endpoint of the control center; `reload` fetches again (after an action). */
export function useApi<T = Json>(url: string | null): { data: T | null; error: string; reload: () => void; loading: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    void api(url).then((r) => {
      if (!alive) return;
      setLoading(false);
      if (r.ok) { setData(r as unknown as T); setError(""); } else setError(String(r.error ?? "Could not load."));
    });
    return () => { alive = false; };
  }, [url, tick]);
  return { data, error, loading, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/** Runs an admin action; shows the result as a toast. */
export async function act(url: string, body: object, okText = "Done."): Promise<boolean> {
  const r = await api(url, body);
  if (r.ok) toast(okText, "success"); else toast(String(r.error ?? "That didn't work."), "error");
  return !!r.ok;
}

// ─── Questions the admin answers in a dialog (never the browser's own prompt box) ─────────────────────────────────────

function AskDialog({ title, label, kind, required, initial, confirm, onDone }: {
  title: string; label: string; kind: "text" | "number"; required: boolean; initial: string; confirm: string; onDone: (v: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const submit = () => {
    const v = value.trim();
    if (required && !v) return setError(kind === "number" ? "Enter a number." : "A reason is required.");
    if (kind === "number" && (!v || !Number.isFinite(Number(v)) || Number(v) < 0)) return setError("Enter a number, zero or more.");
    onDone(v);
  };
  return (
    <Modal title={title} onClose={() => onDone(null)} width={440}
      footer={<><button className="btn-secondary" onClick={() => onDone(null)}>Cancel</button><button className="btn-primary" onClick={submit}>{confirm}</button></>}>
      <label htmlFor="ask-input" style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>{label}</label>
      {kind === "number"
        ? <input id="ask-input" className="input" type="number" min={0} autoFocus value={value} onChange={(e) => { setValue(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
        : <textarea id="ask-input" className="input" rows={3} autoFocus value={value} onChange={(e) => { setValue(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} />}
      {error ? <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem", marginTop: "0.5rem" }}>{error}</div> : null}
    </Modal>
  );
}

/** Opens the dialog on top of whatever is on screen; resolves with the answer, or null when cancelled. */
function ask(props: Omit<Parameters<typeof AskDialog>[0], "onDone">): Promise<string | null> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let closed = false;
    // Unmounting a root from inside its own event handler (or while another root is rendering) corrupts React's fiber stack
    // ("Unexpected Fiber popped"), so close it on a later task, never synchronously.
    const done = (v: string | null) => {
      if (closed) return;
      closed = true;
      resolve(v);
      setTimeout(() => { root.unmount(); host.remove(); }, 0);
    };
    // Start rendering after the caller's current render / event has finished, for the same reason.
    setTimeout(() => root.render(<AskDialog {...props} onDone={done} />), 0);
  });
}

/** Asks for a reason (required for admin actions on accounts). null = cancelled. */
export function askReason(what: string, required = true): Promise<string | null> {
  return ask({ title: what, label: required ? "Reason (required)" : "Reason (optional)", kind: "text", required, initial: "", confirm: "Confirm" });
}

/** Asks for a whole or decimal number above zero. null = cancelled. */
export async function askNumber(title: string, label: string, initial: number): Promise<number | null> {
  const v = await ask({ title, label, kind: "number", required: true, initial: String(initial), confirm: "Continue" });
  return v === null ? null : Number(v);
}

export const fmtDate = (t: number | null | undefined): string => (t ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
export const fmtTime = (t: number): string => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const daysLeft = (t: number | null | undefined, now: number): string => (t ? `${Math.ceil((t - now) / 86_400_000)}d` : "—");

const TONE: Record<string, string> = { trial: "badge-warning", paid: "badge-success", expired: "badge-danger", suspended: "badge-danger", blocked: "badge-danger", paused: "badge-warning", live: "badge-success", draft: "badge-neutral", active: "badge-success", paused_: "badge-warning" };
export function StatusBadge({ value }: { value: string | null | undefined }) {
  const v = value ?? "—";
  return <span className={`badge ${TONE[v] ?? "badge-neutral"}`}>{v}</span>;
}

export function PageHead({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }) {
  return (
    <div className="page-header animate-fade-up" style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end" }}>
      <div><h1 className="page-title">{title}</h1><p className="page-subtitle">{subtitle}</p></div>
      {children ? <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>{children}</div> : null}
    </div>
  );
}

export function Metric({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <div className="metric-card">
      <div className="metric-value" style={tone ? { color: tone } : undefined}>{value}</div>
      <div className="metric-label">{label}</div>
      {hint ? <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.35rem" }}>{hint}</div> : null}
    </div>
  );
}

export function DataTable({ head, children, empty }: { head: string[]; children: ReactNode; empty?: string }) {
  return (
    <div className="card" style={{ padding: 0, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
        <thead>
          <tr style={{ borderBottom: "1px solid var(--border)" }}>
            {head.map((h) => <th key={h} style={{ textAlign: "left", padding: "0.7rem 0.75rem", color: "var(--text-muted)", fontWeight: 600, fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.06em", whiteSpace: "nowrap" }}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {empty ? <p style={{ padding: "1.25rem", color: "var(--text-muted)", margin: 0, textAlign: "center" }}>{empty}</p> : null}
    </div>
  );
}
export const td: React.CSSProperties = { padding: "0.65rem 0.75rem", borderBottom: "1px solid var(--border)", color: "var(--text-secondary)", verticalAlign: "middle" };
export const tdStrong: React.CSSProperties = { ...td, color: "var(--text-primary)", fontWeight: 600 };
