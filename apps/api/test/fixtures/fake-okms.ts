import { createPrivateKey, createPublicKey } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ecdsa, hex } from "./fake-transit.js";

/**
 * A stand-in for OVHcloud's Key Management Service in tests, after its published API definition
 * (ovh/okms-sdk-go, swagger.yaml): `GET /api/{okmsId}/v1/servicekey/{keyId}?format=jwk` and
 * `POST …/sign?format=raw` with `{ message, alg, isdigest }`. It signs the digest it is sent with a
 * P-256 test key. Checked against the real service (November 2026): it answers `format=raw` with r
 * and s as standard base64, and names the protection level and `attributes.extractable`.
 */
export interface FakeOkms {
  endpoint: string;
  okmsId: string;
  keyId: string;
  /** What the key says of itself; a test changes it. */
  key: {
    type: string;
    curve: string;
    operations: string[];
    state: string;
    handsOutPrivatePart: boolean;
    extractable: boolean;
  };
  /** `raw`: r and s side by side, base64. `der`: an ASN.1 signature, base64. */
  answers: "raw" | "der";
  signed: {
    message: string;
    alg: unknown;
    isdigest: unknown;
    format: string | null;
    authorization: string | undefined;
  }[];
  down: boolean;
  close(): Promise<void>;
}

/** r and s as an ASN.1 SEQUENCE of two INTEGERs. */
function toDer(raw: Buffer): Buffer {
  const int = (b: Buffer) => {
    let v = b;
    while (v.length > 1 && v[0] === 0 && !(v[1]! & 0x80)) v = v.subarray(1);
    if (v[0]! & 0x80) v = Buffer.concat([Buffer.from([0]), v]);
    return Buffer.concat([Buffer.from([0x02, v.length]), v]);
  };
  const body = Buffer.concat([int(raw.subarray(0, 32)), int(raw.subarray(32))]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}

/** `token: null`: whoever reaches it is let in, as with an access certificate (mutual TLS can't be shown over plain HTTP). */
export async function fakeOkms(opts: { keyPem: string; token: string | null }): Promise<FakeOkms> {
  const priv = createPrivateKey(opts.keyPem);
  const d = hex(Buffer.from(priv.export({ format: "jwk" }).d!, "base64url"));
  const pub = createPublicKey(priv).export({ format: "jwk" });
  const okmsId = "7f8b0c9a-1d2e-4f30-8a41-5b6c7d8e9f01";
  const keyId = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const state: Omit<FakeOkms, "endpoint" | "close"> = {
    okmsId,
    keyId,
    key: {
      type: "EC",
      curve: "P-256",
      operations: ["sign", "verify"],
      state: "active",
      handsOutPrivatePart: false,
      extractable: false,
    },
    answers: "raw",
    signed: [],
    down: false,
  };
  const server: Server = createServer((req, res) => {
    const answer = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (state.down) return answer(503, { errors: ["service unavailable"] });
      if (opts.token !== null && req.headers.authorization !== `Bearer ${opts.token}`)
        return answer(401, { errors: ["unauthorized"] });
      const base = `/api/${okmsId}/v1/servicekey/${keyId}`;
      if (req.method === "GET" && url.pathname === base) {
        return answer(200, {
          id: keyId,
          name: "c2pa-claim-signing",
          type: state.key.type,
          curve: state.key.curve,
          operations: state.key.operations,
          protectionLevel: "HSM",
          // As the real service answered (November 2026): the state and whether the key can be exported.
          attributes: {
            state: state.key.state,
            extractable: state.key.extractable,
            never_extractable: !state.key.extractable,
            sensitive: true,
          },
          keys:
            url.searchParams.get("format") === "jwk"
              ? [
                  {
                    kty: "EC",
                    crv: "P-256",
                    x: pub.x,
                    y: pub.y,
                    ...(state.key.handsOutPrivatePart ? { d: "not-a-real-private-part" } : {}),
                  },
                ]
              : undefined,
        });
      }
      if (req.method === "POST" && url.pathname === `${base}/sign`) {
        const body = JSON.parse(Buffer.concat(parts).toString("utf8")) as {
          message: string;
          alg?: unknown;
          isdigest?: unknown;
        };
        state.signed.push({
          message: body.message,
          alg: body.alg,
          isdigest: body.isdigest,
          format: url.searchParams.get("format"),
          authorization: req.headers.authorization,
        });
        const digest = Buffer.from(body.message, "base64");
        if (body.isdigest !== true || body.alg !== "ES256" || digest.length !== 32)
          return answer(400, { errors: ["this stand-in signs a 32-byte digest with ES256"] });
        const raw = ecdsa(d, digest);
        return answer(200, { signature: (state.answers === "der" ? toDer(raw) : raw).toString("base64") });
      }
      answer(404, { errors: ["not found"] });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return Object.assign(state, {
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  });
}
