import { connection } from "next/server";
import type { Metadata } from "next";
import { FacePage } from "@/components/ai-meeting/face-page";

export const instant = false;
export const metadata: Metadata = { title: "AI face", robots: { index: false, follow: false } };

// The page the meeting bot shows as its camera (1280x720). It plays the AI's voice and moves the mouth to it. Read from a signed, expiring address.
export default async function AiFace({ params }: { params: Promise<{ id: string; token: string }> }) {
  await connection();
  const { id, token } = await params;
  return <FacePage id={id} token={token} />;
}
