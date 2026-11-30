// @vitest-environment jsdom
// Quick Add widgets — Blog Posts, Category Navigation, Social Share,
// Subscribe to Mailing List, Image Slider.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { WIDGETS, type RenderCtx } from "../registry";
import { uploadMedia } from "../media";

vi.mock("../media", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../media")>();
  return { ...actual, uploadMedia: vi.fn() };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ctx: RenderCtx = {
  mode: "live",
  selected: false,
  navigate: () => {},
  onEditText: () => {},
  pipelineId: null,
};

const mounted: Root[] = [];

function mount(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push(root);
  return container;
}

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

afterEach(() => {
  vi.useRealTimers();
  while (mounted.length) {
    const root = mounted.pop();
    act(() => root?.unmount());
  }
  document.body.innerHTML = "";
});

describe("blog & social Quick Add widgets", () => {
  it("renders blog post cards from the item list", () => {
    const container = mount(
      WIDGETS.blogPosts.render(
        { title: "Latest posts", buttonText: "Read more", items: ["Title A | Excerpt A | Jan 1, 2026", "Title B | Excerpt B | Feb 2, 2026"] },
        ctx,
      ),
    );
    expect(container.textContent).toContain("Latest posts");
    expect(container.textContent).toContain("Title A");
    expect(container.textContent).toContain("Excerpt B");
    expect(container.textContent).toContain("Jan 1, 2026");
    expect(container.querySelectorAll("article")).toHaveLength(2);
  });

  it("renders category navigation chips", () => {
    const container = mount(WIDGETS.categoryNav.render({ items: ["All", "Marketing", "Sales"] }, ctx));
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(3);
    expect(links[0].textContent).toBe("All");
    expect(container.querySelector("nav")).toBeTruthy();
  });

  it("renders social share buttons for the chosen networks", () => {
    const container = mount(WIDGETS.socialShare.render({ label: "Share this:", networks: ["facebook", "x", "copy"] }, ctx));
    expect(container.querySelector('a[aria-label="Share on Facebook"]')).toBeTruthy();
    expect(container.querySelector('a[aria-label="Share on X"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Copy link"]')).toBeTruthy();
    expect(container.textContent).toContain("Share this:");
  });

  it("subscribes and shows the success message", () => {
    const container = mount(
      WIDGETS.subscribe.render({ title: "Join the list", buttonText: "Subscribe", showConsent: true, successMessage: "You're subscribed!" }, ctx),
    );
    const email = container.querySelector<HTMLInputElement>('input[aria-label="Email address"]')!;
    setInput(email, "reader@example.com");
    const consent = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => {
      consent.click();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
    });
    expect(container.textContent).toContain("You're subscribed!");
  });

  it("rejects an invalid email before subscribing", () => {
    const container = mount(WIDGETS.subscribe.render({ buttonText: "Subscribe", showConsent: false }, ctx));
    setInput(container.querySelector<HTMLInputElement>('input[aria-label="Email address"]')!, "not-an-email");
    act(() => {
      container.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
    });
    expect(container.textContent).toContain("valid email");
    expect(container.querySelector("form")).toBeTruthy();
  });

  it("slides through images with arrows and dots", () => {
    const container = mount(
      WIDGETS.imageSlider.render({ items: ["a.jpg | First", "b.jpg | Second"], autoplay: false, showDots: true }, ctx),
    );
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("First");
    expect(container.querySelectorAll('button[aria-label^="Go to slide"]')).toHaveLength(2);
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Next slide"]')!.click();
    });
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("Second");
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Previous slide"]')!.click();
    });
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("First");
  });

  it("renders a photo gallery with captions and opens the lightbox", () => {
    const container = mount(
      WIDGETS.photoGallery.render({ items: ["a.jpg | First", "b.jpg | Second"], columns: 2, showCaptions: true }, ctx),
    );
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.textContent).toContain("First");
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label^="Open photo 2"]')!.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  });

  it("renders a logo showcase with names and grayscale logos", () => {
    const container = mount(
      WIDGETS.logoShowcase.render({ title: "Trusted by", items: ["logo.png | Acme", "| Beta"], grayscale: true }, ctx),
    );
    expect(container.textContent).toContain("Trusted by");
    const logo = container.querySelector<HTMLImageElement>('img[alt="Acme"]')!;
    expect(logo).toBeTruthy();
    expect(logo.style.filter).toContain("grayscale");
    expect(container.textContent).toContain("Beta");
  });

  it("renders testimonials with stars, quotes and authors", () => {
    const container = mount(
      WIDGETS.testimonials.render({ items: ["Great stuff | Rahul | Owner | 4"], showStars: true }, ctx),
    );
    expect(container.textContent).toContain("Great stuff");
    expect(container.textContent).toContain("Rahul, Owner");
    expect(container.textContent).toContain("★★★★");
  });

  it("renders custom code with scripts stripped", () => {
    const container = mount(
      WIDGETS.code.render({ html: "<h3>Hello</h3><script>alert(1)</script><p onclick=\"evil()\">para</p>" }, ctx),
    );
    expect(container.textContent).toContain("Hello");
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("alert");
  });

  it("steps through a survey and completes", () => {
    const container = mount(
      WIDGETS.survey.render({ title: "Survey", items: ["Q1 | A, B", "Q2 | C, D"], collectEmail: false, successMessage: "Done!" }, ctx),
    );
    const options = () =>
      Array.from(container.querySelectorAll("button")).filter((b) => b.textContent !== "← Back");
    expect(container.textContent).toContain("Question 1 of 2");
    act(() => options()[0].click());
    expect(container.textContent).toContain("Question 2 of 2");
    act(() => options()[1].click());
    expect(container.textContent).toContain("Done!");
  });

  it("scores a quiz and shows the result", () => {
    const container = mount(
      WIDGETS.quiz.render({ title: "Quiz", items: ["Q1 | Yes:2, No:0", "Q2 | Yes:2, No:0"], collectEmail: false, successMessage: "Nice!" }, ctx),
    );
    const options = () =>
      Array.from(container.querySelectorAll("button")).filter((b) => b.textContent !== "← Back");
    act(() => options()[0].click());
    act(() => options()[0].click());
    expect(container.textContent).toContain("Your score: 4 / 4");
    expect(container.textContent).toContain("Nice!");
  });

  it("renders a calendar with events", () => {
    const container = mount(WIDGETS.calendar.render({ title: "Upcoming", items: ["Mon 21 Sept | Live Demo | 20:00"] }, ctx));
    expect(container.textContent).toContain("Upcoming");
    expect(container.textContent).toContain("Live Demo");
    expect(container.textContent).toContain("20:00");
  });

  it("renders services with prices", () => {
    const container = mount(WIDGETS.services.render({ items: ["Strategy | Audit session. | Free"] }, ctx));
    expect(container.textContent).toContain("Strategy");
    expect(container.textContent).toContain("Audit session.");
    expect(container.textContent).toContain("Free");
  });

  it("renders rentals with image, name and price", () => {
    const container = mount(WIDGETS.rentals.render({ items: ["cam.jpg | Camera Kit | ₹2,500/day | Great kit."] }, ctx));
    expect(container.querySelector('img[alt="Camera Kit"]')).toBeTruthy();
    expect(container.textContent).toContain("₹2,500/day");
    expect(container.textContent).toContain("Great kit.");
  });

  it("embeds a map from the address", () => {
    const container = mount(WIDGETS.map.render({ address: "Bandra West, Mumbai", embedUrl: "", height: 300 }, ctx));
    const iframe = container.querySelector("iframe")!;
    expect(iframe.getAttribute("src")).toContain("google.com/maps");
    expect(iframe.getAttribute("src")).toContain(encodeURIComponent("Bandra West, Mumbai"));
    expect(iframe.style.height).toBe("300px");
  });

  it("renders sanitized inline SVG", () => {
    const container = mount(
      WIDGETS.svg.render({ svg: '<svg viewBox="0 0 10 10"><script>alert(1)</script><path d="M0 0" /></svg>', height: 0 }, ctx),
    );
    expect(container.querySelector("path")).toBeTruthy();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("alert");
  });

  it("renders reviews with stars and source badges", () => {
    const container = mount(WIDGETS.reviews.render({ title: "Reviews", items: ["Great! | Priya | Google | 4"] }, ctx));
    expect(container.textContent).toContain("Great!");
    expect(container.textContent).toContain("Priya");
    expect(container.textContent).toContain("Google");
    expect(container.textContent).toContain("★★★★");
  });

  it("counts up to the target number", () => {
    vi.useFakeTimers();
    const container = mount(WIDGETS.numberCounter.render({ value: 500, suffix: "+", label: "Customers", duration: 200 }, ctx));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(container.textContent).toContain("500+");
    expect(container.textContent).toContain("Customers");
  });

  it("renders a QR code image with theme colors", () => {
    const container = mount(
      WIDGETS.qrCode.render({ content: "https://example.com/x", size: 200, fgColor: "#112233", bgColor: "#ffffff", caption: "Scan me" }, ctx),
    );
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toContain("api.qrserver.com");
    expect(img.getAttribute("src")).toContain(encodeURIComponent("https://example.com/x"));
    expect(img.getAttribute("src")).toContain("color=112233");
    expect(container.textContent).toContain("Scan me");
  });

  it("renders pricing plans with the popular badge", () => {
    const container = mount(
      WIDGETS.pricingTable.render({ title: "Pricing", items: ["Basic | ₹999 | One feature", "Pro | ₹1999 | Many features | popular"], buttonText: "Buy" }, ctx),
    );
    expect(container.textContent).toContain("₹999");
    expect(container.textContent).toContain("Many features");
    expect(container.textContent).toContain("Most popular");
  });

  it("counts down to a target date and shows the expired message", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00"));
    const active = mount(WIDGETS.countdown.render({ title: "Ends soon", targetDate: "2026-01-02T00:00:00", expiredMessage: "Expired" }, ctx));
    expect(active.textContent).toContain("Days");
    expect(active.textContent).toContain("01");
    const past = mount(WIDGETS.countdown.render({ targetDate: "2025-12-31T00:00:00", expiredMessage: "Expired" }, ctx));
    expect(past.textContent).toContain("Expired");
  });

  it("runs a minute timer per visit", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00"));
    const container = mount(WIDGETS.minuteTimer.render({ title: "Hurry", minutes: 3, expiredMessage: "Gone" }, ctx));
    expect(container.textContent).toContain("Minutes");
    expect(container.textContent).toContain("03");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(container.textContent).toContain("02"); // 02:59 left
    expect(container.textContent).toContain("59");
  });

  it("runs a day timer per visit", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00"));
    const container = mount(WIDGETS.dayTimer.render({ title: "Launch", days: 2, expiredMessage: "Ended" }, ctx));
    expect(container.textContent).toContain("Days");
    expect(container.textContent).toContain("02");
  });

  it("renders a navigation menu with links", () => {
    const container = mount(WIDGETS.navMenu.render({ items: ["Home | /", "Contact | /contact"], align: "left" }, ctx));
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe("/");
    expect(links[1].textContent).toBe("Contact");
  });

  it("renders a progress bar with percentage and fill", () => {
    const container = mount(WIDGETS.progressBar.render({ label: "Goal", value: 72, showPercent: true, height: 10 }, ctx));
    expect(container.textContent).toContain("Goal");
    expect(container.textContent).toContain("72%");
    const filled = Array.from(container.querySelectorAll("div")).some((d) => d.style.width === "72%");
    expect(filled).toBe(true);
  });

  it("renders an image feature with title and description", () => {
    const container = mount(
      WIDGETS.imageFeature.render({ url: "hero.jpg", alt: "Hero", title: "Big feature", description: "Details here.", imagePosition: "right" }, ctx),
    );
    expect(container.querySelector('img[alt="Hero"]')).toBeTruthy();
    expect(container.textContent).toContain("Big feature");
    expect(container.textContent).toContain("Details here.");
  });

  it("renders social icons linking to profiles", () => {
    const container = mount(
      WIDGETS.socialIcons.render({ items: ["instagram | https://instagram.com/x", "email | mailto:a@b.test"], align: "center", size: 40 }, ctx),
    );
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe("https://instagram.com/x");
    expect(links[0].getAttribute("aria-label")).toBe("Instagram");
    expect(links[1].getAttribute("aria-label")).toBe("Email");
  });

  it("renders an Instagram feed with header, photo tiles and post embeds", () => {
    const container = mount(
      WIDGETS.instagramFeed.render(
        {
          username: "yourbrand",
          showHeader: true,
          columns: 3,
          items: ["pic.jpg | https://www.instagram.com/p/AAA/ | Caption here", "https://www.instagram.com/p/BBB/ | | Real embed"],
        },
        ctx,
      ),
    );
    expect(container.textContent).toContain("@yourbrand");
    expect(container.querySelector('img[alt="Caption here"]')).toBeTruthy();
    const frames = container.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    expect(frames[0].getAttribute("src")).toBe("https://www.instagram.com/p/BBB/embed");
  });

  it("renders an order confirmation with items and total", () => {
    const container = mount(
      WIDGETS.orderConfirmation.render({ title: "Order confirmed!", orderNumber: "#123", items: ["Kit | 2 | ₹4,999"], total: "₹9,998", message: "On the way." }, ctx),
    );
    expect(container.textContent).toContain("Order confirmed!");
    expect(container.textContent).toContain("Order #123");
    expect(container.textContent).toContain("Kit × 2");
    expect(container.textContent).toContain("₹9,998");
    expect(container.textContent).toContain("On the way.");
  });

  it("places an order through the order form", () => {
    const container = mount(
      WIDGETS.orderForm.render({ buttonText: "Place order", consentEnabled: false, successMessage: "Order received!" }, ctx),
    );
    setInput(container.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, "Priya");
    setInput(container.querySelector<HTMLInputElement>('input[aria-label="Email"]')!, "priya@example.com");
    act(() => {
      container.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
    });
    expect(container.textContent).toContain("Order received!");
  });

  it("renders a cart with items and checkout button", () => {
    const container = mount(WIDGETS.cart.render({ title: "Your cart", items: ["Kit | 1 | ₹4,999"], total: "₹4,999", buttonText: "Checkout" }, ctx));
    expect(container.textContent).toContain("Your cart");
    expect(container.textContent).toContain("Kit × 1");
    expect(container.textContent).toContain("₹4,999");
    expect(container.textContent).toContain("Checkout");
  });

  it("renders a search bar and a collection list", () => {
    const search = mount(WIDGETS.searchBar.render({ placeholder: "Search products…", buttonText: "Find" }, ctx));
    expect(search.querySelector('input[aria-label="Search"]')).toBeTruthy();
    expect(search.textContent).toContain("Find");

    const collections = mount(
      WIDGETS.collectionList.render({ title: "Shop by collection", columns: 3, items: ["a.jpg | New | https://x.test/new | 24 items"] }, ctx),
    );
    const link = collections.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://x.test/new");
    expect(collections.textContent).toContain("New");
    expect(collections.textContent).toContain("24 items");
  });

  it("renders featured products with badges and links", () => {
    const container = mount(
      WIDGETS.featuredProducts.render({ title: "Featured", columns: 3, items: ["img.jpg | Kit | ₹4,999 | https://x.test/p | New"] }, ctx),
    );
    expect(container.textContent).toContain("Featured");
    expect(container.textContent).toContain("Kit");
    expect(container.textContent).toContain("₹4,999");
    expect(container.textContent).toContain("New");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://x.test/p");
  });

  it("renders an upsell offer with crossed-out original price", () => {
    const container = mount(
      WIDGETS.upsell.render({ title: "One-time offer", productName: "Automation Pack", originalPrice: "₹7,499", price: "₹3,999", buttonText: "Upgrade", urgencyText: "Only 15 minutes" }, ctx),
    );
    expect(container.textContent).toContain("One-time offer");
    expect(container.textContent).toContain("Automation Pack");
    expect(container.textContent).toContain("₹7,499");
    expect(container.textContent).toContain("₹3,999");
    expect(container.textContent).toContain("Upgrade");
    expect(container.textContent).toContain("Only 15 minutes");
    const struck = Array.from(container.querySelectorAll("span")).some((s) => s.style.textDecoration === "line-through");
    expect(struck).toBe(true);
  });

  it("renders a featured product with price and CTA", () => {
    const container = mount(
      WIDGETS.featuredProduct.render(
        { image: "p.jpg", badge: "Best seller", name: "Growth Bundle", price: "₹12,999", description: "Complete package.", buttonText: "Buy now", link: "https://x.test/buy" },
        ctx,
      ),
    );
    expect(container.querySelector('img[alt="Growth Bundle"]')).toBeTruthy();
    expect(container.textContent).toContain("Best seller");
    expect(container.textContent).toContain("₹12,999");
    expect(container.textContent).toContain("Complete package.");
    expect(container.textContent).toContain("Buy now");
  });

  it("shows an on-canvas upload control for images in the editor", () => {
    const editorCtx: RenderCtx = { ...ctx, mode: "editor", selected: true, onPatchProps: () => {} };

    // Live/preview pages never show the editor affordance.
    const live = mount(WIDGETS.image.render({ url: "", alt: "" }, ctx));
    expect(live.querySelector('label[aria-label="Upload image"]')).toBeNull();

    // In the editor the whole image area is a label wrapping the file input —
    // clicking the image opens the picker.
    const image = mount(WIDGETS.image.render({ url: "pic.jpg", alt: "p" }, editorCtx));
    const label = image.querySelector('label[aria-label="Upload image"]')!;
    expect(label.querySelector('input[type="file"]')).toBeTruthy();
    expect(label.querySelector("img")).toBeTruthy();

    const feature = mount(WIDGETS.imageFeature.render({ url: "x.jpg", alt: "x", title: "T" }, editorCtx));
    expect(feature.querySelector('label[aria-label="Upload image"] input[type="file"]')).toBeTruthy();
  });

  it("uploads a self-hosted image when a file is chosen", async () => {
    vi.mocked(uploadMedia).mockResolvedValue({ ok: true, url: "/api/uploads/photo.jpg", name: "photo.jpg" });
    const patches: Array<Record<string, unknown>> = [];
    const editorCtx: RenderCtx = {
      ...ctx,
      mode: "editor",
      selected: true,
      onPatchProps: (patch) => patches.push(patch),
      onEditText: () => {},
    };
    const container = mount(
      WIDGETS.featuredProducts.render({ items: ["a.jpg | Kit | ₹99 | | "] }, editorCtx),
    );

    const input = container.querySelector<HTMLInputElement>('label[aria-label="Upload"] input[type="file"]')!;
    const file = new File(["binary"], "photo.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(uploadMedia).toHaveBeenCalledWith("image", file, expect.any(Function));
    expect(patches.length).toBe(1);
    expect(String((patches[0].items as string[])[0])).toContain("/api/uploads/photo.jpg");
    expect(String((patches[0].items as string[])[0])).toContain("Kit");
  });

  it("lets the product hero upload its image and edit text inline", () => {
    const edits: Array<[string, string]> = [];
    const editorCtx: RenderCtx = {
      ...ctx,
      mode: "editor",
      selected: true,
      onPatchProps: () => {},
      onEditText: (key, value) => edits.push([key, value]),
    };
    const container = mount(
      WIDGETS.featuredProduct.render(
        { image: "p.jpg", name: "Growth Bundle", price: "₹12,999", description: "Great.", buttonText: "Buy" },
        editorCtx,
      ),
    );
    expect(container.querySelector('label[aria-label="Upload image"]')).toBeTruthy();

    const name = Array.from(container.querySelectorAll<HTMLElement>('[contenteditable="true"]')).find(
      (el) => el.textContent === "Growth Bundle",
    );
    expect(name).toBeTruthy();
    name!.textContent = "Pro Bundle";
    act(() => {
      name!.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(edits.at(-1)).toEqual(["name", "Pro Bundle"]);
  });

  it("renders store-look product cards with badges, discounts and pagination", () => {
    const items = Array.from(
      { length: 7 },
      (_, i) => `img${i}.jpg | Product ${i + 1} | ₹99.9 | | Subscription, 7 day free trial | ₹148.08 | 33% off`,
    );
    const container = mount(
      WIDGETS.featuredProducts.render({ title: "Products", columns: 3, perPage: 3, items }, ctx),
    );
    expect(container.textContent).toContain("Subscription");
    expect(container.textContent).toContain("7 day free trial");
    expect(container.textContent).toContain("₹148.08");
    expect(container.textContent).toContain("33% off");
    expect(container.querySelectorAll("img")).toHaveLength(3);
    const struck = Array.from(container.querySelectorAll("span")).some((s) => s.style.textDecoration === "line-through");
    expect(struck).toBe(true);

    // Pagination: Previous · Page 1 / 3 · Next
    expect(container.textContent).toContain("Page 1 / 3");
    const buttons = Array.from(container.querySelectorAll("button"));
    const previous = buttons.find((b) => b.textContent === "Previous")!;
    const next = buttons.find((b) => b.textContent === "Next")!;
    expect(previous.disabled).toBe(true);
    act(() => next.click());
    expect(container.textContent).toContain("Page 2 / 3");
    expect(container.textContent).toContain("Product 4");
    act(() => next.click());
    act(() => next.click()); // clamped on the last page
    expect(container.textContent).toContain("Page 3 / 3");
    expect(next.disabled).toBe(true);
  });

  it("opens the file picker when a linked product image is clicked", () => {
    const editorCtx: RenderCtx = { ...ctx, mode: "editor", selected: true, onPatchProps: () => {} };
    const container = mount(
      WIDGETS.featuredProducts.render({ items: ["a.jpg | Kit | ₹99 | https://x.test/p | "] }, editorCtx),
    );

    // Editor cards are NOT links — a wrapping <a> with preventDefault would
    // swallow the label's file-picker activation (the reported bug).
    expect(container.querySelector("a")).toBeNull();

    const label = container.querySelector('label[aria-label="Upload"]')!;
    expect(label.querySelector("img")).toBeTruthy();
    // The label wraps the file input: browsers open the picker natively on click.
    expect(label.querySelector<HTMLInputElement>('input[type="file"]')).toBeTruthy();

    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    label.dispatchEvent(event);
    // Nothing may cancel the click's default — that is what opens the picker.
    expect(event.defaultPrevented).toBe(false);

    // Live pages keep the product link behaviour.
    const liveCard = mount(WIDGETS.featuredProducts.render({ items: ["a.jpg | Kit | ₹99 | https://x.test/p | "] }, ctx));
    expect(liveCard.querySelector("a")?.getAttribute("href")).toBe("https://x.test/p");
    expect(liveCard.querySelector('label[aria-label="Upload"]')).toBeNull();
  });

  it("lets product lists upload per-product images and edit text inline", () => {
    const patches: Array<Record<string, unknown>> = [];
    const editorCtx: RenderCtx = {
      ...ctx,
      mode: "editor",
      selected: true,
      onPatchProps: (patch) => patches.push(patch),
      onEditText: () => {},
    };
    const container = mount(
      WIDGETS.featuredProducts.render({ items: ["a.jpg | Kit | ₹99 | | New", "b.jpg | Bundle | ₹199 | | "] }, editorCtx),
    );
    expect(container.querySelectorAll('label[aria-label="Upload"]')).toHaveLength(2);

    const editable = container.querySelectorAll<HTMLElement>('[contenteditable="true"]');
    expect(editable.length).toBeGreaterThan(1);
    editable[0].textContent = "Renamed";
    act(() => {
      editable[0].dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(patches.length).toBeGreaterThan(0);
    expect(String((patches.at(-1)!.items as string[])[0])).toContain("Renamed");
  });

  it("renders rich text with formatting and sanitised markup", () => {
    const container = mount(
      WIDGETS.richText.render(
        { html: '<p>Hello <strong>world</strong> <em>and</em> <script>alert(1)</script><a href="https://x.test">link</a></p><ul><li>Point</li></ul>' },
        ctx,
      ),
    );
    expect(container.querySelector("strong")?.textContent).toBe("world");
    expect(container.querySelector("em")?.textContent).toBe("and");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://x.test");
    expect(container.querySelector("li")?.textContent).toBe("Point");
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("alert");
  });
});
