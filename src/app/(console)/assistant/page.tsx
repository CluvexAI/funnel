import { AssistantWorkspace } from "@/components/assistant/assistant-workspace";

export default function AssistantPage() {
  return (
    <div style={{ maxWidth: 1240, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
      <h1 style={{ margin: 0, fontSize: 24, color: "var(--text-primary)" }}>Cluvex AI Assistant</h1>
      <AssistantWorkspace />
    </div>
  );
}
