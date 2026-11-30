// CFG-14 — least-privilege permission matrix for the AI agent configuration.
// The store (`can()` in store.ts) is the single enforcement point; UI uses it to
// disable controls with an explanatory tooltip instead of failing silently.

import type { AppUser, CrmDb } from "./types";

export type Permission =
  /** Open the agent settings / read the config. */
  | "agent.view"
  /** Edit the draft (wizard, tabs, playbook). */
  | "agent.configure"
  /** Publish / rollback / launch / change guardrails or autonomy. */
  | "agent.publish"
  /** Approve or reject pending agent actions. */
  | "agent.approve"
  /** Manually grant or revoke lead consent with evidence. */
  | "consent.grant"
  /** Bypass a guardrail with a logged override reason. */
  | "agent.override_guardrail";

export const ALL_PERMISSIONS: Permission[] = [
  "agent.view",
  "agent.configure",
  "agent.publish",
  "agent.approve",
  "consent.grant",
  "agent.override_guardrail",
];

/** Role → permissions. Owner/admin are full; viewers only read. */
const MATRIX: Record<AppUser["role"], Permission[]> = {
  owner: [...ALL_PERMISSIONS],
  admin: [...ALL_PERMISSIONS],
  manager: ["agent.view", "agent.configure", "agent.approve", "consent.grant"],
  rep: ["agent.view"],
  viewer: ["agent.view"],
};

export const PERMISSION_LABEL: Record<Permission, string> = {
  "agent.view": "View agent",
  "agent.configure": "Configure agent",
  "agent.publish": "Publish & launch",
  "agent.approve": "Approve actions",
  "consent.grant": "Grant consent",
  "agent.override_guardrail": "Override guardrail",
};

export function roleHas(role: AppUser["role"], permission: Permission): boolean {
  return (MATRIX[role] ?? []).includes(permission);
}

/** Role of the signed-in user for this db snapshot (safe default: least privilege). */
export function roleOf(db: CrmDb): AppUser["role"] {
  return (db.users.find((u) => u.id === db.currentUserId) ?? db.users[0])?.role ?? "viewer";
}

/** Tooltip shown when a control is disabled for lack of permission. */
export function deniedReason(permission: Permission, role: AppUser["role"]): string {
  return `Needs “${PERMISSION_LABEL[permission]}” permission — you are signed in as ${role}.`;
}
