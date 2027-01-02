import type { Metadata } from "next";
import { ReactivationApp } from "@/components/reactivation/reactivation-app";

export const metadata: Metadata = { title: "Reactivation" };

// Win back leads who have gone quiet: choose who, write the messages, say what should happen when they reply.
export default function ReactivationPage() {
  return <ReactivationApp />;
}
