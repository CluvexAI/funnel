import ResellerDashboard from "@/components/dashboard/reseller-dashboard";

// "/" is the dashboard every reseller opens after signing in (signed-out visitors are sent to the sign-in page by the proxy).
// The tool grid lives at /apps. The admin's Control Center is a separate page at /control.
export default function HomePage() {
  return <ResellerDashboard />;
}
