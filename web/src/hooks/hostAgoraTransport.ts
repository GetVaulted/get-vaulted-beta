import type { IAgoraRTCClient, ILocalAudioTrack, ILocalVideoTrack } from "agora-rtc-sdk-ng";
import { logIvsWeb } from "@/lib/ivs-web-broadcast-log";
import {
  agoraEncoderConfig,
  agoraErrorMessage,
  agoraTokenRefreshDelayMs,
  parseAgoraHostSession,
  parseHostPublisher,
  relayRetryDelayMs,
  type AgoraHostSession,
  type HostPublisherKind,
} from "@/lib/host-agora-publish";

const HEARTBEAT_MS = 25_000;
const RELAY_ATTEMPTS = 3;

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

function streamUrl(roomId: string, suffix: string) {
  return `/api/live-rooms/${encodeURIComponent(roomId)}/stream/${suffix}`;
}

/** Which sender this room should use. Any failure means AWS so hosting is never blocked by the lookup. */
export async function fetchHostPublisher(roomId: string): Promise<HostPublisherKind> {
  try {
    const res = await fetch(streamUrl(roomId, "publisher"), { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return "aws_ivs";
    return parseHostPublisher(await res.json().catch(() => null));
  } catch {
    return "aws_ivs";
  }
}

export type AgoraHostTransport = {
  /** Join the channel, publish the camera + mic, and tell the server the show is live. */
  start(media: MediaStream, lite: boolean): Promise<void>;
  /** After a drop: fresh token, join again, publish again, confirm live. */
  rejoin(media: MediaStream, lite: boolean): Promise<void>;
  /** Lite mode changed while live. */
  setLite(lite: boolean): void;
  /** Leave the channel and end the server session. */
  stop(): Promise<void>;
  /** Leave locally only (page unmount, failed start). */
  dispose(): void;
};

/**
 * Browser publisher for the backup real-time provider (Agora). Mirrors the phone app's protocol:
 * `POST stream/agora` (join details) -> join + publish -> `POST stream/live` (turns the show live, then a
 * heartbeat every ~25 s) -> `PATCH stream/agora` (token renewal) -> `DELETE stream/agora` (stop).
 */
export function createAgoraHostTransport(opts: {
  roomId: string;
  /** Called when the connection is lost for good and a rejoin is needed. */
  onConnectionLost: (trigger: string) => void;
}): AgoraHostTransport {
  const { roomId } = opts;
  let client: IAgoraRTCClient | null = null;
  let videoTrack: ILocalVideoTrack | null = null;
  let audioTrack: ILocalAudioTrack | null = null;
  let heartbeat: number | null = null;
  let renewTimer: number | null = null;
  let disposed = false;

  async function callSession(method: "POST" | "PATCH"): Promise<AgoraHostSession> {
    const res = await fetch(streamUrl(roomId, "agora"), {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}",
    });
    const raw = (await res.json().catch(() => null)) as unknown;
    const session = parseAgoraHostSession(raw);
    if (!res.ok || !session) {
      throw new Error(agoraErrorMessage(raw, `Could not start live video (${res.status}).`));
    }
    return session;
  }

  async function confirmLiveOnce() {
    const res = await fetch(streamUrl(roomId, "live"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}",
    });
    if (!res.ok) {
      const raw = (await res.json().catch(() => null)) as unknown;
      throw new Error(agoraErrorMessage(raw, `Could not start live video (${res.status}).`));
    }
  }

  async function confirmLive() {
    let last: unknown = null;
    for (let attempt = 1; attempt <= RELAY_ATTEMPTS; attempt += 1) {
      try {
        await confirmLiveOnce();
        return;
      } catch (err) {
        last = err;
        if (attempt < RELAY_ATTEMPTS) await sleep(relayRetryDelayMs(attempt));
      }
    }
    throw last instanceof Error ? last : new Error("Could not start live video.");
  }

  function startHeartbeat() {
    if (heartbeat != null) window.clearInterval(heartbeat);
    heartbeat = window.setInterval(() => {
      void confirmLiveOnce().catch(() => undefined);
    }, HEARTBEAT_MS);
  }

  function scheduleRenew(expiresInSeconds: number) {
    if (renewTimer != null) window.clearTimeout(renewTimer);
    renewTimer = window.setTimeout(() => void renewToken(), agoraTokenRefreshDelayMs(expiresInSeconds));
  }

  async function renewToken() {
    if (disposed || !client) return;
    try {
      const session = await callSession("PATCH");
      if (disposed || !client) return;
      await client.renewToken(session.token);
      scheduleRenew(session.expiresInSeconds);
    } catch (err) {
      logIvsWeb("agora publish token renew failed", {
        roomId,
        message: err instanceof Error ? err.message : "renew_failed",
      });
    }
  }

  async function closeClient() {
    const c = client;
    client = null;
    videoTrack = null;
    audioTrack = null;
    try {
      if (c) {
        c.removeAllListeners();
        await c.unpublish().catch(() => undefined);
      }
    } catch {
      /* ignore */
    }
    // Deliberately NOT calling close() on the custom tracks: they wrap the page's own camera/mic tracks,
    // and closing could stop those, which would break the preview and a second Go Live. After unpublish +
    // leave they are inert and simply dropped.
    try {
      await c?.leave();
    } catch {
      /* ignore */
    }
  }

  async function joinAndPublish(session: AgoraHostSession, media: MediaStream, lite: boolean) {
    const AgoraRTC = (await import("agora-rtc-sdk-ng")).default;
    AgoraRTC.setLogLevel(3);
    await closeClient();
    const c = AgoraRTC.createClient({ mode: "live", codec: "h264" });
    client = c;
    await c.setClientRole("host");
    c.on("token-privilege-will-expire", () => void renewToken());
    c.on("token-privilege-did-expire", () => void renewToken());
    c.on("connection-state-change", (cur, _prev, reason) => {
      if (disposed) return;
      if (cur === "DISCONNECTED" && reason !== "LEAVE") opts.onConnectionLost(`agora_${String(reason).toLowerCase()}`);
    });
    await c.join(session.appId, session.channel, session.token, session.uid);

    const tracks: Array<ILocalVideoTrack | ILocalAudioTrack> = [];
    const vt = media.getVideoTracks()[0];
    const at = media.getAudioTracks()[0];
    if (vt) {
      videoTrack = AgoraRTC.createCustomVideoTrack({ mediaStreamTrack: vt, ...agoraEncoderConfig(lite) });
      tracks.push(videoTrack);
    }
    if (at) {
      audioTrack = AgoraRTC.createCustomAudioTrack({ mediaStreamTrack: at });
      tracks.push(audioTrack);
    }
    if (tracks.length === 0) throw new Error("No camera or microphone to publish.");
    await c.publish(tracks);
    scheduleRenew(session.expiresInSeconds);
  }

  const transport: AgoraHostTransport = {
    async start(media, lite) {
      disposed = false;
      const session = await callSession("POST");
      await joinAndPublish(session, media, lite);
      await confirmLive();
      startHeartbeat();
      logIvsWeb("agora publish live", { roomId });
    },

    async rejoin(media, lite) {
      if (disposed) return;
      const session = await callSession("PATCH");
      await joinAndPublish(session, media, lite);
      await confirmLive();
      startHeartbeat();
    },

    setLite(lite) {
      const v = videoTrack;
      if (!v) return;
      try {
        const settings = trackSize(v);
        void v
          .setEncoderConfiguration({ ...settings, ...agoraEncoderConfig(lite) })
          .catch(() => undefined);
      } catch {
        /* encoder change is best effort */
      }
    },

    async stop() {
      transport.dispose();
      try {
        const res = await fetch(streamUrl(roomId, "agora"), { method: "DELETE", credentials: "same-origin" });
        if (!res.ok) {
          const raw = (await res.json().catch(() => null)) as unknown;
          throw new Error(agoraErrorMessage(raw, "Could not end live video."));
        }
      } catch (err) {
        // The server also drops a silent host after ~90 s, so a failed DELETE is not fatal.
        logIvsWeb("agora stop error", { roomId, message: err instanceof Error ? err.message : "stop_failed" });
      }
    },

    dispose() {
      disposed = true;
      if (heartbeat != null) window.clearInterval(heartbeat);
      if (renewTimer != null) window.clearTimeout(renewTimer);
      heartbeat = null;
      renewTimer = null;
      void closeClient();
    },
  };

  return transport;
}

/** Current capture size of a custom video track (the encoder config needs explicit width/height). */
function trackSize(track: ILocalVideoTrack): { width: number; height: number } {
  const s = track.getMediaStreamTrack().getSettings();
  return { width: s.width ?? 1280, height: s.height ?? 720 };
}
