"use client";

import { useEffect, useState } from "react";
import { Panel } from "@/components/control/agents/shared";

// Admin > Ruflo: the settings to make in the Claude organisation when the agency's coding runs on a Claude Team plan. They live on
// claude.ai, so this panel is a guide with a tick-list; it cannot read or change them. Steps are from Anthropic's article
// "Manage usage credits for Team and seat-based Enterprise plans".

export const ORG_USAGE_URL = "https://claude.ai/admin-settings/usage";
export const ORG_ARTICLE_URL = "https://support.claude.com/en/articles/12005970-manage-usage-credits-for-team-and-seat-based-enterprise-plans";
const STORAGE_KEY = "ruflo-claude-org-guide";

export const ORG_STEPS = [
  { id: "owner", text: "Sign in to claude.ai as an Owner or Primary Owner of the organisation." },
  { id: "usage", text: "Open Organization settings, then Usage." },
  { id: "credits", text: "Turn on usage credits and complete the first purchase." },
  { id: "reload", text: "Set auto-reload: choose \"Reload when balance reaches\" and the reload amount." },
  { id: "limit", text: "Set the organisation's monthly spend limit (\"Adjust limit\")." },
  { id: "who", text: "Choose whether credits are on for the whole organisation or only for named people." },
  { id: "peruser", text: "Optional: set a limit per person under \"Spend limits by user\". Not every Team organisation has this." },
  { id: "requests", text: "Optional: switch off \"Usage credit requests\" at the bottom of the page so members cannot ask for more." },
] as const;

const readTicks = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && ORG_STEPS.some((s) => s.id === x)) : [];
  } catch {
    return [];
  }
};

export function ClaudeOrgGuide() {
  // The ticks live in this browser only, so they are read after the first render (the server cannot know them)
  const [ticks, setTicks] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => { setTicks(readTicks()); setReady(true); }, []);

  const toggle = (id: string) => {
    const next = ticks.includes(id) ? ticks.filter((t) => t !== id) : [...ticks, id];
    setTicks(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode: the ticks just last until the page closes */ }
  };

  return (
    <Panel
      title="Claude organisation settings"
      subtitle="Make these once on claude.ai when the agency moves to a Claude Team plan. This page cannot read or change them; the ticks are only your reminder, kept in this browser."
      action={<a className="btn-secondary" style={{ fontSize: "0.75rem" }} href={ORG_USAGE_URL} target="_blank" rel="noopener noreferrer">Open Usage settings</a>}
    >
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {ORG_STEPS.map((s, i) => (
          <li key={s.id}>
            <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.85rem" }}>
              <input type="checkbox" checked={ready && ticks.includes(s.id)} disabled={!ready} onChange={() => toggle(s.id)} aria-label={`Step ${i + 1}: ${s.text}`} />
              <span>{s.text}</span>
            </label>
          </li>
        ))}
      </ol>
      <ul style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.8rem 0 0", paddingLeft: "1.1rem", lineHeight: 1.6 }}>
        <li>Credits also cover Claude Code, so members keep working after they reach their included limits.</li>
        <li>Credits are billed at standard API rates, expire 12 months after purchase and are not refundable.</li>
        <li>Spend can pass a limit slightly: the check runs before each request. Later requests are then blocked.</li>
        <li>Resellers' coding still runs on the platform's API key, not on this organisation's plan.</li>
        <li>Full steps, including seat-based Enterprise: <a href={ORG_ARTICLE_URL} target="_blank" rel="noopener noreferrer">Anthropic's article</a>.</li>
      </ul>
    </Panel>
  );
}
