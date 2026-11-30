// Starts the e2e web server: build into .next-e2e (unless a build already exists
// and E2E_SKIP_BUILD=1), then `next start`. Keeps e2e off the dev server's .next.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// fileURLToPath decodes the URL (a folder like Jenkins' "CI Pipeline" is not read as "CI%20Pipeline")
// and gives a proper Windows path too.
const NEXT_BIN = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));

const port = process.env.PORT || "3100";
const run = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [NEXT_BIN, ...args], {
      stdio: "inherit",
      env: process.env,
    });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`next ${args[0]} exited with ${code}`))));
  });

const skip = process.env.E2E_SKIP_BUILD === "1" && existsSync(".next-e2e/BUILD_ID");
if (!skip) await run(["build"]);

const server = spawn(process.execPath, [NEXT_BIN, "start", "-p", port, "-H", "127.0.0.1"], {
  stdio: "inherit",
  env: process.env,
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.kill(sig));
server.on("exit", (code) => process.exit(code ?? 0));
