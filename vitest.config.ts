import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      // Match tsconfig's "@/…" path prefix so tests can import app modules.
      { find: /^@\//, replacement: `${path.resolve("src")}/` },
    ],
  },
  test: {
    // Playwright specs (e2e/*.spec.ts) run with `npm run e2e:parity`, not Vitest.
    exclude: [...configDefaults.exclude, "open-higgsfield/**", "e2e/**", ".next-e2e/**", "test-results/**"],
    // Individual suites opt into jsdom via `// @vitest-environment jsdom`.
    // The UI suites click through whole screens in jsdom; on a busy CI agent 5 s (the default) was not enough.
    testTimeout: 20_000,
  },
});
