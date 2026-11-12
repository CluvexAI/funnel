// Content of the public "Launch Your Own Digital Agency" signup funnel (/signup?ref=<reseller code>).
// Edit the text here. Everything on the page is yours to keep accurate: the "500+ agencies launched" figure, the
// testimonials and the ₹ values must be true and (for testimonials) given with the person's consent. The countdown is
// driven by a real deadline you set in Reselling Program > Signup Link; applications close when it ends.

export interface ProgramContent {
  badge: string;
  headline: { plain: string; accent: string; rest: string };
  intro: string;
  /** Real numbers only. Hidden when empty. */
  stats: { value: string; label: string }[];
  stackTitle: string;
  /** What the person gets. `value` is the price you would normally charge (shown struck through, then FREE). */
  stack: { title: string; detail: string; value: number }[];
  journey: { day: string; title: string; detail: string }[];
  /** Real, consented testimonials only. Hidden when empty. */
  testimonials: { quote: string; name: string; place: string }[];
  notForTitle: string;
  notFor: string[];
  notForYes: string;
  questions: { key: "commit" | "budget"; title: string; hint: string; yes: string; no: string }[];
  formTitle: string;
  teamName: string;
  consentText: string;
  fineprint: string;
  successTitle: string;
  successBody: string;
  notFitTitle: string;
  notFitBody: string;
}

export const PROGRAM: ProgramContent = {
  badge: "FREE 15-DAY PROGRAM — FOR SERIOUS AGENCY FOUNDERS ONLY",
  headline: { plain: "Launch Your Own", accent: "Digital Agency", rest: "in 15 days — with zero prior experience" },
  intro: "Get everything you need to start a real agency — tools, live training & a proven system to land paying clients — worth ₹19,000, completely free. Only for people ready to take action.",
  stats: [
    { value: "500+", label: "Agencies launched" },
    { value: "15 Days", label: "From zero to agency" },
    { value: "₹19K", label: "Value, totally free" },
  ],
  stackTitle: "EVERYTHING YOU GET — FREE FOR 15 DAYS",
  stack: [
    { title: "Agency Management Dashboard", detail: "Your own system to manage clients, projects & monthly billing", value: 5000 },
    { title: "15-Day Live Agency Launch Training", detail: "Daily live sessions — from zero to running your first paid client campaign", value: 7000 },
    { title: "Facebook Ads Masterclass", detail: "Run profitable ads for clients and charge ₹5K–₹15K/month per client", value: 3000 },
    { title: "Client Acquisition System", detail: "Scripts, funnels & outreach templates to land your first 3 clients", value: 2500 },
    { title: "Done-For-You Agency Starter Kit", detail: "Proposals, pricing sheets, service packages — ready to use on Day 1", value: 1500 },
  ],
  journey: [
    { day: "Day 1", title: "Build Your Agency", detail: "Set up your dashboard, define your service & pick your niche." },
    { day: "Day 6", title: "Land First Client", detail: "Run Facebook Ads, pitch clients & close your first paid deal." },
    { day: "Day 11", title: "Scale to ₹50K/mo", detail: "Systemize delivery, get referrals & build recurring income." },
  ],
  testimonials: [
    { quote: "Launched my agency in 15 days. Got my first client at ₹8,000/month. Never thought it was this simple!", name: "Ankit S.", place: "Delhi" },
    { quote: "Had zero experience in digital marketing. Now I run a full agency with 4 clients paying me every month.", name: "Meera R.", place: "Bangalore" },
  ],
  notForTitle: "THIS PROGRAM IS NOT FOR EVERYONE",
  notFor: [
    "People looking for a free gift with no intention to act",
    "Those who can't attend 15 days of daily live training",
    "Anyone without at least ₹4,000 to invest in Facebook Ads",
  ],
  notForYes: "Aspiring agency owners ready to build real recurring income in 15 days",
  questions: [
    { key: "commit", title: "Will you commit to attending live agency training sessions every single day for 15 days?", hint: "The training is what turns the tools into a real agency. Miss sessions, miss results.", yes: "Yes — I will show up every day, no excuses", no: "No, I can't commit to daily sessions" },
    { key: "budget", title: "Do you have at least ₹4,000 ready to invest in your first Facebook Ad campaign for clients?", hint: "Facebook Ads is how your agency gets results for clients. Budget is the fuel.", yes: "Yes — I have ₹4,000+ ready to invest", no: "No, I don't have ad budget right now" },
  ],
  formTitle: "Submit Your Application",
  teamName: "our team",
  consentText: "I confirm this is my active WhatsApp number and I am available to receive a call from the team.",
  fineprint: "No payment. No spam. 100% free for 15 days.",
  successTitle: "Application received",
  successBody: "Thank you! We'll call and message you on the number you gave to confirm your seat for the next batch and set up your account.",
  notFitTitle: "This batch isn't the right fit yet",
  notFitBody: "The program needs daily attendance and a starting ad budget. When both are possible for you, come back and apply again.",
};

export const stackTotal = (c: ProgramContent = PROGRAM): number => c.stack.reduce((s, i) => s + i.value, 0);
