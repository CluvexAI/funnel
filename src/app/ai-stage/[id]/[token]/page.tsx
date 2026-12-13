import { connection } from "next/server";
import type { Metadata } from "next";
import { StagePage } from "@/components/ai-meeting/stage-page";

export const instant = false;
export const metadata: Metadata = { title: "Slides", robots: { index: false, follow: false } };

// The page the meeting bot shares as its screen (1280x720). It follows the slide the owner or the AI chose, read from a signed, expiring address.
export default async function AiStage({ params }: { params: Promise<{ id: string; token: string }> }) {
  await connection();
  const { id, token } = await params;
  return <StagePage id={id} token={token} />;
}
