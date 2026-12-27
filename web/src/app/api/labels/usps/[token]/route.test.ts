import { beforeEach, describe, expect, it, vi } from "vitest";

const load = vi.fn();
vi.mock("@/lib/usps/label-storage", () => ({ loadUspsLabelFileByToken: (...a: unknown[]) => load(...a) }));

import { GET } from "./route";

const ctx = (token: string) => ({ params: Promise.resolve({ token }) });

beforeEach(() => {
  load.mockReset();
});

describe("GET /api/labels/usps/[token]", () => {
  it("serves the stored label inline", async () => {
    load.mockResolvedValueOnce({ contentType: "application/pdf", data: Buffer.from("%PDF-1.4"), canceled: false });
    const res = await GET(new Request("https://x.test/"), ctx("a".repeat(64)));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe("inline");
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("%PDF-1.4");
  });
  it("404s for an unknown token", async () => {
    load.mockResolvedValueOnce(null);
    expect((await GET(new Request("https://x.test/"), ctx("nope"))).status).toBe(404);
  });
  it("410s once the label is canceled", async () => {
    load.mockResolvedValueOnce({ contentType: "application/pdf", data: Buffer.from("x"), canceled: true });
    expect((await GET(new Request("https://x.test/"), ctx("a".repeat(64)))).status).toBe(410);
  });
});
