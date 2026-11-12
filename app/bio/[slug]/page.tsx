import { connection } from "next/server";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPageBySlug } from "@/lib/link-in-bio/store";
import { findWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { THEMES } from "@/lib/link-in-bio/shared";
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
  return page ? { title: page.name, description: page.bio || undefined } : { title: "Not found" };
}

export default async function PublicBioPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = await load(params);
  if (!page) notFound();
  const t = THEMES[page.theme];
  const links = page.links.filter((l) => l.enabled);

  return (
    <main style={{ minHeight: "100vh", background: t.bg, color: t.text, display: "flex", justifyContent: "center", padding: "2.5rem 1rem" }}>
      <ViewBeacon slug={page.slug} />
      <div style={{ width: "100%", maxWidth: 480, display: "flex", flexDirection: "column", alignItems: "center", gap: "0.9rem" }}>
        {page.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={page.avatarUrl} alt={page.name} width={96} height={96} style={{ borderRadius: "50%", objectFit: "cover", border: `3px solid ${t.accent}` }} />
        ) : (
          <div aria-hidden="true" style={{ width: 96, height: 96, borderRadius: "50%", background: t.accent, display: "grid", placeItems: "center", fontSize: "2.2rem", fontWeight: 700, color: t.bg }}>
            {page.name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <h1 style={{ fontSize: "1.35rem", fontWeight: 700, margin: 0, textAlign: "center" }}>{page.name}</h1>
        {page.bio ? <p style={{ margin: 0, textAlign: "center", opacity: 0.8, fontSize: "0.95rem", lineHeight: 1.5, maxWidth: 380 }}>{page.bio}</p> : null}
        <nav aria-label="Links" style={{ width: "100%", display: "flex", flexDirection: "column", gap: "0.7rem", marginTop: "0.6rem" }}>
          {links.map((l) => (
            <a
              key={l.id}
              href={`/api/bio/${page.slug}/go/${l.id}`}
              rel="noopener noreferrer nofollow"
              style={{ display: "block", textAlign: "center", padding: "0.9rem 1rem", borderRadius: 14, background: t.card, color: t.text, textDecoration: "none", fontWeight: 600, border: `1px solid ${t.accent}55` }}
            >
              {l.title}
            </a>
          ))}
          {links.length === 0 ? <p style={{ textAlign: "center", opacity: 0.6 }}>No links yet.</p> : null}
        </nav>
      </div>
    </main>
  );
}

