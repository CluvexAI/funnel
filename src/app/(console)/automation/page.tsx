"use client";

import Link from "next/link";
import { WorkflowBuilder } from "@/components/automation/workflow-editor";

export default function AutomationPage() {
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
          <h1 className="page-title">Automation</h1>
          <p className="page-subtitle">Visual drag-and-drop workflow builder — Target: Pipeline CRM</p>
        </div>
      </div>

      <WorkflowBuilder />
    </>
  );
}
