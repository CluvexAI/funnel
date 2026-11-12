// POST /api/voice-keys/:provider/test — re-check the SAVED credentials against the provider.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { providerById } from "@/lib/voice-keys/catalog";
import { getStored, recordTest, statusFor } from "@/lib/voice-keys/store";
import { testCredentials } from "@/lib/voice-keys/test";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(_r: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<Response> {
  await connection();
  const { provider } = await params;
  if (!providerById(provider)) return NextResponse.json({ ok: false, error: "Unknown provider." }, { status: 404 });
  const stored = getStored(provider);
  if (!stored) return NextResponse.json({ ok: false, error: "Add this provider's key first." }, { status: 400 });
  const test = await testCredentials(provider, stored.values);
  recordTest(provider, test.ok, test.message);
  return NextResponse.json({ ok: true, status: statusFor(provider), test });
}

export const POST = ownerRoute(POST_);
