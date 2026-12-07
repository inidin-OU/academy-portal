// HTTP attachment filenames for download routes that accept international names.

/** Builds download headers with a quoted ASCII fallback and the full UTF-8 filename. */
export function attachmentDisposition(filename: string): string {
  const name = Buffer.from(filename, "utf8").toString("utf8");
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
