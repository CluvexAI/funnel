import type { Metadata } from "next";
import { AiMeetingApp } from "@/components/ai-meeting/ai-meeting-app";

export const metadata: Metadata = { title: "AI Meeting" };

// Tool Library > AI Meeting: AI personas that join video calls (Google Meet, Zoom, Teams, Webex) through a labelled meeting bot.
export default function AiMeetingPage() {
  return <AiMeetingApp />;
}
