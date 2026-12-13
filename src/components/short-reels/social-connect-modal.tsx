"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { card, err, field, lab, muted, pill } from "./ui";
import { confirmDialog } from "@/components/ui/dialogs";

export interface ConnectedAccount {
  id: string;
  platform: string;
  name: string;
  handle?: string;
  status: string;
  mode: string;
}

interface Option {
  kind: string;
  id: string;
  label: string;
  sub?: string;
}

export function SocialConnectModal({
  brandId,
  brands,
  initialPlatform,
  onClose,
  onChanged,
}: {
  brandId: string;
  brands: { id: string; name: string }[];
  initialPlatform?: "youtube" | "instagram" | null;
  onClose: () => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [selectedBrand, setSelectedBrand] = useState(brandId || brands[0]?.id || "");
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [platforms, setPlatforms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  // Popup state
  const popup = useRef<Window | null>(null);
  const watch = useRef<ReturnType<typeof setInterval> | null>(null);
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const [pickGrant, setPickGrant] = useState<{ grantId: string; options: Option[]; who: string } | null>(null);
  const [pickedOption, setPickedOption] = useState<string>("");

  // Test account
  const [showTest, setShowTest] = useState(false);
  const [testName, setTestName] = useState("");

  const loadData = useCallback(async (bId: string) => {
    if (!bId) return;
    setLoading(true);
    const [accRes, platRes] = await Promise.all([api.accounts(bId), api.platforms(bId)]);
    setLoading(false);
    if (accRes.ok) setAccounts(accRes.data.accounts);
    if (platRes.ok) setPlatforms(platRes.data.platforms);
  }, []);

  useEffect(() => {
    if (selectedBrand) void loadData(selectedBrand);
  }, [selectedBrand, loadData]);

  // Handle postMessage from OAuth popup
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data as {
        type?: string;
        social?: boolean;
        grantId?: string;
        options?: Option[];
        reason?: string;
        googleUser?: { email?: string };
        igUser?: { username?: string };
        fbUser?: { name?: string };
      } | null;
      if (!d || typeof d.type !== "string") return;

      if (/-auth-success$/.test(d.type) && d.social && d.grantId && Array.isArray(d.options)) {
        if (watch.current) clearInterval(watch.current);
        setWaitingFor(null);
        setError("");
        const who = d.googleUser?.email ?? (d.igUser?.username ? `@${d.igUser.username}` : d.fbUser?.name ?? "");
        if (d.options.length === 1) {
          // Exactly one channel/page, confirm immediately
          void confirmSelection(d.grantId, [{ kind: d.options[0].kind, id: d.options[0].id }]);
        } else if (d.options.length > 1) {
          setPickGrant({ grantId: d.grantId, options: d.options, who });
          setPickedOption(`${d.options[0].kind}:${d.options[0].id}`);
        } else {
          setError("No channel or account was found for that login.");
        }
      } else if (/-auth-error$/.test(d.type)) {
        if (watch.current) clearInterval(watch.current);
        setWaitingFor(null);
        setError(d.reason || "The account sign-in was cancelled or failed.");
      }
    };

    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      if (watch.current) clearInterval(watch.current);
    };
  }, [selectedBrand]);

  const openPopup = (url: string, title: string) => {
    setError("");
    setNote("");
    const w = 580,
      h = 720;
    const p = window.open(
      url,
      "social-oauth",
      `width=${w},height=${h},left=${Math.round(window.screenX + (window.outerWidth - w) / 2)},top=${Math.round(
        window.screenY + (window.outerHeight - h) / 2
      )}`
    );
    if (!p) {
      setError("Popup was blocked by your browser. Please allow popups for this site and try again.");
      return;
    }
    popup.current = p;
    setWaitingFor(title);
    if (watch.current) clearInterval(watch.current);
    watch.current = setInterval(() => {
      if (popup.current?.closed) {
        if (watch.current) clearInterval(watch.current);
        setWaitingFor(null);
      }
    }, 800);
  };

  const startLogin = (platform: "youtube" | "instagram") => {
    const p = platforms.find((x) => x.key === platform);
    if (!p) {
      setError(`Platform ${platform} configuration not found.`);
      return;
    }
    const url = platform === "instagram" ? p.startDirect || p.start : p.start;
    if (!url) {
      setError(
        `${p.label} credentials are not yet configured on this server. Ask an admin to set them, or use a test account below.`
      );
      return;
    }
    openPopup(url, p.label);
  };

  // Auto trigger initial platform if asked
  useEffect(() => {
    if (initialPlatform && platforms.length > 0 && !waitingFor && !pickGrant) {
      startLogin(initialPlatform);
    }
  }, [initialPlatform, platforms]);

  const confirmSelection = async (grantId: string, picks: { kind: string; id: string }[]) => {
    setBusy("confirm");
    setError("");
    const r = await api.confirmGrant(selectedBrand, grantId, picks);
    setBusy("");
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setPickGrant(null);
    setNote(`Connected: ${r.data.accounts.map((a: any) => a.name).join(", ")}`);
    await loadData(selectedBrand);
    if (onChanged) await onChanged();
  };

  const handleDisconnect = async (accountId: string, name: string) => {
    if (!(await confirmDialog(`Disconnect "${name}"?`))) return;
    setBusy(`disc-${accountId}`);
    const r = await api.disconnect(selectedBrand, accountId);
    setBusy("");
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await loadData(selectedBrand);
    if (onChanged) await onChanged();
  };

  const handleAddTest = async (platform: "youtube" | "instagram") => {
    setBusy(`test-${platform}`);
    setError("");
    const defaultName = platform === "youtube" ? "My YouTube Channel" : "my_instagram_page";
    const name = testName.trim() || defaultName;
    const r = await api.connectTest(selectedBrand, platform, name);
    setBusy("");
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setNote(`Test account "${name}" added.`);
    setTestName("");
    await loadData(selectedBrand);
    if (onChanged) await onChanged();
  };

  const ytAccounts = accounts.filter((a) => a.platform === "youtube");
  const igAccounts = accounts.filter((a) => a.platform === "instagram");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect YouTube and Instagram accounts"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 90,
        background: "rgba(0,0,0,.7)",
        display: "grid",
        placeItems: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          ...card,
          maxWidth: 600,
          width: "100%",
          padding: "1.4rem",
          display: "grid",
          gap: 14,
          maxHeight: "90vh",
          overflowY: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: "1.15rem" }}>Login &amp; Connect Accounts</h2>
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: "4px 10px", fontSize: "0.8rem" }}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <p style={{ ...muted, margin: 0, fontSize: "0.82rem" }}>
          Connect your <b>YouTube</b> and <b>Instagram</b> accounts to publish and schedule short reels directly from
          Short Video Reels.
        </p>

        {brands.length > 1 ? (
          <div>
            <label htmlFor="brand-select" style={lab}>
              Brand
            </label>
            <select
              id="brand-select"
              style={field}
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
            >
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {error ? (
          <p role="alert" style={{ ...err, margin: 0 }}>
            {error}
          </p>
        ) : null}
        {note ? (
          <p role="status" style={{ ...muted, color: "#22C55E", margin: 0 }}>
            ✓ {note}
          </p>
        ) : null}

        {waitingFor ? (
          <div
            style={{
              padding: "1rem",
              background: "rgba(56,189,248,0.1)",
              borderRadius: 12,
              border: "1px solid #38BDF8",
              textAlign: "center",
            }}
          >
            <b>Waiting for {waitingFor} sign-in…</b>
            <p style={{ ...muted, fontSize: "0.8rem", margin: "4px 0 0" }}>
              Please complete authorization in the popup window.
            </p>
          </div>
        ) : null}

        {pickGrant ? (
          <div
            style={{
              padding: "1rem",
              background: "var(--bg-panel)",
              borderRadius: 12,
              border: "1px solid var(--border)",
              display: "grid",
              gap: 8,
            }}
          >
            <b>Choose channel or account ({pickGrant.who}):</b>
            <div style={{ display: "grid", gap: 6 }}>
              {pickGrant.options.map((opt) => (
                <label
                  key={`${opt.kind}:${opt.id}`}
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    cursor: "pointer",
                    fontSize: "0.84rem",
                  }}
                >
                  <input
                    type="radio"
                    name="grant-pick"
                    checked={pickedOption === `${opt.kind}:${opt.id}`}
                    onChange={() => setPickedOption(`${opt.kind}:${opt.id}`)}
                  />
                  <span>
                    <b>{opt.label}</b> {opt.sub ? <span style={muted}>({opt.sub})</span> : null}
                  </span>
                </label>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="btn-primary"
                disabled={!pickedOption || busy === "confirm"}
                onClick={() => {
                  const [kind, ...id] = pickedOption.split(":");
                  void confirmSelection(pickGrant.grantId, [{ kind, id: id.join(":") }]);
                }}
              >
                {busy === "confirm" ? "Connecting…" : "Confirm & Connect"}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setPickGrant(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {/* 1. YouTube Section */}
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 14,
            padding: "1rem",
            display: "grid",
            gap: 10,
            background: "var(--bg-panel)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: "1.3rem" }}>🔴</span>
              <div>
                <b style={{ fontSize: "0.95rem" }}>YouTube Shorts</b>
                <div style={{ ...muted, fontSize: "0.74rem" }}>Post directly to your YouTube Channel</div>
              </div>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ padding: "6px 14px", fontSize: "0.8rem", background: "#EF4444", borderColor: "#EF4444" }}
              disabled={!!waitingFor || !!busy}
              onClick={() => startLogin("youtube")}
            >
              {ytAccounts.length ? "＋ Connect Another Channel" : "Login YouTube"}
            </button>
          </div>

          {loading ? (
            <p style={{ ...muted, margin: 0, fontSize: "0.8rem" }}>Checking accounts…</p>
          ) : ytAccounts.length ? (
            <div style={{ display: "grid", gap: 6 }}>
              {ytAccounts.map((a) => (
                <div
                  key={a.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "6px 10px",
                    background: "rgba(255,255,255,0.03)",
                    borderRadius: 8,
                    fontSize: "0.82rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={pill(a.status === "connected" ? "#22C55E" : "#EAB308")}>
                      {a.status === "connected" ? "Connected" : a.status}
                    </span>
                    <b>{a.name}</b>
                    {a.mode === "sandbox" ? <span style={{ ...muted, fontSize: "0.72rem" }}>(Test channel)</span> : null}
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "2px 8px", fontSize: "0.72rem", color: "#EF4444" }}
                    disabled={busy === `disc-${a.id}`}
                    onClick={() => void handleDisconnect(a.id, a.name)}
                  >
                    Disconnect
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ ...muted, fontSize: "0.8rem" }}>
              No YouTube channel connected yet. Click <b>Login YouTube</b> above to authorize your channel.
            </div>
          )}
        </div>

        {/* 2. Instagram Section */}
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 14,
            padding: "1rem",
            display: "grid",
            gap: 10,
            background: "var(--bg-panel)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: "1.3rem" }}>📸</span>
              <div>
                <b style={{ fontSize: "0.95rem" }}>Instagram Reels</b>
                <div style={{ ...muted, fontSize: "0.74rem" }}>Post directly to your Instagram Professional Account</div>
              </div>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ padding: "6px 14px", fontSize: "0.8rem", background: "#E4405F", borderColor: "#E4405F" }}
              disabled={!!waitingFor || !!busy}
              onClick={() => startLogin("instagram")}
            >
              {igAccounts.length ? "＋ Connect Another Account" : "Login Instagram"}
            </button>
          </div>

          {loading ? (
            <p style={{ ...muted, margin: 0, fontSize: "0.8rem" }}>Checking accounts…</p>
          ) : igAccounts.length ? (
            <div style={{ display: "grid", gap: 6 }}>
              {igAccounts.map((a) => (
                <div
                  key={a.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "6px 10px",
                    background: "rgba(255,255,255,0.03)",
                    borderRadius: 8,
                    fontSize: "0.82rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={pill(a.status === "connected" ? "#22C55E" : "#EAB308")}>
                      {a.status === "connected" ? "Connected" : a.status}
                    </span>
                    <b>{a.handle ? `@${a.handle}` : a.name}</b>
                    {a.mode === "sandbox" ? <span style={{ ...muted, fontSize: "0.72rem" }}>(Test account)</span> : null}
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "2px 8px", fontSize: "0.72rem", color: "#EF4444" }}
                    disabled={busy === `disc-${a.id}`}
                    onClick={() => void handleDisconnect(a.id, a.name)}
                  >
                    Disconnect
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ ...muted, fontSize: "0.8rem" }}>
              No Instagram account connected yet. Click <b>Login Instagram</b> above to authorize your account.
            </div>
          )}
        </div>

        {/* Sandbox Test Accounts Section */}
        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
          <button
            type="button"
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: "var(--accent)",
              fontSize: "0.78rem",
              padding: 0,
            }}
            onClick={() => setShowTest((v) => !v)}
          >
            {showTest ? "▲ Hide sandbox test options" : "▼ Testing without real credentials? Add test account"}
          </button>

          {showTest ? (
            <div
              style={{
                marginTop: 8,
                padding: "0.8rem",
                borderRadius: 10,
                background: "rgba(0,0,0,0.2)",
                border: "1px dashed var(--border)",
                display: "grid",
                gap: 8,
              }}
            >
              <p style={{ ...muted, margin: 0, fontSize: "0.76rem" }}>
                A test account simulates successful scheduling and posting in Cluvex without sending to real platforms.
              </p>
              <input
                style={field}
                placeholder="Account name (e.g. My Demo Channel)"
                value={testName}
                onChange={(e) => setTestName(e.target.value)}
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: "0.78rem" }}
                  disabled={busy === "test-youtube"}
                  onClick={() => void handleAddTest("youtube")}
                >
                  {busy === "test-youtube" ? "Adding…" : "＋ Add Test YouTube Channel"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: "0.78rem" }}
                  disabled={busy === "test-instagram"}
                  onClick={() => void handleAddTest("instagram")}
                >
                  {busy === "test-instagram" ? "Adding…" : "＋ Add Test Instagram Account"}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
          <button type="button" className="btn-primary" onClick={onClose} style={{ padding: "6px 20px" }}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
