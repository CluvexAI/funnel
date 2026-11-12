// Content Studio — connections (plan §13). GET health, POST connect (consent record),
// DELETE disconnect (token revocation). Tokens are never returned to the browser.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb } from "@/lib/content-studio/store";
import { connectSocial, connectionViews, disconnectSocial, refreshHealth } from "@/lib/content-studio/connections";
import { guardCs } from "@/lib/content-studio/guard";
import type { Platform } from "@/lib/content-studio/types";

interface ConnectBody {
  platform?: unknown;
  externalId?: unknown;
  name?: unknown;
  accessToken?: unknown;
  scopes?: unknown;
  expiresAt?: unknown;
  extra?: unknown;
}

const PLATFORMS: Platform[] = ["facebook", "instagram", "gbp", "linkedin"];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  refreshHealth(portalId);
  return jsonOk({ connections: connectionViews(getCsDb(), portalId) });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "connections.manage");
  if (!guard.ok) return guard.response;
  const body = await readJsonBody<ConnectBody>(request);
  if (!body.ok) return body.response;
  const b = body.body;

  const platform = String(b.platform ?? "") as Platform;
  if (!PLATFORMS.includes(platform)) return jsonError("platform must be facebook, instagram, gbp or linkedin.", "bad_request", 400);
  const externalId = typeof b.externalId === "string" ? b.externalId.trim() : "";
  const accessToken = typeof b.accessToken === "string" ? b.accessToken.trim() : "";
  if (!externalId) return jsonError("externalId is required (Page id / IG user id / GBP location id).", "bad_request", 400);
  if (!accessToken) return jsonError("accessToken is required — it is stored encrypted, never logged.", "bad_request", 400);

  const record = connectSocial(portalId, {
    platform,
    externalId,
    name: typeof b.name === "string" ? b.name.slice(0, 120) : "",
    accessToken,
    scopes: typeof b.scopes === "string" ? b.scopes.slice(0, 500) : "",
    expiresAt: typeof b.expiresAt === "number" ? b.expiresAt : null,
    extra: b.extra && typeof b.extra === "object" ? (b.extra as Record<string, unknown>) : {},
  });

  return jsonOk({ connection: connectionViews(getCsDb(), portalId).find((c) => c.id === record.id) });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "connections.manage");
  if (!guard.ok) return guard.response;
  const body = await readJsonBody<{ connectionId?: unknown }>(request);
  if (!body.ok) return body.response;
  const connectionId = typeof body.body.connectionId === "string" ? body.body.connectionId : "";
  const result = disconnectSocial(portalId, connectionId);
  if (!result.ok) return jsonError(result.error ?? "Disconnect failed.", "bad_request", 400);
  return jsonOk({ connections: connectionViews(getCsDb(), portalId) });
}
