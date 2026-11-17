import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandedLoginRoute } from "@/components/white-label/branded-login";

export const metadata: Metadata = { title: "Sign in" };

// A client's own portal link: /login/<reseller>/<client>. The page opens in the client's business name.
export default function ClientPortalPage() {
  return (
    <Suspense fallback={null}>
      <BrandedLoginRoute />
    </Suspense>
  );
}
