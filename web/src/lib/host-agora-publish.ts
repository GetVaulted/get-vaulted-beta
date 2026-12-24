/**
 * Pure helpers for publishing the host's browser camera to the backup provider (Agora).
 * Kept free of the Agora SDK so they unit-test in node.
 */

export type HostPublisherKind = "aws_ivs" | "agora";

export type AgoraHostSession = {
  appId: string;
  channel: string;
  uid: number;
  token: string;
  expiresInSeconds: number;
};

/** `GET stream/publisher` answer -> which sender to use. Anything unexpected means the default (AWS). */
export function parseHostPublisher(raw: unknown): HostPublisherKind {
  if (!raw || typeof raw !== "object") return "aws_ivs";
  const r = raw as Record<string, unknown>;
  const appId = typeof r.agoraAppId === "string" ? r.agoraAppId.trim() : "";
  return r.publisher === "agora" && appId ? "agora" : "aws_ivs";
}

/** `POST/PATCH stream/agora` answer -> join details, or null when incomplete. */
export function parseAgoraHostSession(raw: unknown): AgoraHostSession | null {
  if (!raw || typeof raw !== "object") return null;
  const a = (raw as Record<string, unknown>).agora;
  if (!a || typeof a !== "object") return null;
  const s = a as Record<string, unknown>;
  const appId = typeof s.appId === "string" ? s.appId.trim() : "";
  const channel = typeof s.channel === "string" ? s.channel.trim() : "";
  const token = typeof s.token === "string" ? s.token.trim() : "";
  const uid = typeof s.uid === "number" && Number.isFinite(s.uid) ? s.uid : 0;
  const expiresInSeconds = typeof s.expiresInSeconds === "number" ? s.expiresInSeconds : 0;
  if (!appId || !channel || !token || uid <= 0) return null;
  return { appId, channel, uid, token, expiresInSeconds };
}

/** Renew the token an hour before it lapses, never sooner than a minute from now. */
export function agoraTokenRefreshDelayMs(expiresInSeconds: number): number {
  const leadMs = 60 * 60 * 1000;
  if (expiresInSeconds > 0) return Math.max(60_000, expiresInSeconds * 1000 - leadMs);
  return 11 * 60 * 60 * 1000;
}

/** Delay before the nth retry (1-based) of the "tell the server we are live" call. */
export function relayRetryDelayMs(attempt: number): number {
  return 1_500 * Math.max(1, attempt);
}

/** Encoder limits for the published camera track. Lite mode mirrors the IVS Lite cap (700 kbps / 15 fps). */
export function agoraEncoderConfig(lite: boolean): { frameRate: number; bitrateMin: number; bitrateMax: number } {
  return lite
    ? { frameRate: 15, bitrateMin: 300, bitrateMax: 700 }
    : { frameRate: 30, bitrateMin: 1000, bitrateMax: 2500 };
}

/** A server error message if the response carried one, else the fallback. */
export function agoraErrorMessage(raw: unknown, fallback: string): string {
  if (raw && typeof raw === "object") {
    const err = (raw as { error?: unknown }).error;
    if (typeof err === "string" && err.trim()) return err.trim();
  }
  return fallback;
}
