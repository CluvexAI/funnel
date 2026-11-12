import type { Metadata } from "next";
import TechnicalSupport from "@/components/support/technical-support";

export const metadata: Metadata = { title: "Technical Support" };

// Resellers chat with the admin technical team here. They only ever see their own conversation.
export default function SupportPage() {
  return <TechnicalSupport />;
}
