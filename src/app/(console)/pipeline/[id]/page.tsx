"use client";

import Link from "next/link";
import { Suspense, use } from "react";
import { useSearchParams } from "next/navigation";
import { useCrm } from "@/components/pipeline/store";
import { PipelineBoard } from "@/components/pipeline/board";

export default function PipelineBoardPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <div style={{ padding: "3rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading board…</div>
      }
    >
      <BoardShell params={params} />
    </Suspense>
  );
}

function BoardShell({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <BoardInner id={id} />;
}

function BoardInner({ id }: { id: string }) {
  const pipelines = useCrm().pipelines; // every pipeline, so a Sales Pipeline lead can still be opened here
  const search = useSearchParams();
  const pipeline = pipelines.find((p) => p.id === id);

  if (!pipeline) {
    return (
      <div style={{ maxWidth: 420, margin: "15vh auto", textAlign: "center" }}>
        <div style={{ fontSize: "1.8rem", marginBottom: "0.5rem" }}>🧭</div>
        <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.4rem" }}>Pipeline not found</div>
        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
          It may have been deleted, or this browser has a fresh local store.
        </div>
        <Link href="/pipeline" className="btn-primary">
          Back to pipelines
        </Link>
      </div>
    );
  }

  const panelRaw = search.get("panel");
  const panel = panelRaw === "agent" || panelRaw === "approvals" || panelRaw === "insights" ? panelRaw : null;
  const view = search.get("view") === "list" ? "list" : "board";
  const lead = search.get("lead");

  return (
    <PipelineBoard pipeline={pipeline} initialPanel={panel} initialView={view} initialLeadId={lead} />
  );
}
