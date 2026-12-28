// OpenMausBot's demo browser is protected by a private key shared between Cluvex and OpenMausBot. It comes from OPENMAUSBOT_DEMO_KEY; when that is not set
// and OpenMausBot is started from here, a strong key is made once and kept in the user's own folder (never inside the project, never sent to a browser).

import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

type Env = Record<string, string | undefined>;
export const MIN_KEY = 24;

/** Where the launcher keeps its key, lock and log: outside the project, so a log that grows never makes the dev server reload. */
export const stateDir = (env: Env = process.env): string => env.OPENMAUSBOT_STATE_DIR?.trim() || path.join(/*turbopackIgnore: true*/ os.homedir(), ".cluvex", "openmausbot");

/** The key saved by an earlier start, or "". */
export function keyFromFile(env: Env = process.env): string {
  try {
    const f = path.join(/*turbopackIgnore: true*/ stateDir(env), "demo-key");
    if (!existsSync(/*turbopackIgnore: true*/ f)) return "";
    const k = readFileSync(/*turbopackIgnore: true*/ f, "utf8").trim();
    return k.length >= MIN_KEY ? k : "";
  } catch { return ""; }
}

/** The key to use: the environment's, else the saved one, else a new one that is saved. */
export function ensureKey(env: Env = process.env): string {
  const fromEnv = env.OPENMAUSBOT_DEMO_KEY?.trim();
  if (fromEnv) return fromEnv;
  const saved = keyFromFile(env);
  if (saved) return saved;
  const dir = stateDir(env);
  mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const key = randomBytes(24).toString("hex");
  const f = path.join(/*turbopackIgnore: true*/ dir, "demo-key");
  writeFileSync(/*turbopackIgnore: true*/ f, key, { mode: 0o600 });
  try { chmodSync(/*turbopackIgnore: true*/ f, 0o600); } catch { /* not supported on this system */ }
  return key;
}
