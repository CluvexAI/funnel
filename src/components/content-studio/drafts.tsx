// Content Studio — Drafts & Approvals (plan §3, §9). Every pending variant across the
// client's items, with bulk approve/reject and per-item editing via the shared
// ItemEditor. Human-approval gate first; autonomy relaxations happen in Settings.

"use client";

import { useEffect, useRef, useState } from "react";
import { toast, confirmDialog } from "@/components/pipeline/ui";
import type { CalendarItem, PostVariant, StudioSnapshot } from "./types";
import { ItemEditor, StatusBadge } from "./item-editor";
import { VariantPreview } from "./previews";
import { createCreatives, publishNow, variantAction } from "./api";

export function DraftsView({
  portalId,
  snapshot,
  businessName,
  refresh,
  withBusy,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  businessName: string;
  refresh: () => Promise<void>;
  withBusy: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [editingItem, setEditingItem] = useState<CalendarItem | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const pending = snapshot.variants.filter((v) => v.status === "drafted" || v.status === "pending_approval" || v.status === "failed");
  const ready = snapshot.variants.filter((v) => v.status === "approved" || v.status === "scheduled");
  const done = snapshot.variants.filter((v) => v.status === "published" || v.status === "rolled_back");

  // Every draft gets a flyer image + viral reel on its topic. New drafts get them from the server; older ones
  // without any media are filled in here once (one request per draft), then we poll while the reel renders.
  const requested = useRef<Set<string>>(new Set());
  const working = snapshot.variants.some((v) => v.extra.creative?.status === "working");
  useEffect(() => {
    const items = new Map<string, string>();
    for (const v of pending) {
      if (v.mediaIds.length === 0 && !v.extra.creative && !requested.current.has(v.calendarItemId)) items.set(v.calendarItemId, v.id);
    }
    if (items.size === 0) return;
    for (const [itemId, variantId] of items) requested.current.add(itemId);
    void (async () => {
      for (const variantId of items.values()) await createCreatives(portalId, variantId).catch(() => undefined);
      await refresh();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.variants]);
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working]);

  async function bulk(action: "approve" | "reject") {
    if (selected.length === 0) {
      toast("Select variants first (checkboxes).", "info");
      return;
    }
    if (action === "reject" && !(await confirmDialog(`Reject ${selected.length} variant(s)?`))) return;
    await withBusy(async () => {
      let ok = 0;
      for (const id of selected) {
        try {
          await variantAction(portalId, id, action);
          ok++;
        } catch (e) {
          toast(e instanceof Error ? e.message : "Bulk action failed.", "error");
        }
      }
      toast(`${action}d ${ok} variant${ok === 1 ? "" : "s"}.`, "success");
      setSelected([]);
      await refresh();
    });
  }

  /** One-click direct post of one platform variant (the click is the approval). */
  async function postNow(v: PostVariant) {
    const connected = snapshot.connections.some((c) => c.platform === v.platform && c.healthOk);
    if (!connected) {
      toast(`Connect ${v.platform === "gbp" ? "Google Business Profile" : v.platform === "instagram" ? "Instagram" : v.platform === "linkedin" ? "LinkedIn" : "a Facebook Page"} first (Connections tab).`, "info");
      return;
    }
    if (!(await confirmDialog(`Post this to ${v.platform === "gbp" ? "Google Business Profile" : v.platform === "linkedin" ? "LinkedIn" : v.platform} right now?`))) return;
    await withBusy(async () => {
      try {
        const r = await publishNow(portalId, v.id);
        if (r.state === "published") {
          toast(r.mode === "sandbox" ? "Sandbox mode: post simulated (nothing went live). Set CS_PUBLISH_MODE=live to post for real." : "Posted.", r.mode === "sandbox" ? "info" : "success");
        } else if (r.state === "retrying") {
          toast(`Not posted yet — will retry: ${r.error ?? ""}`, "info");
        } else {
          toast(r.error ?? "Posting failed.", "error");
        }
      } catch (e) {
        toast(e instanceof Error ? e.message : "Posting failed.", "error");
      }
      await refresh();
    });
  }

  function itemOf(variantId: string): CalendarItem | undefined {
    const v = snapshot.variants.find((x) => x.id === variantId);
    return v ? snapshot.items.find((i) => i.id === v.calendarItemId) : undefined;
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn-primary" onClick={() => bulk("approve")}>
          Approve selected ({selected.length})
        </button>
        <button className="btn-secondary" onClick={() => bulk("reject")}>
          Reject selected
        </button>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
          Autonomy: <strong>{snapshot.settings.autonomyLevel.replace(/_/g, " ")}</strong> · policy-failed drafts always require manual attention
        </span>
      </div>

      <Section title={`Awaiting approval (${pending.length})`} empty="Nothing awaiting approval.">
        {pending.map((v) => {
          const item = itemOf(v.id);
          return (
            <div key={v.id} className="card" style={{ padding: "0.9rem", display: "grid", gridTemplateColumns: "auto 1fr minmax(260px, 360px)", gap: "0.8rem", alignItems: "start" }}>
              <input
                type="checkbox"
                checked={selected.includes(v.id)}
                onChange={() => setSelected((s) => (s.includes(v.id) ? s.filter((x) => x !== v.id) : [...s, v.id]))}
                aria-label={`Select ${v.platform} variant`}
                style={{ marginTop: "0.3rem" }}
              />
              <div style={{ display: "grid", gap: "0.45rem" }}>
                <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
                  <StatusBadge status={v.status} />
                  <span className="badge badge-neutral">{v.platform}</span>
                  {v.policyStatus !== "pass" && (
                    <span className={`badge ${v.policyStatus === "failed" ? "badge-danger" : "badge-warning"}`} title={v.policyReasons.join("\n")}>
                      policy: {v.policyStatus}
                    </span>
                  )}
                  {item && (
                    <button className="btn-ghost" style={{ padding: "0.15rem 0.55rem", fontSize: "0.72rem" }} onClick={() => setEditingItem(item)}>
                      {item.title}
                    </button>
                  )}
                </div>
                <div style={{ fontSize: "0.8rem", whiteSpace: "pre-wrap", color: "var(--text-secondary)" }}>
                  {v.caption.slice(0, 260)}
                  {v.caption.length > 260 ? "…" : ""}
                </div>
                {v.policyReasons.length > 0 && (
                  <div style={{ fontSize: "0.72rem", color: "var(--red-400)" }}>
                    {v.policyReasons.map((r, i) => (
                      <div key={i}>⚠ {r}</div>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  <button
                    className="btn-primary"
                    style={{ padding: "0.35rem 0.85rem", fontSize: "0.76rem" }}
                    onClick={() => void withBusy(async () => {
                      await variantAction(portalId, v.id, "approve");
                      toast("Approved.", "success");
                      await refresh();
                    })}
                  >
                    Approve
                  </button>
                  <button
                    className="btn-secondary"
                    style={{ padding: "0.35rem 0.85rem", fontSize: "0.76rem" }}
                    onClick={() => void withBusy(async () => {
                      await variantAction(portalId, v.id, "reject");
                      toast("Rejected.", "success");
                      await refresh();
                    })}
                  >
                    Reject
                  </button>
                  <button
                    className="btn-ghost"
                    style={{ padding: "0.35rem 0.85rem", fontSize: "0.76rem" }}
                    onClick={() => void withBusy(async () => {
                      await variantAction(portalId, v.id, "regenerate");
                      toast("Regenerated.", "success");
                      await refresh();
                    })}
                  >
                    ✨ Regenerate
                  </button>
                  <button
                    className="btn-primary"
                    style={{ padding: "0.35rem 0.85rem", fontSize: "0.76rem" }}
                    onClick={() => void postNow(v)}
                    disabled={v.policyStatus === "failed"}
                    title={v.policyStatus === "failed" ? "Policy Guard blocked this draft" : "Publish immediately"}
                  >
                    ⚡ Post now
                  </button>
                  {item && (
                    <button className="btn-ghost" style={{ padding: "0.35rem 0.85rem", fontSize: "0.76rem" }} onClick={() => setEditingItem(item)}>
                      🗓 Schedule
                    </button>
                  )}
                </div>
              </div>
              <VariantPreview
                variant={v}
                media={snapshot.media}
                businessName={businessName}
                onCreateCreative={() => void createCreatives(portalId, v.id).then(() => refresh()).catch((e) => toast(e instanceof Error ? e.message : "Could not create the flyer.", "error"))}
              />
            </div>
          );
        })}
      </Section>

      <Section title={`Approved & scheduled (${ready.length})`} empty="Nothing approved yet.">
        {ready.map((v) => {
          const item = itemOf(v.id);
          return (
            <div key={v.id} className="card" style={{ padding: "0.75rem 0.9rem", display: "flex", gap: "0.7rem", alignItems: "center", flexWrap: "wrap" }}>
              <StatusBadge status={v.status} />
              <span className="badge badge-neutral">{v.platform}</span>
              <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>{item?.title ?? ""}</span>
              <span style={{ flex: 1 }} />
              {item && (
                <button className="btn-ghost" style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }} onClick={() => setEditingItem(item)}>
                  Open
                </button>
              )}
            </div>
          );
        })}
      </Section>

      <Section title={`Published (${done.length})`} empty="Nothing published yet.">
        {done.map((v) => {
          const item = itemOf(v.id);
          return (
            <div key={v.id} className="card" style={{ padding: "0.75rem 0.9rem", display: "flex", gap: "0.7rem", alignItems: "center", flexWrap: "wrap" }}>
              <StatusBadge status={v.status} />
              <span className="badge badge-neutral">{v.platform}</span>
              <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>{item?.title ?? ""}</span>
              <span style={{ flex: 1 }} />
              {v.permalink && (
                <a className="btn-ghost" style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }} href={v.permalink} target="_blank" rel="noreferrer">
                  View post ↗
                </a>
              )}
              {item && (
                <button className="btn-ghost" style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }} onClick={() => setEditingItem(item)}>
                  Open
                </button>
              )}
            </div>
          );
        })}
      </Section>

      {editingItem && (
        <ItemEditor
          item={editingItem}
          snapshot={snapshot}
          businessName={businessName}
          timezone={snapshot.settings.timezone}
          onClose={() => setEditingItem(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function Section({ title, empty, children }: { title: string; empty: string; children: React.ReactNode }) {
  const hasContent = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return (
    <div>
      <h3 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.6rem" }}>{title}</h3>
      {hasContent ? (
        <div style={{ display: "grid", gap: "0.7rem" }}>{children}</div>
      ) : (
        <div className="card" style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.82rem" }}>
          {empty}
        </div>
      )}
    </div>
  );
}
