"use client";

import { WorkflowBuilder } from "@/components/automation/workflow-editor";

export default function AutomationPage() {
  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Automation</h1>
        <p className="page-subtitle">Visual drag-and-drop workflow builder — Target: Pipeline CRM</p>
      </div>

      <WorkflowBuilder />
    </>
  );
}
