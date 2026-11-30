import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

// Public sign-in: email + one-time code. There is no admin option here (admins use /admin/login).
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm resellerOnly />
    </Suspense>
  );
}
