import type { Metadata } from "next";
import NotificationsPage from "@/components/notifications/notifications-page";

export const metadata: Metadata = { title: "Notifications" };

// What the admin team sent this reseller. Opened from the bell at the top right.
export default function Page() {
  return <NotificationsPage />;
}
