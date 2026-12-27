/**
 * Minimal multipart/form-data reader for the USPS label response (JSON metadata part, then the
 * base64 label image part, then an optional base64 receipt part). Works on the raw bytes so binary
 * safe content never goes through a lossy text decode.
 */
export type MultipartPart = {
  headers: Record<string, string>;
  body: Buffer;
};

export function boundaryFromContentType(contentType: string | null): string | null {
  if (!contentType) return null;
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

export function parseMultipart(body: Buffer, boundary: string): MultipartPart[] {
  const delimiter = Buffer.from(`--${boundary}`);
  const parts: MultipartPart[] = [];
  let pos = body.indexOf(delimiter);
  while (pos !== -1) {
    const afterDelimiter = pos + delimiter.length;
    // "--" right after the boundary marks the end of the message.
    if (body.slice(afterDelimiter, afterDelimiter + 2).toString("latin1") === "--") break;
    const next = body.indexOf(delimiter, afterDelimiter);
    if (next === -1) break;
    let chunk = body.slice(afterDelimiter, next);
    // Skip the line break after the boundary and drop the one before the next boundary.
    if (chunk.slice(0, 2).toString("latin1") === "\r\n") chunk = chunk.slice(2);
    else if (chunk.slice(0, 1).toString("latin1") === "\n") chunk = chunk.slice(1);
    if (chunk.slice(-2).toString("latin1") === "\r\n") chunk = chunk.slice(0, -2);
    else if (chunk.slice(-1).toString("latin1") === "\n") chunk = chunk.slice(0, -1);

    const crlf = chunk.indexOf(Buffer.from("\r\n\r\n"));
    const lf = chunk.indexOf(Buffer.from("\n\n"));
    let headerEnd = -1;
    let sepLen = 0;
    if (crlf !== -1 && (lf === -1 || crlf < lf)) {
      headerEnd = crlf;
      sepLen = 4;
    } else if (lf !== -1) {
      headerEnd = lf;
      sepLen = 2;
    }
    const headerText = headerEnd === -1 ? "" : chunk.slice(0, headerEnd).toString("utf8");
    const partBody = headerEnd === -1 ? chunk : chunk.slice(headerEnd + sepLen);
    const headers: Record<string, string> = {};
    for (const line of headerText.split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx > 0) headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
    }
    parts.push({ headers, body: partBody });
    pos = next;
  }
  return parts;
}
