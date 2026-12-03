import type { Metadata } from "next";
import { WhatsappShell } from "@/components/whatsapp/whatsapp-shell";

export const metadata: Metadata = { title: "WhatsApp Automation" };

// Tool Library > WhatsApp Automation: the wacrm WhatsApp CRM, started on first use and shown in a frame, signed in as the caller's own account.
export default function WhatsappAutomationPage() {
  return <WhatsappShell />;
}
