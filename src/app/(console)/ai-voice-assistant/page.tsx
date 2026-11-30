import type { Metadata } from "next";
import { AiVoiceShell } from "@/components/ai-voice/ai-voice-shell";

export const metadata: Metadata = { title: "AI Voice Assistant" };

// Tool Library > AI Voice Assistant: the Dograh voice-agent platform, started on first use and shown in a frame.
export default function AiVoiceAssistantPage() {
  return <AiVoiceShell />;
}
