"use client";

// Shared bits of the Agent Configuration Center screens (admin only).

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type Json } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import type { profilePayload } from "@/lib/agents/admin";

export type Profile = NonNullable<ReturnType<typeof profilePayload>>;

export const TABS = [
  { id: "skills", label: "Skill files" },
  { id: "role", label: "Role" },
  { id: "duties", label: "Duties & SOPs" },
  { id: "output", label: "Output" },
  { id: "instructions", label: "Instructions" },
  { id: "workspace", label: "Workspace files" },
  { id: "guardrails", label: "Guardrails" },
  { id: "rules", label: "Rules" },
  { id: "tiers", label: "Approval tiers" },
  { id: "connectors", label: "Connectors" },
  { id: "decision", label: "Decision model" },
  { id: "skill-library", label: "Skill library" },
  { id: "memory", label: "Memory" },
  { id: "talk", label: "Talk" },
  { id: "proactivity", label: "Proactivity" },
  { id: "notifications", label: "Notifications" },
  { id: "long-tasks", label: "Long tasks" },
  { id: "scheduling", label: "Scheduling" },
  { id: "testing", label: "Testing" },
  { id: "performance", label: "Performance" },
  { id: "learn", label: "Learn from data" },
  { id: "improve", label: "Improve skills" },
  { id: "review", label: "Review" },
] as const;
export type TabId = (typeof TABS)[number]["id"];

export interface ProfileApi {
  profile: Profile | null;
  error: string;
  loading: boolean;
  reload: () => void;
  /** Runs an action on this agent; shows the error (or `okText`) as a toast; reloads the profile on success. */
  act: (body: object, okText?: string) => Promise<Json>;
}

export function useProfile(slug: string): ProfileApi {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    void api(`/api/control/agents/${encodeURIComponent(slug)}`).then((r) => {
      if (!alive) return;
      setLoading(false);
      if (r.ok) { setProfile(r as unknown as Profile); setError(""); } else setError(String(r.error ?? "Could not load this agent."));
    });
    return () => { alive = false; };
  }, [slug, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const act = useCallback(async (body: object, okText?: string): Promise<Json> => {
    const r = await api(`/api/control/agents/${encodeURIComponent(slug)}`, body);
    if (!r.ok) toast(String(r.error ?? "That didn't work."), "error");
    else { if (okText) toast(okText, "success"); setTick((t) => t + 1); }
    return r;
  }, [slug]);

  return { profile, error, loading, reload, act };
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label style={{ display: "block", marginBottom: "0.9rem" }}>
      <span style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)", marginBottom: "0.35rem" }}>{label}</span>
      {children}
      {hint ? <span style={{ display: "block", fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.3rem", lineHeight: 1.5 }}>{hint}</span> : null}
    </label>
  );
}

export function Panel({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="card" style={{ marginBottom: "1rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", alignItems: "flex-start", marginBottom: "0.8rem" }}>
        <div>
          <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>{title}</h2>
          {subtitle ? <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.25rem 0 0", lineHeight: 1.5 }}>{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const mono: React.CSSProperties = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: "0.76rem", lineHeight: 1.55 };
export const ta = (rows: number): React.CSSProperties => ({ ...mono, minHeight: `${rows * 1.45}rem`, resize: "vertical" });

export const usd = (n: number): string => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`;
export const pct = (n: number | null): string => (n == null ? "—" : `${n}%`);

// ─── Side-by-side diff ────────────────────────────────────────────────────────────────────────────────────────────

export interface DiffRow { left: string | null; right: string | null; kind: "same" | "removed" | "added" | "changed" }

/** A line diff (longest common subsequence), paired into rows for a side-by-side view. */
export function diffLines(before: string, after: string): DiffRow[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const n = a.length;
  const m = b.length;
  if (n * m > 400_000) return [{ left: before, right: after, kind: "changed" }];
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const ops: { t: "same" | "del" | "add"; line: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ t: "same", line: a[i] }); i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) ops.push({ t: "del", line: a[i++] });
    else ops.push({ t: "add", line: b[j++] });
  }
  while (i < n) ops.push({ t: "del", line: a[i++] });
  while (j < m) ops.push({ t: "add", line: b[j++] });

  const rows: DiffRow[] = [];
  for (let k = 0; k < ops.length; k++) {
    const o = ops[k];
    if (o.t === "same") rows.push({ left: o.line, right: o.line, kind: "same" });
    else if (o.t === "del") {
      // A removed line followed by an added one reads as one changed row.
      const next = ops[k + 1];
      if (next && next.t === "add") { rows.push({ left: o.line, right: next.line, kind: "changed" }); k++; }
      else rows.push({ left: o.line, right: null, kind: "removed" });
    } else rows.push({ left: null, right: o.line, kind: "added" });
  }
  return rows;
}

const BG: Record<DiffRow["kind"], { l: string; r: string }> = {
  same: { l: "transparent", r: "transparent" },
  removed: { l: "rgba(239,68,68,0.14)", r: "transparent" },
  added: { l: "transparent", r: "rgba(34,197,94,0.14)" },
  changed: { l: "rgba(239,68,68,0.14)", r: "rgba(34,197,94,0.14)" },
};

export function SideBySide({ before, after, beforeLabel = "Current", afterLabel = "Proposed" }: { before: string; after: string; beforeLabel?: string; afterLabel?: string }) {
  const rows = diffLines(before, after);
  const cell = (text: string | null, bg: string): React.CSSProperties => ({ ...mono, background: bg, padding: "0.1rem 0.5rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere", minHeight: "1.2rem", color: text === null ? "transparent" : "var(--text-secondary)" });
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden", maxHeight: 420, overflowY: "auto" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", position: "sticky", top: 0, background: "var(--bg-elevated)", fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
        <div style={{ padding: "0.35rem 0.5rem" }}>{beforeLabel}</div>
        <div style={{ padding: "0.35rem 0.5rem", borderLeft: "1px solid var(--border)" }}>{afterLabel}</div>
      </div>
      {rows.map((r, idx) => (
        <div key={idx} style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
          <div style={cell(r.left, BG[r.kind].l)}>{r.left ?? "·"}</div>
          <div style={{ ...cell(r.right, BG[r.kind].r), borderLeft: "1px solid var(--border)" }}>{r.right ?? "·"}</div>
        </div>
      ))}
    </div>
  );
}
