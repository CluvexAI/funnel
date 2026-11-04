import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      // Match tsconfig's "@/…" path prefix so tests can import app modules.
      { find: /^@\//, replacement: `${path.resolve(".")}/` },
    ],
  },
  test: {
    // Individual suites opt into jsdom via `// @vitest-environment jsdom`.
  },
});
