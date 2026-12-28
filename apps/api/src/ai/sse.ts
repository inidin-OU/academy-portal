// Server-sent events from AI providers: the `data:` payloads of a streamed answer, and a failed answer as an error.
import { unreadBody } from "../logging/ignored.js";
/** Reads a server-sent-events response body and yields each `data:` payload (as text). */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: RegExpMatchArray | null;
    while ((sep = buffer.match(/\r?\n\r?\n/))) {
      const frame = buffer.slice(0, sep.index);
      buffer = buffer.slice(sep.index! + sep[0].length);
      const data = frame
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data) yield data;
    }
  }
  const tail = buffer.trim();
  if (tail.startsWith("data:")) yield tail.slice(5).trim();
}

/** Turns a failed provider response into an error that names the provider and status. */
export async function providerError(provider: string, res: Response): Promise<Error> {
  const body = await res.text().catch(unreadBody("ai.provider", ""));
  let message = body.slice(0, 500);
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    message = (typeof parsed.error === "string" ? parsed.error : parsed.error?.message) ?? parsed.message ?? message;
  } catch {
    /* not JSON: the start of the body is the message */
  }
  return Object.assign(new Error(`${provider} request failed (${res.status}): ${message}`), { status: res.status });
}
