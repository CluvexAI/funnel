"use client";

// The assistant's screen: the chat on the left and the reseller's tools on the right (stacked on a narrow screen).

import { AssistantPanel } from "./assistant-panel";
import { ASSISTANT_CSS } from "./styles";
import { ToolsPanel } from "./tools-panel";

export function AssistantWorkspace({ compact = false }: { compact?: boolean }) {
  return (
    <div className="ca-grid">
      <style>{ASSISTANT_CSS}</style>
      <AssistantPanel compact={compact} />
      <ToolsPanel />
    </div>
  );
}
