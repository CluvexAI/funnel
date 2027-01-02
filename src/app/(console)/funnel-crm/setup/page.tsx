import type { Metadata } from "next";
import { VideoSetupScreen } from "@/components/pipeline/video-setup-screen";

export const metadata: Metadata = { title: "Video tracking setup" };

export default function VideoSetupPage() {
  return <VideoSetupScreen />;
}
