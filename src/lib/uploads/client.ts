// Browser upload helper. Sends the file straight to storage using a URL signed by the server, with progress.
// If direct upload isn't available (storage not configured, blocked by the browser/CORS), it falls back to the
// server route POST /api/upload, so callers never need to care which path was used.

import type { UploadKind } from "./rules";

export type UploadOutcome =
  | { ok: true; url: string; name: string; type: string; size: number; kind: string }
  | { ok: false; error: string };

interface Options {
  kind?: UploadKind;
  /** Used when `file` is a Blob without a name. */
  fileName?: string;
  onProgress?: (percent: number) => void;
}

function xhrSend(method: "POST", url: string, body: FormData | string, onProgress?: (p: number) => void, json = false): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    if (json) xhr.setRequestHeader("Content-Type", "application/json");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText || "" });
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(body);
  });
}

function parse<T>(text: string): T {
  try {
    return JSON.parse(text || "{}") as T;
  } catch {
    return {} as T;
  }
}

async function viaServer(file: File | Blob, name: string, opts: Options): Promise<UploadOutcome> {
  const form = new FormData();
  form.append("file", file, name);
  if (opts.kind) form.append("kind", opts.kind);
  try {
    const res = await xhrSend("POST", "/api/upload", form, opts.onProgress);
    const body = parse<{ url?: string; name?: string; type?: string; size?: number; kind?: string; error?: string }>(res.text);
    if (res.status >= 200 && res.status < 300 && body.url) {
      return { ok: true, url: body.url, name: body.name ?? name, type: body.type ?? file.type, size: body.size ?? file.size, kind: body.kind ?? opts.kind ?? "" };
    }
    return { ok: false, error: body.error || "Upload failed. Please try again." };
  } catch {
    return { ok: false, error: "Upload failed — could not reach the server." };
  }
}

export async function uploadToStorage(file: File | Blob, opts: Options = {}): Promise<UploadOutcome> {
  const name = ("name" in file && typeof file.name === "string" && file.name) || opts.fileName || "upload";
  let sign: { mode?: string; uploadUrl?: string; fields?: Record<string, string>; token?: string; error?: string };
  try {
    const res = await fetch("/api/upload/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, type: file.type, size: file.size, kind: opts.kind }),
    });
    sign = (await res.json().catch(() => ({}))) as typeof sign;
    if (!res.ok) return { ok: false, error: sign.error || "Upload failed. Please try again." };
  } catch {
    return { ok: false, error: "Upload failed — could not reach the server." };
  }

  if (sign.mode !== "direct" || !sign.uploadUrl || !sign.token) return viaServer(file, name, opts);

  try {
    const form = new FormData();
    for (const [k, v] of Object.entries(sign.fields ?? {})) form.append(k, v);
    form.append("file", file, name);
    const sent = await xhrSend("POST", sign.uploadUrl, form, opts.onProgress);
    if (sent.status < 200 || sent.status >= 300) return viaServer(file, name, opts);
  } catch {
    // Network/CORS failure talking to storage — use the server path instead.
    return viaServer(file, name, opts);
  }

  try {
    const res = await fetch("/api/upload/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: sign.token }),
    });
    const body = (await res.json().catch(() => ({}))) as { url?: string; name?: string; type?: string; size?: number; kind?: string; error?: string };
    if (res.ok && body.url) {
      return { ok: true, url: body.url, name: body.name ?? name, type: body.type ?? file.type, size: body.size ?? file.size, kind: body.kind ?? opts.kind ?? "" };
    }
    return { ok: false, error: body.error || "Upload failed. Please try again." };
  } catch {
    return { ok: false, error: "Upload failed — could not reach the server." };
  }
}
