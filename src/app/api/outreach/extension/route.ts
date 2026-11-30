// GET /api/outreach/extension — the Chrome extension as a .zip to unzip and load unpacked. For signed-in owners only.
import { connection } from "next/server";
import { extensionZip } from "@/lib/outreach/extension-zip";
import { failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  const built = extensionZip();
  if (!built) return failure({ error: "The extension files aren't on this server. Copy the extensions/li-prospect-finder folder from the project instead.", code: "not_found", status: 404 });
  return new Response(new Uint8Array(built.zip), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="cluvex-prospect-finder${built.version ? `-${built.version}` : ""}.zip"`,
      "cache-control": "no-store",
    },
  });
});
