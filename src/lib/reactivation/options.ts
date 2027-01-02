// What the editor offers to choose from, read from the caller's own workspace. Only ids and names leave the server.

import type { CrmDb } from "@/components/pipeline/types";
import { listCalendars } from "@/lib/booking/store";
import { readCrm } from "@/lib/crm/store";
import { load as loadOutreach } from "@/lib/outreach/store";
import { twilioAccess } from "@/lib/twilio/actions";
import { currentWorkspace } from "@/lib/workspace-context";

export interface Choice { id: string; name: string }
export interface Options { pipelines: Choice[]; stages: Choice[]; tags: Choice[]; calendars: Choice[]; smsNumbers: string[]; emailSenders: Choice[] }

export function editorOptions(): Options {
  const crm = (readCrm(currentWorkspace()).doc ?? {}) as Partial<CrmDb>;
  const pipelines = (crm.pipelines ?? []).map((p) => ({ id: p.id, name: p.name }));
  const pipelineName = new Map(pipelines.map((p) => [p.id, p.name]));
  const number = twilioAccess()?.config.phoneNumber;
  return {
    pipelines,
    stages: (crm.lanes ?? []).map((l) => ({ id: l.id, name: `${pipelineName.get(l.pipelineId) ?? "Pipeline"}: ${l.name}` })),
    tags: (crm.tags ?? []).map((t) => ({ id: t.id, name: t.name })),
    calendars: listCalendars().map((c) => ({ id: c.id, name: c.title })),
    smsNumbers: number ? [number] : [],
    emailSenders: loadOutreach().senders.map((s) => ({ id: s.id, name: s.fromEmail })),
  };
}
