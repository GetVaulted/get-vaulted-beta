import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const handlers: Record<string, (...a: unknown[]) => void> = {};

const fakeClient = {
  setClientRole: vi.fn(async (r: string) => void calls.push(`role:${r}`)),
  on: vi.fn((ev: string, fn: (...a: unknown[]) => void) => void (handlers[ev] = fn)),
  removeAllListeners: vi.fn(),
  join: vi.fn(async (...a: unknown[]) => void calls.push(`join:${String(a[1])}:${String(a[3])}`)),
  publish: vi.fn(async (t: unknown[]) => void calls.push(`publish:${t.length}`)),
  unpublish: vi.fn(async () => void calls.push("unpublish")),
  leave: vi.fn(async () => void calls.push("leave")),
  renewToken: vi.fn(async () => undefined),
};
const track = { setEncoderConfiguration: vi.fn(async () => undefined), getMediaStreamTrack: () => ({ getSettings: () => ({ width: 720, height: 1280 }) }) };

vi.mock("agora-rtc-sdk-ng", () => ({
  default: {
    setLogLevel: vi.fn(),
    createClient: vi.fn(() => fakeClient),
    createCustomVideoTrack: vi.fn((c: { bitrateMax: number }) => {
      calls.push(`video:${c.bitrateMax}`);
      return track;
    }),
    createCustomAudioTrack: vi.fn(() => {
      calls.push("audio");
      return {};
    }),
  },
}));

import { createAgoraHostTransport, fetchHostPublisher } from "@/hooks/hostAgoraTransport";

const session = { ok: true, agora: { appId: "app", channel: "room-1", uid: 42, token: "tok", expiresInSeconds: 43200 } };
const media = { getVideoTracks: () => [{}], getAudioTracks: () => [{}] } as unknown as MediaStream;

function mockFetch(overrides: Record<string, () => { ok: boolean; status?: number; body: unknown }> = {}) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const key = `${method} ${url.split("/stream/")[1]}`;
    calls.push(`fetch:${key}`);
    const r = overrides[key]?.() ?? (key === "POST agora" || key === "PATCH agora" ? { ok: true, body: session } : { ok: true, body: { ok: true } });
    return { ok: r.ok, status: r.status ?? (r.ok ? 200 : 500), json: async () => r.body } as unknown as Response;
  });
  vi.stubGlobal("fetch", f);
  return f;
}

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("fetchHostPublisher", () => {
  it("returns agora when the server says so", async () => {
    mockFetch({ "GET publisher": () => ({ ok: true, body: { ok: true, publisher: "agora", agoraAppId: "app" } }) });
    expect(await fetchHostPublisher("room-1")).toBe("agora");
  });
  it("falls back to AWS on any failure", async () => {
    mockFetch({ "GET publisher": () => ({ ok: false, body: {} }) });
    expect(await fetchHostPublisher("room-1")).toBe("aws_ivs");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await fetchHostPublisher("room-1")).toBe("aws_ivs");
  });
});

describe("createAgoraHostTransport", () => {
  it("starts in the phone app's order: session, join as host, publish, confirm live", async () => {
    mockFetch();
    const t = createAgoraHostTransport({ roomId: "room-1", onConnectionLost: vi.fn() });
    await t.start(media, false);
    expect(calls.filter((c) => c !== "unpublish")).toEqual([
      "fetch:POST agora",
      "role:host",
      "join:room-1:42",
      "video:2500",
      "audio",
      "publish:2",
      "fetch:POST live",
    ]);
    t.dispose();
  });

  it("uses the Lite encoder cap", async () => {
    mockFetch();
    const t = createAgoraHostTransport({ roomId: "room-1", onConnectionLost: vi.fn() });
    await t.start(media, true);
    expect(calls).toContain("video:700");
    t.dispose();
  });

  it("surfaces the server's refusal when the room is not on the backup provider", async () => {
    mockFetch({ "POST agora": () => ({ ok: false, status: 409, body: { error: "Backup live video is not active for this room." } }) });
    const t = createAgoraHostTransport({ roomId: "room-1", onConnectionLost: vi.fn() });
    await expect(t.start(media, false)).rejects.toThrow("Backup live video is not active");
    expect(calls).not.toContain("role:host");
  });

  it("reports a hard disconnect but not a deliberate leave", async () => {
    mockFetch();
    const lost = vi.fn();
    const t = createAgoraHostTransport({ roomId: "room-1", onConnectionLost: lost });
    await t.start(media, false);
    handlers["connection-state-change"]("DISCONNECTED", "CONNECTED", "LEAVE");
    expect(lost).not.toHaveBeenCalled();
    handlers["connection-state-change"]("DISCONNECTED", "CONNECTED", "NETWORK_ERROR");
    expect(lost).toHaveBeenCalledWith("agora_network_error");
    t.dispose();
  });

  it("rejoin uses a fresh token (PATCH) and confirms live again", async () => {
    mockFetch();
    const t = createAgoraHostTransport({ roomId: "room-1", onConnectionLost: vi.fn() });
    await t.start(media, false);
    calls.length = 0;
    await t.rejoin(media, false);
    expect(calls[0]).toBe("fetch:PATCH agora");
    expect(calls).toContain("fetch:POST live");
    t.dispose();
  });

  it("stop leaves the channel and ends the server session", async () => {
    mockFetch();
    const t = createAgoraHostTransport({ roomId: "room-1", onConnectionLost: vi.fn() });
    await t.start(media, false);
    calls.length = 0;
    await t.stop();
    expect(calls).toContain("leave");
    expect(calls).toContain("fetch:DELETE agora");
  });

  it("does not throw if ending the server session fails", async () => {
    mockFetch({ "DELETE agora": () => ({ ok: false, status: 500, body: { error: "x" } }) });
    const t = createAgoraHostTransport({ roomId: "room-1", onConnectionLost: vi.fn() });
    await t.start(media, false);
    await expect(t.stop()).resolves.toBeUndefined();
  });
});
