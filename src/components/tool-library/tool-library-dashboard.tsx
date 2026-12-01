"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import ToolLibrary from "@/components/white-label/tool-library";
import { ToolsTab } from "./tools-tab";

type Tab = "tools" | "clients";

/** Tool Library: the Tools tab (default, open to everyone) and My Clients (white-label accounts, gated by its own add-on switch). */
export function ToolLibraryDashboard() {
  const router = useRouter();
  const tab: Tab = useSearchParams().get("tab") === "clients" ? "clients" : "tools";
  const go = (t: Tab) => router.replace(t === "clients" ? "/tool-library?tab=clients" : "/tool-library", { scroll: false });

  return (
    <>
      <div className="page-header animate-fade-up" style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Link
          href="/apps"
          aria-label="Back to Apps"
          title="Back to Apps"
          style={{
            width: "34px",
            height: "34px",
            borderRadius: "50%",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--text-primary)",
            fontSize: "1rem",
            flexShrink: 0,
          }}
        >
          ←
        </Link>
        <div>
        {tab === "clients" ? (
          <>
            <h1 className="page-title">White Label</h1>
            <p className="page-subtitle">Add your clients under your own brand and choose exactly which apps and tools each one can use.</p>
          </>
        ) : (
          <>
            <h1 className="page-title">Tool Library</h1>
            <p className="page-subtitle">AI tools for your brand, and white-label accounts for your clients.</p>
          </>
        )}
        </div>
      </div>

      <div className="cat-tabs" role="tablist" aria-label="Tool Library" style={{ marginBottom: "1.25rem" }}>
        {([["tools", "Tools"], ["clients", "My Clients"]] as [Tab, string][]).map(([k, label]) => (
          <button key={k} type="button" role="tab" id={`tl-tab-${k}`} aria-selected={tab === k} aria-controls={`tl-panel-${k}`} className={`cat-tab${tab === k ? " active" : ""}`} onClick={() => go(k)}>
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`tl-panel-${tab}`} aria-labelledby={`tl-tab-${tab}`}>
        {tab === "tools" ? <ToolsTab /> : <ToolLibrary embedded />}
      </div>
    </>
  );
}
