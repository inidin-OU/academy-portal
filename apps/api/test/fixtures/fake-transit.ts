import { createPrivateKey, createPublicKey, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A stand-in for a KMS's transit engine (OpenBao, Vault) in tests: it holds a P-256 key, answers
 * `GET keys/<name>` and `POST sign/<name>`, and signs the digest it is sent, as the real one does
 * with `prehashed`. Node's crypto can't sign a ready digest with an EC key, so the few lines of
 * ECDSA are here; fine for a test key, never for a real one (not constant time).
 */
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const A = P - 3n;
const G: Point = [
  0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n,
  0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n,
];
type Point = [bigint, bigint] | null;

const mod = (a: bigint, m: bigint) => ((a % m) + m) % m;
function inverse(a: bigint, m: bigint): bigint {
  let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n];
  while (r1) {
    const q = r0 / r1;
    [r0, r1, s0, s1] = [r1, r0 - q * r1, s1, s0 - q * s1];
  }
  return mod(s0, m);
}
function add(p: Point, q: Point): Point {
  if (!p) return q;
  if (!q) return p;
  if (p[0] === q[0] && mod(p[1] + q[1], P) === 0n) return null;
  const l =
    p[0] === q[0]
      ? mod((3n * p[0] * p[0] + A) * inverse(2n * p[1], P), P)
      : mod((q[1] - p[1]) * inverse(q[0] - p[0], P), P);
  const x = mod(l * l - p[0] - q[0], P);
  return [x, mod(l * (p[0] - x) - p[1], P)];
}
function multiply(k: bigint, p: Point): Point {
  let out: Point = null;
  for (let base = p; k > 0n; k >>= 1n, base = add(base, base)) if (k & 1n) out = add(out, base);
  return out;
}
export const hex = (b: Buffer) => BigInt(`0x${b.toString("hex") || "0"}`);
const bytes32 = (n: bigint) => Buffer.from(n.toString(16).padStart(64, "0"), "hex");

/** r and s over a 32-byte digest. */
export function ecdsa(d: bigint, digest: Buffer): Buffer {
  for (;;) {
    const k = mod(hex(randomBytes(40)), N - 1n) + 1n;
    const r = mod(multiply(k, G)![0], N);
    const s = mod(inverse(k, N) * (hex(digest) + r * d), N);
    if (r && s) return Buffer.concat([bytes32(r), bytes32(s)]);
  }
}

export interface FakeTransit {
  addr: string;
  /** What the key says of itself; a test changes it (exportable, more versions, the chains). */
  key: { type: string; exportable: boolean; allow_plaintext_backup: boolean; chains: Record<number, string> };
  /** Every signing request as it came. */
  signed: {
    input: string;
    prehashed: unknown;
    marshaling_algorithm: unknown;
    key_version: unknown;
    token: string | undefined;
  }[];
  /** Answer 503 to everything, as a sealed or stopped KMS does. */
  down: boolean;
  /** Answer 500 to signing only: the key can be read, a signature can not be had. */
  failSigning: boolean;
  close(): Promise<void>;
}

export async function fakeTransit(opts: {
  keyPem: string;
  chain: string;
  token: string;
  name?: string;
  socketPath?: string;
}): Promise<FakeTransit> {
  const d = hex(Buffer.from(createPrivateKey(opts.keyPem).export({ format: "jwk" }).d!, "base64url"));
  // The transit engine gives each version's public key with it, as PEM.
  const publicKey = createPublicKey(opts.keyPem).export({ type: "spki", format: "pem" }).toString();
  const name = opts.name ?? "c2pa-claim-signing";
  const state: Omit<FakeTransit, "addr" | "close"> = {
    key: { type: "ecdsa-p256", exportable: false, allow_plaintext_backup: false, chains: { 1: opts.chain } },
    signed: [],
    down: false,
    failSigning: false,
  };
  const server: Server = createServer((req, res) => {
    const answer = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => {
      if (state.down) return answer(503, { errors: ["Vault is sealed"] });
      if (req.headers["x-vault-token"] !== opts.token) return answer(403, { errors: ["permission denied"] });
      if (req.method === "GET" && req.url === `/v1/transit/keys/${name}`) {
        const keys = Object.fromEntries(
          Object.entries(state.key.chains).map(([v, chain]) => [
            v,
            { certificate_chain: chain, name: "P-256", public_key: publicKey },
          ]),
        );
        return answer(200, {
          data: {
            type: state.key.type,
            exportable: state.key.exportable,
            allow_plaintext_backup: state.key.allow_plaintext_backup,
            latest_version: Object.keys(keys).length,
            keys,
          },
        });
      }
      if (req.method === "POST" && req.url === `/v1/transit/sign/${name}`) {
        if (state.failSigning) return answer(500, { errors: ["internal error"] });
        const body = JSON.parse(Buffer.concat(parts).toString("utf8")) as {
          input: string;
          prehashed?: unknown;
          marshaling_algorithm?: unknown;
          key_version?: unknown;
        };
        state.signed.push({
          input: body.input,
          prehashed: body.prehashed,
          marshaling_algorithm: body.marshaling_algorithm,
          key_version: body.key_version,
          token: req.headers["x-vault-token"] as string | undefined,
        });
        const digest = Buffer.from(body.input, "base64");
        if (body.prehashed !== true || body.marshaling_algorithm !== "jws" || digest.length !== 32)
          return answer(400, { errors: ["this stand-in signs a 32-byte digest, prehashed, as jws"] });
        return answer(200, {
          data: {
            key_version: body.key_version,
            signature: `vault:v${String(body.key_version)}:${ecdsa(d, digest).toString("base64url")}`,
          },
        });
      }
      answer(404, { errors: ["no handler for route"] });
    });
  });
  await new Promise<void>((r) =>
    opts.socketPath ? server.listen(opts.socketPath, r) : server.listen(0, "127.0.0.1", r),
  );
  return Object.assign(state, {
    addr: opts.socketPath ? `unix:${opts.socketPath}` : `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  });
}
