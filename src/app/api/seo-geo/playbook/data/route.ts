import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { linkGap, sourceMap, visibility, keywordGaps } from "@/lib/seo-geo/playbook/extras";
import { getPlaybook, normHost, setData } from "@/lib/seo-geo/playbook/store";
import { ownerRoute } from "@/lib/workspace-guard";

// {host, kind: "keywords"|"prompts"|"runs"|"links"|"brief"|"people", value}: replaces one list of the guide's working data. The value is rebuilt from known
// fields on the server. Returns the data with what is worked out from it (gaps, visibility, link gap, source map).
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const host = normHost(str(r.body.host));
  if (!host) return failure({ error: "Choose a website.", code: "invalid", status: 400 });
  const pb = setData(host, str(r.body.kind), r.body.value);
  if (!pb) return failure({ error: "Unknown kind of data.", code: "invalid", status: 400 });
  const d = pb.data;
  return done({
    data: d, keywordGaps: keywordGaps(d.keywords), visibility: visibility(d.runs, d.prompts), sources: sourceMap(d.runs, pb.competitors),
    linkGap: linkGap(d.links.ours, d.links.theirs),
  });
}, ["admin", "reseller"]);
