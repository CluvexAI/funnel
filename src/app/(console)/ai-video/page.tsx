import type { Metadata } from "next";
import { AiVideoShell } from "@/components/ai-video/ai-video-shell";

export const metadata: Metadata = { title: "AI Video Creation" };

// Tool Library > AI Video Creation: the Open-Higgsfield studio, built in at /ai-video/studio.
export default function AiVideoPage() {
  return <AiVideoShell />;
}
