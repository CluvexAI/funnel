import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyEmail } from "../verify";
import { checkWithService, parseAnswer, serviceConfig, type ServiceAnswer, type ServiceCheck } from "../email-verifier";

const hasMx = async () => true;
const ok: ServiceAnswer = { syntax: true, mx: true, disposable: false, role: false };
const svc = (a: Partial<ServiceAnswer> | null): ServiceCheck => async () => (a ? { ...ok, ...a } : null);

describe("verifyEmail with the email-verifier service", () => {
  it("falls back to its own checks when the service gives no answer", async () => {
    expect((await verifyEmail("jane@acme.com", hasMx, svc(null))).status).toBe("valid");
  });

  it("marks a throwaway domain the built-in list does not know", async () => {
    const v = await verifyEmail("jane@some-new-temp-mail.xyz", hasMx, svc({ disposable: true }));
    expect(v).toMatchObject({ status: "invalid", note: "Throwaway mailbox provider." });
  });

  it("says a domain with no mail servers is invalid and offers the typo fix", async () => {
    const v = await verifyEmail("jane@gmial.com", hasMx, svc({ mx: false, suggestion: "jane@gmail.com" }));
    expect(v.status).toBe("invalid");
    expect(v.note).toContain("Did you mean jane@gmail.com?");
  });

  it("treats a role address as risky", async () => {
    expect((await verifyEmail("info@acme.com", hasMx, svc({ role: true }))).status).toBe("risky");
  });

  it("still runs its own mail-server lookup when the service says the address is fine", async () => {
    const noMx = async () => false;
    expect((await verifyEmail("jane@acme.com", noMx, svc({}))).status).toBe("invalid");
  });

  it("does not call the service for an address that is not even shaped like one", async () => {
    const spy = vi.fn(svc({}));
    expect((await verifyEmail("not-an-email", hasMx, spy)).status).toBe("invalid");
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("the service client", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless both the address and the token are set", () => {
    expect(serviceConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(serviceConfig({ EMAIL_VERIFIER_URL: "http://127.0.0.1:8095" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(serviceConfig({ EMAIL_VERIFIER_URL: "http://127.0.0.1:8095/", EMAIL_VERIFIER_TOKEN: "t" } as unknown as NodeJS.ProcessEnv)).toEqual({ url: "http://127.0.0.1:8095", token: "t" });
  });

  it("reads the service's reply shape and ignores anything unexpected", () => {
    expect(parseAnswer({ validations: { syntax: true, mx_records: false, is_disposable: true, is_role_based: false }, typoSuggestion: "a@gmail.com" }))
      .toEqual({ syntax: true, mx: false, disposable: true, role: false, suggestion: "a@gmail.com" });
    expect(parseAnswer(null)).toBeNull();
    expect(parseAnswer({ status: "VALID" })).toBeNull();
    expect(parseAnswer({ validations: {}, typoSuggestion: 5 })).toEqual({ syntax: false, mx: false, disposable: false, role: false });
  });

  it("never makes a real call during a test run", async () => {
    vi.stubEnv("EMAIL_VERIFIER_URL", "http://127.0.0.1:1");
    vi.stubEnv("EMAIL_VERIFIER_TOKEN", "t");
    expect(await checkWithService("a@b.com")).toBeNull();
  });
});
