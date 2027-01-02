// Ideal Customer Persona content calendar: the owner's prompt, their company details and the persona's psychographics go to the ICP report
// writer (report.ts). Server only.

import { psychographicsText, type Calendar, type CalendarInput, type Rewrite, type RewriteInput } from "./calendar-shape";
import type { Persona, PersonaInput } from "./persona";
import { writeReport, type ReportWriter } from "./report";

/** The rewritten post out of the writer's Markdown: the report's title and the "Rewritten post" heading are not part of it. */
export function rewriteText(markdown: string): string {
  return markdown.replace(/^\s*#\s.*$/m, "").replace(/^\s*##\s+Rewritten post\s*$/im, "").trim();
}

export async function generateRewrite(input: PersonaInput, persona: Persona, answers: RewriteInput, now = Date.now(), report: ReportWriter = writeReport): Promise<Rewrite> {
  const written = await report("rewrite", input, now, "", { rewrite: { answers, psychographics: psychographicsText(persona) } });
  return { answers, text: rewriteText(written.markdown), createdAt: now };
}

export async function generateCalendar(input: PersonaInput, persona: Persona, answers: CalendarInput, now = Date.now(), report: ReportWriter = writeReport): Promise<Calendar> {
  return { answers, report: await report("calendar", input, now, "", { calendar: { answers, psychographics: psychographicsText(persona) } }) };
}
