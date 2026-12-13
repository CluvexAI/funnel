import { connection } from "next/server";
import type { Metadata } from "next";
import { RoomPage } from "@/components/ai-meeting/room-page";

export const instant = false;
export const metadata: Metadata = { title: "Meeting room", robots: { index: false, follow: false } };

// A Cluvex meeting room: guests open the invite link (a signed address for one meeting), enter a name and talk with the AI and each other.
export default async function Room({ params }: { params: Promise<{ id: string; token: string }> }) {
  await connection();
  const { id, token } = await params;
  return <RoomPage id={id} token={token} />;
}
