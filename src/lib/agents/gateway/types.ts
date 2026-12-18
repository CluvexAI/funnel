// The communication gateway: one way for a person to talk to any AI agent or AI employee. Every message, whatever channel it came by, goes through sendToAgent().
// Today the only channel is the admin console ("app"); another channel (WhatsApp, email) would call the same function with its own channel name and sender.
// Browser safe (no server imports).

export const CHANNELS = ["app"] as const;
export type Channel = (typeof CHANNELS)[number];

export interface GatewayMessage {
  id: string;
  /** Who wrote it: the person, the agent, or the platform (a status line, a notice that a job was queued). */
  from: "admin" | "agent" | "system";
  text: string;
  at: number;
  /** For an admin message: who sent it. */
  by: string;
  channel: Channel;
  /** The notification this message answers, when it was a reply to one. */
  about: string;
  /** A long task this message started. */
  jobId: string;
  costUsd: number;
}

export interface Thread { agent: string; adminId: string; messages: GatewayMessage[]; updatedAt: number }

export const MAX_MESSAGE_CHARS = 4000;
export const MAX_THREAD_MESSAGES = 200;
/** What the agent is shown of the conversation so far. */
export const HISTORY_MESSAGES = 10;
/** One person may send one agent this many messages in the window: a model call each. */
export const RATE_LIMIT = { messages: 20, windowMs: 10 * 60_000 };
