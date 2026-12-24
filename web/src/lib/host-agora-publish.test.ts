import { describe, expect, it } from "vitest";
import {
  agoraEncoderConfig,
  agoraErrorMessage,
  agoraTokenRefreshDelayMs,
  parseAgoraHostSession,
  parseHostPublisher,
  relayRetryDelayMs,
} from "@/lib/host-agora-publish";

describe("parseHostPublisher", () => {
  it("uses Agora only when the server says so and gives an app id", () => {
    expect(parseHostPublisher({ ok: true, publisher: "agora", agoraAppId: " abc " })).toBe("agora");
    expect(parseHostPublisher({ ok: true, publisher: "agora", agoraAppId: null })).toBe("aws_ivs");
    expect(parseHostPublisher({ ok: true, publisher: "aws_ivs" })).toBe("aws_ivs");
    expect(parseHostPublisher(null)).toBe("aws_ivs");
    expect(parseHostPublisher("x")).toBe("aws_ivs");
  });
});

describe("parseAgoraHostSession", () => {
  const good = { appId: "a", channel: "c", token: "t", uid: 7, expiresInSeconds: 43200 };
  it("reads a complete session", () => {
    expect(parseAgoraHostSession({ ok: true, agora: good })).toEqual(good);
  });
  it("rejects incomplete ones", () => {
    expect(parseAgoraHostSession({ agora: { ...good, token: "" } })).toBeNull();
    expect(parseAgoraHostSession({ agora: { ...good, uid: 0 } })).toBeNull();
    expect(parseAgoraHostSession({})).toBeNull();
    expect(parseAgoraHostSession(undefined)).toBeNull();
  });
});

describe("timing and encoder helpers", () => {
  it("refreshes the token an hour early but never sooner than a minute", () => {
    expect(agoraTokenRefreshDelayMs(12 * 3600)).toBe(11 * 3600 * 1000);
    expect(agoraTokenRefreshDelayMs(30)).toBe(60_000);
    expect(agoraTokenRefreshDelayMs(0)).toBe(11 * 3600 * 1000);
  });
  it("backs off the live-confirm retries", () => {
    expect([1, 2, 3].map(relayRetryDelayMs)).toEqual([1500, 3000, 4500]);
  });
  it("caps bitrate and frame rate harder in Lite mode", () => {
    expect(agoraEncoderConfig(true)).toEqual({ frameRate: 15, bitrateMin: 300, bitrateMax: 700 });
    expect(agoraEncoderConfig(false).bitrateMax).toBe(2500);
  });
  it("prefers the server's error text", () => {
    expect(agoraErrorMessage({ error: " nope " }, "fallback")).toBe("nope");
    expect(agoraErrorMessage({}, "fallback")).toBe("fallback");
  });
});
