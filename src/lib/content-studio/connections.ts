// Content Studio — social connections (plan §5, §12). Encrypted token storage (same
// AES-256-GCM envelope as lib/facebook/store.ts), consent record, health checks that
// surface "Reconnect needed", and clean disconnect with token revocation. OAuth connect
// flows for Meta (FB Page + IG) and Google run through the existing /api/auth/facebook
// and /api/auth/google routes; this module is where the resulting grants land per client.

import { decrypt, encrypt } from "@/lib/client-portals/crypto";
import { refreshAccessToken } from "@/lib/google/oauth";
import { refreshInstagramToken } from "./instagram-login";
import { mutateCsDb, findConnection, listConnections, uid } from "./store";
import { pushAudit } from "./audit";
import type { CsDb, Platform, SocialConnection } from "./types";

export interface ConnectInput {
  platform: Platform;
  externalId: string;
  name?: string;
  /** Long-lived Page token / IG token / Google OAuth access token. Stored encrypted. */
  accessToken: string;
  scopes?: string;
  expiresAt?: number | null;
  /** Google only: stored encrypted so scheduled posts can renew the 1 h access token. */
  refreshToken?: string;
  extra?: Record<string, unknown>;
}

export function connectSocial(portalId: string, input: ConnectInput, now = Date.now()): SocialConnection {
  return mutateCsDb((db) => {
    const existing = db.connections.find((c) => c.portalId === portalId && c.platform === input.platform && c.externalId === input.externalId);
    const record: SocialConnection = existing ?? {
      id: uid("conn"),
      portalId,
      platform: input.platform,
      externalId: input.externalId,
      name: input.name ?? "",
      encryptedToken: "",
      scopes: "",
      status: "connected",
      expiresAt: null,
      connectedAt: now,
      lastHealthAt: null,
      healthReason: "",
      extra: {},
    };
    record.name = input.name ?? record.name;
    record.encryptedToken = input.accessToken ? encrypt(input.accessToken) : record.encryptedToken;
    record.scopes = input.scopes ?? record.scopes;
    record.status = "connected";
    record.expiresAt = input.expiresAt ?? null;
    record.healthReason = "";
    record.lastHealthAt = now;
    record.extra = { ...record.extra, ...(input.extra ?? {}), ...(input.refreshToken ? { refresh: encrypt(input.refreshToken) } : {}) };
    if (!existing) db.connections.push(record);
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "connection.connected",
      entity: record.id,
      after: { platform: record.platform, externalId: record.externalId, scopes: record.scopes },
      now,
    });
    return record;
  });
}

export function disconnectSocial(portalId: string, connectionId: string, now = Date.now()): { ok: boolean; error?: string } {
  let error: string | undefined;
  mutateCsDb((db) => {
    const conn = findConnection(db, connectionId, portalId);
    if (!conn) {
      error = "Connection not found.";
      return;
    }
    conn.status = "disconnected";
    conn.encryptedToken = ""; // revoke: token no longer retrievable (plan §12)
    conn.healthReason = "Disconnected by owner.";
    conn.lastHealthAt = now;
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "connection.disconnected",
      entity: conn.id,
      before: { platform: conn.platform, externalId: conn.externalId },
      now,
    });
  });
  return { ok: !error, error };
}

/** Health check — surfaces "Reconnect needed" on expiry/revocation (plan §5.1). */
export function checkHealth(connection: SocialConnection, now = Date.now()): { ok: boolean; reason: string } {
  if (connection.status === "disconnected") return { ok: false, reason: "Disconnected." };
  if (connection.status === "revoked") return { ok: false, reason: "Access revoked on the platform — reconnect needed." };
  if (connection.status === "reconnect_needed") return { ok: false, reason: connection.healthReason || "Reconnect needed." };
  // A Google token that lapsed is fine while a refresh token is stored: the next publish renews it.
  const renewable = connection.platform === "gbp" && typeof connection.extra?.refresh === "string";
  if (connection.expiresAt != null && connection.expiresAt <= now && !renewable) {
    return { ok: false, reason: "Token expired — reconnect needed." };
  }
  if (!connection.encryptedToken) return { ok: false, reason: "No token stored — reconnect needed." };
  try {
    decrypt(connection.encryptedToken);
  } catch {
    return { ok: false, reason: "Token unreadable — reconnect needed." };
  }
  return { ok: true, reason: "" };
}

/** Run health checks for a client's connections and persist any status flips. */
export function refreshHealth(portalId: string, now = Date.now()): SocialConnection[] {
  return mutateCsDb((db) => {
    const out: SocialConnection[] = [];
    for (const conn of db.connections.filter((c) => c.portalId === portalId)) {
      const health = checkHealth(conn, now);
      conn.lastHealthAt = now;
      if (!health.ok && conn.status === "connected") {
        conn.status = "reconnect_needed";
        conn.healthReason = health.reason;
        pushAudit(db, {
          portalId,
          actor: "system:health",
          actorType: "system",
          action: "connection.reconnect_needed",
          entity: conn.id,
          after: { reason: health.reason },
          now,
        });
      } else if (health.ok) {
        conn.healthReason = "";
      }
      out.push(conn);
    }
    return out;
  });
}

/** Webhook-driven revocation (Meta deletes/revokes app permissions). */
export function markRevoked(portalId: string, platform: Platform, externalId: string, now = Date.now()): void {
  mutateCsDb((db) => {
    for (const conn of db.connections.filter((c) => c.portalId === portalId && c.platform === platform && (c.externalId === externalId || !externalId))) {
      conn.status = "revoked";
      conn.healthReason = "Permissions revoked on the platform.";
      conn.lastHealthAt = now;
      pushAudit(db, {
        portalId,
        actor: "system:webhook",
        actorType: "system",
        action: "connection.reconnect_needed",
        entity: conn.id,
        after: { reason: "revoked" },
        now,
      });
    }
  });
}

/** Connections with health for the Connections panel — never exposes tokens (plan §12). */
export function connectionViews(db: CsDb, portalId: string, now = Date.now()) {
  return listConnections(db, portalId).map((c) => {
    const health = checkHealth(c, now);
    return {
      id: c.id,
      platform: c.platform,
      externalId: c.externalId,
      name: c.name,
      status: c.status,
      scopes: c.scopes,
      expiresAt: c.expiresAt,
      connectedAt: c.connectedAt,
      lastHealthAt: c.lastHealthAt,
      healthOk: health.ok,
      healthReason: health.reason || c.healthReason,
      // The encrypted refresh token never leaves the server.
      extra: Object.fromEntries(Object.entries(c.extra ?? {}).filter(([k]) => k !== "refresh")),
    };
  });
}


/**
 * Google access tokens last an hour: renew a Business Profile connection's token (from its stored refresh
 * token) shortly before it lapses. Updates the passed record in place AND persists it. Returns false when it
 * could not be renewed (no refresh token, or Google refused — the owner must reconnect).
 */
export async function renewGoogleToken(conn: SocialConnection, now = Date.now()): Promise<boolean> {
  if (conn.platform !== "gbp") return true;
  if (conn.expiresAt == null || conn.expiresAt - now > 2 * 60_000) return true;
  const raw = typeof conn.extra?.refresh === "string" ? conn.extra.refresh : "";
  if (!raw) return false;
  try {
    const t = await refreshAccessToken(decrypt(raw));
    const enc = encrypt(t.accessToken);
    conn.encryptedToken = enc;
    conn.expiresAt = t.expiresAt;
    mutateCsDb((db) => {
      const row = findConnection(db, conn.id, conn.portalId);
      if (row) {
        row.encryptedToken = enc;
        row.expiresAt = t.expiresAt;
        row.status = "connected";
        row.healthReason = "";
      }
    });
    return true;
  } catch {
    return false;
  }
}


/**
 * "Log in with Instagram" tokens last 60 days: renew one when it has under 10 days left (Instagram only renews
 * tokens that are at least 24 h old and not yet expired). Updates the record in place and persists it.
 */
export async function renewInstagramToken(conn: SocialConnection, now = Date.now()): Promise<boolean> {
  if (conn.platform !== "instagram" || conn.extra?.login !== "instagram") return true;
  if (conn.expiresAt == null || conn.expiresAt - now > 10 * 86_400_000) return true;
  if (conn.expiresAt <= now) return false;
  try {
    const t = await refreshInstagramToken(decrypt(conn.encryptedToken));
    const enc = encrypt(t.token);
    conn.encryptedToken = enc;
    conn.expiresAt = t.expiresAt;
    mutateCsDb((db) => {
      const row = findConnection(db, conn.id, conn.portalId);
      if (row) {
        row.encryptedToken = enc;
        row.expiresAt = t.expiresAt;
      }
    });
    return true;
  } catch {
    return false;
  }
}
