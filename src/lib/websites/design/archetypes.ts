// The 16 template categories of the library. Each has its own mood (fonts, pattern, hero style), three brand colours sampled from the
// reference library (one per look), a home-page section order, and its own wording. The wording is generic on purpose: no prices, awards,
// years in business or customer numbers. Those are for the owner to add.

import type { Pattern } from "./kit";
import type { Content } from "./sections";

export type SectionKey = "features" | "services" | "steps" | "about" | "aboutFlip" | "pricing" | "testimonials" | "gallery" | "team" | "faq" | "cta";
export type HeroKind = "overlay" | "solid" | "split";

export interface Archetype {
  key: string;
  name: string;
  blurb: string;
  accents: [string, string, string];
  serif: boolean;
  pattern: Pattern;
  hero: HeroKind;
  home: SectionKey[];
  content: Content;
}

const SANS = "'Inter', 'Segoe UI', system-ui, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";
export const fontsOf = (a: Archetype): { headingFont: string; bodyFont: string } => ({ headingFont: a.serif ? SERIF : SANS, bodyFont: SANS });

type Pair = [string, string];
interface Seed {
  eyebrow: string; a: string; b: string; sub: string; cta1: string; cta2: string;
  features: Pair[]; services: Pair[]; steps: Pair[];
  about: { title: string; text: string; bullets: string[] };
  faq: Pair[]; team: string[]; cta: { title: string; text: string; label: string }; gallery: string[]; pricing?: { title: string; text: string };
}
const c = (s: Seed): Content => ({ hero: { eyebrow: s.eyebrow, a: s.a, b: s.b, sub: s.sub, cta1: s.cta1, cta2: s.cta2 }, features: s.features, services: s.services, steps: s.steps, about: s.about, faq: s.faq, team: s.team, cta: s.cta, gallery: s.gallery, pricing: s.pricing });

export const ARCHETYPES: readonly Archetype[] = [
  {
    key: "automotive", name: "Automotive", blurb: "Dark, industrial, bold red or orange.", accents: ["#E91B2E", "#E70207", "#FE3300"], serif: false, pattern: "diag", hero: "overlay",
    home: ["features", "services", "about", "steps", "testimonials", "gallery", "faq", "cta"],
    content: c({
      eyebrow: "Auto care", a: "Built to keep you", b: "on the road.", sub: "Servicing, repairs and detailing from a team that treats your vehicle like its own.", cta1: "Book a service", cta2: "See services",
      features: [["Clear estimates", "Know what needs doing and why before we start."], ["Careful work", "Every job checked before it goes back to you."], ["Straight advice", "We explain the options in plain language."], ["Easy booking", "Pick a time that suits you."]],
      services: [["Servicing", "Regular care to keep things running well."], ["Repairs", "Diagnosis and fixes done properly."], ["Detailing", "Inside and out, back to its best."], ["Tyres & wheels", "Fitting, balancing and alignment."], ["Inspection", "A thorough check of the main systems."], ["Bodywork", "Repair and finishing for panels."]],
      steps: [["Tell us the problem", "Call or send a message."], ["We look it over", "A clear estimate before work begins."], ["Back on the road", "We let you know when it is ready."]],
      about: { title: "A workshop that keeps it simple", text: "Add a few sentences here about your workshop, your team and the kind of vehicles you work on.", bullets: ["Clear estimates", "Careful, tidy work", "Honest advice"] },
      faq: [["How do I book?", "Call us or send a message and we will find a time."], ["Can I get an estimate first?", "Yes. Tell us the vehicle and the issue."], ["How long will it take?", "It depends on the job. We will tell you after we look."], ["Do you collect vehicles?", "Add your collection policy here."], ["What payment do you accept?", "Add your payment options here."]],
      team: ["Workshop lead", "Technician", "Service advisor"], cta: { title: "Ready to book your vehicle in?", text: "Get in touch and we will find a time that works.", label: "Book now" }, gallery: ["The workshop", "A recent job", "Detailing", "The team", "Parts & tools", "Before and after"],
    }),
  },
  {
    key: "beauty-fashion", name: "Beauty & Fashion", blurb: "Warm neutrals and gold, editorial.", accents: ["#D3B373", "#D8A887", "#144600"], serif: true, pattern: "glow", hero: "split",
    home: ["about", "services", "gallery", "testimonials", "team", "faq", "cta"],
    content: c({
      eyebrow: "Hair · Skin · Style", a: "Look and feel", b: "your best.", sub: "Skilled care in a calm, welcoming space, with time taken over every detail.", cta1: "Book an appointment", cta2: "Our services",
      features: [["Skilled team", "Care taken over every detail."], ["Calm space", "Somewhere to switch off."], ["Quality products", "Chosen with your hair and skin in mind."], ["Made for you", "Advice that fits your style."]],
      services: [["Hair", "Cuts, colour and styling."], ["Skin", "Facials and treatments."], ["Nails", "Manicures and finishing."], ["Bridal", "Looks for your big day."], ["Grooming", "Tidy-ups and shaping."], ["Consultations", "Talk through what you want."]],
      steps: [["Book", "Choose a time that suits you."], ["Consult", "We talk through what you want."], ["Enjoy", "Relax while we take care of it."]],
      about: { title: "A space made for you", text: "Add a few sentences here about your studio, your approach and what makes a visit feel special.", bullets: ["Unhurried appointments", "Products we trust", "Advice to take home"] },
      faq: [["Do I need to book?", "Booking ahead is best. Call or message us."], ["How long does a visit take?", "It depends on the service. We will tell you when you book."], ["Can I bring a reference photo?", "Yes, it helps us understand what you like."], ["Do you do bridal looks?", "Add your bridal details here."], ["What is your cancellation policy?", "Add your policy here."]],
      team: ["Stylist", "Therapist", "Make-up artist"], cta: { title: "Treat yourself", text: "Book your appointment today.", label: "Book now" }, gallery: ["Hair", "Skin", "Make-up", "Nails", "The studio", "Details"],
    }),
  },
  {
    key: "business-coaching", name: "Business, Coaching & Consulting", blurb: "Navy or teal, calm authority.", accents: ["#152D76", "#0A8769", "#570C21"], serif: false, pattern: "dots", hero: "split",
    home: ["features", "about", "steps", "services", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Coaching & consulting", a: "Clear plans for", b: "your next step.", sub: "Practical guidance for people and businesses who want to move forward with confidence.", cta1: "Book a call", cta2: "How I help",
      features: [["Practical", "Advice you can act on this week."], ["Personal", "Built around your situation."], ["Accountable", "Regular check-ins to keep you moving."], ["Clear", "No jargon, just a plan."]],
      services: [["One-to-one coaching", "Focused sessions on your goals."], ["Strategy sessions", "Work out the next quarter."], ["Team workshops", "Practical sessions for your people."], ["Courses", "Learn at your own pace."], ["Advisory", "An experienced voice when you need one."], ["Resources", "Guides and templates."]],
      steps: [["Intro call", "Tell me where you are and where you want to be."], ["Your plan", "We agree the goals and the steps."], ["Progress", "We check in and adjust as we go."]],
      about: { title: "Guidance that fits you", text: "Add a short story here about who you are, who you help and how you work with clients.", bullets: ["A clear starting point", "A plan you agree with", "Regular check-ins"] },
      faq: [["Who do you work with?", "Add the people and businesses you help."], ["How do sessions work?", "Add your format here."], ["How long is an engagement?", "Add your typical length here."], ["What does it cost?", "Add your fees or say how to get a quote."], ["Can we start with a call?", "Yes. Book an intro call."]],
      team: ["Founder", "Coach", "Consultant"], cta: { title: "Let us talk about your goals", text: "Book a short intro call.", label: "Book a call" }, gallery: ["A session", "A workshop", "Materials", "Events", "The office", "Resources"],
    }),
  },
  {
    key: "creative", name: "Creative", blurb: "Dark with a pop of colour.", accents: ["#32BDDD", "#F6526A", "#B11D1D"], serif: false, pattern: "grid", hero: "solid",
    home: ["gallery", "about", "services", "steps", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Studio", a: "Work that", b: "gets noticed.", sub: "Photography, design and art made with care, from first idea to finished piece.", cta1: "Start a project", cta2: "See the work",
      features: [["Original", "Made for you, not off a shelf."], ["Collaborative", "You are part of the process."], ["Detailed", "Finished to a high standard."], ["On time", "Clear timelines from the start."]],
      services: [["Portraits", "Sessions in studio or on location."], ["Brand work", "Identity and visuals for your business."], ["Events", "Coverage that tells the story."], ["Commissions", "Pieces made to your brief."], ["Editing", "Retouching and finishing."], ["Prints", "Finished work to keep."]],
      steps: [["Brief", "Tell us what you have in mind."], ["Create", "We make it and share progress."], ["Deliver", "Final files or finished pieces."]],
      about: { title: "A studio with a point of view", text: "Add a few sentences here about your practice, your influences and the work you love to make.", bullets: ["Clear process", "Careful finishing", "Open to ideas"] },
      faq: [["How do I start a project?", "Send a message with a few details."], ["How long does it take?", "It depends on the work. We agree a timeline first."], ["Do you travel?", "Add your travel policy here."], ["What do you charge?", "Add your rates or say how to get a quote."], ["Who owns the work?", "Add your usage terms here."]],
      team: ["Founder", "Designer", "Producer"], cta: { title: "Have a project in mind?", text: "Tell us about it.", label: "Get in touch" }, gallery: ["Project one", "Project two", "Project three", "Project four", "Project five", "Project six"],
    }),
  },
  {
    key: "ecommerce", name: "Ecommerce Store", blurb: "Bright and product-led, short pages.", accents: ["#F7AD56", "#183857", "#019874"], serif: false, pattern: "dots", hero: "split",
    home: ["services", "features", "gallery", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "New in store", a: "Things you'll", b: "love to own.", sub: "A small range, chosen with care. Order online and we will take it from there.", cta1: "Shop now", cta2: "Best sellers",
      features: [["Chosen with care", "Pieces we would buy ourselves."], ["Easy ordering", "A few taps and it is on its way."], ["Helpful service", "Questions answered quickly."], ["Gift ready", "Ask us about wrapping."]],
      services: [["New arrivals", "See what is new this week."], ["Best sellers", "Customer favourites."], ["Gifts", "Ideas for every occasion."], ["Essentials", "Everyday pieces."], ["Collections", "Browse by theme."], ["Sale", "Offers while they last."]],
      steps: [["Browse", "Find something you love."], ["Order", "Check out in a few taps."], ["Delivered", "We send it to your door."]],
      about: { title: "Our story", text: "Add a few sentences here about your shop and why you chose what you sell.", bullets: ["Carefully selected", "Simple ordering", "Friendly support"] },
      faq: [["How do I order?", "Add your ordering steps here."], ["How long is delivery?", "Add your delivery times here."], ["Can I return something?", "Add your returns policy here."], ["What payment do you accept?", "Add your payment options here."], ["How do I contact you?", "Use the contact page."]],
      team: ["Founder", "Buyer", "Customer care"], cta: { title: "Find something you love", text: "Browse the collection today.", label: "Shop now" }, gallery: ["Product one", "Product two", "Product three", "Product four", "Product five", "Product six"],
    }),
  },
  {
    key: "financial", name: "Financial", blurb: "Navy and gold, quiet trust.", accents: ["#C7A34B", "#0B71C5", "#163305"], serif: true, pattern: "glow", hero: "solid",
    home: ["features", "services", "steps", "about", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Financial guidance", a: "Plan with", b: "confidence.", sub: "Clear, careful guidance on saving, investing and protecting what matters to you.", cta1: "Book a consultation", cta2: "Our services",
      features: [["Clear explanations", "Plain language, never jargon."], ["Careful planning", "A plan built around your goals."], ["Regular reviews", "We keep it up to date with you."], ["Your questions first", "No pressure, ever."]],
      services: [["Planning", "A roadmap for your goals."], ["Investing", "Guidance on building wealth."], ["Retirement", "Prepare for the years ahead."], ["Protection", "Cover for what matters."], ["Tax", "Organise your position."], ["Business finance", "Support for owners."]],
      steps: [["Conversation", "We learn about you and your goals."], ["Plan", "We set out clear options."], ["Review", "We check in as things change."]],
      about: { title: "Advice you can trust", text: "Add a few sentences here about your firm, your approach and the people you help. Add any registration details required where you operate.", bullets: ["Plain-language advice", "A plan in writing", "Regular reviews"] },
      faq: [["How do I start?", "Book an initial consultation."], ["How are you paid?", "Add your fee structure here."], ["Who do you work with?", "Add your clients here."], ["Is my information private?", "Add your privacy approach here."], ["Where are you regulated?", "Add your registration details here."]],
      team: ["Principal adviser", "Planner", "Client manager"], cta: { title: "Take the first step", text: "Book a no-pressure conversation.", label: "Book a consultation" }, gallery: ["The office", "The team", "A seminar", "Resources", "Events", "Community"],
    }),
  },
  {
    key: "health-wellness", name: "Health & Wellness", blurb: "Teal and earth tones, airy.", accents: ["#055346", "#96C249", "#28ABA3"], serif: false, pattern: "glow", hero: "overlay",
    home: ["features", "about", "services", "steps", "gallery", "testimonials", "team", "faq", "cta"],
    content: c({
      eyebrow: "Wellness", a: "Feel stronger,", b: "every day.", sub: "Movement, nutrition and recovery in a space that makes it easy to look after yourself.", cta1: "Book a first visit", cta2: "Our services",
      features: [["Whole-person care", "Body, mind and routine together."], ["Plans that fit", "Built around your week."], ["Friendly guidance", "Support without pressure."], ["Welcoming space", "Come as you are."]],
      services: [["Classes", "Group sessions for every level."], ["One-to-one", "Personal coaching and plans."], ["Nutrition", "Guidance that fits real life."], ["Recovery", "Time to rest and restore."], ["Workshops", "Learn and practise together."], ["Memberships", "Regular access, your way."]],
      steps: [["Say hello", "Tell us your goals."], ["Your plan", "We build a simple starting plan."], ["Keep going", "Support to stay on track."]],
      about: { title: "A place to look after yourself", text: "Add a few sentences here about your space, your approach and the people you help.", bullets: ["Welcoming to everyone", "Guidance, not pressure", "Plans that fit your week"] },
      faq: [["I'm new. Where do I start?", "Book a first visit and we will take it from there."], ["What should I bring?", "Add what to bring here."], ["Do you offer trials?", "Add your trial offer here."], ["What are your hours?", "Add your opening hours here."], ["How do memberships work?", "Add your membership details here."]],
      team: ["Founder", "Coach", "Therapist"], cta: { title: "Start feeling better", text: "Book your first visit.", label: "Book now" }, gallery: ["The studio", "Classes", "Recovery space", "The team", "Equipment", "Community"],
    }),
  },
  {
    key: "home-services", name: "Home Services", blurb: "White body, dark hero, strong CTA band.", accents: ["#B9242A", "#1D5C85", "#374619"], serif: false, pattern: "diag", hero: "overlay",
    home: ["features", "services", "pricing", "steps", "about", "testimonials", "gallery", "faq", "cta"],
    content: c({
      eyebrow: "Local home services", a: "Done right,", b: "the first time.", sub: "Reliable help for your home, from small repairs to bigger projects.", cta1: "Get a free quote", cta2: "Our services",
      features: [["Clear quotes", "You know the price before we start."], ["Tidy work", "We leave the place clean."], ["On time", "We agree a time and keep to it."], ["Plain advice", "We explain your options."]],
      services: [["Repairs", "Fixing what is broken."], ["Installations", "Fitted properly the first time."], ["Maintenance", "Keep things running well."], ["Emergency call-outs", "Add your emergency hours here."], ["Upgrades", "Improve what you already have."], ["Inspections", "A clear look at the condition."]],
      steps: [["Tell us what you need", "Call or send a message."], ["Get a clear quote", "No surprises."], ["We do the work", "Then we tidy up."]],
      about: { title: "Your local team", text: "Add a few sentences here about your business, the area you cover and the jobs you do best.", bullets: ["Clear quotes", "Tidy, careful work", "Easy to reach"] },
      faq: [["How do I get a quote?", "Tell us what you need and we will come back to you."], ["Which areas do you cover?", "Add your service area here."], ["Can you come urgently?", "Add your urgent call-out details here."], ["Do you guarantee your work?", "Add your guarantee here."], ["How do I pay?", "Add your payment options here."]],
      team: ["Owner", "Lead technician", "Office manager"], cta: { title: "Ready for a free quote?", text: "Tell us about the job and we will get back to you.", label: "Get a free quote" }, gallery: ["Recent job", "Before and after", "On site", "The team", "Finishing touches", "Completed work"],
      pricing: { title: "Straightforward pricing", text: "Every job is different. Tell us what you need and we will give you a clear, written quote before we start." },
    }),
  },
  {
    key: "insurance", name: "Insurance", blurb: "Light navy and sky blue.", accents: ["#16243D", "#0791BF", "#014BA0"], serif: false, pattern: "grid", hero: "split",
    home: ["features", "services", "steps", "about", "faq", "testimonials", "cta"],
    content: c({
      eyebrow: "Insurance made clear", a: "Cover that fits", b: "your life.", sub: "Straightforward advice on protecting your family, your home and your future.", cta1: "Get a quote", cta2: "Types of cover",
      features: [["Plain language", "We explain what you are covered for."], ["Options compared", "We help you find a good fit."], ["Support when it counts", "Help with claims."], ["Reviewed with you", "We check your cover as life changes."]],
      services: [["Life cover", "Protection for the people you love."], ["Health cover", "Support for medical costs."], ["Home & contents", "Protect your place and belongings."], ["Motor", "Cover for your vehicle."], ["Travel", "Cover for trips away."], ["Business", "Protection for owners."]],
      steps: [["Tell us your needs", "A short conversation."], ["Compare options", "Clear choices, side by side."], ["Stay covered", "We review as things change."]],
      about: { title: "Advice you can follow", text: "Add a few sentences here about your agency and who you help. Add any licence details required where you operate.", bullets: ["No jargon", "Options explained", "Help with claims"] },
      faq: [["How do I get a quote?", "Contact us with a few details."], ["Can you compare providers?", "Add your provider details here."], ["What if I need to claim?", "Add your claims support here."], ["Can I change my cover?", "Yes. Contact us any time."], ["Are you licensed?", "Add your licence details here."]],
      team: ["Principal", "Adviser", "Claims support"], cta: { title: "Find the right cover", text: "Get a quote today.", label: "Get a quote" }, gallery: ["The office", "The team", "Community", "Events", "Resources", "Partners"],
    }),
  },
  {
    key: "legal", name: "Legal", blurb: "Navy and charcoal with gold.", accents: ["#E1A521", "#B1986E", "#9A844D"], serif: true, pattern: "glow", hero: "solid",
    home: ["features", "services", "about", "steps", "team", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Legal advice", a: "Clear advice when", b: "it matters.", sub: "Careful, plain-spoken legal help for individuals, families and businesses.", cta1: "Book a consultation", cta2: "Areas of practice",
      features: [["Plain speaking", "We explain where you stand."], ["Careful preparation", "Attention to every detail."], ["Responsive", "Your questions answered promptly."], ["Confidential", "Your matters stay private."]],
      services: [["Family", "Support through difficult times."], ["Property", "Buying, selling and leases."], ["Business", "Contracts and advice for owners."], ["Wills & estates", "Plan for the future."], ["Disputes", "Resolving disagreements."], ["Employment", "Rights and obligations at work."]],
      steps: [["Initial consultation", "Tell us what has happened."], ["Your options", "We set out the way forward."], ["We act", "And keep you informed."]],
      about: { title: "Experienced, approachable advice", text: "Add a few sentences here about your practice and the people you help. Add the registration and disclaimers required where you operate.", bullets: ["Plain-spoken advice", "Clear costs", "Confidential"] },
      faq: [["How do I book a consultation?", "Contact us and we will arrange a time."], ["How are fees charged?", "Add your fee information here."], ["Is my enquiry confidential?", "Add your confidentiality statement here."], ["Which areas do you cover?", "Add your areas of practice here."], ["Is this legal advice?", "Add your disclaimer here."]],
      team: ["Principal solicitor", "Associate", "Paralegal"], cta: { title: "Speak to someone today", text: "Book a confidential consultation.", label: "Book a consultation" }, gallery: ["The office", "The team", "Consultation room", "Library", "Events", "Community"],
    }),
  },
  {
    key: "marketing-agency", name: "Marketing Agency", blurb: "Near-white with one bright accent.", accents: ["#F95518", "#157EFB", "#2667FD"], serif: false, pattern: "grid", hero: "solid",
    home: ["features", "services", "steps", "gallery", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Growth marketing", a: "Marketing that", b: "moves the numbers.", sub: "Strategy, creative and campaigns for brands that want measurable growth.", cta1: "Get a proposal", cta2: "What we do",
      features: [["Strategy first", "A plan before any spend."], ["Creative that works", "Built to earn attention."], ["Measured", "Clear reporting you can follow."], ["One team", "Strategy, design and delivery together."]],
      services: [["Brand strategy", "Position and message."], ["Paid media", "Campaigns across channels."], ["Content", "Words and visuals that sell."], ["SEO", "Be found when it matters."], ["Email & automation", "Keep customers coming back."], ["Web design", "Pages that convert."]],
      steps: [["Discover", "Goals, audience and numbers."], ["Plan & launch", "A roadmap and first campaigns."], ["Measure & improve", "Report, learn, repeat."]],
      about: { title: "A small team with a clear process", text: "Add a few sentences here about your agency, the clients you work with and how you work.", bullets: ["Clear goals", "Honest reporting", "No long lock-ins"] },
      faq: [["What do you charge?", "Add your pricing or say how to get a proposal."], ["How long until results?", "Add your typical timeline here."], ["Who do you work with?", "Add your ideal clients here."], ["Do you have contracts?", "Add your terms here."], ["How do we get started?", "Request a proposal."]],
      team: ["Founder", "Strategist", "Designer"], cta: { title: "Ready to grow?", text: "Tell us your goals and we will send a proposal.", label: "Get a proposal" }, gallery: ["Case study one", "Case study two", "Campaign", "Brand work", "Social", "Website"],
    }),
  },
  {
    key: "medical", name: "Medical", blurb: "Light, soft blue and clean.", accents: ["#017CFC", "#EB6069", "#6D3795"], serif: false, pattern: "dots", hero: "split",
    home: ["features", "services", "about", "steps", "team", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Care you can trust", a: "Caring for you", b: "and your family.", sub: "Friendly, professional care in a calm, comfortable setting.", cta1: "Book an appointment", cta2: "Our services",
      features: [["Patient first", "We listen before we advise."], ["Clear explanations", "You understand every step."], ["Comfortable setting", "Calm and welcoming."], ["Easy booking", "Find a time that suits you."]],
      services: [["Check-ups", "Stay on top of your health."], ["Consultations", "Talk through your concerns."], ["Treatments", "Care tailored to you."], ["Preventive care", "Look after the future."], ["Follow-up", "Support after treatment."], ["Family care", "For every age."]],
      steps: [["Book", "Choose a time online or by phone."], ["Visit", "We take time to listen."], ["Follow-up", "Clear next steps."]],
      about: { title: "Care built around people", text: "Add a few sentences here about your practice, your team and the care you provide. Add any registration details required where you operate.", bullets: ["Gentle, professional care", "Time to ask questions", "Easy to reach"] },
      faq: [["How do I book?", "Call us or book online."], ["What should I bring?", "Add what to bring here."], ["Do you see urgent cases?", "Add your urgent-care guidance here."], ["Which insurance do you accept?", "Add your insurance details here."], ["Where are you?", "See the contact page."]],
      team: ["Lead clinician", "Nurse", "Reception"], cta: { title: "Book your visit", text: "Find a time that suits you.", label: "Book an appointment" }, gallery: ["Reception", "Consulting room", "Treatment room", "The team", "Waiting area", "Equipment"],
    }),
  },
  {
    key: "other", name: "Other", blurb: "Playful or practical, for everything else.", accents: ["#FE5C58", "#FDCA6D", "#493F73"], serif: false, pattern: "dots", hero: "split",
    home: ["about", "services", "features", "gallery", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Welcome", a: "Here for you,", b: "every step.", sub: "Whatever you need, we are glad to help. Take a look around and get in touch.", cta1: "Get in touch", cta2: "What we offer",
      features: [["Friendly", "A warm welcome every time."], ["Reliable", "We do what we say."], ["Flexible", "We work around you."], ["Local", "Part of your community."]],
      services: [["What we offer", "Tell visitors what you do."], ["How it works", "Explain your steps simply."], ["Packages", "Show the options available."], ["Extras", "Anything else worth knowing."], ["Events", "Special occasions and one-offs."], ["Support", "Where to turn with questions."]],
      steps: [["Say hello", "Tell us what you need."], ["We plan", "A clear plan together."], ["We deliver", "And check you are happy."]],
      about: { title: "Who we are", text: "Add a few sentences here about your business, your people and what you care about.", bullets: ["Friendly service", "Clear communication", "Flexible options"] },
      faq: [["How do I get started?", "Contact us and we will take it from there."], ["Where are you?", "See the contact page."], ["What are your hours?", "Add your opening hours here."], ["How do I pay?", "Add your payment options here."], ["Can I visit?", "Add your visiting details here."]],
      team: ["Owner", "Manager", "Team member"], cta: { title: "Let us help", text: "Get in touch today.", label: "Get in touch" }, gallery: ["Photo one", "Photo two", "Photo three", "Photo four", "Photo five", "Photo six"],
    }),
  },
  {
    key: "real-estate", name: "Real Estate", blurb: "Navy or black with a warm accent.", accents: ["#EF8354", "#F8C315", "#937C6A"], serif: true, pattern: "glow", hero: "overlay",
    home: ["features", "services", "about", "steps", "gallery", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Property", a: "Find a place", b: "to call home.", sub: "Honest advice for buying, selling and renting, from people who know the area.", cta1: "Talk to an agent", cta2: "Our services",
      features: [["Local knowledge", "We know the streets and the market."], ["Honest advice", "Plain answers at every step."], ["Clear paperwork", "No surprises."], ["Always in touch", "We keep you up to date."]],
      services: [["Buying", "Help finding the right property."], ["Selling", "Presenting and marketing your home."], ["Renting", "Matching tenants and owners."], ["Property management", "Looking after it for you."], ["Valuations", "Know what it is worth."], ["Investment", "Advice for investors."]],
      steps: [["Tell us your plans", "Buying, selling or renting."], ["We find or market", "A plan that fits."], ["We see it through", "From viewing to keys."]],
      about: { title: "People who know the area", text: "Add a few sentences here about your agency, the areas you cover and how you work.", bullets: ["Local expertise", "Straight answers", "Support to the keys"] },
      faq: [["How do I book a viewing?", "Contact us and we will arrange it."], ["How do you value a property?", "Add your valuation approach here."], ["What are your fees?", "Add your fees here."], ["Which areas do you cover?", "Add your areas here."], ["Do you manage rentals?", "Add your management details here."]],
      team: ["Principal agent", "Sales agent", "Property manager"], cta: { title: "Ready to make a move?", text: "Talk to an agent today.", label: "Talk to an agent" }, gallery: ["Listing one", "Listing two", "Listing three", "Interior", "Exterior", "Neighbourhood"],
    }),
  },
  {
    key: "restaurant-bar", name: "Restaurant & Bar", blurb: "The most photo-led: dark, warm and rich.", accents: ["#A16B09", "#FCC503", "#780B96"], serif: true, pattern: "glow", hero: "overlay",
    home: ["about", "services", "gallery", "testimonials", "aboutFlip", "faq", "cta"],
    content: c({
      eyebrow: "Food · Drink · Company", a: "Come hungry,", b: "stay a while.", sub: "Good food, good drink and a warm welcome. Book a table or drop in.", cta1: "Book a table", cta2: "See the menu",
      features: [["Made fresh", "Cooked to order with care."], ["Warm welcome", "Somewhere you will want to stay."], ["For every occasion", "Dinner, drinks and celebrations."], ["Easy to book", "Call or send a message."]],
      services: [["Lunch", "Light and quick or long and lazy."], ["Dinner", "The full menu, every evening."], ["Drinks", "Cocktails, wine and more."], ["Private dining", "Space for your celebration."], ["Takeaway", "Our food, at home."], ["Catering", "We bring it to you."]],
      steps: [["Book a table", "Call or send a message."], ["Come and enjoy", "We look after the rest."], ["Come back soon", "Ask about our events."]],
      about: { title: "Our kitchen, our story", text: "Add a few sentences here about your kitchen, your style of cooking and what guests can expect.", bullets: ["Fresh ingredients", "A welcoming room", "Something for everyone"] },
      faq: [["Can I book a table?", "Yes. Call or send a message."], ["Do you cater for dietary needs?", "Add your dietary options here."], ["Can you host events?", "Add your event details here."], ["Do you do takeaway?", "Add your takeaway details here."], ["What are your hours?", "Add your opening hours here."]],
      team: ["Head chef", "Front of house", "Bar lead"], cta: { title: "Save your table", text: "Book now and we will see you soon.", label: "Book a table" }, gallery: ["The dining room", "A signature dish", "The bar", "Dessert", "The kitchen", "Outdoor seating"],
    }),
  },
  {
    key: "travel-hospitality", name: "Travel & Hospitality", blurb: "Deep teal or navy, sand and gold.", accents: ["#032267", "#A98345", "#788A72"], serif: true, pattern: "glow", hero: "overlay",
    home: ["features", "services", "gallery", "steps", "testimonials", "faq", "cta"],
    content: c({
      eyebrow: "Stay · Explore", a: "Travel that feels", b: "like coming home.", sub: "Thoughtfully planned stays and trips, with local insight and a warm welcome.", cta1: "Plan your trip", cta2: "Our stays",
      features: [["Local insight", "Tips from people who know the place."], ["Easy planning", "Tell us what you want and we do the rest."], ["Warm welcome", "Feel at home from arrival."], ["Flexible", "Plans that suit your time."]],
      services: [["Stays", "Comfortable places to rest."], ["Trips", "Plans built around you."], ["Experiences", "Things to do, close by."], ["Group bookings", "Space for larger parties."], ["Transfers", "Getting there, made simple."], ["Special occasions", "Make it memorable."]],
      steps: [["Tell us your plans", "Dates, group and wishes."], ["We suggest", "A plan with clear options."], ["You travel", "We are on hand if you need us."]],
      about: { title: "Hospitality with a personal touch", text: "Add a few sentences here about your place, your area and what guests love about staying.", bullets: ["Local knowledge", "Personal service", "Flexible plans"] },
      faq: [["How do I book?", "Contact us with your dates."], ["Can you plan a trip for me?", "Yes. Tell us your wishes."], ["What is included?", "Add what is included here."], ["Do you take groups?", "Add your group details here."], ["What is your cancellation policy?", "Add your policy here."]],
      team: ["Host", "Travel planner", "Guest services"], cta: { title: "Where to next?", text: "Tell us your plans and we will help.", label: "Plan your trip" }, gallery: ["The view", "A guest room", "Local sights", "Dining", "Experiences", "The grounds"],
    }),
  },
];

export const archetypeByKey = (key: string): Archetype | undefined => ARCHETYPES.find((a) => a.key === key);
