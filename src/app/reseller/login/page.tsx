import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Reseller sign in" };

// Resellers sign in here with their email and a one-time code. Admins use /login.
export default function ResellerLoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm resellerOnly />
    </Suspense>
  );
}
