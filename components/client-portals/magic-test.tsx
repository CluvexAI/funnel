"use client";

// TEST-ONLY harness for the magic create flow (served at /e2e/magic only when
// E2E_TEST_MODE=1). It is a minimal front end over the real API — category
// picker, promise copy, build progress and success — so the Before / During /
// After Playwright suite can exercise the contract in this repo. The real Adoll
// "Create Client Portal" modal is a separate front end that calls the same API.
// Everything shown here comes from the API: no hard-coded copy, no fake timers.

import { useCallback, useEffect, useRef, useState } from "react";
import { accountLockSentence } from "@/lib/client-portals/categories";

interface Cat {
  id: string;
  label: string;
  promise: { header: string; footer: string; button: string };
  steps: string[];
}
interface CategoriesResponse {
  categories: Cat[];
  billing: { lockTerm: string; lockThreshold: number; graceDays: number };
  features: { id: string; label: string }[];
  pricing: { credits: number };
}
interface Stage {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "failed";
  detail?: string;
}
interface Job {
  id: string;
  status: string;
  stages: Stage[];
  parity: { total: number; passed: number; failures: { id: string; reason: string }[] } | null;
  dueCredits: number;
  error: string | null;
  portalId: string | null;
}
interface PortalCard {
  businessName: string;
  slug: string;
  links: { shopUrl: string; ownerUrl: string };
}

const CHIPS = [
  "Iconic restaurant in Mumbai, north indian & chinese",
  "Bloom boutique in Jaipur selling sarees & kurtas",
  "Rahul Dental Clinic in Pune, phone 98765 43210",
  "FitZone gym in Bangalore, owned by Aman",
  "Zenith digital marketing agency in Kolkata",
];

const num = (n: number) => n.toLocaleString("en-IN");

export function MagicTest() {
  const [meta, setMeta] = useState<CategoriesResponse | null>(null);
  const [prompt, setPrompt] = useState("");
  const [email, setEmail] = useState("client@example.com");
  const [picked, setPicked] = useState<string | null>(null);
  const [pickNeeded, setPickNeeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [progress, setProgress] = useState(0);
  const [portal, setPortal] = useState<PortalCard | null>(null);
  const [showReport, setShowReport] = useState(false);
  const key = useRef(`e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  const lastProgress = useRef(0);
  const manual = useRef(false);

  useEffect(() => {
    fetch("/api/client-portals/categories")
      .then((r) => r.json())
      .then((j: CategoriesResponse) => setMeta(j))
      .catch(() => setError("Could not load categories."));
  }, []);

  // Typing (or tapping a chip) classifies on the server; the agency can still override with Change.
  useEffect(() => {
    if (manual.current || !prompt.trim()) return;
    const t = setTimeout(() => {
      fetch(`/api/client-portals/categories?prompt=${encodeURIComponent(prompt)}`)
        .then((r) => r.json())
        .then((j: { detected?: string | null }) => setPicked(j.detected ?? null))
        .catch(() => undefined);
    }, 200);
    return () => clearTimeout(t);
  }, [prompt]);

  const cat = meta?.categories.find((c) => c.id === picked) ?? null;

  const poll = useCallback(async (jobId: string) => {
    for (;;) {
      const r = await fetch(`/api/client-portals/create-jobs/${jobId}`, { cache: "no-store" });
      const j = (await r.json()) as { job: Job; progress: number; portal: PortalCard | null };
      // The percentage never goes backwards.
      lastProgress.current = Math.max(lastProgress.current, j.progress);
      setJob(j.job);
      setProgress(lastProgress.current);
      if (j.portal) setPortal(j.portal);
      if (j.job.status !== "running") return;
      await new Promise((res) => setTimeout(res, 700));
    }
  }, []);

  async function submit(categoryId: string | null) {
    setError(null);
    const r = await fetch("/api/client-portals/magic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, category: categoryId ?? undefined, idempotencyKey: key.current, email }),
    });
    const j = (await r.json()) as { ok: boolean; code?: string; error?: string; jobId?: string };
    if (r.status === 409 && j.code === "needs_category") {
      setPickNeeded(true);
      return;
    }
    if (!j.ok || !j.jobId) {
      setError(j.error ?? "Could not start.");
      return;
    }
    setPickNeeded(false);
    await poll(j.jobId);
  }

  if (!meta) return <main data-testid="mt-loading" style={shell}>Loading…</main>;

  const running = job && job.status === "running";
  const finished = job && job.status !== "running";

  // ── DURING ──
  if (job && !finished) {
    return (
      <main style={shell} data-testid="mt-during">
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <b data-testid="mt-business">{prompt.split(/ in |,/)[0]}</b>
          <button type="button" data-testid="mt-background" style={linkBtn}>Continue in background</button>
        </header>
        <div style={{ margin: "14px 0 6px", fontSize: 13 }} data-testid="mt-progress-label">
          Building · <span data-testid="mt-progress">{progress}</span>%
        </div>
        <div style={{ height: 8, background: "#1e1b3a", borderRadius: 99 }}>
          <div style={{ height: 8, width: `${progress}%`, background: "#8b5cf6", borderRadius: 99 }} />
        </div>
        <div data-testid="mt-due" style={{ margin: "14px 0", fontSize: 13 }}>
          Adds to due balance: <b data-testid="mt-due-amount">{num(job.dueCredits || meta.pricing.credits)}</b>
        </div>
        <ol data-testid="mt-steps" style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
          {job.stages.map((s) => (
            <li key={s.id} data-stage={s.id} data-status={s.status} style={{ display: "flex", gap: 8, fontSize: 13, opacity: s.status === "pending" ? 0.5 : 1 }}>
              <span aria-hidden>{s.status === "done" ? "✓" : s.status === "running" ? "…" : s.status === "failed" ? "✕" : "○"}</span>
              <span data-testid="mt-step-label">{s.label}</span>
              {s.detail ? <small style={{ color: "#94a3b8" }}>{s.detail}</small> : null}
            </li>
          ))}
        </ol>
      </main>
    );
  }

  // ── AFTER ──
  if (job && finished) {
    const ok = job.status === "done";
    return (
      <main style={shell} data-testid="mt-after" data-status={job.status} data-job-id={job.id}>
        <h1 style={{ fontSize: 20 }}>{ok ? "Your portal is ready" : job.status === "setup_incomplete" ? "Almost there — some steps need a retry" : "Something went wrong"}</h1>
        {job.error ? <p data-testid="mt-error" style={{ color: "#fca5a5" }}>{job.error}</p> : null}
        {portal ? (
          <div style={{ display: "grid", gap: 6, margin: "12px 0" }}>
            <div><small>Customer shop link</small><br /><code data-testid="mt-shop-link">{portal.links.shopUrl}</code></div>
            <div><small>Owner dashboard link</small><br /><code data-testid="mt-owner-link">{portal.links.ownerUrl}</code></div>
            <p data-testid="mt-code-notice" style={{ fontSize: 12, color: "#94a3b8" }}>The access code is sent in a separate message — never in the links.</p>
          </div>
        ) : null}
        {job.parity ? (
          <div>
            <button type="button" data-testid="mt-parity" onClick={() => setShowReport((v) => !v)} style={linkBtn}>
              {job.parity.passed} / {job.parity.total} features ready
            </button>
            {showReport || job.parity.failures.length > 0 ? (
              <ul style={{ fontSize: 12, color: job.parity.failures.length ? "#fcd34d" : "#94a3b8" }}>
                {job.parity.failures.length === 0 ? <li>All modules provisioned and verified.</li> : job.parity.failures.map((f) => <li key={f.id}>{f.id}: {f.reason}</li>)}
              </ul>
            ) : null}
          </div>
        ) : null}
        <ol data-testid="mt-steps-done" style={{ listStyle: "none", padding: 0, fontSize: 12, display: "grid", gap: 4 }}>
          {job.stages.map((s) => (
            <li key={s.id} data-stage={s.id} data-status={s.status}>{s.status === "done" ? "✓" : "✕"} {s.label}{s.detail ? ` — ${s.detail}` : ""}</li>
          ))}
        </ol>
      </main>
    );
  }

  // ── BEFORE ──
  const lockText = accountLockSentence(meta.billing.lockTerm, meta.billing.lockThreshold);
  return (
    <main style={shell} data-testid="mt-before">
      <h1 style={{ fontSize: 20 }}>Create Client Portal</h1>
      <p data-testid="mt-header" style={{ color: "#94a3b8", fontSize: 13 }}>
        {cat ? `Describe the business — we build the ${cat.promise.header} & link instantly` : "Describe the business — we build the page & link instantly"}
      </p>
      <div style={{ fontSize: 12, margin: "6px 0" }} data-testid="mt-credit">Wallet 0 · +{num(meta.pricing.credits)} due</div>
      <textarea data-testid="mt-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. Salon in Mumbai called Iconic" rows={3} style={field} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
        {CHIPS.map((c) => (
          <button key={c} type="button" onClick={() => { setPrompt(c); setPickNeeded(false); }} style={chip}>{c}</button>
        ))}
      </div>
      <input data-testid="mt-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Client email" style={field} />

      {pickNeeded && !cat ? (
        <section data-testid="mt-picker" style={{ marginTop: 12 }}>
          <b style={{ color: "#fcd34d", fontSize: 13 }}>We couldn&apos;t tell the category — please pick one</b>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(170px,1fr))", gap: 6, marginTop: 8 }}>
            {meta.categories.map((c) => (
              <button key={c.id} type="button" data-category={c.id} onClick={() => { manual.current = true; setPicked(c.id); }} style={chip}>{c.label}</button>
            ))}
          </div>
        </section>
      ) : null}
      {cat ? (
        <div style={{ marginTop: 12 }}>
          <span data-selected-category={cat.id} style={{ ...chip, borderColor: "#8b5cf6" }}>
            Category: {cat.label} · <button type="button" onClick={() => { manual.current = true; setPicked(null); setPickNeeded(true); }} style={{ ...linkBtn, padding: 0 }}>Change</button>
          </span>
        </div>
      ) : null}

      <div style={{ background: "#14231c", border: "1px solid #1f6f4a", borderRadius: 10, padding: 10, margin: "12px 0", fontSize: 12 }} data-testid="mt-lock">
        Creating a portal adds {num(meta.pricing.credits)} credits to your due balance right away. Pay within {meta.billing.graceDays} days or the portal freezes. {lockText}
      </div>
      <p data-testid="mt-footer" style={{ color: "#94a3b8", fontSize: 12 }}>
        {cat ? `We'll instantly build ${cat.promise.footer} — plus a private magic link. You can edit everything afterwards.` : "Pick or describe a business and we'll build it instantly."}
      </p>
      {error ? <p data-testid="mt-error" style={{ color: "#fca5a5" }}>{error}</p> : null}
      <button type="button" data-testid="mt-create" disabled={!prompt.trim() || !email.trim() || (pickNeeded && !cat)} onClick={() => void submit(picked)} style={primary}>
        {cat ? cat.promise.button : "Create Portal & Magic Link"}
      </button>
      {running ? null : null}
    </main>
  );
}

const shell: React.CSSProperties = { maxWidth: 520, margin: "0 auto", padding: "24px 16px", background: "#0b0b1a", minHeight: "100dvh", color: "#e5e7eb", fontFamily: "system-ui, sans-serif", boxSizing: "border-box" };
const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", background: "#14142a", border: "1px solid #2a2a4a", borderRadius: 10, padding: "10px 12px", color: "#fff", fontSize: 14 };
const chip: React.CSSProperties = { background: "#14142a", border: "1px solid #2a2a4a", borderRadius: 999, color: "#cbd5e1", padding: "5px 10px", fontSize: 12, cursor: "pointer" };
const primary: React.CSSProperties = { width: "100%", background: "linear-gradient(90deg,#6366f1,#8b5cf6)", border: "none", borderRadius: 12, color: "#fff", fontWeight: 700, padding: "12px", cursor: "pointer", fontSize: 14 };
const linkBtn: React.CSSProperties = { background: "none", border: "none", color: "#a5b4fc", cursor: "pointer", fontSize: 12, textDecoration: "underline" };
