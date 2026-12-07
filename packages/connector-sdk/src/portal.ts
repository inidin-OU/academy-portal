import { createReadStream } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { Readable } from "node:stream";

/** A file up to this size goes in one request; a larger one in parts (portal ADR 0475). */
export const SINGLE_UPLOAD_BYTES = 32 * 1024 * 1024;
/** How often one part is tried before the upload gives up (it goes on from there on the next sync). */
const PART_ATTEMPTS = 6;

interface PartsState {
  size: number;
  received: number;
  partBytes: number;
}

/** How a connector signs in: its own token, or the portal's connector host for a hosted connector. */
export type Auth = { token: string } | { hostSecret: string; connectorId: string };

export class PortalError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
  get transient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

/** The portal's data API, with retries for what is worth retrying. */
export class PortalClient {
  readonly url: string;

  constructor(
    url: string,
    private readonly auth: Auth,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.url = url.replace(/\/$/, "");
  }

  headers(): Record<string, string> {
    return "token" in this.auth
      ? { authorization: `Bearer ${this.auth.token}` }
      : { authorization: `Bearer ${this.auth.hostSecret}`, "x-connector-id": this.auth.connectorId };
  }

  channelUrl(path: string): string {
    return `${this.url.replace(/^http/, "ws")}${path}`;
  }

  async json<T>(method: "GET" | "POST" | "PUT", path: string, body?: unknown, attempts = 4): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await this.once<T>(
          method,
          path,
          body === undefined ? undefined : JSON.stringify(body),
          "application/json",
        );
      } catch (err) {
        if (!(err instanceof PortalError) || !err.transient || i >= attempts) throw err;
        await sleep(Math.min(30_000, 1000 * 2 ** i));
      }
    }
  }

  /**
   * Sends a file from disk (portal ADR 0475): up to SINGLE_UPLOAD_BYTES in one request, tried again
   * like JSON; larger ones in parts, announced with size and SHA-256 at `partsPath`, each part sent
   * again with backoff when it fails, and after a stop going on from where the portal stands.
   */
  async uploadFile<T>(
    contentPath: string,
    partsPath: string,
    file: { path: string; size: number; sha256: string },
    contentType: string,
  ): Promise<T> {
    if (file.size <= SINGLE_UPLOAD_BYTES)
      return this.retried(() => this.once<T>("PUT", contentPath, stream(file.path, 0, file.size), contentType));
    let { parts } = await this.json<{ parts: PartsState }>("POST", partsPath, { size: file.size, sha256: file.sha256 });
    for (let failed = 0; ;) {
      const end = Math.min(file.size, parts.received + parts.partBytes);
      try {
        const sent = await this.once<{ parts: PartsState & { done: boolean } } & T>(
          "PUT",
          `${partsPath}?offset=${parts.received}`,
          stream(file.path, parts.received, end),
          "application/octet-stream",
        );
        if (sent.parts.done) return sent;
        parts = sent.parts;
        failed = 0;
      } catch (err) {
        if (!(err instanceof PortalError)) throw err;
        // Where the portal stands, after a part it may or may not have taken.
        if (err.code === "offset_mismatch" || err.transient) {
          if (++failed >= PART_ATTEMPTS) throw err;
          await sleep(Math.min(30_000, 1000 * 2 ** failed));
          parts = (await this.json<{ parts: PartsState }>("GET", partsPath)).parts;
          continue;
        }
        throw err;
      }
    }
  }

  private async retried<T>(send: () => Promise<T>, attempts = 4): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await send();
      } catch (err) {
        if (!(err instanceof PortalError) || !err.transient || i >= attempts) throw err;
        await sleep(Math.min(30_000, 1000 * 2 ** i));
      }
    }
  }

  /** Sends a file or a body built once (no retry: a stream can't be sent twice). */
  async upload<T>(path: string, body: Readable | Buffer, contentType: string): Promise<T> {
    const payload = Buffer.isBuffer(body) ? new Uint8Array(body) : (Readable.toWeb(body) as ReadableStream);
    return this.once<T>("PUT", path, payload, contentType);
  }

  private async once<T>(method: string, path: string, body: BodyInit | undefined, contentType: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.url}${path}`, {
        method,
        headers: { ...this.headers(), ...(body !== undefined ? { "content-type": contentType } : {}) },
        body,
        // Streams go out as they are read.
        ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
        signal: AbortSignal.timeout(10 * 60_000),
      } as RequestInit);
    } catch (err) {
      throw new PortalError(
        0,
        "unreachable",
        `the portal could not be reached: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const text = await res.text();
    if (!res.ok) {
      let code = "error";
      let message = text.slice(0, 300);
      try {
        const b = JSON.parse(text) as { error?: string; message?: string };
        code = b.error ?? code;
        message = b.message ?? message;
      } catch {
        // not JSON
      }
      throw new PortalError(res.status, code, message);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }
}

/** Bytes `from` up to `to` of a file, as a body that streams (made anew for every attempt). */
function stream(path: string, from: number, to: number): ReadableStream {
  const bytes = to > from ? createReadStream(path, { start: from, end: to - 1 }) : Readable.from([]);
  return Readable.toWeb(bytes) as ReadableStream;
}
