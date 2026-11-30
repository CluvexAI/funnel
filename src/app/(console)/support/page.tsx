import type { Metadata } from "next";
import SupportEntry from "@/components/support/support-entry";

export const metadata: Metadata = { title: "Technical Support" };

// Resellers chat with the admin technical team here and only ever see their own conversation. Admins see the inbox.
export default function SupportPage() {
  return <SupportEntry />;
}
