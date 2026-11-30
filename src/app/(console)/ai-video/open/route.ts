// GET /ai-video/open: kept for old links and bookmarks. AI Video Creation lives at /ai-video, on Cluvex's own address.

import { NextResponse, type NextRequest } from "next/server";

export function GET(request: NextRequest) {
  return NextResponse.redirect(new URL("/ai-video", request.nextUrl.origin), { headers: { "Cache-Control": "no-store" } });
}
