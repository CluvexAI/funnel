import { connection } from "next/server";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PublicPipelineForm } from "@/components/pipeline/public-form";
import { getFormBySlug, publicFormBySlug } from "@/lib/pipeline-forms/store";
import { findWorkspace, runInWorkspace } from "@/lib/workspace-context";

// A public page whose existence depends on live data: block until it is known so a missing page is a real 404.
export const instant = false;

async function load(params: Promise<{ slug: string }>) {
  await connection();
  const { slug } = await params;
  // The page lives in whichever workspace published it.
  const ws = findWorkspace(() => getFormBySlug(slug));
  return runInWorkspace(ws ?? null, () => publicFormBySlug(slug));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const form = await load(params);
  if (!form) return { title: "Not found" };
  return { title: form.title, description: form.intro ? form.intro.slice(0, 160) : undefined, robots: { index: false } };
}

export default async function JoinPage({ params }: { params: Promise<{ slug: string }> }) {
  const form = await load(params);
  if (!form) notFound();
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: "1.5rem 1rem", background: "var(--bg-base, #0b0b10)" }}>
      <PublicPipelineForm form={form} />
    </main>
  );
}
