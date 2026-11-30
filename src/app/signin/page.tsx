import { redirect } from "next/navigation";

// Common alias: /signin goes to the reseller sign-in page.
export default function SignInAlias() {
  redirect("/reseller/login");
}
