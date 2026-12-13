// Public: which Meta pixel ids the admin switched on for the funnel pages ("Also load this pixel in the browser"). Pixel ids are public by
// nature (they sit in every page's source); tokens never leave the server.
import { connection } from "next/server";
import { NextResponse } from "next/server";
import { listDestinations } from "@/lib/tracking/store";

export async function GET(): Promise<Response> {
  await connection();
  const meta = listDestinations().filter((d) => d.enabled && d.platform === "meta" && d.loadPixel && /^\d{5,20}$/.test(d.pixelId)).map((d) => d.pixelId);
  return NextResponse.json({ ok: true, meta }, { headers: { "cache-control": "no-store" } });
}
