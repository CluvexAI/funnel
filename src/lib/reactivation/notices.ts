// Tells a reseller what needs them: bookings, conversations handed over, a pause for credits and a finished run. Each thing
// is told once, grouped per reactivation. The agency has no notification inbox: it sees the same on the screen.

import { sendNotification, type NotificationLevel } from "@/lib/notifications/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { mutate } from "./store";

interface Notice { title: string; body: string; level: NotificationLevel }
const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

export function sendNotices(now = Date.now()): number {
  const ws = currentWorkspace();
  const notices = mutate((db) => {
    const out: Notice[] = [];
    for (const item of db.items) {
      const mine = db.enrollments.filter((e) => e.reactivationId === item.id);
      const booked = mine.filter((e) => e.bookingId && !e.told?.booked);
      const waiting = mine.filter((e) => e.handover && !e.told?.handover && e.handover !== TOOK_OVER);
      for (const e of booked) e.told = { ...e.told, booked: true };
      for (const e of waiting) e.told = { ...e.told, handover: true };
      if (booked.length) out.push({ title: `${people(booked.length)} booked from "${item.name}"`, body: "The appointments are in your booking calendar.", level: "success" });
      if (waiting.length) out.push({ title: `${people(waiting.length)} waiting for you in "${item.name}"`, body: "The assistant handed these conversations to you. Open the reactivation to answer them.", level: "warning" });
      if (item.pausedFor && !item.told?.paused) { item.told = { ...item.told, paused: true }; out.push({ title: `"${item.name}" is paused`, body: item.pausedFor, level: "urgent" }); }
      if (item.status === "finished" && !item.told?.finished) { item.told = { ...item.told, finished: true }; out.push({ title: `"${item.name}" has finished`, body: "Every message has gone out. Replies are still answered.", level: "info" }); }
    }
    return out;
  });
  if (ws) for (const n of notices) sendNotification({ ...n, audience: [ws], link: "/reactivation" }, "reactivation", now);
  return notices.length;
}

export const TOOK_OVER = "You took over.";
