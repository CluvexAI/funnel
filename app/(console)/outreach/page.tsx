import type { Metadata } from "next";
import { OutreachApp } from "@/components/outreach/outreach-app";

export const metadata: Metadata = { title: "Outreach" };

// Prospect lists, email finder and verifier, email and LinkedIn sequences, replies and do-not-contact.
export default function OutreachPage() {
  return <OutreachApp />;
}
