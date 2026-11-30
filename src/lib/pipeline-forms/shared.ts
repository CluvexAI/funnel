// Pipelines > Publish: the pure rules of a published pipeline form (a public page that puts new leads in the pipeline's first stage). No storage, no network, no React.

export const FORM_LIMITS = { title: 100, intro: 1000, button: 40, success: 300, consent: 500, slug: 60, slugMin: 3, message: 2000 } as const;

export type FieldMode = "required" | "optional" | "off";
export const FIELD_MODES: readonly FieldMode[] = ["required", "optional", "off"];

export interface FormFields { email: FieldMode; phone: FieldMode; message: FieldMode }

export interface PipelineForm {
  pipelineId: string;
  pipelineName: string;
  slug: string;
  title: string;
  intro: string;
  buttonLabel: string;
  successMessage: string;
  fields: FormFields;
  /** When set, the visitor must tick a box with this text; their consent is saved with the lead. */
  consentText: string;
  published: boolean;
  publishedAt: number | null;
  submissions: number;
  updatedAt: number;
}

/** What a visitor may see: never the pipeline's id. */
export type PublicForm = Pick<PipelineForm, "slug" | "title" | "intro" | "buttonLabel" | "successMessage" | "fields" | "consentText">;
export const publicFormOf = (f: PipelineForm): PublicForm => ({ slug: f.slug, title: f.title, intro: f.intro, buttonLabel: f.buttonLabel, successMessage: f.successMessage, fields: f.fields, consentText: f.consentText });

const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** A public name: lowercase letters, numbers and single hyphens, 3 to 60 characters. */
export function slugify(raw: string): string {
  return raw.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, FORM_LIMITS.slug).replace(/-+$/g, "");
}
export const validSlug = (s: string): boolean => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length >= FORM_LIMITS.slugMin && s.length <= FORM_LIMITS.slug;

export type Cleaned = { ok: true; value: Omit<PipelineForm, "pipelineId" | "pipelineName" | "publishedAt" | "submissions" | "updatedAt"> } | { ok: false; error: string };

export function cleanFormInput(input: unknown, pipelineName: string): Cleaned {
  const i = (input ?? {}) as Record<string, unknown>;
  const mode = (v: unknown, d: FieldMode): FieldMode => ((FIELD_MODES as readonly unknown[]).includes(v) ? (v as FieldMode) : d);
  const f = (i.fields ?? {}) as Record<string, unknown>;
  const fields: FormFields = { email: mode(f.email, "required"), phone: mode(f.phone, "optional"), message: mode(f.message, "off") };
  // A lead with no way to reach it is useless: at least one of email and phone has to be asked for.
  if (fields.email === "off" && fields.phone === "off") return { ok: false, error: "Ask for an email address or a phone number, so you can reach the people who sign up." };
  const slug = slugify(clip(i.slug, 200) || pipelineName);
  if (!validSlug(slug)) return { ok: false, error: "The page address needs 3 to 60 letters, numbers or hyphens." };
  const title = clip(i.title, FORM_LIMITS.title) || clip(pipelineName, FORM_LIMITS.title);
  if (!title) return { ok: false, error: "Give the page a title." };
  return {
    ok: true,
    value: {
      slug, title, intro: clip(i.intro, FORM_LIMITS.intro), buttonLabel: clip(i.buttonLabel, FORM_LIMITS.button) || "Submit",
      successMessage: clip(i.successMessage, FORM_LIMITS.success) || "Thank you! We will be in touch soon.",
      fields, consentText: clip(i.consentText, FORM_LIMITS.consent), published: i.published !== false,
    },
  };
}

export interface Submission { name: string; email: string; phone: string; message: string; consent: boolean }
export type SubmissionCheck = { ok: true; value: Submission } | { ok: false; error: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[+]?[0-9 ()\-.]{6,25}$/;

/** A visitor's answers checked against what the form asks for. Everything is cleaned here: the browser's checks are not trusted. */
export function checkSubmission(form: Pick<PipelineForm, "fields" | "consentText">, raw: unknown): SubmissionCheck {
  const r = (raw ?? {}) as Record<string, unknown>;
  const name = clip(r.name, 120), email = clip(r.email, 200), phone = clip(r.phone, 40), message = clip(r.message, FORM_LIMITS.message);
  if (!name) return { ok: false, error: "Please enter your name." };
  const { fields } = form;
  if (fields.email === "required" && !email) return { ok: false, error: "Please enter your email address." };
  if (fields.phone === "required" && !phone) return { ok: false, error: "Please enter your phone number." };
  if (fields.message === "required" && !message) return { ok: false, error: "Please write a short message." };
  if (fields.email !== "off" && email && !EMAIL.test(email)) return { ok: false, error: "That email address does not look right." };
  if (fields.phone !== "off" && phone && !PHONE.test(phone)) return { ok: false, error: "That phone number does not look right." };
  const consent = r.consent === true;
  if (form.consentText && !consent) return { ok: false, error: "Please tick the box to agree before you send." };
  // A field the form does not ask for is dropped, even if the request carries it.
  return { ok: true, value: { name, email: fields.email === "off" ? "" : email, phone: fields.phone === "off" ? "" : phone, message: fields.message === "off" ? "" : message, consent } };
}
