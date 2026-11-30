import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { activeConfig, cssFor, getThemeState } from "@/lib/theme/store";

// The published dashboard theme: not secret (colours only), so any console can read it. ETag lets the 60 s refresh cost almost nothing.
export async function GET(request: NextRequest) {
  await connection();
  const state = getThemeState();
  const config = activeConfig(state);
  // Until an admin publishes, the console keeps its own look (and each person's own dashboard colour).
  const { css, etag } = state.published ? cssFor(config) : { css: "", etag: "none" };
  const headers = { "Cache-Control": "no-cache", ETag: `"${etag}"` };
  if (request.headers.get("if-none-match") === `"${etag}"`) return new NextResponse(null, { status: 304, headers });
  return NextResponse.json({ ok: true, css, etag, config }, { headers });
}
