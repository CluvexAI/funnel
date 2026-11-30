import type { Metadata } from "next";
import { TrialEnded } from "@/components/auth/trial-ended";

export const metadata: Metadata = { title: "Free Trial Ended" };

// Where the proxy sends a reseller whose trial (or paid year) is over. Everything else in the app is closed to them.
export default function TrialEndedPage() {
  return <TrialEnded />;
}
