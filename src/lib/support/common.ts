// Technical Support chat between resellers and the admin technical team: the shapes and rules every storage backend shares.

import { randomBytes } from "node:crypto";

export type SupportSide = "reseller" | "admin";
export type ThreadStatus = "open" | "resolved";

export interface SupportMessage { id: string; from: SupportSide; author: string; text: string; at: number }
export interface SupportThread {
  resellerId: string;
  name: string;
  email: string;
  status: ThreadStatus;
  messages: SupportMessage[];
  /** Messages the admin team has not opened yet / the reseller has not opened yet. */
  adminUnread: number;
  resellerUnread: number;
  createdAt: number;
  updatedAt: number;
}

export const MAX_TEXT = 2000;
export const MAX_MESSAGES = 500;
export const MAX_THREADS = 5000;

export const cleanText = (v: unknown): string => (typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_TEXT) : "");
export const newMessageId = () => `m_${randomBytes(6).toString("hex")}`;

export type PostResult = { ok: true; message: SupportMessage } | { ok: false; error: string; code: "empty" | "full" | "missing" };

export interface ThreadSummary { resellerId: string; name: string; email: string; status: ThreadStatus; adminUnread: number; updatedAt: number; last: { from: SupportSide; text: string; at: number } | null; count: number }

/** Inbox order: conversations waiting for the team first, then newest activity. */
export const inboxOrder = (a: ThreadSummary, b: ThreadSummary): number => Number(b.adminUnread > 0) - Number(a.adminUnread > 0) || b.updatedAt - a.updatedAt;

/** One place a conversation can live. The InsForge tables are the real one; the document/file store is the fallback for a machine with no InsForge keys. */
export interface SupportBackend {
  getThread(resellerId: string): Promise<SupportThread | null>;
  postFromReseller(who: { resellerId: string; name: string; email: string }, rawText: unknown, now: number): Promise<PostResult>;
  postFromAdmin(resellerId: string, author: string, rawText: unknown, now: number): Promise<PostResult>;
  markRead(resellerId: string, side: SupportSide): Promise<void>;
  setStatus(resellerId: string, status: ThreadStatus): Promise<boolean>;
  listThreads(): Promise<ThreadSummary[]>;
  unreadForAdmin(): Promise<number>;
}
