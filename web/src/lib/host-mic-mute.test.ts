import { describe, expect, it } from "vitest";
import { applyMicMute, applyPause, applyResume } from "@/lib/host-mic-mute";

function stream() {
  const a = { enabled: true };
  const v = { enabled: true };
  return { a, v, s: { getAudioTracks: () => [a], getVideoTracks: () => [v] } };
}

describe("host mic mute", () => {
  it("mutes audio without touching video", () => {
    const { a, v, s } = stream();
    applyMicMute(s, true);
    expect([a.enabled, v.enabled]).toEqual([false, true]);
    applyMicMute(s, false);
    expect(a.enabled).toBe(true);
  });

  it("pause turns everything off", () => {
    const { a, v, s } = stream();
    applyPause(s);
    expect([a.enabled, v.enabled]).toEqual([false, false]);
  });

  it("resume keeps a muted mic muted", () => {
    const { a, v, s } = stream();
    applyMicMute(s, true);
    applyPause(s);
    applyResume(s, true);
    expect([a.enabled, v.enabled]).toEqual([false, true]);
  });

  it("resume turns the mic back on when not muted", () => {
    const { a, v, s } = stream();
    applyPause(s);
    applyResume(s, false);
    expect([a.enabled, v.enabled]).toEqual([true, true]);
  });

  it("tolerates no stream", () => {
    expect(() => applyMicMute(null, true)).not.toThrow();
    expect(() => applyPause(undefined)).not.toThrow();
  });
});
