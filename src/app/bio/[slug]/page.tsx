import { connection } from "next/server";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { BioRenderer } from "@/components/link-in-bio/bio-renderer";
import { liveHostOf } from "@/lib/link-in-bio/shared";
import { getPageBySlug } from "@/lib/link-in-bio/store";
import { findWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { ViewBeacon } from "./view-beacon";

// A public page whose existence depends on live data: block until it is known so a missing page is a real 404.
export const instant = false;

async function load(params: Promise<{ slug: string }>) {
  await connection();
  const { slug } = await params;
  // The page lives in whichever workspace published it.
  const ws = findWorkspace(() => getPageBySlug(slug));
  const page = runInWorkspace(ws ?? null, () => getPageBySlug(slug));
  return page && page.published ? page : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = await load(params);
  if (!page) return { title: "Not found" };
  // A full https logo address makes a good share preview; our own /api/uploads paths are relative, so they are left out.
  const image = /^https:\/\//.test(page.avatarUrl) ? page.avatarUrl : undefined;
  return {
    title: page.name,
    description: page.bio || undefined,
    // One page, one address: when it has a live custom domain, that is the canonical one.
    ...(liveHostOf(page) ? { alternates: { canonical: `https://${liveHostOf(page)}` } } : {}),
    openGraph: { title: page.name, description: page.bio || undefined, type: "profile", ...(image ? { images: [image] } : {}) },
  };
}

export default async function PublicBioPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = await load(params);
  if (!page) notFound();
  return (
    <main>
      <ViewBeacon slug={page.slug} />
      <BioRenderer page={page} mode="live" />
    </main>
  );
}
