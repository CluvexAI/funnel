"use client";

// Funnel & Website CRM: the leads from funnel and website forms. It is a system pipeline, so it never appears in the Lead Magnet CRM's
// list (/pipeline). See docs/plans/funnel-website-crm-plan.md.

import { useEffect } from "react";
import { FunnelBoard } from "@/components/pipeline/funnel-board";
import { ensureFunnelPipeline, isCrmLoaded, useCrm } from "@/components/pipeline/store";
import { FUNNEL_PIPELINE_ID } from "@/components/pipeline/types";

const loading = <div style={{ padding: "3rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading board…</div>;

export default function FunnelCrmPage() {
  const pipeline = useCrm().pipelines.find((p) => p.id === FUNNEL_PIPELINE_ID);
  const ready = isCrmLoaded();

  // Never before the CRM has loaded, so it cannot overwrite a saved one.
  useEffect(() => {
    if (ready && !pipeline) ensureFunnelPipeline();
  }, [ready, pipeline]);

  return pipeline ? <FunnelBoard pipeline={pipeline} /> : loading;
}
