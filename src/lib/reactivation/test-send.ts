// "Send a test to yourself": one saved message, with sample values, to the address typed in. It enrols nobody.

import { render } from "@/lib/outreach/template";
import { normalizeE164 } from "@/lib/twilio/validate";
import { usableEmail } from "./audience";
import { take } from "./billing";
import { channelProblem, deliver, sendingOn, type Sender } from "./send";
import { read } from "./store";

type Out = { ok: true } | { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Out => ({ ok: false, status, code, error });

export async function testSend(id: string, stepIndex: number, to: string, senderName: string, now = Date.now(), send: Sender = deliver): Promise<Out> {
  const item = read().items.find((x) => x.id === id);
  if (!item) return fail(404, "missing", "Reactivation not found.");
  const step = item.steps[stepIndex];
  if (!step) return fail(400, "step", "Choose a message to test.");
  if (!sendingOn()) return fail(409, "off", "Sending is off on this server, so no test can be sent.");
  if (!(step.channel === "sms" ? item.smsFrom : item.emailSenderId)) return fail(409, "no_sender", "Choose where to send from, and save, before testing.");
  const problem = channelProblem(item, step.channel);
  if (problem) return fail(409, "not_ready", problem);
  const address = step.channel === "sms" ? normalizeE164(to) : usableEmail(to) ? to.trim() : null;
  if (!address) return fail(400, "to", step.channel === "sms" ? "Enter your number with its country code, such as +919876543210." : "Enter your email address.");
  const vars = { first_name: "Alex", city: "your city", sender_name: senderName.trim().slice(0, 60) || item.senderName || "your business" };
  const paid = take("reactivation-message", now);
  if (!paid.ok) return fail(402, paid.code, paid.error);
  const result = await send(item, { enrollmentId: "test", leadId: "test", step: stepIndex, channel: step.channel, to: address, subject: render(step.subject, vars).text, body: render(step.body, vars).text }, now);
  if (result.ok) paid.done(); else paid.undo();
  return result.ok ? { ok: true } : fail(502, "send", result.error);
}
