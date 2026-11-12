// Content Studio — Calendar (plan §9). Month / week / list views, drag-and-drop
// rescheduling, filters by platform/status/campaign, timezone toggle (client ↔ owner),
// and click-through to the item editor.

"use client";

import { useMemo, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { CalendarItem, StudioSnapshot } from "./types";
import { patchItem } from "./api";
import { ItemEditor, StatusBadge } from "./item-editor";

type View = "month" | "week" | "list";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function dateKey(at: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

function dayLabel(at: number, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short" }).format(new Date(at));
}

function timeLabel(at: number, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(at));
}

/** The UTC ms for the start of the day (in tz) containing `at`. */
function startOfDayInTz(at: number, tz: string): number {
  const key = dateKey(at, tz);
  // Find the UTC instant whose zoned date equals key and whose hour is 0.
  for (let h = -14; h <= 14; h++) {
    const candidate = Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth(), new Date(at).getUTCDate(), h, 0, 0);
    if (dateKey(candidate, tz) === key && Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date(candidate))) % 24 === 0) {
      return candidate;
    }
  }
  return at;
}

const DAY_MS = 24 * 3600 * 1000;

export function CalendarView({
  portalId,
  snapshot,
  timezone,
  ownerTimezone,
  businessName,
  refresh,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  timezone: string;
  ownerTimezone: string;
  businessName: string;
  refresh: () => Promise<void>;
}) {
  const [view, setView] = useState<View>("month");
  const [tz, setTz] = useState(timezone);
  const [filterPlatform, setFilterPlatform] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterCampaign, setFilterCampaign] = useState("");
  const [cursor, setCursor] = useState(() => startOfDayInTz(Date.now(), timezone));
  const [editingItem, setEditingItem] = useState<CalendarItem | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const items = useMemo(() => {
    return snapshot.items.filter((item) => {
      const variants = snapshot.variants.filter((v) => v.calendarItemId === item.id);
      if (filterPlatform && !variants.some((v) => v.platform === filterPlatform)) return false;
      if (filterStatus && item.status !== filterStatus) return false;
      if (filterCampaign && item.campaign !== filterCampaign) return false;
      return true;
    });
  }, [snapshot, filterPlatform, filterStatus, filterCampaign]);

  const campaigns = useMemo(() => Array.from(new Set(snapshot.items.map((i) => i.campaign).filter(Boolean))), [snapshot.items]);

  // Month grid: weeks starting Monday (display), keyed by zoned date.
  const monthDays = useMemo(() => {
    const start = startOfDayInTz(cursor, tz);
    const jsDay = new Date(start).getUTCDay(); // approximate weekday for grid alignment
    const mondayOffset = (jsDay + 6) % 7;
    const gridStart = start - mondayOffset * DAY_MS;
    return Array.from({ length: 42 }, (_, i) => gridStart + i * DAY_MS);
  }, [cursor, tz]);

  const weekDays = useMemo(() => {
    const start = startOfDayInTz(cursor, tz);
    const jsDay = new Date(start).getUTCDay();
    const mondayOffset = (jsDay + 6) % 7;
    return Array.from({ length: 7 }, (_, i) => start - mondayOffset * DAY_MS + i * DAY_MS);
  }, [cursor, tz]);

  function itemsForDay(day: number): CalendarItem[] {
    const key = dateKey(day, tz);
    return items.filter((i) => dateKey(i.scheduledAt, tz) === key).sort((a, b) => a.scheduledAt - b.scheduledAt);
  }

  function shiftCursor(dir: number) {
    const step = view === "month" ? 28 * DAY_MS : 7 * DAY_MS;
    setCursor((c) => c + dir * step);
  }

  async function dropOnDay(day: number) {
    if (!dragId) return;
    const item = snapshot.items.find((i) => i.id === dragId);
    if (!item) return;
    // Keep the item's zoned time-of-day, move it to the target day.
    const origKey = dateKey(item.scheduledAt, tz);
    const origDayStart = startOfDayInTz(item.scheduledAt, tz);
    const timeOfDay = item.scheduledAt - origDayStart;
    void origKey;
    const next = day + timeOfDay;
    try {
      await patchItem(portalId, item.id, { scheduledAt: next });
      toast(`Rescheduled to ${dayLabel(next, tz)} ${timeLabel(next, tz)}.`, "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Reschedule failed.", "error");
    } finally {
      setDragId(null);
    }
  }

  function itemNode(item: CalendarItem, compact = false) {
    return (
      <div
        key={item.id}
        draggable
        onDragStart={() => setDragId(item.id)}
        onDragEnd={() => setDragId(null)}
        onClick={(e) => {
          e.stopPropagation();
          setEditingItem(item);
        }}
        style={{
          background: "var(--bg-hover)",
          border: "1px solid var(--border)",
          borderLeft: `3px solid ${statusColor(item.status)}`,
          borderRadius: 6,
          padding: compact ? "0.25rem 0.4rem" : "0.45rem 0.6rem",
          cursor: "grab",
          fontSize: "0.72rem",
          overflow: "hidden",
        }}
      >
        <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.title}</div>
        {!compact && (
          <div style={{ display: "flex", gap: "0.3rem", alignItems: "center", marginTop: "0.15rem" }}>
            <span style={{ color: "var(--text-muted)" }}>{timeLabel(item.scheduledAt, tz)}</span>
            <span className="badge" style={{ fontSize: "0.62rem", padding: "0 0.35rem" }}>
              {item.status.replace(/_/g, " ")}
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: "0.8rem" }}>
      {/* Controls */}
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <div className="cat-tabs" style={{ display: "flex", gap: "0.3rem" }}>
          {(["month", "week", "list"] as View[]).map((v) => (
            <button key={v} className={`cat-tab${view === v ? " active" : ""}`} onClick={() => setView(v)}>
              {v}
            </button>
          ))}
        </div>
        <button className="btn-secondary" onClick={() => shiftCursor(-1)}>‹</button>
        <button className="btn-secondary" onClick={() => setCursor(startOfDayInTz(Date.now(), tz))}>Today</button>
        <button className="btn-secondary" onClick={() => shiftCursor(1)}>›</button>
        <span style={{ fontSize: "0.8rem", fontWeight: 700 }}>{dayLabel(cursor, tz)}</span>
        <span style={{ flex: 1 }} />
        <select className="input" value={filterPlatform} onChange={(e) => setFilterPlatform(e.target.value)} style={{ width: "auto" }}>
          <option value="">All platforms</option>
          <option value="facebook">Facebook</option>
          <option value="instagram">Instagram</option>
          <option value="gbp">Google Business</option>
          <option value="linkedin">LinkedIn</option>
        </select>
        <select className="input" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} style={{ width: "auto" }}>
          <option value="">All statuses</option>
          {["idea", "drafted", "pending_approval", "approved", "scheduled", "published", "failed", "paused", "rejected"].map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        <select className="input" value={filterCampaign} onChange={(e) => setFilterCampaign(e.target.value)} style={{ width: "auto" }}>
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {/* Timezone toggle (plan §9 India vs Europe clients) */}
        <button className="btn-ghost" onClick={() => setTz(tz === timezone ? ownerTimezone : timezone)} title="Toggle between the client's and the owner's timezone">
          🕐 {tz === timezone ? `Client TZ (${timezone})` : `Owner TZ (${ownerTimezone})`}
        </button>
      </div>

      {/* Month view */}
      {view === "month" && (
        <div className="card" style={{ padding: "0.6rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginBottom: 4 }}>
            {WEEKDAYS.map((d) => (
              <div key={d} style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textAlign: "center" }}>
                {d}
              </div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
            {monthDays.map((day) => {
              const dayItems = itemsForDay(day);
              const isToday = dateKey(day, tz) === dateKey(Date.now(), tz);
              return (
                <div
                  key={day}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => void dropOnDay(day)}
                  style={{
                    minHeight: 92,
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    padding: 4,
                    background: isToday ? "color-mix(in srgb, var(--accent) 8%, transparent)" : "transparent",
                  }}
                >
                  <div style={{ fontSize: "0.68rem", color: isToday ? "var(--accent-light)" : "var(--text-muted)", fontWeight: isToday ? 700 : 500 }}>
                    {dayLabel(day, tz)}
                  </div>
                  <div style={{ display: "grid", gap: 3, marginTop: 3 }}>{dayItems.slice(0, 3).map((i) => itemNode(i, true))}</div>
                  {dayItems.length > 3 && (
                    <button className="btn-ghost" style={{ fontSize: "0.62rem", padding: "0.1rem 0.3rem" }} onClick={() => setEditingItem(dayItems[0])}>
                      +{dayItems.length - 3} more
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Week view */}
      {view === "week" && (
        <div className="card" style={{ padding: "0.6rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6 }}>
            {weekDays.map((day) => (
              <div
                key={day}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => void dropOnDay(day)}
                style={{ minHeight: 180, border: "1px solid var(--border)", borderRadius: 6, padding: 6, display: "grid", gap: 5, alignContent: "start" }}
              >
                <div style={{ fontSize: "0.72rem", fontWeight: 700 }}>{dayLabel(day, tz)}</div>
                {itemsForDay(day).map((i) => itemNode(i))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* List view */}
      {view === "list" && (
        <div className="card" style={{ padding: "0.6rem", display: "grid", gap: "0.45rem" }}>
          {items.length === 0 && <div style={{ color: "var(--text-muted)", fontSize: "0.82rem", padding: "1rem" }}>No items match the filters.</div>}
          {items.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={() => setDragId(item.id)}
              onDragEnd={() => setDragId(null)}
              onClick={() => setEditingItem(item)}
              style={{
                display: "flex",
                gap: "0.8rem",
                alignItems: "center",
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: "0.55rem 0.8rem",
                cursor: "pointer",
              }}
            >
              <div style={{ width: 110, fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                {dayLabel(item.scheduledAt, tz)} · {timeLabel(item.scheduledAt, tz)}
              </div>
              <div style={{ flex: 1, fontWeight: 600, fontSize: "0.85rem" }}>{item.title}</div>
              <div style={{ display: "flex", gap: "0.3rem" }}>
                {snapshot.variants
                  .filter((v) => v.calendarItemId === item.id)
                  .map((v) => (
                    <span key={v.id} className="badge badge-neutral" style={{ fontSize: "0.62rem" }}>
                      {v.platform}
                    </span>
                  ))}
              </div>
              <StatusBadge status={item.status} />
            </div>
          ))}
        </div>
      )}

      {editingItem && (
        <ItemEditor
          item={editingItem}
          snapshot={snapshot}
          businessName={businessName}
          timezone={tz}
          onClose={() => setEditingItem(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function statusColor(status: string): string {
  switch (status) {
    case "published":
      return "var(--green-500)";
    case "failed":
    case "rejected":
      return "var(--red-500)";
    case "scheduled":
    case "publishing":
      return "var(--indigo-500)";
    case "pending_approval":
      return "var(--yellow-500)";
    default:
      return "var(--slate-500)";
  }
}
