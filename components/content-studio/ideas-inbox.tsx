// Content Studio — Ideas Inbox (plan §9). Ranked Perplexity research output with
// citations shown for owner verification; one click to "Draft for FB/IG/GBP",
// "Add to calendar" (smart slot) or dismiss.

"use client";

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { ContentIdea, StudioSnapshot } from "./types";
import { ideaAction, runResearch } from "./api";

const PLATFORM_LABEL: Record<string, string> = {
  facebook: "FB",
  instagram: "IG",
  gbp: "GBP",
  linkedin: "LI",
};

export function IdeasInbox({
  portalId,
  snapshot,
  refresh,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [selectedPlatforms, setSelectedPlatforms] = useState<Record<string, string[]>>({});
  const [researching, setResearching] = useState(false);

  const ideas = snapshot.ideas.filter((i) => i.status !== "dismissed");
  const runs = snapshot.researchRuns;

  async function researchNow() {
    setResearching(true);
    try {
      const res = await runResearch(portalId);
      toast(`Research complete (${res.provider}) — ${res.ideas.length} new ideas.`, "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Research failed.", "error");
    } finally {
      setResearching(false);
    }
  }

  async function act(idea: ContentIdea, action: "draft" | "schedule" | "dismiss") {
    setBusy(true);
    try {
      const platforms = selectedPlatforms[idea.id] ?? idea.bestPlatforms;
      await ideaAction(portalId, idea.id, action, { platforms });
      toast(action === "dismiss" ? "Idea dismissed." : action === "schedule" ? "Drafted and scheduled to the next smart slot." : "Drafts created — see Drafts & Approvals.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  function togglePlatform(ideaId: string, platform: string) {
    setSelectedPlatforms((prev) => {
      const current = prev[ideaId] ?? [];
      const next = current.includes(platform) ? current.filter((p) => p !== platform) : [...current, platform];
      return { ...prev, [ideaId]: next };
    });
  }

  return (
    <div style={{ display: "grid", gap: "0.8rem" }}>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn-primary" onClick={researchNow} disabled={researching}>
          {researching ? "Researching (4 lenses)…" : "🔬 Research now"}
        </button>
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
          Weekly Perplexity research · cadence every {snapshot.settings.researchCadenceDays} days · model {snapshot.settings.perplexityModel} · spend $
          {snapshot.settings.researchSpendUsd.toFixed(2)} / ${snapshot.settings.researchBudgetUsd}
        </span>
        <span style={{ flex: 1 }} />
        {runs.length > 0 && (
          <span className="badge badge-neutral" title={runs[0].citations.join("\n")}>
            last run: {runs[0].source} · {runs[0].ideaIds.length} ideas · {runs[0].citations.length} citations
          </span>
        )}
      </div>

      {/* Learnings fed back from analytics (plan §11) */}
      {snapshot.brandProfile.learnings.length > 0 && (
        <div className="card" style={{ padding: "0.7rem 0.9rem", fontSize: "0.75rem", color: "var(--text-secondary)" }}>
          <strong>Feedback loop:</strong> {snapshot.brandProfile.learnings.slice(0, 3).map((l) => l.text).join(" · ")}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "0.8rem" }}>
        {ideas.map((idea) => {
          const platforms = selectedPlatforms[idea.id] ?? idea.bestPlatforms;
          return (
            <div key={idea.id} className="card" style={{ padding: "1rem", display: "grid", gap: "0.55rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "flex-start" }}>
                <div style={{ fontWeight: 700, fontSize: "0.92rem", lineHeight: 1.35 }}>{idea.topic}</div>
                <span className="badge badge-accent" title="Relevance/recency/engagement score">
                  {Math.round(idea.score)}
                </span>
              </div>
              {idea.audienceQuestion && (
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                  <strong>Question:</strong> {idea.audienceQuestion}
                </div>
              )}
              {idea.whyNow && (
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                  <strong>Why now:</strong> {idea.whyNow}
                </div>
              )}
              <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                <span className="badge badge-neutral">{idea.lens.replace(/_/g, " ")}</span>
                <span className="badge badge-neutral">{idea.formatSuggestion}</span>
                {["facebook", "instagram", "gbp", "linkedin"].map((p) => (
                  <button
                    key={p}
                    className={`badge ${platforms.includes(p as never) ? "badge-accent" : "badge-neutral"}`}
                    style={{ cursor: "pointer" }}
                    onClick={() => togglePlatform(idea.id, p)}
                  >
                    {PLATFORM_LABEL[p]}
                  </button>
                ))}
              </div>
              {idea.sourceUrls.length > 0 && (
                <details style={{ fontSize: "0.72rem" }}>
                  <summary style={{ cursor: "pointer", color: "var(--text-secondary)" }}>Sources ({idea.sourceUrls.length})</summary>
                  <ul style={{ paddingLeft: "1rem", margin: "0.3rem 0 0" }}>
                    {idea.sourceUrls.map((u, i) => (
                      <li key={i}>
                        <a href={u} target="_blank" rel="noreferrer" style={{ color: "var(--blue-500)" }}>
                          {u.slice(0, 70)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                <button className="btn-primary" style={{ padding: "0.4rem 0.85rem", fontSize: "0.76rem" }} onClick={() => act(idea, "draft")} disabled={busy}>
                  Draft for {platforms.map((p) => PLATFORM_LABEL[p] ?? p).join("/") || "all"}
                </button>
                <button className="btn-secondary" style={{ padding: "0.4rem 0.85rem", fontSize: "0.76rem" }} onClick={() => act(idea, "schedule")} disabled={busy}>
                  Add to calendar
                </button>
                <button className="btn-ghost" style={{ padding: "0.4rem 0.85rem", fontSize: "0.76rem" }} onClick={() => act(idea, "dismiss")} disabled={busy}>
                  Dismiss
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {ideas.length === 0 && (
        <div className="card" style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
          No ideas yet — hit “Research now” to run the Perplexity pipeline (audience questions · trending topics · competitor angles · local/seasonal hooks).
        </div>
      )}
    </div>
  );
}
