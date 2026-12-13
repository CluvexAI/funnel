// AI Meeting's model call: the Anthropic (Claude) key saved in the Shared connector library wins over the ANTHROPIC_API_KEY environment variable,
// exactly as the other connector-backed tools work. Before this, only the environment variable was read, so a key saved in the library was ignored
// and the persona stayed silent. Server only.

import { agentKey } from "@/lib/agents/keys";
import { callClaude, type ModelCall, type ModelResult } from "@/lib/agents/model";

export const meetingKey = (): string => agentKey("anthropic", "ANTHROPIC_API_KEY").key;
export const meetingModelConfigured = (): boolean => meetingKey().length > 0;

/** Same shape as callClaude, with the connector-library key filled in. */
export async function callMeetingModel(c: ModelCall): Promise<ModelResult | null> {
  return callClaude({ ...c, apiKey: c.apiKey ?? meetingKey() });
}
