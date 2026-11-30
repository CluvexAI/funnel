import type { Metadata } from "next";
import Link from "next/link";
import { ARTICLES, LEARN_NOTE } from "@/lib/seo-geo/playbook/learn";
import { stepById } from "@/lib/seo-geo/playbook/steps";

export const metadata: Metadata = { title: "Learn: SEO, AEO and GEO" };

// The Learn hub: the ideas behind the guide's steps, in plain words.
export default function LearnPage() {
  return (
    <div style={{ maxWidth: 820 }}>
      <div className="page-header">
        <Link href="/seo-geo" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to the optimizer</Link>
        <h1 className="page-title">Learn: SEO, AEO and GEO</h1>
        <p className="page-subtitle">{LEARN_NOTE}</p>
      </div>
      <nav aria-label="Articles" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: "1rem" }}>
        {ARTICLES.map((a) => <a key={a.id} className="btn btn-secondary" href={`#${a.id}`}>{a.title}</a>)}
      </nav>
      <div style={{ display: "grid", gap: 14 }}>
        {ARTICLES.map((a) => (
          <article key={a.id} id={a.id} className="card" style={{ display: "grid", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>{a.title}</h2>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>{a.summary}</p>
            {a.body.map((p) => <p key={p} style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.6 }}>{p}</p>)}
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
              Reviewed {a.reviewedAt}{a.steps.length ? <> · Guide steps: {a.steps.map((s) => stepById(s)?.title).filter(Boolean).join("; ")}</> : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
