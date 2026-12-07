import { connect, type Socket } from "node:net";

/**
 * The malware scanner (ADR 0394): ClamAV's clamd on this server, spoken to over its INSTREAM
 * protocol. The file's bytes are streamed to it in chunks and never written anywhere. `address` is
 * a socket path (production: /run/clamd.scan/clamd.sock) or tcp://host:port (tests).
 */

/** `limit`: the file is past what the scanner reads (size, depth, unpacking), so it isn't known to be clean either. */
export type ScanResult = { clean: true } | { clean: false; signature: string; limit: boolean };

/** clamd didn't answer, or answered something that isn't a verdict: the file must wait. */
export class ScannerUnavailable extends Error {}

const CHUNK = 64 * 1024;

export class ClamdScanner {
  constructor(private readonly opts: { address: string; timeoutMs?: number }) {}

  private open(): Socket {
    const tcp = /^tcp:\/\/([^:/]+):(\d+)$/.exec(this.opts.address);
    return tcp ? connect({ host: tcp[1]!, port: Number(tcp[2]) }) : connect({ path: this.opts.address });
  }

  async scan(data: Buffer): Promise<ScanResult> {
    return this.send(async (write) => {
      for (let i = 0; i < data.length; i += CHUNK) await write(data.subarray(i, i + CHUNK));
    });
  }

  /** Streams a file to the scanner as it is read (a stored upload), never holding it whole in memory. */
  async scanStream(body: AsyncIterable<Buffer | Uint8Array | string>): Promise<ScanResult> {
    return this.send(async (write) => {
      for await (const chunk of body) {
        const b = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
        for (let i = 0; i < b.length; i += CHUNK) await write(b.subarray(i, i + CHUNK));
      }
    });
  }

  private async send(feed: (write: (part: Buffer) => Promise<void>) => Promise<void>): Promise<ScanResult> {
    const reply = await new Promise<string>((resolve, reject) => {
      const socket = this.open();
      const parts: Buffer[] = [];
      const timer = setTimeout(
        () => socket.destroy(new ScannerUnavailable("the malware scanner took too long")),
        this.opts.timeoutMs ?? 120_000,
      );
      socket.on("error", (err) => {
        clearTimeout(timer);
        reject(
          err instanceof ScannerUnavailable
            ? err
            : new ScannerUnavailable(`the malware scanner can't be reached: ${err.message}`),
        );
      });
      socket.on("data", (chunk: Buffer) => parts.push(chunk));
      socket.on("end", () => {
        clearTimeout(timer);
        resolve(Buffer.concat(parts).toString("utf8").replace(/\0/g, "").trim());
      });
      socket.on("connect", () => {
        socket.write("zINSTREAM\0");
        // Each chunk with its length; it waits while the socket's buffer is full, so a big file streams.
        // clamd may answer and close early (a size limit): then the rest isn't read at all.
        let closed = false;
        socket.once("close", () => (closed = true));
        const write = (part: Buffer) =>
          new Promise<void>((ok, stop) => {
            if (closed || socket.destroyed) return stop(new Error("the scanner closed the stream"));
            const size = Buffer.alloc(4);
            size.writeUInt32BE(part.length, 0);
            socket.write(size);
            if (socket.write(part)) return ok();
            socket.once("drain", () => ok());
            socket.once("close", () => stop(new Error("the scanner closed the stream")));
          });
        feed(write).then(
          () => socket.end(Buffer.alloc(4)),
          (err: unknown) => socket.destroy(err instanceof Error ? err : new Error(String(err))),
        );
      });
    });
    return verdict(reply);
  }
}

/** clamd's answer: "stream: OK", "stream: <signature> FOUND", or an error such as a size limit. */
export function verdict(reply: string): ScanResult {
  if (/^stream: OK$/.test(reply)) return { clean: true };
  const found = /^stream: (.+) FOUND$/.exec(reply);
  if (found)
    return {
      clean: false,
      signature: found[1]!.slice(0, 200),
      limit: found[1]!.startsWith("Heuristics.Limits.Exceeded"),
    };
  if (/size limit exceeded/i.test(reply)) return { clean: false, signature: "INSTREAM size limit", limit: true };
  // Any other error: no verdict, so no reading.
  throw new ScannerUnavailable(`the malware scanner gave no verdict: ${reply.slice(0, 200)}`);
}
