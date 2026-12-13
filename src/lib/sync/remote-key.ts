// A drop-in replacement for a localStorage key whose text lives in InsForge (via /api/sync/<name>).
//
//   const funnels = remoteKey("funnels", "cluvex:funnels");
//   funnels.get()          // current text (what localStorage.getItem used to return)
//   funnels.set(text)      // save (debounced push; revision-checked on the server)
//   funnels.subscribe(cb)  // called when another tab / device changed it
//
// Behaviour: the first read starts a background load. If the server has no copy yet, the browser's old
// localStorage text is uploaded once (migration) and then deleted from this browser. Changes are pushed ~0.6 s
// after the last edit; a push based on a stale revision is refused by the server and the newer copy is adopted.
// While nobody is signed in (a visitor) the key is read-only and `status()` reports "blocked".
// Under test and on the server it is plain localStorage / memory, so existing tests keep their behaviour.

export type RemoteStatus = "loading" | "ready" | "blocked";

export interface RemoteKey {
  get(): string | null;
  set(raw: string | null): void;
  /** Adopt a server-returned snapshot without scheduling a PUT write. */
  adopt?(raw: string | null, rev?: number): void;
  subscribe(cb: () => void): () => void;
  start(): void;
  status(): RemoteStatus;
  /** Push pending changes now; resolves with whether the server holds them (ok) and its revision. */
  flush(): Promise<{ ok: boolean; rev: number | null }>;
  /** The server's last refusal message (e.g. a page name that is already taken), or null. */
  lastError(): string | null;
}

const enabled = (): boolean => typeof window !== "undefined" && process.env.NODE_ENV !== "test";

export function remoteKey(name: string, legacyKey: string | null, opts: { pollMs?: number; endpoint?: string } = {}): RemoteKey {
  // Same GET/PUT protocol as /api/sync/<name>; a store with its own access rules can point at its own route.
  const url = opts.endpoint ?? `/api/sync/${name}`;
  const pollMs = opts.pollMs ?? 30_000;
  const listeners = new Set<() => void>();

  let value: string | null | undefined; // undefined = nothing read yet
  let rev: number | null = null;
  let started = false;
  let loaded = false;
  let blocked = false;
  let dirty = false;
  let pushing = false;
  let timer: number | null = null;
  let lastErr: string | null = null;
  let rejected = false; // the server refused the current text; wait for the next edit before pushing again

  const notify = () => { for (const l of [...listeners]) l(); };
  const readLegacy = (): string | null => {
    if (!legacyKey || typeof window === "undefined") return null;
    try { return window.localStorage.getItem(legacyKey); } catch { return null; }
  };
  const dropLegacy = () => {
    if (!legacyKey) return;
    try { window.localStorage.removeItem(legacyKey); } catch { /* ignore */ }
  };

  const schedule = (ms = 600) => {
    if (!enabled() || !loaded || blocked) return;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => { timer = null; void push(); }, ms);
  };

  async function push(): Promise<void> {
    if (pushing || !dirty || rejected) return;
    pushing = true;
    dirty = false;
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: value ?? "", baseRev: rev }),
      });
      if (res.status === 409) {
        // Changed elsewhere since we loaded: the newer copy wins.
        const r = (await res.json()) as { rev: number; value: string | null };
        rev = r.rev;
        value = r.value ? r.value : null;
        notify();
      } else if (res.status === 401 || res.status === 403) {
        blocked = true;
      } else if (res.ok) {
        rev = ((await res.json()) as { rev: number }).rev;
        lastErr = null;
      } else if (res.status >= 400 && res.status < 500) {
        // A refusal that retrying cannot fix (e.g. "page name already used"): keep the text, stop looping.
        try { lastErr = ((await res.json()) as { error?: string }).error ?? "Not saved."; } catch { lastErr = "Not saved."; }
        dirty = true;
        rejected = true;
      } else {
        dirty = true;
        schedule(5000);
      }
    } catch {
      dirty = true; // offline: retry shortly
      schedule(5000);
    } finally {
      pushing = false;
      if (dirty && timer === null) schedule();
    }
  }

  async function pull(first: boolean): Promise<void> {
    try {
      const res = await fetch(first || rev === null ? url : `${url}?rev=${rev}`, { cache: "no-store" });
      if (res.status === 401 || res.status === 403) { blocked = true; if (first) notify(); return; }
      if (!res.ok) return;
      const r = (await res.json()) as { unchanged?: boolean; rev: number; value?: string | null };
      if (r.unchanged) return;
      if (first) {
        if (r.value) {
          value = r.value;
          rev = r.rev;
        } else {
          // Nothing on the server yet: whatever this browser had becomes the server copy (one-time migration).
          rev = r.rev;
          if (value != null) dirty = true;
        }
        dropLegacy();
        loaded = true;
        notify();
        if (dirty) schedule(0);
      } else if (!dirty && !pushing && r.rev !== rev) {
        rev = r.rev;
        value = r.value ? r.value : null;
        notify();
      }
    } catch { /* offline: next poll */ }
  }

  function start(): void {
    if (started || !enabled()) return;
    started = true;
    void pull(true);
    window.setInterval(() => {
      if (document.visibilityState === "visible" && loaded && !blocked) void pull(false);
    }, pollMs);
  }

  return {
    get() {
      if (typeof window === "undefined") return null;
      if (!enabled()) return readLegacy(); // tests: plain localStorage
      if (value === undefined) {
        value = readLegacy(); // first paint + migration source
        queueMicrotask(start);
      }
      return value;
    },
    set(raw) {
      if (typeof window === "undefined") return;
      if (!enabled()) {
        try { raw == null ? window.localStorage.removeItem(legacyKey ?? "") : window.localStorage.setItem(legacyKey ?? "", raw); } catch { /* storage unavailable */ }
        return;
      }
      value = raw;
      dirty = true;
      rejected = false;
      lastErr = null;
      notify();
      schedule();
    },
    adopt(raw, nextRev) {
      if (typeof window === "undefined") return;
      if (!enabled()) {
        try {
          if (raw == null) window.localStorage.removeItem(legacyKey ?? "");
          else window.localStorage.setItem(legacyKey ?? "", raw);
        } catch { /* storage unavailable */ }
        return;
      }
      value = raw;
      if (typeof nextRev === "number") rev = nextRev;
      dirty = false;
      rejected = false;
      lastErr = null;
      loaded = true;
      notify();
    },
    subscribe(cb) {
      listeners.add(cb);
      start();
      return () => { listeners.delete(cb); };
    },
    start,
    status: () => (blocked ? "blocked" : loaded ? "ready" : "loading"),
    async flush() {
      if (!enabled()) return { ok: true, rev: null }; // tests / server: nothing remote
      if (timer !== null) { window.clearTimeout(timer); timer = null; }
      // Wait for an in-flight push, then push anything still pending.
      for (let i = 0; i < 50 && pushing; i++) await new Promise((r) => setTimeout(r, 100));
      if (dirty) await push();
      return { ok: !dirty && !blocked, rev };
    },
    lastError: () => lastErr,
  };
}
