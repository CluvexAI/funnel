"use client";

// /p/:slug — the private owner edge (CP-5, CP-12): code gate → workspace. Frozen or
// archived portals get the branded unavailable page; paused portals keep working under
// a maintenance notice (§5.3).

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ownerAuth, ownerAuthStatus, ownerLogout, fetchWorkspace, type WorkspaceResponse } from "@/components/client-portals/api";
import { OwnerWorkspaceView } from "@/components/client-portals/owner-workspace";
import { ConfirmHost, ToastHost } from "@/components/pipeline/ui";

interface GateStatus {
  authed: boolean;
  businessName: string;
  links: { shopUrl: string; ownerUrl: string };
  status: string;
  billingState: string;
  locked: boolean;
  lockMinutes: number;
  needsCaptcha: boolean;
  captcha: { question: string; answer: number } | null;
  codeDigits: number;
  policy: { maxAttempts: number; captchaAfter: number };
}

// Default export: thin Suspense shell so that useParams() / useRouter() inside
// OwnerPortalPageInner don't block static prerendering (Next.js requirement).
export default function OwnerPortalPage() {
  return (
    <Suspense fallback={<PortalLoadingShell />}>
      <OwnerPortalPageInner />
    </Suspense>
  );
}

function PortalLoadingShell() {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "var(--bg-base)" }}>
      <div style={{ textAlign: "center" }}>
        <div className="skeleton" style={{ width: 120, height: 12, borderRadius: 6, margin: "0 auto 0.6rem" }} />
        <div className="skeleton" style={{ width: 80, height: 10, borderRadius: 6, margin: "0 auto" }} />
      </div>
    </div>
  );
}

function OwnerPortalPageInner() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = typeof params?.slug === "string" ? params.slug : "";


  const [gate, setGate] = useState<GateStatus | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceResponse["workspace"] | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(false);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!slug) return;
    ownerAuthStatus(slug)
      .then((res) => {
        const status = res as unknown as GateStatus & { code?: string; redirectTo?: string };
        if (status.code === "moved_permanently" && status.redirectTo) {
          router.replace(`/p/${status.redirectTo}`);
          return;
        }
        setGate(status);
        if (status.authed) {
          fetchWorkspace(slug)
            .then((w) => setWorkspace(w.workspace))
            .catch(() => setWorkspace(null));
        }
      })
      .catch(() => setNotFound(true));
  }, [slug, router]);

  useEffect(load, [load]);

  // Make the owner dashboard installable (manifest + service worker) so the
  // Store Studio "Install App" button can open the browser's install dialog.
  useEffect(() => {
    if (!slug) return;
    const link = document.createElement("link");
    link.rel = "manifest";
    link.href = `/api/p/${slug}/manifest.webmanifest`;
    link.setAttribute("data-owner-manifest", "1");
    document.head.appendChild(link);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register(`/api/p/${slug}/sw.js`, { scope: `/p/${slug}` })
        .catch(() => undefined);
    }
    return () => link.remove();
  }, [slug]);

  async function submitCode() {
    setBusy(true);
    setError(null);
    try {
      await ownerAuth(slug, {
        code,
        remember,
        captchaAnswer: gate?.needsCaptcha && captchaAnswer ? Number(captchaAnswer) : undefined,
      });
      setCode("");
      setCaptchaAnswer("");
      const w = await fetchWorkspace(slug);
      setWorkspace(w.workspace);
      setGate((g) => (g ? { ...g, authed: true } : g));
    } catch (e) {
      const err = e as Error & { code?: string; payload?: { captcha?: { question: string } } };
      setError(err.message);
      if (err.code === "locked" || err.code === "captcha_required") load();
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await ownerLogout(slug).catch(() => undefined);
    setWorkspace(null);
    setGate((g) => (g ? { ...g, authed: false } : g));
  }

  if (notFound) {
    return (
      <BrandedShell businessName="Client Portal">
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2.2rem" }}>🔍</div>
          <h1 style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.6rem" }}>Portal not found</h1>
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.4rem" }}>
            Check the link with whoever set up your portal.
          </p>
        </div>
      </BrandedShell>
    );
  }

  // Frozen / archived / deleted → branded unavailable page (CP-15).
  const unavailable =
    gate && (gate.billingState === "frozen" || gate.status === "archived" || gate.status === "deleted");

  if (gate && unavailable) {
    return (
      <BrandedShell businessName={gate.businessName}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2.2rem" }}>{gate.billingState === "frozen" ? "🔒" : "📦"}</div>
          <h1 style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.6rem" }}>
            {gate.billingState === "frozen" ? "Service temporarily frozen" : "This portal is archived"}
          </h1>
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.5rem", maxWidth: 420, marginInline: "auto", lineHeight: 1.6 }}>
            {gate.billingState === "frozen"
              ? "The annual credits weren't paid, so the shop and dashboard are paused. Your agency can restore everything instantly — nothing was lost."
              : "Your agency archived this portal. Ask them to restore it if you need access again."}
          </p>
        </div>
      </BrandedShell>
    );
  }

  if (gate && gate.authed && workspace) {
    return (
      <>
        {/* The owner portal sits outside the console layout, so it mounts its
            own toast + confirm hosts here (the studios call toast()/confirmDialog()). */}
        <ToastHost />
        <ConfirmHost />
        <OwnerWorkspaceView workspace={workspace} onLogout={logout} onChanged={(w) => setWorkspace(w ?? workspace)} />
      </>
    );
  }

  return (
    <BrandedShell businessName={gate?.businessName ?? "Client Portal"}>
      <div style={{ maxWidth: 380, width: "100%" }}>
        <div style={{ textAlign: "center", marginBottom: "1.25rem" }}>
          <div style={{ fontSize: "2rem" }}>🔐</div>
          <h1 style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)", marginTop: "0.5rem" }}>
            {gate?.businessName ?? "…"} — Owner access
          </h1>
          <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "0.35rem" }}>
            Enter the access code sent to you by your agency. (It never appears in links.)
          </p>
        </div>

        <div className="card" style={{ padding: "1.15rem" }}>
          {gate?.locked ? (
            <div style={{ fontSize: "0.78rem", color: "#F87171", marginBottom: "0.75rem" }}>
              Too many attempts — the gate is locked for {gate.lockMinutes} minutes.
            </div>
          ) : null}

          <label htmlFor="owner-code" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>
            Access code {gate ? `(${gate.codeDigits} digits)` : ""}
          </label>
          <input
            id="owner-code"
            className="input"
            style={{ marginTop: "0.35rem", letterSpacing: "0.4em", textAlign: "center", fontSize: "1.05rem" }}
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={"•".repeat(gate?.codeDigits ?? 6)}
            disabled={gate?.locked ?? false}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && code) void submitCode();
            }}
          />

          {gate?.needsCaptcha && gate.captcha ? (
            <div style={{ marginTop: "0.75rem" }}>
              <label htmlFor="owner-captcha" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>
                {gate.captcha.question}
              </label>
              <input
                id="owner-captcha"
                className="input"
                style={{ marginTop: "0.35rem" }}
                value={captchaAnswer}
                inputMode="numeric"
                onChange={(e) => setCaptchaAnswer(e.target.value.replace(/\D/g, ""))}
              />
            </div>
          ) : null}

          <button
            type="button"
            id="owner-login"
            className="btn-primary"
            style={{ width: "100%", marginTop: "0.9rem" }}
            disabled={busy || !code || (gate?.locked ?? false)}
            onClick={() => void submitCode()}
          >
            {busy ? "Checking…" : "Open my dashboard"}
          </button>

          <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginTop: "0.75rem", fontSize: "0.72rem", color: "var(--text-secondary)", cursor: "pointer" }}>
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember this device for 30 days
          </label>

          {error ? (
            <div id="owner-login-error" style={{ fontSize: "0.75rem", color: "#F87171", marginTop: "0.65rem" }}>
              {error}
            </div>
          ) : null}

          <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "0.9rem", lineHeight: 1.55 }}>
            Your agency manages access to this portal and can reset your code. Wrong codes are limited to{" "}
            {gate?.policy.maxAttempts ?? 5} attempts before a 15-minute lock.
          </div>
        </div>
      </div>
    </BrandedShell>
  );
}

function BrandedShell({ businessName, children }: { businessName: string; children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-base)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "1.5rem" }}>
      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: "1.25rem" }}>
        {businessName} · powered by Cluvex
      </div>
      {children}
    </div>
  );
}
