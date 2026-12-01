// The voice assistant's failure message must say why it failed, not "Terminate batch job (Y/N)?".
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dockerUp, logTail, startInfra, type Runner } from "../supervisor";

const make = (start: string, api?: string) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dograh-"));
  mkdirSync(path.join(dir, "logs", "latest"), { recursive: true });
  writeFileSync(path.join(dir, "logs", "cluvex-voice.log"), start);
  if (api !== undefined) writeFileSync(path.join(dir, "logs", "latest", "uvicorn.log"), api);
  return { DOGRAH_DIR: dir } as unknown as NodeJS.ProcessEnv;
};

describe("the voice assistant's start log", () => {
  it("never shows the Windows batch-job prompt", () => {
    expect(logTail(make("^CTerminate batch job (Y/N)? \n"))).toBe("");
    expect(logTail(make("Terminate batch job (Y/N)?\r\nnpm ERR! missing script\r\n"))).toBe("npm ERR! missing script");
  });

  it("adds the API's own log, where the real error is", () => {
    const out = logTail(make("^CTerminate batch job (Y/N)? \n", "\u001b[31mconnection refused to postgres\u001b[0m"));
    expect(out).toContain("API log:");
    expect(out).toContain("connection refused to postgres");
    expect(out).not.toContain("Terminate batch job");
    expect(out).not.toContain("\u001b");
  });

  it("leaves out an API log from an earlier day", () => {
    const env = make("", "old error from yesterday");
    const f = path.join(env.DOGRAH_DIR!, "logs", "latest", "uvicorn.log");
    const old = new Date(Date.now() - 24 * 3_600_000);
    utimesSync(f, old, old);
    expect(logTail(env)).toBe("");
  });

  it("is empty when there is no log at all", () => {
    expect(logTail({ DOGRAH_DIR: path.join(os.tmpdir(), "no-such-dograh-dir") } as unknown as NodeJS.ProcessEnv)).toBe("");
  });
});

describe("the Docker check", () => {
  it("answers true or false and never throws", async () => {
    expect(typeof (await dockerUp(500))).toBe("boolean");
  });
});

describe("starting the voice assistant's database, queue and storage", () => {
  const withCompose = () => { const env = make(""); writeFileSync(path.join(env.DOGRAH_DIR!, "docker-compose-local.yaml"), "services: {}\n"); return env; };

  it("runs `docker compose up -d` for postgres, redis and minio with the local compose file", async () => {
    const env = withCompose();
    let seen: { file: string; args: string[]; cwd: string } | null = null;
    const exec: Runner = async (file, args, opts) => { seen = { file, args, cwd: opts.cwd }; return { ok: true }; };
    expect(await startInfra(env, exec)).toEqual({ ok: true });
    expect(seen).toMatchObject({ file: "docker", cwd: env.DOGRAH_DIR });
    expect(seen!.args.slice(0, 2)).toEqual(["compose", "-f"]);
    expect(seen!.args.slice(-4)).toEqual(["up", "-d", "postgres", "redis", "minio"].slice(-4));
  });

  it("does nothing when there is no compose file", async () => {
    let called = false;
    expect(await startInfra(make(""), async () => { called = true; return { ok: true }; })).toEqual({ ok: true });
    expect(called).toBe(false);
  });

  it("says why Docker could not start them, and asks to wait when it is still downloading", async () => {
    const env = withCompose();
    const failed = await startInfra(env, async () => ({ ok: false, error: "port is already allocated", timedOut: false }));
    expect(failed).toMatchObject({ ok: false });
    expect(!failed.ok && failed.reason).toContain("port is already allocated");
    const slow = await startInfra(env, async () => ({ ok: false, error: "", timedOut: true }));
    expect(!slow.ok && slow.reason).toContain("press Retry");
  });
});
