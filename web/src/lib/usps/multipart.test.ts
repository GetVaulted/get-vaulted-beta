import { describe, expect, it } from "vitest";
import { boundaryFromContentType, parseMultipart } from "./multipart";

describe("usps multipart", () => {
  it("reads the boundary from the content type", () => {
    expect(boundaryFromContentType('multipart/form-data; boundary="abc123"')).toBe("abc123");
    expect(boundaryFromContentType("multipart/form-data; boundary=xyz")).toBe("xyz");
    expect(boundaryFromContentType("application/json")).toBeNull();
    expect(boundaryFromContentType(null)).toBeNull();
  });

  it("splits metadata, label and receipt parts", () => {
    const b = "BOUND";
    const meta = JSON.stringify({ labelMetadata: { trackingNumber: "9400", postage: 4.5 } });
    const body = Buffer.from(
      [
        `--${b}`,
        "Content-Type: application/json",
        "",
        meta,
        `--${b}`,
        "Content-Type: application/pdf",
        'Content-Disposition: form-data; name="labelImage"; filename="label.pdf"',
        "",
        "UERGREFUQQ==",
        `--${b}`,
        "Content-Type: application/pdf",
        "",
        "UkVDRUlQVA==",
        `--${b}--`,
        "",
      ].join("\r\n"),
    );
    const parts = parseMultipart(body, b);
    expect(parts).toHaveLength(3);
    expect(JSON.parse(parts[0].body.toString())).toEqual(JSON.parse(meta));
    expect(parts[1].headers["content-type"]).toBe("application/pdf");
    expect(Buffer.from(parts[1].body.toString(), "base64").toString()).toBe("PDFDATA");
    expect(Buffer.from(parts[2].body.toString(), "base64").toString()).toBe("RECEIPT");
  });
});
