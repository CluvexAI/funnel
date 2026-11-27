"use client";

import { useState } from "react";
import { ToolCard, type Tool } from "@/components/apps/tool-card";
import { LIBRARY_TOOLS, TOOL_GROUPS, groupName, isLibraryToolOpen } from "@/lib/tool-library/catalogue";

// The Tools tab: AI tools on the way. Every tool is locked and says "Coming soon". Static render: no storage, no network.

const TOOLS: Tool[] = LIBRARY_TOOLS.map((t) => ({
  id: `lib-${t.key}`,
  key: t.key,
  name: t.name,
  description: t.tagline,
  icon: "",
  category: "growth",
  locked: !isLibraryToolOpen(t),
  soonPill: !isLibraryToolOpen(t),
  href: isLibraryToolOpen(t) ? t.href : undefined,
  newTab: isLibraryToolOpen(t) ? t.newTab : undefined,
  badge: groupName(t.group),
}));

export function ToolsTab() {
  const [group, setGroup] = useState("all");
  const shown = group === "all" ? LIBRARY_TOOLS : LIBRARY_TOOLS.filter((t) => t.group === group);
  const open = LIBRARY_TOOLS.filter(isLibraryToolOpen).length;
  const tabs = [{ key: "all", name: "All Tools", count: LIBRARY_TOOLS.length }, ...TOOL_GROUPS.map((g) => ({ key: g.key, name: g.name, count: LIBRARY_TOOLS.filter((t) => t.group === g.key).length }))];

  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)" }}>Tools</h2>
          <p style={{ margin: "0.25rem 0 0", fontSize: "0.85rem", color: "var(--text-muted)" }}>AI tools for your brand, website and content. New tools are on the way.</p>
        </div>
        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{open} of {LIBRARY_TOOLS.length} available</span>
      </div>

      <div className="cat-tabs" role="tablist" aria-label="Tool groups" style={{ marginBottom: "1rem" }}>
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-selected={group === t.key} className={`cat-tab${group === t.key ? " active" : ""}`} onClick={() => setGroup(t.key)}>
            {t.name} <span style={{ opacity: 0.7, fontSize: "0.65rem", marginLeft: "0.2rem" }}>({t.count})</span>
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))", gap: "1rem" }} role="tabpanel" aria-labelledby={`tab-${group}`}>
        {shown.map((t, i) => {
          const tool = TOOLS.find((x) => x.key === t.key)!;
          // The tint of a tool that is not in the Apps visuals comes from the catalogue.
          return <ToolCard key={t.key} tool={tool} delay={`animate-delay-${Math.min((i + 1) * 100, 500)}`} />;
        })}
      </div>
    </>
  );
}
