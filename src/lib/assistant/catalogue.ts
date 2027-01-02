// Cluvex AI Assistant: the names the admin screen shows for the assistant's own tools, and which Apps it may open.

import { OPENABLE } from "./tools";

export const BASE_TOOL_INFO = [
  { name: "find_leads", label: "Find leads", note: "Searches local businesses. Costs credits, so the reseller confirms first." },
  { name: "run_audit", label: "Run an AI audit", note: "Starts an audit report. Costs credits, so the reseller confirms first." },
  { name: "build_funnel", label: "Build a funnel", note: "Makes a new website and funnel as a draft, after the reseller confirms. Free; nothing is published." },
  { name: "audit_status", label: "Audit status", note: "Progress and report link of an audit already started." },
  { name: "draft_whatsapp", label: "Draft a WhatsApp message", note: "Makes a link with a drafted message. Nothing is sent." },
  { name: "list_pipeline", label: "Show the pipeline", note: "Leads by stage and follow-ups that are overdue." },
  { name: "daily_summary", label: "Daily summary", note: "What happened today." },
  { name: "open_tool", label: "Open a tool", note: "Gives a link to an app or Tool Library tool you have left on below." },
] as const;

export const openableKeys = (): string[] => Object.keys(OPENABLE);
