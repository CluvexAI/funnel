import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { overview } from "@/lib/admin/overview";

export const GET = adminRoute(async () => {
  await connection();
  return done({ ...overview() });
});
