import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandedLoginRoute } from "@/components/white-label/branded-login";

export const metadata: Metadata = { title: "Sign in" };

// A reseller's white-label client sign-in. The brand is read from /api/wl/<slug> in the browser, so nothing here waits on request data.
export default function ClientLoginPage() {
  return (
    <Suspense fallback={null}>
      <BrandedLoginRoute />
    </Suspense>
  );
}
