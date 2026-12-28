// AI Meeting: shared types and pure helpers (no I/O). See docs/ai-persona-meeting-agent-plan.md.

export type PersonaKind = "self" | "authorized" | "fictional";
export type PersonaStatus = "draft" | "pending_consent" | "active" | "revoked";
export type MeetingMode = "attend" | "notetaker" | "presenter" | "roleplay";
export type MeetingState = "scheduled" | "joining" | "live" | "paused" | "ended" | "failed";

export const PERSONA_KINDS: readonly { key: PersonaKind; label: string; note: string }[] = [
  { key: "fictional", label: "Original character", note: "A made-up name and personality your business owns." },
  { key: "self", label: "Myself", note: "Your own name, voice and way of speaking." },
  { key: "authorized", label: "Another person (with consent)", note: "Needs their written consent. They can withdraw it at any time." },
];
export const MEETING_MODES: readonly { key: MeetingMode; label: string }[] = [
  { key: "attend", label: "Attend and answer" },
  { key: "notetaker", label: "Silent note-taker (speaks only when asked)" },
  { key: "presenter", label: "Presenter / trainer" },
  { key: "roleplay", label: "Role-play (sales, support, practice)" },
];

export interface Consent {
  subjectName: string;
  subjectEmail: string;
  /** Voice, face, topics: what the person agreed to. */
  scope: string;
  grantedAt: number;
  revokedAt?: number;
  /** The consent lapses after this time; the person must agree again. */
  expiresAt?: number;
  recordedBy: string;
  /** "owner": the reseller attested it. "link": the person agreed on their own consent page. */
  method?: "owner" | "link";
}

export interface VoiceChoice { mode: "clone" | "library" | "browser"; id?: string; name?: string }

export interface Persona {
  id: string;
  name: string;
  kind: PersonaKind;
  /** "Sales coach", "Onboarding guide" ... shown after the name. */
  role: string;
  /** How they talk, what they care about, what they never do. */
  style: string;
  /** Facts they may use. */
  knowledge: string;
  language: string;
  /** How long a consent stays valid once given, in months (3, 6 or 12). */
  consentMonths?: number;
  /** Mode pre-selected when this persona is scheduled. */
  defaultMode?: MeetingMode;
  /** What it may talk about (empty: whatever the brief and its knowledge cover). */
  topics?: string;
  /** Subjects it never commits to: it hands them to a person. */
  neverCommit?: string[];
  /** The owner's own greeting for when it joins. Unset: the standard line. The AI disclosure (and "recorded") is always kept, see introLine. */
  introText?: string;
  /** The detailed content of the meeting: what to cover, in order. The AI goes through it point by point and answers questions in between. */
  content?: string;
  /** 0 to 100 each: how formal, how fast and how funny it is. */
  tone?: { formality: number; pace: number; humour: number };
  /** The persona's own recordings, kept on the server (see media.ts). `seconds` is the length of a voice sample or video. */
  media?: Partial<Record<"voice" | "video" | "photo" | "sheet" | `pose-${import("./poses").PoseKey}`, { mime: string; size: number; seconds?: number; at: number }>>;
  /** The cloned voice at the voice provider, once the persona's consent is active and a sample of one minute or more was cloned. */
  voiceId?: string;
  /** Which voice the persona speaks with: its own cloned voice, a ready-made ElevenLabs voice, or one of the browser's voices. Unset: the cloned voice if there is one, else the browser's. */
  voiceChoice?: VoiceChoice;
  /** Where the mouth is on the face photo (fractions of its width and height). The animated face moves the jaw there. Unset: a typical portrait. */
  mouth?: { x: number; y: number };
  /** Where the eyes are on the face photo (the point between them, and half the gap), so blinks land on the eyes. Unset: estimated from the mouth. */
  eyes?: { x: number; y: number; gap: number };
  /** Where the mouth is in the persona's face video (its framing can differ from the photo). The live lip-sync lays its mouth there. */
  vmouth?: { x: number; y: number };
  /** Where the mouth is in the avatar posture pictures (they share one framing). The live avatar draws the talking mouth there. */
  pmouth?: { x: number; y: number };
  status: PersonaStatus;
  consent?: Consent;
  /** Who the consent link was made for. Cleared once they agree or decline. */
  consentRequest?: { subjectName: string; subjectEmail: string; scope: string };
  /** When the consent link was last made for the person (authorized personas). */
  consentRequestedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Brief { purpose: string; agenda: string; mustSay: string; mustNotSay: string; /** What it may agree to, in the owner's words. */ allowed?: string }
export interface TranscriptLine { t: number; speaker: string; text: string; ai?: boolean }
export interface Approval { id: string; kind: "share-screen" | "post-chat"; text: string; at: number; decided?: "approved" | "denied" }
export interface Deferred { id: string; text: string; at: number }
/** Someone in the call. `lines` is how many times they spoke (0: they only listened). joinedAt / leftAt come from the meeting service's join and leave events. */
export interface Attendee { name: string; firstAt: number; lastAt: number; lines: number; joinedAt?: number; leftAt?: number; sharedScreen?: boolean }
export type QuizVerdict = "correct" | "partly" | "incorrect";
export interface QuizResult { slide: number; question: string; speaker: string; text: string; verdict: QuizVerdict; at: number }
export const MAX_ATTENDEES = 200;

/** One slide of a deck the agent presents by sharing its screen. `notes` is what the agent says for it; the other fields are what attendees see. */
export interface Slide {
  id: string; title: string; bullets: string[]; /** An https picture address, shown beside the bullets. */ image?: string; notes: string;
  /** How long the slide stays up in hands-free mode (10 to 600 seconds). Unset: worked out from the length of the notes. */ seconds?: number;
  /** A question the AI asks the attendees after saying the notes (a quiz or a check that they follow). */ question?: string;
  /** The key points of a good answer to `question`. When set, attendees' answers are graded against it (never shown to attendees). */ answer?: string;
}
export interface Deck { id: string; title: string; slides: Slide[]; createdAt: number; updatedAt: number }
export const MAX_DECKS = 20;
export const MAX_SLIDES = 60;
export const MAX_DECK_CHARS = 60000;

/** Planned meeting lengths offered when scheduling, in minutes. The AI warns when 5 are left, wraps up at the end, and the owner can add time. */
export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240] as const;
export const DEFAULT_DURATION_MIN = 60, MIN_DURATION_MIN = 5, MAX_DURATION_MIN = 480, WARN_BEFORE_MIN = 5;
export const durationOf = (v: unknown): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= MIN_DURATION_MIN ? Math.min(MAX_DURATION_MIN, n) : DEFAULT_DURATION_MIN; };
/** When a meeting that started at `startedAt` is planned to end, counting the minutes the owner added. */
export const endsAtOf = (m: { startedAt?: number; durationMin?: number; extraMin?: number }): number | null => (m.startedAt && m.durationMin ? m.startedAt + (m.durationMin + (m.extraMin ?? 0)) * 60_000 : null);

/** A scripted live demo: the AI runs the steps in its own browser, shows it as its screen and says what each step is. */
export const MAX_DEMOS = 20, MAX_DEMO_STEPS = 40;
export type DemoAction = "goto" | "click" | "type" | "press" | "scroll" | "wait" | "say" | "login";
export const DEMO_ACTIONS: readonly { key: DemoAction; label: string; hint: string }[] = [
  { key: "say", label: "Only say", hint: "The AI talks, nothing changes on screen." },
  { key: "goto", label: "Open a page", hint: "Value: the https address to open." },
  { key: "click", label: "Click", hint: "Target: the button, link or label as it reads on screen, or css:selector." },
  { key: "type", label: "Type", hint: "Target: the field (its label, placeholder or css:selector). Value: the text to type." },
  { key: "press", label: "Press a key", hint: "Value: Enter, Tab, Escape or an arrow key." },
  { key: "scroll", label: "Scroll", hint: "Value: pixels, down is positive (for example 600 or -400)." },
  { key: "wait", label: "Wait", hint: "Value: milliseconds, or Target: text to wait for." },
  { key: "login", label: "Log in with the saved account", hint: "Signs in with the username and password saved for this demo. The password is never shown, said or sent to the AI." },
];
export interface DemoStep { id: string; action: DemoAction; target?: string; value?: string; say?: string }
/** The saved sign-in of a demo. `secret` is the password, encrypted at rest; it never leaves the server. */
export interface DemoLogin { username: string; secret: string }
/** Which browser runs a demo: the server's own headless Chromium, or the OpenMausBot demo browser. Missing means the built-in one. */
export type DemoBrowserKind = "playwright" | "openmausbot";
export const DEMO_BROWSERS: { key: DemoBrowserKind; label: string }[] = [{ key: "playwright", label: "Built-in browser" }, { key: "openmausbot", label: "OpenMausBot browser" }];
export interface Demo { id: string; title: string; startUrl: string; steps: DemoStep[]; login?: DemoLogin; browser?: DemoBrowserKind; createdAt: number; updatedAt: number }
/** What the browser gets to see of a demo: the username and whether a password is saved, never the password. */
export type DemoPublic = Omit<Demo, "login"> & { login?: { username: string; hasPassword: boolean } };
export const MAX_LOGIN_FIELD = 200;
export type DemoState = "idle" | "running" | "paused" | "done" | "failed";
/** What happened in one run of a live demo. Kept with the meeting after it is over, so the owner can see what was shown. */
export interface DemoRecordStep { n: number; label: string; ok: boolean; at: number; error?: string; shot?: boolean }
export interface DemoRecord { run: number; demoId: string; title: string; startedAt: number; endedAt: number; outcome: "finished" | "stopped" | "failed"; error?: string; total: number; stepsDone: number; steps: DemoRecordStep[]; notes: string[] }
export const MAX_DEMO_RECORDS = 5, MAX_DEMO_SHOTS = 25;

export interface Meeting {
  id: string;
  personaId: string;
  title: string;
  url: string;
  platform: "meet" | "zoom" | "teams" | "webex" | "cluvex" | "other";
  mode: MeetingMode;
  brief: Brief;
  scheduledFor: number | null;
  state: MeetingState;
  botId: string;
  /** The browser a live demo runs in for this meeting, when it is not the one saved with the demo (a Test room rehearsal can pick). */
  demoBrowser?: DemoBrowserKind;
  /** A rehearsal started from the Test room: a Cluvex room with the chosen slides or demo. Not charged, and short. */
  test?: boolean;
  /** A live demo to give (a Demo id), and how it is going. The browser it runs in lives in memory only. */
  demoId?: string;
  demo?: { state: DemoState; step: number; error?: string; info?: string };
  /** The saved history of the live demo runs in this meeting (newest last). */
  demoRecords?: DemoRecord[];
  demoRunNo?: number;
  /** Planned length in minutes (old meetings have none and are not cut off), minutes added while live, and whether the 5-minute warning was given. */
  durationMin?: number;
  extraMin?: number;
  wrapWarned?: boolean;
  /** The live transcription for this persona's language is delayed (a few minutes), so live answers will lag. */
  slowTranscript?: boolean;
  /** Set when the meeting service cannot send what people say to this server, so the AI cannot hear and will not answer live. */
  deafNote?: string;
  startedAt?: number;
  endedAt?: number;
  error?: string;
  transcript: TranscriptLine[];
  approvals: Approval[];
  deferred: Deferred[];
  summary: string;
  actions: string[];
  minutes: number;
  /** When the AI opened the conversation itself (spoke its introduction and a first line). Set once per run. */
  openedAt?: number;
  /** Join by itself at the scheduled time (cron). */
  autoJoin?: boolean;
  /** Answer questions in the meeting chat from the persona's knowledge. Off: the AI only listens and posts what a person sends. */
  autoReply?: boolean;
  lastReplyAt?: number;
  /** Minutes already charged to Build Credits (agency meetings are not charged). */
  billedMinutes?: number;
  /** The deck the AI presents by sharing its screen, the slide shown now (from 0), whether the share is running, and why it could not start. */
  deckId?: string;
  slideIndex?: number;
  sharing?: boolean;
  /** The last slide was reached and the closing question asked (so it is only asked once). */
  deckDone?: boolean;
  /** The furthest slide shown so far (from 0): an attendee can ask to go back to any slide up to here, never ahead. */
  furthestSlide?: number;
  /** When the engine last went back to a slide because an attendee asked. */
  jumpAt?: number;
  /** Everyone seen in the call: from join and leave events (so listeners count) and from the live transcript (lines spoken). */
  attendance?: Attendee[];
  /** An attendee who is sharing their screen right now. The AI cannot see it and says so instead of guessing. */
  attendeeSharing?: string;
  /** The quiz question the AI asked on a slide and is waiting for answers to (closes after a few answers or a minute and a half). */
  quiz?: { slide: number; askedAt: number; graded: number };
  quizResults?: QuizResult[];
  /** Why the AI's voice could not play (for example while the screen is shared). Shown on the Live tab. */
  voiceError?: string;
  shareError?: string;
  /** The owner asked for the animated face on the bot's camera (Zoom, Meet and Teams through Recall). */
  face?: boolean;
  /** The bot really joined with the animated-face camera. Set when it joined; the voice then plays through the face page. */
  faceOn?: boolean;
  /** Why the animated face is not on, when it was asked for. Shown on the Live tab. */
  faceNote?: string;
  /** The owner approved sharing in advance (when scheduling), so the AI starts it without asking in the call. */
  shareApproved?: boolean;
  createdAt: number;
}

export const MAX_TEXT = 4000;
export const CONSENT_MONTHS = [12, 6, 3] as const;
export const consentExpiry = (months: number | undefined, from = Date.now()): number => from + (CONSENT_MONTHS.includes(months as 12) ? (months as number) : 12) * 30 * 86_400_000;
/** Another person's persona whose consent has run out (needs them to agree again). */
export const consentLapsed = (p: Pick<Persona, "kind" | "consent">, now = Date.now()): boolean => p.kind === "authorized" && Boolean(p.consent && !p.consent.revokedAt && p.consent.expiresAt && p.consent.expiresAt < now);
export const DEFAULT_NEVER_COMMIT = ["Pricing", "Dates", "Contracts", "Legal advice"];
export const DEFAULT_TONE = { formality: 60, pace: 50, humour: 20 } as const;
/** Words for the sliders, in the persona's prompt. */
export function toneWords(t: { formality: number; pace: number; humour: number }): string {
  const f = t.formality >= 66 ? "formal and professional" : t.formality <= 33 ? "casual and relaxed" : "polite and conversational";
  const p = t.pace >= 66 ? "brisk" : t.pace <= 33 ? "slow and unhurried" : "even-paced";
  const h = t.humour >= 66 ? "playful, with light humour" : t.humour <= 33 ? "serious, with no jokes" : "friendly, with the odd light touch";
  return `${f}; ${p}; ${h}`;
}
export const MAX_PERSONAS = 25;
/** What a persona may know: up to 60,000 characters (about 10,000 words). Used by the page and the server so they always agree. */
export const MAX_KNOWLEDGE_CHARS = 60000;
export const MAX_INTRO_CHARS = 600;
/** When the AI has asked something and nobody answers, a talk, slide show or demo waits this long, then goes on to the next point by itself. */
export const ANSWER_WAIT_MS = 30_000;
export const MAX_CONTENT_CHARS = 6000;

export const newId = (p: string): string => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
export const clip = (v: unknown, n = MAX_TEXT): string => (typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, n) : "");

/** Public figures can't be cloned. A small name check; the real gate is consent plus the vendor's own verification. */
const PUBLIC_FIGURES = ["elon musk", "narendra modi", "donald trump", "joe biden", "barack obama", "taylor swift", "virat kohli", "shah rukh khan", "bill gates", "jeff bezos", "mark zuckerberg", "sundar pichai", "satya nadella", "kamala harris", "vladimir putin", "xi jinping"];
export function isPublicFigure(name: string): boolean {
  const n = name.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  return PUBLIC_FIGURES.some((f) => n === f || n.includes(f));
}

/** What the bot is called in the meeting. Always says it is an AI. */
export function botName(p: Pick<Persona, "name">): string {
  const base = p.name.replace(/\s*\((ai|a\.i\.)\)\s*$/i, "").trim().slice(0, 40) || "Assistant";
  return `${base} (AI)`;
}
/** Languages a persona can work in: Hindi and the other major Indian languages, plus English. */
export const LANGUAGES: readonly { key: string; label: string; intro?: string; recording?: string; ask?: string }[] = [
  { key: "English", label: "English" },
  { key: "Hindi", label: "हिन्दी (Hindi)", intro: "नमस्ते, मैं {who} हूँ, एक AI सहायक{role}।", recording: " यह मीटिंग रिकॉर्ड और ट्रांसक्राइब की जा रही है।", ask: " आप मुझसे कुछ भी पूछ सकते हैं। जिस बात के लिए किसी व्यक्ति की ज़रूरत होगी, वह मैं बता दूँगा।" },
  { key: "Hinglish", label: "Hinglish (Hindi + English)", intro: "Namaste, main {who} hoon, ek AI assistant{role}.", recording: " Yeh meeting record aur transcribe ho rahi hai.", ask: " Aap mujhse kuch bhi pooch sakte hain. Jis baat ke liye kisi insaan ki zaroorat hogi, woh main bata dunga." },
  { key: "Bengali", label: "বাংলা (Bengali)", intro: "নমস্কার, আমি {who}, একটি AI সহকারী{role}।", recording: " এই মিটিং রেকর্ড ও ট্রান্সক্রাইব করা হচ্ছে।", ask: " আপনি আমাকে যেকোনো কিছু জিজ্ঞাসা করতে পারেন। যে বিষয়ে মানুষের প্রয়োজন, তা আমি জানিয়ে দেব।" },
  { key: "Marathi", label: "मराठी (Marathi)", intro: "नमस्कार, मी {who}, एक AI सहाय्यक{role}.", recording: " ही मीटिंग रेकॉर्ड आणि ट्रान्सक्राइब केली जात आहे.", ask: " तुम्ही मला काहीही विचारू शकता. ज्या गोष्टीसाठी व्यक्तीची गरज असेल, ती मी सांगेन." },
  { key: "Gujarati", label: "ગુજરાતી (Gujarati)", intro: "નમસ્તે, હું {who} છું, એક AI સહાયક{role}.", recording: " આ મીટિંગ રેકોર્ડ અને ટ્રાન્સક્રાઇબ થઈ રહી છે.", ask: " તમે મને કંઈ પણ પૂછી શકો છો. જે બાબત માટે વ્યક્તિની જરૂર હશે, તે હું જણાવીશ." },
  { key: "Tamil", label: "தமிழ் (Tamil)", intro: "வணக்கம், நான் {who}, ஒரு AI உதவியாளர்{role}.", recording: " இந்த மீட்டிங் பதிவு செய்யப்பட்டு எழுத்தாக்கம் செய்யப்படுகிறது.", ask: " என்னிடம் எதை வேண்டுமானாலும் கேட்கலாம். ஒரு நபர் தேவைப்படும் விஷயங்களை நான் தெரிவிப்பேன்." },
  { key: "Telugu", label: "తెలుగు (Telugu)", intro: "నమస్కారం, నేను {who}, ఒక AI సహాయకుడిని{role}.", recording: " ఈ మీటింగ్ రికార్డ్ చేయబడి, ట్రాన్స్క్రైబ్ చేయబడుతోంది.", ask: " మీరు నన్ను ఏదైనా అడగవచ్చు. ఒక వ్యక్తి అవసరమయ్యే విషయాలను నేను చెబుతాను." },
  { key: "Kannada", label: "ಕನ್ನಡ (Kannada)", intro: "ನಮಸ್ಕಾರ, ನಾನು {who}, ಒಬ್ಬ AI ಸಹಾಯಕ{role}.", recording: " ಈ ಮೀಟಿಂಗ್ ಅನ್ನು ರೆಕಾರ್ಡ್ ಮಾಡಿ ಲಿಪ್ಯಂತರ ಮಾಡಲಾಗುತ್ತಿದೆ.", ask: " ನೀವು ನನ್ನನ್ನು ಏನು ಬೇಕಾದರೂ ಕೇಳಬಹುದು. ವ್ಯಕ್ತಿಯ ಅಗತ್ಯವಿರುವ ವಿಷಯಗಳನ್ನು ನಾನು ತಿಳಿಸುತ್ತೇನೆ." },
  { key: "Malayalam", label: "മലയാളം (Malayalam)", intro: "നമസ്കാരം, ഞാൻ {who}, ഒരു AI അസിസ്റ്റന്റ്{role}.", recording: " ഈ മീറ്റിംഗ് റെക്കോർഡ് ചെയ്യുകയും ട്രാൻസ്ക്രൈബ് ചെയ്യുകയും ചെയ്യുന്നു.", ask: " നിങ്ങൾക്ക് എന്നോട് എന്തും ചോദിക്കാം. ഒരു വ്യക്തി ആവശ്യമുള്ള കാര്യങ്ങൾ ഞാൻ അറിയിക്കും." },
  { key: "Punjabi", label: "ਪੰਜਾਬੀ (Punjabi)", intro: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ {who} ਹਾਂ, ਇੱਕ AI ਸਹਾਇਕ{role}।", recording: " ਇਹ ਮੀਟਿੰਗ ਰਿਕਾਰਡ ਅਤੇ ਟ੍ਰਾਂਸਕ੍ਰਾਈਬ ਕੀਤੀ ਜਾ ਰਹੀ ਹੈ।", ask: " ਤੁਸੀਂ ਮੈਨੂੰ ਕੁਝ ਵੀ ਪੁੱਛ ਸਕਦੇ ਹੋ। ਜਿਸ ਗੱਲ ਲਈ ਕਿਸੇ ਵਿਅਕਤੀ ਦੀ ਲੋੜ ਹੋਵੇਗੀ, ਉਹ ਮੈਂ ਦੱਸਾਂਗਾ।" },
  { key: "Odia", label: "ଓଡ଼ିଆ (Odia)", intro: "ନମସ୍କାର, ମୁଁ {who}, ଜଣେ AI ସହାୟକ{role}।", recording: " ଏହି ମିଟିଂ ରେକର୍ଡ ଏବଂ ଟ୍ରାନ୍ସକ୍ରାଇବ୍ ହେଉଛି।", ask: " ଆପଣ ମୋତେ ଯେକୌଣସି ପ୍ରଶ୍ନ ପଚାରିପାରିବେ। ଯେଉଁ କଥା ପାଇଁ ଜଣେ ବ୍ୟକ୍ତିଙ୍କ ଆବଶ୍ୟକତା ହେବ, ତାହା ମୁଁ କହିବି।" },
  { key: "Urdu", label: "اردو (Urdu)", intro: "السلام علیکم، میں {who} ہوں، ایک AI معاون{role}۔", recording: " یہ میٹنگ ریکارڈ اور ٹرانسکرائب کی جا رہی ہے۔", ask: " آپ مجھ سے کچھ بھی پوچھ سکتے ہیں۔ جس بات کے لیے کسی انسان کی ضرورت ہوگی، وہ میں بتا دوں گا۔" },
];
export const languageKey = (v: unknown): string => LANGUAGES.find((l) => l.key.toLowerCase() === String(v ?? "").trim().toLowerCase())?.key ?? "English";

/** The line spoken or posted when the persona joins, in the persona's language (English is added after it for languages without a written intro). Fixed: the owner can't switch it off. */
export function introLine(p: Pick<Persona, "name"> & { role?: string; language?: string; introText?: string }, recording: boolean): string {
  const who = botName(p);
  const custom = p.introText?.trim();
  if (custom) return withDisclosure(custom.slice(0, MAX_INTRO_CHARS), who, recording, p.language);
  const english = `Hello, I'm ${who}, an AI assistant${p.role ? ` working as ${p.role}` : ""}.${recording ? " This meeting is being recorded and transcribed." : ""} Ask me anything, and I'll say when something needs a person.`;
  const l = LANGUAGES.find((x) => x.key === languageKey(p.language));
  if (!l?.intro) return english;
  const role = p.role ? (l.key === "Hinglish" ? ` (${p.role})` : ` (${p.role})`) : "";
  const local = l.intro.replace("{who}", who).replace("{role}", role) + (recording ? l.recording ?? "" : "") + (l.ask ?? "");
  // One introduction, in the persona's own language only: a second copy in English made the AI introduce itself twice.
  return local;
}

/** The owner's greeting with the disclosure guaranteed: if it does not say it is an AI (or, when recording, that the meeting is recorded), a short line is added in the persona's own language (English only for an English persona). */
export function withDisclosure(text: string, who: string, recording: boolean, language?: string): string {
  const saysAi = /\bAI\b|artificial intelligence|\(AI\)|एआई|कृत्रिम/i.test(text);
  const saysRec = !recording || /record|transcri|रिकॉर्ड|रेकॉर्ड|ट्रांसक्राइब/i.test(text);
  if (saysAi && saysRec) return text;
  const l = LANGUAGES.find((x) => x.key === languageKey(language));
  if (l?.intro && l.key !== "English") {
    const whoLine = l.intro.replace("{who}", who).replace("{role}", "");
    return `${text}\n${saysAi ? "" : whoLine}${saysRec ? "" : l.recording ?? ""}`.trim();
  }
  return `${text}\n${saysAi ? "" : `I'm ${who}, an AI assistant. `}${saysRec ? "" : "This meeting is being recorded and transcribed."}`.trim();
}

export function platformOf(url: string): Meeting["platform"] {
  let h = "";
  try { h = new URL(url).hostname.toLowerCase(); } catch { return "other"; }
  if (h === "meet.google.com") return "meet";
  if (h.endsWith("zoom.us") || h.endsWith("zoom.com")) return "zoom";
  if (h.endsWith("teams.microsoft.com") || h.endsWith("teams.live.com")) return "teams";
  if (h.endsWith("webex.com")) return "webex";
  return "other";
}
/** A meeting link must be https on a known meeting site. */
export function validMeetingUrl(url: string): boolean {
  try { const u = new URL(url); return u.protocol === "https:" && platformOf(url) !== "other"; } catch { return false; }
}

/**
 * Anything about money, dates or contracts is deferred to a person, never promised by the AI.
 * Words are matched as whole words; currency symbols and "N% off" are matched on their own (a word boundary before "$" never matches after a space).
 */
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const COMMIT = new RegExp(
  [
    "\\b(?:discounts?|prices?|pricing|priced|quotes?|costs?|fees?|invoices?|refunds?|contracts?|guarantee[sd]?|deadlines?|promise[sd]?|sign(?:ed)?|rupees|dollars|euros|usd|inr|eur)\\b",
    "[$\u20B9\u20AC\u00A3]\\s?\\d",
    "\\d+\\s?%\\s?off",
    `\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`,
    `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b`,
    "\\bby\\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|next\\s+week|end\\s+of\\s+(?:the\\s+)?(?:day|week|month|year))\\b",
  ].join("|"),
  "i",
);
export const needsHuman = (text: string): boolean => COMMIT.test(text);
