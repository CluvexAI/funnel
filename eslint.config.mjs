import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Open-Higgsfield (AI Video Creation) is its own project with its own checks.
    "open-higgsfield/**",
    // Throwaway local experiments, not part of the app.
    "scratch/**",
  ]),
  {
    // React Compiler rules that came with the ESLint 9 upgrade. They flag patterns used across the app
    // (loading data in an effect, Date.now() in render, ...). Warnings until those are reworked.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
]);

export default eslintConfig;
