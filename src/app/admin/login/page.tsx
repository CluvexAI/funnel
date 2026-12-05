import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Admin sign in", robots: { index: false, follow: false } };

// Not linked from any public page. Admins sign in with password, then a code emailed to them (or their authenticator); a fresh install creates the first admin here.
export default function AdminLoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm adminOnly />
    </Suspense>
  );
}
