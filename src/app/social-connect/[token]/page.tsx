import type { Metadata } from "next";
import { connection } from "next/server";
import { InviteConnect } from "@/components/social/invite-connect";

// A public page for one secret link: kept out of search engines, and no referrer is sent from it.
export const metadata: Metadata = { title: "Connect your account", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const instant = false;

export default async function SocialConnectPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  return <InviteConnect token={token} />;
}
