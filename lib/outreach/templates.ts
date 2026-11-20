// Starter sequences. Plain, short, no invented claims: the author fills in the specifics. Every email carries {{unsubscribe}}.
import type { Step } from "./model";

export interface Starter { id: string; name: string; channel: "email" | "linkedin" | "both"; summary: string; steps: Step[] }

const UN = "\n\n{{unsubscribe}}";

export const STARTERS: Starter[] = [
  {
    id: "email-3", name: "Email: intro and two follow-ups", channel: "email",
    summary: "One email, a follow-up after 3 days if there's no reply, a last note after 4 more.",
    steps: [
      { id: "s1", type: "email", subject: "Quick question, {{first_name|there}}", body: "Hi {{first_name|there}},\n\nI looked at {{company_name|your website}} and had one idea about [what you noticed]. Would it be useful if I sent a short note on it?\n\n{{sender_name}}" + UN },
      { id: "s2", type: "delay", days: 3, hours: 0 },
      { id: "s3", type: "email", subject: "Re: Quick question, {{first_name|there}}", body: "Hi {{first_name|there}}, following up in case my note got buried. Happy to send the idea over if it helps.\n\n{{sender_name}}" + UN },
      { id: "s4", type: "delay", days: 4, hours: 0 },
      { id: "s5", type: "email", subject: "Should I close this out?", body: "Hi {{first_name|there}}, I'll stop here so I don't clutter your inbox. If it's ever useful, just reply and I'll pick it back up.\n\n{{sender_name}}" + UN },
    ],
  },
  {
    id: "email-branch", name: "Email: follow up only if they opened", channel: "email",
    summary: "Opens are tracked for this one. If they opened and didn't reply, a short nudge; if not, a different subject.",
    steps: [
      { id: "s1", type: "email", subject: "An idea for {{company_name|your business}}", body: "Hi {{first_name|there}},\n\n[One sentence about something specific you noticed.] Want me to share what I'd change?\n\n{{sender_name}}" + UN },
      { id: "s2", type: "condition", condition: "opened", waitDays: 3, yes: "s3", no: "s4" },
      { id: "s3", type: "email", subject: "Re: An idea for {{company_name|your business}}", body: "Hi {{first_name|there}}, did you get a chance to look? Glad to keep it to two lines if that's easier.\n\n{{sender_name}}" + UN, next: "s5" },
      { id: "s4", type: "email", subject: "{{first_name|Hello}}, a different angle", body: "Hi {{first_name|there}}, trying again with a different angle: [one specific benefit for their kind of business].\n\n{{sender_name}}" + UN, next: "s5" },
      { id: "s5", type: "goal", goal: "cold" },
    ],
  },
  {
    id: "linkedin-warm", name: "LinkedIn: connect, then follow up on acceptance", channel: "linkedin",
    summary: "A connection request with a short note. After five days it marks the person warm if they accepted, cold if not. Sent by the extension within daily numbers.",
    steps: [
      { id: "s1", type: "linkedin", action: "connect", note: "Hi {{first_name|there}}, I work with {{title|people in your field}} on [your service]. Would be good to connect.", next: "s2" },
      { id: "s2", type: "condition", condition: "connected", waitDays: 5, yes: "s3", no: "s4" },
      { id: "s3", type: "goal", goal: "warm" },
      { id: "s4", type: "goal", goal: "cold" },
    ],
  },
  {
    id: "multi-email-first", name: "Multichannel: email first, LinkedIn after", channel: "both",
    summary: "An email, then a connection request a few days later, then a follow-up email.",
    steps: [
      { id: "s1", type: "email", subject: "{{first_name|Hello}}, quick idea", body: "Hi {{first_name|there}},\n\n[Specific observation about {{company_name|their business}}.] Open to a short note on it?\n\n{{sender_name}}" + UN },
      { id: "s2", type: "delay", days: 3, hours: 0 },
      { id: "s3", type: "linkedin", action: "connect", note: "Hi {{first_name|there}}, I sent you an email about [topic]. Thought I'd connect here as well." },
      { id: "s4", type: "delay", days: 4, hours: 0 },
      { id: "s5", type: "email", subject: "Re: {{first_name|Hello}}, quick idea", body: "Hi {{first_name|there}}, bumping this in case it got lost. Still happy to share the idea.\n\n{{sender_name}}" + UN },
    ],
  },
];

export const starterById = (id: string): Starter | undefined => STARTERS.find((s) => s.id === id);
