// PUT /api/voice-keys/:provider { values, test? } — save credentials (and check them against the provider).
// DELETE /api/voice-keys/:provider — remove them. A blank secret on PUT keeps the one already saved.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { providerById, sanitizeKeyInput } from "@/lib/voice-keys/catalog";
import { getStored, recordTest, removeKey, saveKey, statusFor } from "@/lib/voice-keys/store";
import { testCredentials } from "@/lib/voice-keys/test";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ provider: string }> };
const unknown = () => NextResponse.json({ ok: false, error: "Unknown provider." }, { status: 404 });

async function PUT_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { provider } = await params;
  if (!providerById(provider)) return unknown();
  let body: { values?: unknown; test?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  const r = sanitizeKeyInput(provider, body.values, getStored(provider)?.values ?? {});
  if (!r.values) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  saveKey(provider, r.values);
  let test = null;
  if (body.test !== false) {
    test = await testCredentials(provider, r.values);
    recordTest(provider, test.ok, test.message);
  }
  return NextResponse.json({ ok: true, status: statusFor(provider), test });
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { provider } = await params;
  if (!providerById(provider)) return unknown();
  removeKey(provider);
  return NextResponse.json({ ok: true, status: statusFor(provider) });
}

export const PUT = ownerRoute(PUT_);
export const DELETE = ownerRoute(DELETE_);
