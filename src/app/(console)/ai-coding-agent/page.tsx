import type { Metadata } from "next";
import { AiCodingScreen } from "@/components/ai-coding/ai-coding-screen";

export const metadata: Metadata = { title: "AI Coding Agent" };

// Projects, the conversation with the agent, the project's files and a live preview.
export default function AiCodingAgentPage() {
  return <AiCodingScreen />;
}
