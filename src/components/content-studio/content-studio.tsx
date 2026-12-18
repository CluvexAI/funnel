// Content Studio — shell (plan §3). OWNER DASHBOARD · PRIVATE → Clients Portal →
// [Client] → Content Studio: Calendar · Ideas Inbox · Drafts & Approvals · Publishing
// Queue · Connections · Brand Profile · Analytics · Settings. Kill-switch banner, alerts
// bell, and a 60s scheduler ticker that drives the publish pipeline (the run-jobs
// endpoint is also cron-safe for always-on scheduling).

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { fetchSnapshot, runJobs, setKillSwitch as apiKillSwitch } from "./api";
import type { StudioSnapshot } from "./types";
import { CalendarView } from "./calendar-view";
import { IdeasInbox } from "./ideas-inbox";
import { DraftsView } from "./drafts";
import { QueueView } from "./queue";
import { ConnectionsView } from "./connections";
import { BrandProfileView } from "./brand-profile";
import { AnalyticsView } from "./analytics-view";
import { SettingsView } from "./settings-view";
import { VideoStudio } from "./video-studio";
import { FlyerStudio } from "./flyer/flyer-studio";

const SECTIONS = [
  "Calendar",
  "Ideas Inbox",
  "Drafts & Approvals",
  "Publishing Queue",
  "Video Studio",
  "Flyer Studio",
  "Connections",
  "Brand Profile",
  "Analytics",
  "Settings",
] as const;
type Section = (typeof SECTIONS)[number];

export function ContentStudio({
  portalId,
  timezone,
  businessName,
}: {
  portalId: string;
  timezone: string;
  businessName: string;
}) {
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null);
  const [section, setSection] = useState<Section>("Calendar");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const loadedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const snap = await fetchSnapshot(portalId);
      setSnapshot(snap);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load Content Studio.");
    }
  }, [portalId]);

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    refresh();
  }, [refresh]);

  // Scheduler ticker (plan §10): every 60s run due jobs + reconciler, then refresh.
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        await runJobs(portalId);
        await refresh();
      } catch {
        /* transient — next tick */
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [portalId, refresh]);

  async function withBusy(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function toggleKillSwitch() {
    if (!snapshot) return;
    setToggling(true);
    try {
      const next = await apiKillSwitch(portalId, !snapshot.settings.killSwitch, undefined);
      toast(next.killSwitch ? "Kill switch ON — all publishing paused." : "Kill switch off.", next.killSwitch ? "error" : "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Kill switch toggle failed.", "error");
    } finally {
      setToggling(false);
    }
  }

  async function togglePauseAll() {
    if (!snapshot) return;
    setToggling(true);
    try {
      const next = await apiKillSwitch(portalId, undefined, !snapshot.settings.pausedAll);
      toast(next.pausedAll ? "All scheduled posts paused." : "Scheduled posts resumed.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Pause toggle failed.", "error");
    } finally {
      setToggling(false);
    }
  }

  const unreadAlerts = snapshot?.alerts.filter((a) => a.readAt == null) ?? [];
  const killSwitchOn = snapshot?.settings.killSwitch ?? false;
  const pausedAll = snapshot?.settings.pausedAll ?? false;

  return (
    <div className="cs-light" style={{ display: "flex", flexDirection: "column", gap: "1rem", color: "var(--text-primary)" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 800, letterSpacing: "-0.02em" }}>
            Content Studio{" "}
            <span className="badge badge-accent" style={{ marginLeft: "0.4rem", verticalAlign: "middle" }}>
              PRIVATE
            </span>
          </h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
            {businessName} · Calendar, research, approvals and auto-publishing for Facebook, Instagram and Google Business Profile.
            {snapshot ? ` · publish mode: ${snapshot.publishMode}` : ""}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          {unreadAlerts.length > 0 && (
            <span className="badge badge-warning" title={unreadAlerts.map((a) => a.message).join("\n")}>
              🔔 {unreadAlerts.length} alert{unreadAlerts.length > 1 ? "s" : ""}
            </span>
          )}
          <button className="btn-secondary" onClick={() => withBusy(async () => { await runJobs(portalId); await refresh(); })} disabled={busy}>
            {busy ? "Working…" : "Run scheduler now"}
          </button>
          <button className={pausedAll ? "btn-primary" : "btn-secondary"} onClick={togglePauseAll} disabled={toggling}>
            {pausedAll ? "Resume scheduled" : "Pause all scheduled"}
          </button>
          <button className={killSwitchOn ? "btn-primary" : "btn-danger"} onClick={toggleKillSwitch} disabled={toggling}>
            {killSwitchOn ? "Kill switch: ON — resume" : "Kill switch"}
          </button>
        </div>
      </div>

      {/* Kill switch / paused banner */}
      {(killSwitchOn || pausedAll) && (
        <div
          className="card"
          style={{
            borderColor: "color-mix(in srgb, var(--red-500) 50%, transparent)",
            background: "color-mix(in srgb, var(--red-500) 8%, transparent)",
            padding: "0.7rem 1rem",
            fontSize: "0.82rem",
          }}
        >
          {killSwitchOn
            ? "Kill switch is ON — no posts will publish for this client until it is switched off."
            : "All scheduled posts are paused — queued jobs hold until you resume."}
        </div>
      )}

      {error && (
        <div className="card" style={{ borderColor: "color-mix(in srgb, var(--red-500) 50%, transparent)", padding: "0.7rem 1rem", fontSize: "0.82rem" }}>
          {error}{" "}
          <button className="btn-ghost" style={{ padding: "0.2rem 0.6rem" }} onClick={refresh}>
            Retry
          </button>
        </div>
      )}

      {/* Sub navigation */}
      <div className="cat-tabs" style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
        {SECTIONS.map((s) => (
          <button key={s} className={`cat-tab${section === s ? " active" : ""}`} onClick={() => setSection(s)}>
            {s}
            {s === "Publishing Queue" && snapshot && snapshot.jobs.some((j) => j.state === "failed") ? " ⚠" : ""}
          </button>
        ))}
      </div>

      {!snapshot ? (
        <div className="card" style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
          Loading Content Studio…
        </div>
      ) : (
        <>
          {section === "Calendar" && (
            <CalendarView portalId={portalId} snapshot={snapshot} timezone={snapshot.settings.timezone} ownerTimezone={snapshot.settings.ownerTimezone} businessName={businessName} refresh={refresh} />
          )}
          {section === "Ideas Inbox" && <IdeasInbox portalId={portalId} snapshot={snapshot} refresh={refresh} />}
          {section === "Drafts & Approvals" && (
            <DraftsView portalId={portalId} snapshot={snapshot} businessName={businessName} refresh={refresh} withBusy={withBusy} />
          )}
          {section === "Publishing Queue" && <QueueView portalId={portalId} snapshot={snapshot} refresh={refresh} />}
          {section === "Video Studio" && <VideoStudio portalId={portalId} snapshot={snapshot} refresh={refresh} />}
          {section === "Flyer Studio" && <FlyerStudio portalId={portalId} snapshot={snapshot} businessName={businessName} />}
          {section === "Connections" && <ConnectionsView portalId={portalId} snapshot={snapshot} refresh={refresh} />}
          {section === "Brand Profile" && <BrandProfileView portalId={portalId} snapshot={snapshot} refresh={refresh} />}
          {section === "Analytics" && <AnalyticsView snapshot={snapshot} />}
          {section === "Settings" && <SettingsView portalId={portalId} snapshot={snapshot} refresh={refresh} />}
        </>
      )}
    </div>
  );
}
