"use client";

// One agent's profile (14 tabs). Admin accounts only.
// The slug is read on the client (like the other dynamic console pages), so the route can be prerendered without blocking.

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { AgentProfileScreen } from "@/components/control/agents/profile";

function Profile() {
  const params = useParams<{ slug: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  return slug ? <AgentProfileScreen slug={decodeURIComponent(slug)} /> : null;
}

export default function Page() {
  return (
    <Suspense fallback={<p style={{ color: "var(--text-muted)" }}>Loading…</p>}>
      <Profile />
    </Suspense>
  );
}
