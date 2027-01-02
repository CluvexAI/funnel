// The sign-in routes load these files in different orders. Each must load on its own: an import loop between them once made every
// sign-in fail with "Cannot access 'OTP_MINUTES' before initialization".

import { beforeEach, describe, expect, it, vi } from "vitest";

describe("loading the sign-in code files", () => {
  beforeEach(() => vi.resetModules());
  it.each(["../otp", "../admin-otp", "../service"])("works when %s is loaded first", async (file) => {
    await import(/* @vite-ignore */ file);
    // Vitest does not throw on a loop as the dev server does: the constant is just missing
    expect((await import("../admin-otp")).ADMIN_CODE_MINUTES).toBe(10);
  });
});
