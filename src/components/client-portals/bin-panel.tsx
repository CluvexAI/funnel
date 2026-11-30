"use client";

// Client Portals — the Bin: deleted portals wait here for 30 days, then are removed for good.
// Restore brings one back (paused); "Delete forever" removes it and all its data now.

import { useState } from "react";
import { confirmDialog, toast } from "@/components/pipeline/ui";
import type { PortalCard } from "@/lib/client-portals/types";
import { lifecycleAction } from "./api";

const DAY = 86_400_000;
const BIN_DAYS = 30;

export function BinPanel({ bin, onChanged }: { bin: PortalCard[]; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function act(card: PortalCard, action: "restore" | "purge") {
    if (action === "purge") {
      const ok = await confirmDialog(`Delete "${card.businessName}" forever? The portal and all its data are removed and this can't be undone.`, {
        title: "Delete forever",
        confirmLabel: "Delete forever",
      });
      if (!ok) return;
    }
    setBusy(card.id);
    try {
      const res = await lifecycleAction(card.id, action);
      toast(res.message, "info");
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed.", "error");
    } finally {
      setBusy(null);
    }
  }

  if (bin.length === 0) {
    return (
      <div className="card" style={{ padding: "2.25rem", textAlign: "center" }}>
        <div style={{ fontSize: "2rem" }}>🗑️</div>
        <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--text-primary)", marginTop: "0.5rem" }}>The Bin is empty</div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.35rem" }}>
          Deleted portals wait here for {BIN_DAYS} days, then are removed for good.
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: "0.7rem" }}>
      {bin.map((c) => {
        const left = Math.max(0, Math.ceil(((c.deletedAt ?? Date.now()) + BIN_DAYS * DAY - Date.now()) / DAY));
        return (
          <div key={c.id} className="card" style={{ padding: "0.9rem 1rem", display: "flex", alignItems: "center", gap: "0.8rem", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>{c.businessName}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Removed for good in {left} day{left === 1 ? "" : "s"}</div>
            </div>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} disabled={busy === c.id} onClick={() => void act(c, "restore")}>
              Restore
            </button>
            <button type="button" className="btn-danger" style={{ fontSize: "0.72rem" }} disabled={busy === c.id} onClick={() => void act(c, "purge")}>
              Delete forever
            </button>
          </div>
        );
      })}
    </div>
  );
}
