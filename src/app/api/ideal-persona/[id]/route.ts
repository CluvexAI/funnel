// One saved persona set: GET reads it, DELETE removes it.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { getSet, removeSet, SET_ID } from "@/lib/ideal-persona/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const set = getSet((await params).id);
  return set ? done({ set }) : missing();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const id = (await params).id;
  return SET_ID.test(id) && removeSet(id) ? done({ ok: true }) : missing();
}, ["admin", "reseller"]);
