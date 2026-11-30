import { Suspense } from "react";
import Link from "next/link";

// Shown to a reseller who opens a tool that doesn't have its own workspace yet (see proxy.ts).
// searchParams is request-time data, so the body streams in behind <Suspense> (Cache Components).
export default function ComingSoonPage({ searchParams }: { searchParams: Promise<{ needs?: string }> }) {
  return (
    <Suspense fallback={null}>
      <ComingSoonBody searchParams={searchParams} />
    </Suspense>
  );
}

async function ComingSoonBody({ searchParams }: { searchParams: Promise<{ needs?: string }> }) {
  if ((await searchParams).needs === "outreach-credits") {
    return (
      <div className="card" style={{ maxWidth: 560, margin: "3rem auto", textAlign: "center" }}>
        <div style={{ fontSize: "2rem" }}>🔒</div>
        <h1 className="page-title" style={{ fontSize: "1.25rem" }}>Outreach needs 10,000 credits</h1>
        <p className="page-subtitle" style={{ marginBottom: "1.25rem" }}>LinkedIn Outreach opens for accounts that hold at least 10,000 credits. Top up your credits and it will open here.</p>
        <Link className="btn-primary" href="/apps" style={{ display: "inline-block", fontSize: "0.85rem" }}>Back to Apps</Link>
      </div>
    );
  }
  return (
    <div className="card" style={{ maxWidth: 560, margin: "3rem auto", textAlign: "center" }}>
      <div style={{ fontSize: "2rem" }}>🛠️</div>
      <h1 className="page-title" style={{ fontSize: "1.25rem" }}>Coming soon</h1>
      <p className="page-subtitle" style={{ marginBottom: "1.25rem" }}>
        This tool is being set up for your own workspace. It will open here as soon as it is ready, with none of anyone else&apos;s data in it.
      </p>
      <Link className="btn-primary" href="/" style={{ display: "inline-block", fontSize: "0.85rem" }}>Back to Apps</Link>
    </div>
  );
}
