// Content Studio — Connections (plan §3, §5). FB Page / Instagram / GBP health, OAuth
// entry points (existing /api/auth/facebook and /api/auth/google flows), direct
// connect through each platform's own login dialog, and disconnect with token revocation. Tokens are stored
// encrypted and never shown.

"use client";

import { useEffect, useRef, useState } from "react";
import { toast, confirmDialog } from "@/components/pipeline/ui";
import type { Platform, StudioSnapshot } from "./types";
import { disconnectSocial, redeemGrant, type GrantOption } from "./api";

const PLATFORM_INFO: Record<Platform, { label: string; color: string; hint: string; externalLabel: string }> = {
  facebook: {
    label: "Facebook Page",
    color: "var(--brand-facebook)",
    hint: "Log in with Facebook and allow Facebook to manage and post to your Page.",
    externalLabel: "Page ID",
  },
  instagram: {
    label: "Instagram (Professional)",
    color: "var(--brand-instagram)",
    hint: "Log in with Instagram and allow it to manage comments, publish content and insights. Business or Creator account.",
    externalLabel: "IG User ID",
  },
  gbp: {
    label: "Google Business Profile",
    color: "var(--brand-google-green)",
    hint: "Log in with Google and allow it to manage and post to your Business Profile location.",
    externalLabel: "Location ID",
  },
  linkedin: {
    label: "LinkedIn (profile)",
    color: "var(--brand-linkedin)",
    hint: "Log in with LinkedIn and allow it to share posts on your profile.",
    externalLabel: "Member ID",
  },
};

export function ConnectionsView({
  portalId,
  snapshot,
  refresh,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function disconnect(connectionId: string) {
    if (!(await confirmDialog("Disconnect? The stored token is revoked and scheduled posts for this platform will fail."))) return;
    try {
      await disconnectSocial(portalId, connectionId);
      toast("Disconnected.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Disconnect failed.", "error");
    }
  }

  // ── One-click sign-in: a popup on facebook.com / accounts.google.com, then pick what to connect ──
  const [picker, setPicker] = useState<{ grantId: string; options: GrantOption[]; who: string; note?: string } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const popup = useRef<Window | null>(null);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; social?: boolean; grantId?: string; options?: GrantOption[]; reason?: string; note?: string; fbUser?: { name?: string }; googleUser?: { email?: string }; igUser?: { username?: string } } | null;
      if (!d || typeof d.type !== "string") return;
      if (d.type === "fb-auth-error" || d.type === "google-auth-error" || d.type === "ig-auth-error" || d.type === "li-auth-error") {
        toast(d.reason ?? "Sign-in failed.", "error");
        return;
      }
      if ((d.type === "fb-auth-success" || d.type === "google-auth-success" || d.type === "ig-auth-success" || d.type === "li-auth-success") && d.social && d.grantId) {
        const options = d.options ?? [];
        setPicker({ grantId: d.grantId, options, who: d.fbUser?.name ?? d.googleUser?.email ?? (d.igUser?.username ? `@${d.igUser.username}` : ""), note: d.note });
        setPicked(new Set(options.map((o) => `${o.kind}:${o.id}`)));
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  function signIn(provider: "facebook" | "google" | "instagram" | "linkedin") {
    const url = `/api/auth/${provider}/start?purpose=social&portalId=${encodeURIComponent(portalId)}`;
    const w = 560;
    const h = 720;
    popup.current = window.open(url, `cs-${provider}`, `width=${w},height=${h},left=${Math.round(window.screenX + (window.outerWidth - w) / 2)},top=${Math.round(window.screenY + (window.outerHeight - h) / 2)}`);
    if (!popup.current) toast("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.", "error");
  }

  async function connectPicked() {
    if (!picker) return;
    const picks = picker.options.filter((o) => picked.has(`${o.kind}:${o.id}`)).map((o) => ({ kind: o.kind, id: o.id }));
    if (picks.length === 0) {
      toast("Tick at least one account.", "info");
      return;
    }
    setBusy(true);
    try {
      const r = await redeemGrant(portalId, picker.grantId, picks);
      toast(`Connected ${r.connected} account${r.connected === 1 ? "" : "s"}.`, "success");
      setPicker(null);
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Connect failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.7rem" }}>
        <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>Log in to post on schedule or with one click</div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="btn-primary" onClick={() => signIn("instagram")} data-testid="cs-connect-instagram">
            Log in with Instagram
          </button>
          <button type="button" className="btn-primary" onClick={() => signIn("facebook")} data-testid="cs-connect-facebook">
            Log in with Facebook — Pages
          </button>
          <button type="button" className="btn-primary" onClick={() => signIn("google")} data-testid="cs-connect-google">
            Log in with Google — Business Profile
          </button>
          <button type="button" className="btn-primary" onClick={() => signIn("linkedin")} data-testid="cs-connect-linkedin">
            Log in with LinkedIn — Profile
          </button>
        </div>
        <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }} data-testid="cs-ig-permissions">
          <strong>Instagram will ask you to allow:</strong> view profile &amp; media (required) · manage comments · publish content · manage insights. Needs an Instagram Professional (Business or Creator) account.
        </div>
        <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
          You sign in on Facebook&apos;s / Google&apos;s / LinkedIn&apos;s own page, then choose which Pages, Instagram accounts and locations to connect. Tokens are stored encrypted on the server and are never shown. Once connected, every draft gets <strong>Post now</strong>, or schedule it from the calendar.
        </div>
      </div>

      {picker && (
        <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.6rem", borderColor: "var(--accent)" }} data-testid="cs-picker">
          <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
            Choose what to connect{picker.who ? ` — signed in as ${picker.who}` : ""}
          </div>
          {picker.options.length === 0 ? (
            <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>{picker.note ?? "Nothing to connect for this account."}</div>
          ) : (
            <div style={{ display: "grid", gap: "0.35rem" }}>
              {picker.options.map((o) => {
                const key = `${o.kind}:${o.id}`;
                return (
                  <label key={key} style={{ display: "flex", gap: "0.55rem", alignItems: "center", fontSize: "0.82rem", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={picked.has(key)}
                      onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; })}
                    />
                    <strong>{o.label}</strong>
                    {o.sub ? <span style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>{o.sub}</span> : null}
                  </label>
                );
              })}
            </div>
          )}
          {picker.note && picker.options.length > 0 ? <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{picker.note}</div> : null}
          <div style={{ display: "flex", gap: "0.4rem" }}>
            {picker.options.length > 0 && (
              <button className="btn-primary" onClick={connectPicked} disabled={busy}>
                {busy ? "Connecting…" : "Connect selected"}
              </button>
            )}
            <button className="btn-ghost" onClick={() => setPicker(null)}>
              Close
            </button>
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "0.8rem" }}>
        {(Object.keys(PLATFORM_INFO) as Platform[]).map((platform) => {
          const info = PLATFORM_INFO[platform];
          const conns = snapshot.connections.filter((c) => c.platform === platform);
          return (
            <div key={platform} className="card" style={{ padding: "1rem", display: "grid", gap: "0.6rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    background: info.color,
                    color: "var(--white)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 800,
                  }}
                >
                  {info.label.charAt(0)}
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{info.label}</div>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{info.hint}</div>
                </div>
              </div>

              {conns.length === 0 && <div className="badge badge-neutral" style={{ justifySelf: "start" }}>Not connected</div>}
              {conns.map((c) => (
                <div key={c.id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.55rem 0.75rem", display: "grid", gap: "0.35rem" }}>
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                    <span className={`badge ${c.healthOk ? "badge-success" : "badge-danger"}`}>{c.healthOk ? "healthy" : "reconnect needed"}</span>
                    <span style={{ fontWeight: 600, fontSize: "0.82rem" }}>{c.name || c.externalId}</span>
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {info.externalLabel}: {c.externalId}
                    {c.expiresAt ? ` · token expires ${new Date(c.expiresAt).toLocaleDateString()}` : ""}
                  </div>
                  {!c.healthOk && <div style={{ fontSize: "0.72rem", color: "var(--red-400)" }}>⚠ {c.healthReason}</div>}
                  <div style={{ display: "flex", gap: "0.4rem" }}>
                    <button className="btn-ghost" style={{ padding: "0.25rem 0.65rem", fontSize: "0.72rem" }} onClick={() => disconnect(c.id)}>
                      Disconnect
                    </button>
                  </div>
                </div>
              ))}

              <button className="btn-primary" style={{ justifySelf: "start" }} onClick={() => signIn(platform === "gbp" ? "google" : platform === "instagram" ? "instagram" : platform === "linkedin" ? "linkedin" : "facebook")} data-testid={`cs-login-${platform}`}>
                {conns.length > 0 ? "Log in again / add another" : `Log in & connect ${info.label}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}