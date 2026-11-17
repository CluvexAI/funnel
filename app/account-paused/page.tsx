import type { Metadata } from "next";
import { AccountPaused } from "@/components/white-label/account-paused";

export const metadata: Metadata = { title: "Account paused" };

// Where the proxy sends a white-label client whose account has ended or is paused.
export default function AccountPausedPage() {
  return <AccountPaused />;
}
