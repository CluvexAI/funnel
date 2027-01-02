// Incoming texts from Twilio. The address says which workspace; Twilio's signature, made with that workspace's auth token over
// the address and every field, proves the request is theirs. An unsigned or altered request changes nothing.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { receiveSms } from "@/lib/reactivation/replies";
import { readWebhookToken, smsWebhookUrl } from "@/lib/reactivation/links";
import { twilioAccess } from "@/lib/twilio/actions";
import { validSignature } from "@/lib/twilio/signature";
import { currentWorkspace } from "@/lib/workspace-context";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };
const wsOf = async (ctx: Ctx) => readWebhookToken(decodeURIComponent((await ctx.params).token));
const probe = async (_r: NextRequest, ctx: Ctx) => { const ws = await wsOf(ctx); return () => ws !== undefined && currentWorkspace() === ws; };

export const POST = publicRoute(probe, async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const ws = await wsOf(ctx);
  const auth = twilioAccess()?.creds.authToken;
  const params = Object.fromEntries(new URLSearchParams((await request.text()).slice(0, 20_000)));
  // The signature covers the address Twilio was given, which is not always the one this server sees behind a proxy.
  if (ws === undefined || ws !== currentWorkspace() || !auth || !validSignature(auth, smsWebhookUrl(ws), params, request.headers.get("x-twilio-signature"))) {
    return new Response("Forbidden", { status: 403 });
  }
  receiveSms(params.From ?? "", params.Body ?? "", params.MessageSid ?? "");
  return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>', { headers: { "content-type": "text/xml", "cache-control": "no-store" } });
});
