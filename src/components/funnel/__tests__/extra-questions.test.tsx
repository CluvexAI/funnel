// "Extra questions": questions the owner adds to the opt-in form must appear on the page (all at once, or one per step) and be skipped when blank.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_PAGE_STATE, type ExtraQuestion, type PageState } from "../state";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/f/demo" }));
vi.mock("next/font/google", () => ({ Poppins: () => ({ className: "p", style: {} }), Space_Grotesk: () => ({ className: "s", style: {} }) }));

import { FunnelLanding } from "../landing";

const q = (over: Partial<ExtraQuestion>): ExtraQuestion => ({ id: "q1", label: "", type: "text", options: [], required: false, ...over });
const render = (extra: ExtraQuestion[], over: Partial<PageState> = {}) =>
  renderToStaticMarkup(<FunnelLanding mode="live" state={{ ...DEFAULT_PAGE_STATE, headline: "Demo", formOneQuestionAtATime: false, formExtraQuestions: extra, ...over }} />);

describe("extra questions on the opt-in form", () => {
  it("shows each question with the right input type", () => {
    const html = render([
      q({ id: "a", label: "What is your budget?", required: true }),
      q({ id: "b", label: "Tell us more", type: "long" }),
      q({ id: "c", label: "Pick a plan", type: "choice", options: ["Starter", "Pro", ""] }),
    ]);
    expect(html).toContain("What is your budget?");
    expect(html).toContain('id="funnel-extra-a"');
    expect(html).toContain("<textarea");
    expect(html).toContain('id="funnel-extra-c"');
    expect(html).toMatch(/<option value="Starter" style="[^"]*background:[^"]+">Starter<\/option>/); // the open list has its own background, never the browser's white
    expect(html).toMatch(/<option value=""[^>]*>Pick a plan<\/option>/); // the question is the dropdown's first line
    expect(html).not.toContain('<option value="">Pro');
  });

  it("ignores a question with no text and a page saved before the feature existed", () => {
    expect(render([q({ id: "z", label: "   " })])).not.toContain("funnel-extra-z");
    const legacy = { ...DEFAULT_PAGE_STATE, headline: "Old page" } as Partial<PageState>;
    delete legacy.formExtraQuestions;
    expect(() => renderToStaticMarkup(<FunnelLanding mode="live" state={legacy as PageState} />)).not.toThrow();
  });

  it("shows the privacy note under the form unless the owner switches it off", () => {
    expect(render([])).toContain("will contact you about this");
    expect(render([], { formShowPrivacyNote: false })).not.toContain("will contact you about this");
    // a page saved before the switch existed keeps showing it
    const legacy = { ...DEFAULT_PAGE_STATE, headline: "Old", formOneQuestionAtATime: false } as Partial<PageState>;
    delete legacy.formShowPrivacyNote;
    expect(renderToStaticMarkup(<FunnelLanding mode="live" state={legacy as PageState} />)).toContain("will contact you about this");
  });

  it("is asked as its own step after the contact details in step-by-step mode", () => {
    const html = render([q({ id: "a", label: "What is your budget?" })], { formOneQuestionAtATime: true });
    expect(html).toContain("What&#x27;s your name?");
    expect(html).not.toContain("funnel-extra-a"); // first step is the name, the extra question comes last
    expect(html).toContain("Step 1");
  });
});
