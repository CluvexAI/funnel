"use client";

// One Online Store: "Your Store" with the shop link, the printable QR poster and Edit Store, which opens Store Studio. The signed-in
// owner opens it without an access code (lib/client-portals/guard.ts). It is the Store tab of the portal workspace and nothing else.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "@/components/pipeline/ui";
import { fetchWorkspace, type WorkspaceResponse } from "@/components/client-portals/api";
import { StoreTabContent, type RunFn } from "@/components/client-portals/owner-workspace";
import { StoreStudio } from "@/components/client-portals/store-studio";

type Workspace = NonNullable<WorkspaceResponse["workspace"]>;

export function StoreHome({ slug }: { slug: string }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [studio, setStudio] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setWorkspace((await fetchWorkspace(slug)).workspace); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't open this store."); }
  }, [slug]);
  useEffect(() => { void load(); }, [load]);

  const run: RunFn = async (fn) => {
    setBusy(true);
    try {
      const res = await fn();
      if (res.message) toast(res.message, "success");
      if (res.workspace) setWorkspace(res.workspace);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed.", "error");
    } finally { setBusy(false); }
  };

  if (error) return <div className="card" role="alert" style={{ display: "grid", gap: "0.7rem", maxWidth: 520 }}><span>{error}</span><Link href="/online-store" className="btn-secondary" style={{ justifySelf: "start", textDecoration: "none" }}>← All stores</Link></div>;
  if (!workspace) return <p style={{ color: "var(--text-muted)" }}>Opening your store…</p>;

  const name = workspace.portal.businessName;
  return (
    <>
    {/* Store Studio fills the whole window, over the console (its own sidebar and top bar), like a full-page editor. It is drawn straight on the page, outside the console's layout, so nothing of the console covers or clips it. */}
    {studio ? createPortal(
      <div style={{ position: "fixed", inset: 0, zIndex: 2147480000 }}>
        <StoreStudio variant="store" workspace={workspace} onBack={() => setStudio(false)} onChanged={(w) => { if (w) setWorkspace(w); }} />
      </div>,
      document.body,
    ) : null}
    <div style={{ background: "#FAF7F2", color: "#1E293B", borderRadius: 18, overflow: "hidden", border: "1px solid #ECE7DE", minHeight: "70vh", fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "0.8rem 1.25rem", background: "#FFFFFF", borderBottom: "1px solid #ECE7DE" }}>
        <Link href="/online-store" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "0.35rem 0.8rem", borderRadius: 99, border: "1px solid #1E293B", color: "#1E293B", textDecoration: "none", fontSize: "0.74rem", fontWeight: 700 }}>← All stores</Link>
        <span aria-hidden style={{ width: 34, height: 34, borderRadius: 10, background: "#EEF2FF", color: "#4F46E5", display: "grid", placeItems: "center" }}>🏪</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: "0.85rem", fontWeight: 800 }}>Online Store</div>
          <div style={{ fontSize: "0.68rem", color: "#64748B" }}>Shop link with orders</div>
        </div>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, padding: "0.3rem 0.7rem", borderRadius: 99, background: "#EEF2FF", color: "#4F46E5", fontSize: "0.72rem", fontWeight: 700, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>🏪 {name}</span>
      </div>
      <div style={{ padding: "1.75rem 2rem 3rem", maxWidth: 920, margin: "0 auto" }}>
        <h1 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800 }}>Your Store</h1>
        <p style={{ margin: "0.2rem 0 1.25rem", fontSize: "0.82rem", color: "#64748B" }}>Manage everything about your store in one place.</p>
        <StoreTabContent workspace={workspace} run={run} busy={busy} onOpenStudio={() => setStudio(true)} />
      </div>
    </div>
    </>
  );
}
