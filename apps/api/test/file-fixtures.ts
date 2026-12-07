import { createServer as createNetServer, type AddressInfo } from "node:net";
import { deflateSync } from "node:zlib";

/** Small files for the knowledge file checks (ADR 0393, 0394): built byte by byte, nothing in them runs. */

/** A zip as Office writes it, stored (not compressed); sizes in the directory can be made up for bombs. */
export function zip(entries: { name: string; data?: Buffer; size?: number; compressed?: number }[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const data = e.data ?? Buffer.alloc(0);
    const name = Buffer.from(e.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(e.compressed ?? data.length, 18);
    local.writeUInt32LE(e.size ?? data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt32LE(e.compressed ?? data.length, 20);
    dir.writeUInt32LE(e.size ?? data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/** A PNG's signature and header with the given size (enough for the check; no pixels). */
export function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

/** A PDF with the given objects' text and, optionally, one object stream compressed with Flate. */
export function pdf(plain: string, compressed?: string): Buffer {
  const parts: Buffer[] = [Buffer.from(`%PDF-1.7\n1 0 obj\n${plain}\nendobj\n`, "latin1")];
  if (compressed !== undefined) {
    const body = deflateSync(Buffer.from(compressed, "latin1"));
    parts.push(
      Buffer.from(`2 0 obj\n<< /Type /ObjStm /Filter /FlateDecode /Length ${body.length} >>\nstream\n`, "latin1"),
      body,
      Buffer.from("\nendstream\nendobj\n", "latin1"),
    );
  }
  parts.push(Buffer.from("trailer\n<< /Root 1 0 R >>\n%%EOF\n", "latin1"));
  return Buffer.concat(parts);
}

/** The EICAR test string: every malware scanner reports it, and it does nothing. */
// Put together at run time, so scanners on developers' machines leave this source file alone.
export const EICAR = ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR", "STANDARD", "ANTIVIRUS", "TEST", "FILE!$H+H*"].join("-");

/**
 * A stand-in for clamd's INSTREAM protocol on a TCP port: reports EICAR, passes the rest, and,
 * while `down` is set, hangs up without a verdict. Answers the address for CLAMD_SOCKET.
 */
export function fakeClamd(): {
  start: () => Promise<string>;
  stop: () => void;
  state: { down: boolean; scanned: number };
} {
  const state = { down: false, scanned: 0 };
  const server = createNetServer((socket) => {
    if (state.down) return socket.destroy();
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      const command = "zINSTREAM\0";
      if (buf.length < command.length) return;
      // Walk the chunks: a 4-byte length, its bytes; a zero length ends the stream.
      let p = command.length;
      const data: Buffer[] = [];
      while (p + 4 <= buf.length) {
        const n = buf.readUInt32BE(p);
        if (n === 0) {
          state.scanned++;
          const all = Buffer.concat(data).toString("latin1");
          socket.end(
            all.includes("EICAR-STANDARD-ANTIVIRUS-TEST-FILE")
              ? "stream: Eicar-Test-Signature FOUND\0"
              : "stream: OK\0",
          );
          return;
        }
        if (p + 4 + n > buf.length) return;
        data.push(buf.subarray(p + 4, p + 4 + n));
        p += 4 + n;
      }
    });
  });
  return {
    state,
    start: () =>
      new Promise((resolve) =>
        server.listen(0, "127.0.0.1", () => resolve(`tcp://127.0.0.1:${(server.address() as AddressInfo).port}`)),
      ),
    stop: () => server.close(),
  };
}

/** A WAV of silence, `seconds` long, 16 kHz mono 16-bit: ffmpeg reads it as sound (ADR 0399). */
export function wav(seconds: number): Buffer {
  const samples = 16_000 * seconds;
  const b = Buffer.alloc(44 + samples * 2);
  b.write("RIFF", 0, "latin1");
  b.writeUInt32LE(36 + samples * 2, 4);
  b.write("WAVEfmt ", 8, "latin1");
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16_000, 24);
  b.writeUInt32LE(32_000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36, "latin1");
  b.writeUInt32LE(samples * 2, 40);
  return b;
}
