import type { Metadata } from "next";
import { VslApp } from "@/components/vsl/vsl-app";

export const metadata: Metadata = { title: "Video Sales Letter" };

// Apps > Video Sales Letter: turns an AI Audit into the script of a long video that shows the real problems on screen, how the reseller's service fixes each
// and what the owner gets. The video itself, the public page and the email / WhatsApp delivery come in the next phases.
export default function VslPage() {
  return <VslApp />;
}
