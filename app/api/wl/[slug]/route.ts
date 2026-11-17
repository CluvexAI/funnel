import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { loginMeta } from "@/lib/white-label/service";

// Public: what the login page shows: the brand and contact channels, plus the business and owner name when the link carries a client's own id (?c=). Never an email or phone.
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const meta = loginMeta((await params).slug.toLowerCase(), request.nextUrl.searchParams.get("c") ?? "");
  return meta ? done({ brand: meta }) : failure({ error: "This login page does not exist.", code: "not_found", status: 404 });
}
