import type { Metadata } from "next";

export const metadata: Metadata = { title: "GMB Everywhere sign-in", robots: { index: false, follow: false } };

// Where GMB Everywhere sends the OpenMausBot browser after it signs in. The server reads the sign-in code from this page's address; nothing on the page is secret
// and it does nothing itself. It is public on purpose: the in-built browser has no account here.
export default function GmbEverywhereDonePage() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", padding: "2rem", textAlign: "center" }}>
      <p>GMB Everywhere sign-in finished. You can close this window and return to AI Audit.</p>
    </main>
  );
}
