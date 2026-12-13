import { connection } from "next/server";
import type { Metadata } from "next";
import { ConsentForm } from "@/components/ai-meeting/consent-form";

export const instant = false;
export const metadata: Metadata = { title: "Your consent", robots: { index: false, follow: false } };

// Public page behind a signed link: a person reads what an AI persona of them may do, and agrees or declines.
export default async function AiConsentPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: "1.5rem 1rem", background: "var(--bg-base, #0b0b10)" }}>
      <ConsentForm token={token} />
    </main>
  );
}
