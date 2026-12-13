import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { serverPixelHtml } from "@/lib/tracking/server-pixel";

// The pixel base code goes into the server HTML (not only into the page after JavaScript has run), so Meta's pixel check and crawlers see it.
// It is read per request (connection()): the owner can change it at any time.
async function ServerPixel({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const html = serverPixelHtml(slug);
  if (!html) return null;
  // The page's client code looks for this marker and then skips injecting the same base code a second time.
  return <div id="cx-server-pixel" hidden dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function FunnelLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <ServerPixel params={params} />
      </Suspense>
    </>
  );
}
