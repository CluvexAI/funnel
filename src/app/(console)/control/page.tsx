import { AdminOverview } from "@/components/control/overview";

// The admin's home. Admin accounts only: the proxy refuses everyone else.
export default function ControlHomePage() {
  return <AdminOverview />;
}
