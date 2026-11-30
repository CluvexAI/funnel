// Content Studio — shared calendar item editor (plan §9 "inline edit of each platform
// variant, side-by-side preview per platform, bulk approve/reject, duplicate, pause").
// Used by the Calendar and the Drafts & Approvals views.

"use client";

import { useState } from "react";
import { toast, confirmDialog } from "@/components/pipeline/ui";
import type { CalendarItem, MediaAsset, PostVariant, StudioSnapshot } from "./types";
import { VariantPreview } from "./previews";
import { deleteItem, patchItem, patchVariant, uploadMedia, variantAction } from "./api";

const STATUS_BADGE: Record<string, string> = {
  idea: "badge-neutral",
  drafted: "badge-neutral",
  pending_approval: "badge-warning",
  approved: "badge-accent",
  scheduled: "badge-accent",
  publishing: "badge-accent",
  published: "badge-success",
  failed: "badge-danger",
  paused: "badge-neutral",
  rejected: "badge-danger",
  rolled_back: "badge-danger",
};

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${STATUS_BADGE[status] ?? "badge-neutral"}`}>{status.replace(/_/g, " ")}</span>;
}

function toLocalInput(at: number, timeZone: string): string {
  // Build a datetime-local value in the given timezone using the en-CA date trick.
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(at));
  const get = (t: string) => date.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function tzOffsetMs(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  const wallClockAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return wallClockAsUtc - at;
}

function fromLocalInput(value: string, timeZone: string): number {
  // Interpret the wall-clock value in `timeZone` → UTC ms via the zone offset at that instant.
  const asIfUtc = Date.parse(`${value}:00Z`);
  return asIfUtc - tzOffsetMs(asIfUtc, timeZone);
}

export function ItemEditor({
  item,
  snapshot,
  businessName,
  timezone,
  onClose,
  onChanged,
}: {
  item: CalendarItem;
  snapshot: StudioSnapshot;
  businessName: string;
  timezone: string;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const variants = snapshot.variants.filter((v) => v.calendarItemId === item.id);
  const media = snapshot.media;
  const [title, setTitle] = useState(item.title);
  const [when, setWhen] = useState(toLocalInput(item.scheduledAt, timezone));
  const [notes, setNotes] = useState(item.notes);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);

  async function save() {
    try {
      await patchItem(snapshot.settings.portalId, item.id, {
        title,
        notes,
        scheduledAt: fromLocalInput(when, timezone),
      });
      toast("Item saved.", "success");
      await onChanged();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed.", "error");
    }
  }

  async function remove() {
    if (!(await confirmDialog(`Delete "${item.title}" and its drafts?`))) return;
    try {
      await deleteItem(snapshot.settings.portalId, item.id);
      toast("Item deleted.", "success");
      await onChanged();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Delete failed.", "error");
    }
  }

  async function bulk(action: "approve" | "reject" | "pause" | "resume") {
    const ids = selected.length > 0 ? selected : variants.map((v) => v.id);
    let ok = 0;
    for (const id of ids) {
      try {
        await variantAction(snapshot.settings.portalId, id, action);
        ok++;
      } catch (e) {
        toast(e instanceof Error ? e.message : "Bulk action failed.", "error");
      }
    }
    toast(`${action}d ${ok} variant${ok === 1 ? "" : "s"}.`, "success");
    await onChanged();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: "fixed",
        inset: 0,
        background: "color-mix(in srgb, var(--black) 60%, transparent)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 60,
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{ width: "min(1100px, 96vw)", maxHeight: "92vh", overflow: "auto", padding: "1.25rem" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem" }}>
          <div style={{ display: "grid", gap: "0.55rem", flex: 1 }}>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} style={{ fontWeight: 700, fontSize: "1rem" }} />
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
              <label style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                Scheduled ({timezone})
                <input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} style={{ display: "block", marginTop: "0.2rem" }} />
              </label>
              <div style={{ alignSelf: "flex-end" }}>
                <StatusBadge status={item.status} />
              </div>
            </div>
            <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" rows={2} />
          </div>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Bulk actions */}
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", margin: "0.9rem 0" }}>
          <button className="btn-primary" onClick={() => bulk("approve")}>
            Approve {selected.length > 0 ? `(${selected.length})` : "all"}
          </button>
          <button className="btn-secondary" onClick={() => bulk("reject")}>
            Reject
          </button>
          <button className="btn-secondary" onClick={() => bulk("pause")}>
            Pause
          </button>
          <button className="btn-secondary" onClick={() => bulk("resume")}>
            Resume
          </button>
          <span style={{ flex: 1 }} />
          <button className="btn-danger" onClick={remove}>
            Delete item
          </button>
          <button className="btn-primary" onClick={save}>
            Save changes
          </button>
        </div>

        {/* Variants with side-by-side previews */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "0.9rem" }}>
          {variants.map((variant) => (
            <VariantCard
              key={variant.id}
              variant={variant}
              media={media}
              businessName={businessName}
              timezone={timezone}
              portalId={snapshot.settings.portalId}
              editing={editing === variant.id}
              onToggleEdit={() => setEditing(editing === variant.id ? null : variant.id)}
              selected={selected.includes(variant.id)}
              onToggleSelect={() =>
                setSelected((s) => (s.includes(variant.id) ? s.filter((x) => x !== variant.id) : [...s, variant.id]))
              }
              onChanged={onChanged}
            />
          ))}
          {variants.length === 0 && (
            <div style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
              No platform drafts yet — open Ideas Inbox and use “Draft for FB/IG/GBP”.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function VariantCard({
  variant,
  media,
  businessName,
  timezone,
  portalId,
  editing,
  onToggleEdit,
  selected,
  onToggleSelect,
  onChanged,
}: {
  variant: PostVariant;
  media: MediaAsset[];
  businessName: string;
  timezone: string;
  portalId: string;
  editing: boolean;
  onToggleEdit: () => void;
  selected: boolean;
  onToggleSelect: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [caption, setCaption] = useState(variant.caption);
  const [hashtags, setHashtags] = useState(variant.hashtags.join(" "));
  const [cta, setCta] = useState(variant.cta);
  const [busy, setBusy] = useState(false);

  async function saveVariant() {
    setBusy(true);
    try {
      await patchVariant(portalId, variant.id, {
        caption,
        hashtags: hashtags.split(/\s+/).filter(Boolean),
        cta,
      });
      toast("Variant updated — Policy Guard re-ran.", "success");
      await onChanged();
      onToggleEdit();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function act(action: string) {
    setBusy(true);
    try {
      await variantAction(portalId, variant.id, action);
      toast(`${action} done.`, "success");
      await onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : `${action} failed.`, "error");
    } finally {
      setBusy(false);
    }
  }

  async function attachFile(file: File) {
    setBusy(true);
    try {
      const { media: asset } = await uploadMedia(portalId, file, variant.extra.altText ?? "");
      await patchVariant(portalId, variant.id, { mediaIds: [...variant.mediaIds, asset.id] });
      toast("Media attached.", "success");
      await onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "0.5rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <input type="checkbox" checked={selected} onChange={onToggleSelect} aria-label={`Select ${variant.platform} variant`} />
        <StatusBadge status={variant.status} />
        {variant.policyStatus !== "pass" && (
          <span className={`badge ${variant.policyStatus === "failed" ? "badge-danger" : "badge-warning"}`} title={variant.policyReasons.join("\n")}>
            policy: {variant.policyStatus}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <button className="btn-ghost" style={{ padding: "0.2rem 0.6rem" }} onClick={onToggleEdit}>
          {editing ? "Close editor" : "Edit"}
        </button>
      </div>

      {editing ? (
        <div style={{ display: "grid", gap: "0.45rem" }}>
          <textarea className="input" value={caption} onChange={(e) => setCaption(e.target.value)} rows={7} />
          <input className="input" value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder="#hashtags separated by spaces" />
          <input className="input" value={cta} onChange={(e) => setCta(e.target.value)} placeholder="Call to action" />
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <label className="btn-secondary" style={{ cursor: "pointer" }}>
              Attach media
              <input
                type="file"
                accept="image/*,video/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void attachFile(f);
                }}
              />
            </label>
            <button className="btn-secondary" onClick={() => act("regenerate")} disabled={busy}>
              ✨ Regenerate
            </button>
            <span style={{ flex: 1 }} />
            <button className="btn-primary" onClick={saveVariant} disabled={busy}>
              Save
            </button>
          </div>
          {variant.policyReasons.length > 0 && (
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
              {variant.policyReasons.map((r, i) => (
                <div key={i}>• {r}</div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <VariantPreview variant={variant} media={media} businessName={businessName} />
      )}

      {/* Status actions */}
      <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
        {variant.status === "pending_approval" || variant.status === "drafted" || variant.status === "failed" ? (
          <button className="btn-primary" style={{ padding: "0.35rem 0.8rem", fontSize: "0.75rem" }} onClick={() => act("approve")} disabled={busy}>
            Approve
          </button>
        ) : null}
        {variant.status === "approved" ? (
          <button className="btn-primary" style={{ padding: "0.35rem 0.8rem", fontSize: "0.75rem" }} onClick={() => act("schedule")} disabled={busy}>
            Schedule
          </button>
        ) : null}
        <button className="btn-ghost" style={{ padding: "0.35rem 0.8rem", fontSize: "0.75rem" }} onClick={() => act("duplicate")} disabled={busy}>
          Duplicate
        </button>
        {variant.status === "published" && variant.permalink && (
          <a className="btn-ghost" style={{ padding: "0.35rem 0.8rem", fontSize: "0.75rem" }} href={variant.permalink} target="_blank" rel="noreferrer">
            View post ↗
          </a>
        )}
        {variant.status === "published" && (
          <button className="btn-danger" style={{ padding: "0.35rem 0.8rem", fontSize: "0.75rem" }} onClick={() => act("rollback")} disabled={busy}>
            Rollback
          </button>
        )}
      </div>
      {variant.error && <div style={{ fontSize: "0.72rem", color: "var(--red-400)" }}>⚠ {variant.error}</div>}
    </div>
  );
}
