import { beforeEach, describe, expect, it, vi } from "vitest";

const sync = vi.fn();
vi.mock("@/services/shipping/usps-tracking-sync", () => ({ syncUspsTracking: (...a: unknown[]) => sync(...a) }));
vi.mock("@/lib/cron-anomaly-alert", () => ({ reportCronAnomaly: vi.fn() }));

import { POST } from "./route";

const req = (auth?: string) => new Request("https://x.test/api/cron/usps-tracking", { method: "POST", headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  sync.mockReset();
  process.env.CRON_SECRET = "s3cret";
});

describe("POST /api/cron/usps-tracking", () => {
  it("rejects calls without the secret", async () => {
    expect((await POST(req())).status).toBe(401);
    expect((await POST(req("Bearer nope"))).status).toBe(401);
    expect(sync).not.toHaveBeenCalled();
  });
  it("runs the sync with the secret", async () => {
    sync.mockResolvedValueOnce({ checked: 2, updated: 1, delivered: 0, notFound: 1, errors: 0 });
    const res = await POST(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect((await res.json()).report.checked).toBe(2);
  });
  it("returns 500 when the sync throws", async () => {
    sync.mockRejectedValueOnce(new Error("db"));
    expect((await POST(req("Bearer s3cret"))).status).toBe(500);
  });
});
