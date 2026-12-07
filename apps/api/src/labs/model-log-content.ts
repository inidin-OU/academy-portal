// Keep the newest part of a lab conversation within its sealed UTF-8 byte budget.
type Content = { request: unknown; response: unknown };
type Fields = Record<string, unknown>;

/** Maximum plaintext JSON bytes passed to either project keyring for a lab call. */
export const MAX_LAB_LOG_BYTES = 1_000_000;

const fieldsOf = (value: unknown): Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Fields) : {};
const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? "null");

/** The size and a short excerpt identify a value that was too large to keep in full. */
function abbreviated(value: unknown, json: string, originalBytes: number): Fields {
  const { role, content, choices } = fieldsOf(value);
  const reply = Array.isArray(choices) ? fieldsOf(fieldsOf(choices[0]).message).content : undefined;
  const excerpt = typeof content === "string" ? content : typeof reply === "string" ? reply : json;
  const preview = excerpt.slice(0, 240);
  return typeof role === "string"
    ? { truncated: true, originalBytes, role: role.slice(0, 24), content: preview }
    : { truncated: true, originalBytes, preview };
}

/** A field's byte saving is computed once, independently of all the other fields. */
function candidate(value: unknown, replace: (summary: Fields) => void) {
  const json = JSON.stringify(value) ?? "null";
  const bytes = Buffer.byteLength(json);
  const summary = abbreviated(value, json, bytes);
  return { saving: bytes - bytesOf(summary), shorten: () => replace(summary) };
}

/** Keeps the newest messages that fit. Oversized individual values get explicit summaries while call metadata stays separate. */
export function boundedLabContent(content: Content): Content {
  if (bytesOf(content) <= MAX_LAB_LOG_BYTES) return content;
  const { messages: all, ...fields } = fieldsOf(content.request);
  const messages = Array.isArray(all) ? all : [];
  const newest: unknown[] = messages.slice(-1);
  const request: Fields = { ...fields, messages: newest, dropped: messages.length - newest.length, truncated: true };
  const result = { request, response: content.response };
  let bytes = bytesOf(result);
  if (bytes > MAX_LAB_LOG_BYTES) {
    const parts = [
      candidate(result.response, (summary) => {
        result.response = summary;
      }),
    ];
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && key !== "dropped" && key !== "truncated")
        parts.push(
          candidate(value, (summary) => {
            request[key] = summary;
          }),
        );
    }
    if (newest.length)
      parts.push(
        candidate(newest[0], (summary) => {
          newest[0] = summary;
        }),
      );
    for (const part of parts.sort((a, b) => b.saving - a.saving)) {
      if (bytes <= MAX_LAB_LOG_BYTES || part.saving <= 0) break;
      part.shorten();
      bytes -= part.saving;
    }
  }
  // Reserve the original dropped count's digits. Its actual count can only take fewer bytes.
  for (let i = messages.length - 2; i >= 0; i--) {
    const extra = bytesOf(messages[i]) + 1;
    if (bytes + extra > MAX_LAB_LOG_BYTES) break;
    bytes += extra;
    newest.push(messages[i]);
  }
  newest.reverse();
  request.dropped = messages.length - newest.length;
  // Check the final encoding, including every field name and marker, before sending it to the keyring.
  if (bytesOf(result) <= MAX_LAB_LOG_BYTES) return result;
  return {
    request: { messages: [], dropped: messages.length, truncated: true, originalBytes: bytesOf(content.request) },
    response: { truncated: true, originalBytes: bytesOf(content.response) },
  };
}
