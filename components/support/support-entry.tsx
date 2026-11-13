"use client";

import { useMe } from "@/components/auth/use-me";
import { SupportInboxScreen } from "@/components/control/support-inbox";
import TechnicalSupport from "@/components/support/technical-support";

// /support is the sidebar's "Technical Support" link for everyone. A reseller gets their chat with the team; an admin gets
// the inbox of all reseller conversations (the same screen as Control Center → Support inbox) instead of a chat that
// would only answer "forbidden".
export default function SupportEntry() {
  const me = useMe();
  if (me === undefined) return null;
  return me?.kind === "admin" ? <SupportInboxScreen /> : <TechnicalSupport />;
}
