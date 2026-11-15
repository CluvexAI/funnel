"use client";

// Client Portals — the portal card (plan §5.1): Due banner with Pay, links with
// copy/open, custom link name, access code with reveal/change/reset and the
// Pause / Archive / Delete lifecycle — plus QR, Resend links and health line.

import { useEffect, useRef, useState } from "react";
import { confirmDialog, Modal, toast } from "@/components/pipeline/ui";
import { sameBusinessName } from "@/lib/client-portals/slugs";
import {
  codeAction,
  lifecycleAction,
  patchPortal,
  payPortal,
  resendLinks,
  savePortalAsSnapshot,
} from "./api";
import { badgeFor, copyToClipboard, fmtDate, fmtDateTime, statusColor } from "./helpers";
import type { PortalCard } from "@/lib/client-portals/types";
import { qrImageUrl } from "@/lib/client-portals/pwa";
import { SubscriptionPay } from "@/components/billing/subscription-pay";

const SHOP_HELPER =
  "Buyers only see the shop & checkout — never orders, customers or business data. Installs as the shop app.";

export function PortalCardView({
  card,
  onChanged,
  onEdit,
  onRemoved,
}: {
  card: PortalCard;
  onChanged: (next: PortalCard | null, message?: string) => void;
  onEdit: (card: PortalCard) => void;
  /** Called the moment a delete is confirmed, so the card disappears at once (the server catches up). */
  onRemoved?: (id: string) => void;
}) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [slugEdit, setSlugEdit] = useState<string | null>(null);
  const [codeModal, setCodeModal] = useState<"change" | "reset" | "delete" | null>(null);
  const [newCode, setNewCode] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  // Pay this portal's subscription with money, to the platform (the other way is Build Credits). Opens by itself when the buyer returns from Stripe / PayPal.
  const [moneyOpen, setMoneyOpen] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("sub_portal") === card.id && (p.get("sub_session") || p.get("sub_paypal") || p.get("sub_cancelled"))) setMoneyOpen(true);
  }, [card.id]);
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, []);

  const badge = badgeFor(card.displayState);
  const isDue = card.displayState.startsWith("due");
  const isFrozen = card.displayState === "frozen";
  const isPaused = card.status === "paused";
  const isArchived = card.status === "archived";
  const isDeleted = card.status === "deleted";

  async function run(label: string, fn: () => Promise<{ message?: string } | void>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed.", "error");
    } finally {
      setBusy(null);
    }
  }

  function reveal() {
    if (revealed) {
      setRevealed(null);
      return;
    }
    run("reveal", async () => {
      const res = await codeAction(card.id, "reveal");
      setRevealed(res.code ?? null);
      toast("Code revealed — it hides automatically in 30 seconds.", "info");
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setRevealed(null), res.autoHideMs ?? 30_000);
    });
  }

  async function submitCode(action: "change" | "reset") {
    await run(action, async () => {
      const res = await codeAction(card.id, action, action === "change" ? newCode.trim() || undefined : undefined);
      toast(res.message ?? "Access code updated.", "success");
      setCodeModal(null);
      setNewCode("");
      onChanged(null, res.message);
    });
  }

  async function saveSlug() {
    if (slugEdit == null) return;
    await run("slug", async () => {
      const res = await patchPortal(card.id, { slug: slugEdit });
      toast(res.slugChanged ? "Link name changed — the old link redirects for 90 days." : "Saved.", "success");
      setSlugEdit(null);
      onChanged(res.portal);
    });
  }

  return (
    <div className="card animate-fade-up" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      {/* Due banner (§2 evidence) */}
      {isDue ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            padding: "0.7rem 1rem",
            background: "rgba(234,179,8,0.12)",
            borderBottom: "1px solid rgba(234,179,8,0.3)",
          }}
        >
          <div style={{ flex: 1, fontSize: "0.74rem", color: "#FACC15" }}>
            Due <strong>{card.billing.creditsAmount.toLocaleString("en-IN")} credits</strong> · pay within 30 days (by{" "}
            {fmtDate(card.billing.graceEndsAt)}) or it freezes
          </div>
          <button
            type="button"
            id={`pay-${card.id}`}
            className="btn-primary"
            style={{ fontSize: "0.7rem", padding: "0.42rem 0.85rem" }}
            disabled={busy != null}
            onClick={() =>
              run("pay", async () => {
                const res = await payPortal(card.id);
                toast("Paid — service active for another year.", "success");
                onChanged(res.portal);
              })
            }
          >
            Pay {card.billing.creditsAmount.toLocaleString("en-IN")} · 1 year
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: "0.7rem", padding: "0.42rem 0.85rem" }}
            disabled={busy != null}
            onClick={() => setMoneyOpen(true)}
          >
            Pay with card / UPI
          </button>
        </div>
      ) : null}

      {isFrozen ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            padding: "0.7rem 1rem",
            background: "rgba(239,68,68,0.12)",
            borderBottom: "1px solid rgba(239,68,68,0.3)",
          }}
        >
          <div style={{ flex: 1, fontSize: "0.74rem", color: "#F87171" }}>
            Frozen for non-payment — shop &amp; owner dashboard are unavailable. Pay restores them instantly.
          </div>
          <button
            type="button"
            className="btn-primary"
            style={{ fontSize: "0.7rem", padding: "0.42rem 0.85rem" }}
            disabled={busy != null}
            onClick={() =>
              run("pay", async () => {
                const res = await payPortal(card.id);
                toast("Paid — the portal is live again.", "success");
                onChanged(res.portal);
              })
            }
          >
            Pay {card.billing.creditsAmount.toLocaleString("en-IN")} · 1 year
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: "0.7rem", padding: "0.42rem 0.85rem" }}
            disabled={busy != null}
            onClick={() => setMoneyOpen(true)}
          >
            Pay with card / UPI
          </button>
        </div>
      ) : null}

      <div style={{ padding: "1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.75rem", flex: 1 }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <div className="avatar" style={{ width: 42, height: 42, fontSize: "0.85rem", background: "var(--accent-glow)", color: "var(--accent-light)", display: "grid", placeItems: "center", fontWeight: 800, borderRadius: 12 }}>
            {card.initials}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>{card.businessName}</span>
              <span className={badge.className} title={badge.title}>{badge.label}</span>
            </div>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
              {card.businessName} · tag: {card.niche || "General"}
            </div>
          </div>
          <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={() => onEdit(card)}>
            Edit
          </button>
        </div>

        {/* Customer shop link */}
        <div className="card" style={{ padding: "0.65rem 0.8rem", background: "var(--bg-elevated)" }}>
          <div style={{ fontSize: "0.62rem", fontWeight: 800, color: "var(--text-label)", letterSpacing: "0.08em" }}>
            CUSTOMER SHOP LINK · GIVE TO BUYERS
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.35rem" }}>
            <a href={card.links.shopUrl} target="_blank" rel="noreferrer" style={{ flex: 1, fontSize: "0.75rem", color: "var(--accent-light)", wordBreak: "break-all" }}>
              {card.links.shopUrl}
            </a>
            <button
              type="button"
              title="Copy"
              className="btn-ghost"
              style={{ padding: "0.3rem 0.55rem", fontSize: "0.68rem" }}
              onClick={() => copyToClipboard(card.links.shopUrl).then((ok) => toast(ok ? "Shop link copied." : "Copy failed.", ok ? "success" : "error"))}
            >
              Copy
            </button>
            <a href={card.links.shopUrl} target="_blank" rel="noreferrer" title="Open" className="btn-ghost" style={{ padding: "0.3rem 0.55rem", fontSize: "0.68rem" }}>
              ↗
            </a>
          </div>
          <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.35rem", lineHeight: 1.5 }}>{SHOP_HELPER}</div>
        </div>

        {/* Owner dashboard link */}
        <div className="card" style={{ padding: "0.65rem 0.8rem", background: "var(--bg-elevated)" }}>
          <div style={{ fontSize: "0.62rem", fontWeight: 800, color: "var(--text-label)", letterSpacing: "0.08em" }}>
            OWNER DASHBOARD · PRIVATE
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.35rem" }}>
            <a href={card.links.ownerUrl} target="_blank" rel="noreferrer" style={{ flex: 1, fontSize: "0.75rem", color: "var(--accent-light)", wordBreak: "break-all" }}>
              {card.links.ownerUrl}
            </a>
            <button
              type="button"
              title="Copy"
              className="btn-ghost"
              style={{ padding: "0.3rem 0.55rem", fontSize: "0.68rem" }}
              onClick={() => copyToClipboard(card.links.ownerUrl).then((ok) => toast(ok ? "Owner link copied." : "Copy failed.", ok ? "success" : "error"))}
            >
              Copy
            </button>
            <a href={card.links.ownerUrl} target="_blank" rel="noreferrer" title="Open" className="btn-ghost" style={{ padding: "0.3rem 0.55rem", fontSize: "0.68rem" }}>
              ↗
            </a>
          </div>
        </div>

        {/* Custom link name */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.72rem" }}>
          <span style={{ color: "var(--text-label)", fontWeight: 700 }}>CUSTOM LINK NAME</span>
          {slugEdit == null ? (
            <>
              <code style={{ color: "var(--text-secondary)", fontSize: "0.72rem" }}>/p/{card.slug}</code>
              <button type="button" className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem" }} onClick={() => setSlugEdit(card.slug)}>
                Change
              </button>
            </>
          ) : (
            <>
              <input
                id={`slug-input-${card.id}`}
                className="input"
                style={{ width: 200, padding: "0.3rem 0.5rem", fontSize: "0.72rem" }}
                value={slugEdit}
                onChange={(e) => setSlugEdit(e.target.value.toLowerCase())}
              />
              <button type="button" className="btn-primary" style={{ fontSize: "0.66rem", padding: "0.3rem 0.6rem" }} disabled={busy != null} onClick={saveSlug}>
                Save
              </button>
              <button type="button" className="btn-ghost" style={{ fontSize: "0.66rem", padding: "0.3rem 0.6rem" }} onClick={() => setSlugEdit(null)}>
                Cancel
              </button>
            </>
          )}
        </div>

        {/* Access code */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.72rem", flexWrap: "wrap" }}>
          <span style={{ color: "var(--text-label)", fontWeight: 700 }}>ACCESS CODE</span>
          <code style={{ letterSpacing: "0.35em", color: "var(--text-primary)", fontSize: "0.78rem" }}>
            {revealed ? revealed.split("").join(" ") : "• ".repeat(card.codeDigits).trim()}
          </code>
          <button
            type="button"
            id={`code-eye-${card.id}`}
            title={revealed ? "Hide code" : "Show code"}
            className="btn-ghost"
            style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem" }}
            onClick={reveal}
          >
            {revealed ? "🙈" : "👁"}
          </button>
          <button type="button" className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem" }} onClick={() => setCodeModal("change")}>
            Change code
          </button>
          <button type="button" className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem" }} onClick={() => setCodeModal("reset")}>
            Reset
          </button>
          {card.exclusiveOwnerControl ? (
            <span className="badge badge-neutral" title="The owner took exclusive control — the agency can reset but never reveal.">
              OWNER-CONTROLLED
            </span>
          ) : null}
        </div>

        {/* Health + notifications line */}
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center", fontSize: "0.64rem", color: "var(--text-muted)" }}>
          <span className="badge badge-neutral" title="Notification delivery">Email: <b style={{ color: statusColor(card.notifications.email ?? ""), marginLeft: 4 }}>{card.notifications.email ?? "—"}</b></span>
          <span className="badge badge-neutral" title="Notification delivery">WhatsApp: <b style={{ color: statusColor(card.notifications.whatsapp ?? ""), marginLeft: 4 }}>{card.notifications.whatsapp ?? "—"}</b></span>
          {card.notifications.failed > 0 ? <span className="badge badge-danger">{card.notifications.failed} failed</span> : null}
          <span>· WhatsApp store: {card.health.whatsapp ? "connected" : "not connected"}</span>
          <span>· App: {card.health.appPublished ? "published" : "draft"}</span>
          <span>· {card.health.products} products</span>
          <span>· Last owner login: {card.lastOwnerLoginAt ? fmtDateTime(card.lastOwnerLoginAt) : "never"}</span>
        </div>

        {/* Actions */}
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "auto", flexWrap: "wrap", alignItems: "center" }}>
          {!isDeleted && !isArchived ? (
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: "0.72rem", borderColor: "rgba(234,179,8,0.5)", color: "#FACC15" }}
              disabled={busy != null}
              onClick={() =>
                run(isPaused ? "resume" : "pause", async () => {
                  const res = await lifecycleAction(card.id, isPaused ? "resume" : "pause");
                  toast(res.message, "info");
                  onChanged(res.portal, res.message);
                })
              }
            >
              {isPaused ? "Resume" : "Pause"}
            </button>
          ) : null}

          {!isDeleted ? (
            <button
              type="button"
              id={`archive-${card.id}`}
              className="btn-secondary"
              style={{ fontSize: "0.72rem", opacity: isPaused ? 1 : 0.45 }}
              disabled={!isPaused || busy != null}
              title={isPaused ? "Archive this portal" : "Archive is available only after Pause"}
              onClick={() =>
                run("archive", async () => {
                  const ok = await confirmDialog(
                    `Archive ${card.businessName}? The shop goes offline and the portal hides from the active list. You can restore it later.`,
                    { title: "Archive portal", confirmLabel: "Archive" },
                  );
                  if (!ok) return;
                  const res = await lifecycleAction(card.id, "archive");
                  toast(res.message, "info");
                  onChanged(res.portal, res.message);
                })
              }
            >
              Archive
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: "0.72rem" }}
              disabled={busy != null}
              onClick={() =>
                run("restore", async () => {
                  const res = await lifecycleAction(card.id, "restore");
                  toast(res.message, "info");
                  onChanged(res.portal, res.message);
                })
              }
            >
              Restore
            </button>
          )}

          <button
            type="button"
            id={`delete-${card.id}`}
            className="btn-danger"
            style={{ fontSize: "0.72rem" }}
            disabled={busy != null}
            title="Move to Bin (restore within 30 days)"
            onClick={() => setCodeModal("delete")}
          >
            Delete
          </button>

          <div style={{ flex: 1 }} />

          <button type="button" className="btn-ghost" style={{ fontSize: "0.68rem" }} onClick={() => setQrOpen(true)}>
            QR code
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: "0.68rem" }}
            disabled={busy != null}
            onClick={() =>
              run("resend", async () => {
                const res = await resendLinks(card.id);
                toast(res.message ?? "Links re-sent.", "success");
                onChanged(null, res.message);
              })
            }
          >
            Resend links
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: "0.68rem" }}
            onClick={() =>
              run("snapshot", async () => {
                const res = await savePortalAsSnapshot(card.id);
                toast(`Saved to My Snapshots as "${String(res.snapshot.name)}".`, "success");
              })
            }
          >
            Save as snapshot
          </button>
        </div>
      </div>

      {/* Code change / reset modal */}
      {codeModal && codeModal !== "delete" ? (
        <Modal
          id="code-modal"
          title={codeModal === "change" ? "Change access code" : "Reset access code"}
          subtitle={codeModal === "change" ? "Leave blank to generate a strong code" : "Generates a fresh random code"}
          onClose={() => setCodeModal(null)}
          width={420}
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => setCodeModal(null)}>Cancel</button>
              <button type="button" id="code-modal-confirm" className="btn-primary" disabled={busy != null} onClick={() => submitCode(codeModal)}>
                {codeModal === "change" ? "Change code" : "Reset code"}
              </button>
            </>
          }
        >
          {codeModal === "change" ? (
            <div>
              <label style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }} htmlFor="new-code-input">
                New code ({card.codeDigits} digits)
              </label>
              <input
                id="new-code-input"
                className="input"
                style={{ marginTop: "0.35rem" }}
                value={newCode}
                inputMode="numeric"
                placeholder="auto-generate"
                onChange={(e) => setNewCode(e.target.value.replace(/\D/g, ""))}
              />
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.45rem" }}>
                Weak patterns (000000, 123456…) are rejected. Changing the code signs out every open owner session.
              </div>
            </div>
          ) : (
            <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: 0 }}>
              Reset generates a brand-new random code and signs out every open owner session. The client should be
              re-sent the new code (Resend links sends it as a separate message).
            </p>
          )}
        </Modal>
      ) : null}

      {/* Delete confirm-by-name modal (§5.3) */}
      {codeModal === "delete" ? (
        <DeleteModal
          card={card}
          busy={busy != null}
          onCancel={() => setCodeModal(null)}
          onConfirm={async (name) => {
            // Instant feedback: close the dialog and drop the card now; the request finishes in the background.
            setCodeModal(null);
            onRemoved?.(card.id);
            toast("Moving to Bin…", "info");
            try {
              const res = await lifecycleAction(card.id, "delete", name);
              onChanged(null, res.message);
            } catch (e) {
              toast(e instanceof Error ? e.message : "Delete failed.", "error");
              onChanged(null); // reload the list — the card comes back if the server refused
            }
          }}
        />
      ) : null}

      {/* QR modal */}
      {moneyOpen ? (
        <Modal title="Pay with card / UPI" subtitle={card.businessName} onClose={() => setMoneyOpen(false)} width={460}>
          <SubscriptionPay purpose="portal" portalId={card.id} returnTo="portals" title={`${card.businessName} subscription`} onPaid={() => window.setTimeout(() => window.location.reload(), 1600)} />
        </Modal>
      ) : null}
      {qrOpen ? (
        <Modal id="qr-modal" title={`Shop QR — ${card.businessName}`} subtitle="Print it on tables, posters and packaging" onClose={() => setQrOpen(false)} width={380}>
          <div style={{ display: "grid", placeItems: "center", gap: "0.75rem" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrImageUrl(card.links.shopUrl, 280)} alt={`QR code for ${card.links.shopUrl}`} style={{ borderRadius: "var(--radius-md)", background: "#fff", padding: 8 }} />
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", wordBreak: "break-all", textAlign: "center" }}>{card.links.shopUrl}</div>
            <a className="btn-primary" style={{ fontSize: "0.72rem" }} href={`/shop/${card.slug}/poster`} target="_blank" rel="noreferrer">
              Open printable poster
            </a>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function DeleteModal({
  card,
  busy,
  onCancel,
  onConfirm,
}: {
  card: PortalCard;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (name: string) => void;
}) {
  const [name, setName] = useState("");
  return (
    <Modal
      id="delete-modal"
      title={`Delete ${card.businessName}?`}
      subtitle="Moves to the Bin for 30 days, then it is removed for good; credits are not refunded"
      onClose={onCancel}
      width={440}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
          <button
            type="button"
            id="delete-modal-confirm"
            className="btn-danger"
            disabled={!sameBusinessName(name, card.businessName) || busy}
            onClick={() => onConfirm(name)}
          >
            Delete portal
          </button>
        </>
      }
    >
      <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", lineHeight: 1.55 }}>
        Links stop working immediately. The shop and owner dashboard go offline. Type{" "}
        <strong style={{ color: "var(--text-primary)" }}>{card.businessName}</strong> to confirm.
      </p>
      <input
        id="delete-confirm-name"
        className="input"
        value={name}
        placeholder={card.businessName}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && sameBusinessName(name, card.businessName) && !busy) onConfirm(name); }}
      />
      {name && !sameBusinessName(name, card.businessName) ? (
        <div style={{ fontSize: "0.68rem", color: "var(--red-400, #f87171)", marginTop: 4 }}>The name doesn&apos;t match yet.</div>
      ) : null}
    </Modal>
  );
}
