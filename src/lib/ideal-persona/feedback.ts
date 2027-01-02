// Ideal Customer Persona feedback analysis: the owner's prompt, their answers and the generated customer profile go to the ICP report
// writer (report.ts), which searches the web when the account can. Server only.

import { customerProfile, type Feedback, type FeedbackInput } from "./feedback-shape";
import type { Persona, PersonaInput } from "./persona";
import { writeReport, type ReportWriter } from "./report";

export async function generateFeedback(input: PersonaInput, persona: Persona, answers: FeedbackInput, now = Date.now(), report: ReportWriter = writeReport): Promise<Feedback> {
  return { answers, report: await report("feedback", input, now, "", { feedback: { answers, profile: customerProfile(input, persona) } }) };
}
