import { createPublicKey, verify, X509Certificate } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { certificateRequest } from "../src/media/csr.js";
import { OkmsKeySource } from "../src/media/key-source.js";
import { PROFILE_C2PA_CHAIN, PROFILE_C2PA_KEY } from "./fixtures/c2pa-test-ca.js";
import { fakeOkms, type FakeOkms } from "./fixtures/fake-okms.js";

/**
 * The certificate request for a key that stays in a KMS (ADR 0308): the request carries the key's
 * public part and the subject, and the key signs it inside the KMS.
 */

/** One DER element at `at`: its tag, its content, and the whole of it. */
function element(der: Buffer, at = 0): { tag: number; content: Buffer; whole: Buffer; next: number } {
  let p = at + 1;
  let n = der[p++]!;
  if (n & 0x80) {
    let bytes = n & 0x7f;
    n = 0;
    while (bytes--) n = (n << 8) | der[p++]!;
  }
  return { tag: der[at]!, content: der.subarray(p, p + n), whole: der.subarray(at, p + n), next: p + n };
}
const fromPem = (pem: string) => Buffer.from(pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, ""), "base64");

const dir = mkdtempSync(join(tmpdir(), "c2pa-csr-"));
writeFileSync(join(dir, "token"), "pat.signer");
let kms: FakeOkms;
beforeAll(async () => {
  kms = await fakeOkms({ keyPem: PROFILE_C2PA_KEY, token: "pat.signer" });
});
afterAll(() => kms.close());

describe("the certificate request for a key in a KMS", () => {
  const source = () =>
    new OkmsKeySource({
      endpoint: kms.endpoint,
      okmsId: kms.okmsId,
      keyId: kms.keyId,
      chainFile: join(dir, "no-chain-yet.pem"),
      tokenFile: join(dir, "token"),
    });
  const subject = {
    country: "EE",
    organization: "Beispiel Õppe OÜ",
    commonName: "Example Academy",
    locality: "UTC",
  };

  it("needs no certificate, carries the key's public part and the subject, and is signed by the key", async () => {
    const s = source();
    const key = await s.key();
    expect(key).toMatchObject({ curve: "P-256", protection: "HSM" });
    const pem = await certificateRequest(subject, key, (data) => s.signWith(key.curve, data));
    expect(pem).toMatch(
      /^-----BEGIN CERTIFICATE REQUEST-----\n[A-Za-z0-9+/=\n]+\n-----END CERTIFICATE REQUEST-----\n$/,
    );

    // CertificationRequest ::= SEQUENCE { info, signatureAlgorithm, signature BIT STRING }
    const request = element(fromPem(pem));
    expect(request.tag).toBe(0x30);
    const info = element(request.content);
    const algorithm = element(request.content, info.next);
    const signature = element(request.content, algorithm.next);
    expect(signature.next).toBe(request.content.length);
    // ecdsa-with-SHA256
    expect(algorithm.content.toString("hex")).toBe("06082a8648ce3d040302");
    expect(signature.tag).toBe(0x03);

    // info ::= SEQUENCE { version 0, subject, subjectPublicKeyInfo, [0] attributes }
    const version = element(info.content);
    const name = element(info.content, version.next);
    const spki = element(info.content, name.next);
    const attributes = element(info.content, spki.next);
    expect(version.whole.toString("hex")).toBe("020100");
    expect(attributes.whole.toString("hex")).toBe("a000");
    expect(name.content.includes(Buffer.from("Beispiel Õppe OÜ", "utf8"))).toBe(true);
    expect(name.content.includes(Buffer.from("Example Academy"))).toBe(true);
    expect(name.content.includes(Buffer.from("UTC"))).toBe(true);
    // The country first, as a PrintableString.
    expect(element(element(element(name.content).content).content, 5).whole.toString("hex")).toBe("13024545");

    // The public key in it is the certificate's, i.e. the KMS key's; and the key signed the info.
    const inRequest = createPublicKey({ key: spki.whole, format: "der", type: "spki" });
    const ofKey = new X509Certificate(PROFILE_C2PA_CHAIN).publicKey;
    expect(inRequest.export({ format: "jwk" })).toEqual(ofKey.export({ format: "jwk" }));
    expect(verify("sha256", info.whole, { key: inRequest, dsaEncoding: "der" }, signature.content.subarray(1))).toBe(
      true,
    );
    // The digest went to the KMS, as for any signature.
    expect(kms.signed.at(-1)).toMatchObject({ alg: "ES256", isdigest: true, format: "raw" });
  });

  it("refuses a subject it can't write", async () => {
    const s = source();
    const key = await s.key();
    const sign = (data: Buffer) => s.signWith(key.curve, data);
    await expect(certificateRequest({ ...subject, country: "Estonia" }, key, sign)).rejects.toThrow(
      /two capital letters/,
    );
    await expect(certificateRequest({ ...subject, organization: " " }, key, sign)).rejects.toThrow(
      /empty or longer than 64/,
    );
    await expect(certificateRequest({ ...subject, commonName: "x".repeat(65) }, key, sign)).rejects.toThrow(
      /empty or longer than 64/,
    );
    await expect(certificateRequest(subject, { ...key, curve: "secp256k1" }, sign)).rejects.toThrow(
      /no certificate request for a key on secp256k1/,
    );
  });

  it("refuses a key the KMS reports as extractable", async () => {
    kms.key.extractable = true;
    try {
      await expect(source().key()).rejects.toThrow(/can leave the KMS/);
    } finally {
      kms.key.extractable = false;
    }
  });
});
