// The one call the rest of the platform makes to tell the admins something on an agent's behalf. Cheap, never throws, never waits.

import { addNotification } from "./store";
import { KINDS, type Kind, type Priority } from "./types";

export function notifyAdmins(agent: string, kind: Kind, title: string, body = "", link = "", priority?: Priority, now?: number): void {
  addNotification(agent, kind, { title: `${KINDS[kind].label}: ${title}`.slice(0, 120), body, link: link || `/control/agents/${agent}`, priority }, now);
}
