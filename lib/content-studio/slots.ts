// Content Studio — timezone + smart-slot helpers (plan §9). Pure functions shared by
// server and UI: UTC is stored, the client timezone (or the owner's, toggled) is used for
// display and for computing suggested posting slots inside the configured windows.

export interface SlotWindow {
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  startHour: number;
  endHour: number;
}

/** Format a UTC timestamp in an IANA timezone. */
export function formatInTz(at: number, timeZone: string, opts?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...opts,
  }).format(new Date(at));
}

export function timeInTz(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(at));
}

export function dateKeyInTz(at: number, timeZone: string): string {
  // en-CA gives YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

/** Hour + weekday of a UTC timestamp as seen in `timeZone`. */
export function zonedParts(at: number, timeZone: string): { hour: number; weekday: number; dateKey: string } {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", weekday: "short", hour12: false });
  const parts = fmt.formatToParts(new Date(at));
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const weekdayName = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekdayName);
  return { hour, weekday: weekday >= 0 ? weekday : 0, dateKey: dateKeyInTz(at, timeZone) };
}

/** Offset (ms) to add to a UTC instant so that its zoned wall-clock lands on the given
 * local hour for the day it falls on in `timeZone` (fixed-offset approximation good
 * enough for slot nudging). */
function msUntilLocalHour(at: number, timeZone: string, targetHour: number): number {
  const { hour } = zonedParts(at, timeZone);
  return (targetHour - hour) * 3600 * 1000;
}

/**
 * Suggested posting slots (plan §9 "Smart slots"): the next `count` timestamps inside the
 * client's posting windows. `preferredHours` come from historical performance when the
 * analytics loop has data; otherwise the window midpoint is used. Manual override always
 * allowed — these are just defaults.
 */
export function nextSlots(from: number, window: SlotWindow, timeZone: string, count = 3, preferredHours: number[] = []): number[] {
  const slots: number[] = [];
  const hours = preferredHours.length > 0 ? preferredHours : [Math.round((window.startHour + window.endHour) / 2)];
  let cursor = from;
  for (let dayOffset = 0; dayOffset < 21 && slots.length < count; dayOffset++) {
    const dayStart = cursor + dayOffset * 24 * 3600 * 1000;
    const { weekday } = zonedParts(dayStart, timeZone);
    if (!window.days.includes(weekday)) continue;
    for (const hour of hours) {
      if (hour < window.startHour || hour >= window.endHour) continue;
      const at = dayStart + msUntilLocalHour(dayStart, timeZone, hour);
      if (at > from && !slots.includes(at)) {
        slots.push(at);
        if (slots.length >= count) break;
      }
    }
    cursor = from;
  }
  return slots.sort((a, b) => a - b);
}

/** Human label for a posting time slot, e.g. "Mon 09:30 (Asia/Kolkata)". */
export function slotLabel(at: number, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(new Date(at));
  return `${day} ${timeInTz(at, timeZone)}`;
}
