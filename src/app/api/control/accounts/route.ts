import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { listAccounts } from "@/lib/admin/workspaces";

export const GET = adminRoute(async () => {
  await connection();
  return done({ accounts: listAccounts() });
});
