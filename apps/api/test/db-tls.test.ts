import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { type AddressInfo, createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, createServer } from "node:tls";
import { describe, expect, it } from "vitest";
import { HYBRID_GROUP, MIN_VERSION, POSTGRES_GROUPS } from "@academy/pq-tls";
import { caTls, urlHost } from "../src/db/tls.js";
import { failureCode, UNTRUSTED_CERT } from "./helpers.js";

// The db server's CA goes to the PostgreSQL and Redis clients only (ADR 0428), never NODE_EXTRA_CA_CERTS.
const dir = mkdtempSync(join(tmpdir(), "academy-ca-"));
const openssl = (...args: string[]) => spawnSync("openssl", args, { cwd: dir, encoding: "utf8" });
const hasOpenssl = openssl("version").status === 0;

describe("caTls", () => {
  it("leaves TLS to the URL without a file", () => {
    expect(caTls(undefined, "postgres")).toBeUndefined();
    expect(caTls("", "redis")).toBeUndefined();
  });

  it("trusts only the file's CA and checks the certificate", () => {
    const file = join(dir, "plain.crt");
    const pem = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";
    writeFileSync(file, pem);
    // TLS 1.3, the hybrid first (ADR 0610), X25519 for a server whose OpenSSL is older than 3.5.
    const pq = { minVersion: MIN_VERSION, ecdhCurve: POSTGRES_GROUPS };
    expect(caTls(file, "redis")).toEqual({ ca: pem, rejectUnauthorized: true, ...pq });
    expect(caTls(file, "postgres")).toEqual({ ca: pem, rejectUnauthorized: true, ...pq });
  });

  it("stops at a file that is missing or no certificate", () => {
    expect(() => caTls(join(dir, "missing.crt"), "postgres")).toThrow();
    const key = join(dir, "server.key");
    writeFileSync(key, "-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----\n");
    expect(() => caTls(key, "redis")).toThrow(/not a PEM certificate/);
  });

  // A server with a certificate of the db CA for 127.0.0.1, as install.sh's db role makes it.
  it.skipIf(!hasOpenssl)("connects with the db CA and refuses a server another CA signed", async () => {
    const ec = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];
    for (const ca of ["db-ca", "other-ca"]) {
      expect(
        openssl(
          "req",
          "-x509",
          ...ec,
          "-days",
          "1",
          "-subj",
          `/CN=${ca}`,
          "-addext",
          "basicConstraints=critical,CA:TRUE",
          "-keyout",
          `${ca}.key`,
          "-out",
          `${ca}.crt`,
        ).status,
      ).toBe(0);
    }
    expect(
      openssl("req", "-new", ...ec, "-subj", "/CN=127.0.0.1", "-keyout", "srv.key", "-out", "srv.csr").status,
    ).toBe(0);
    writeFileSync(join(dir, "srv.ext"), "subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n");
    expect(
      openssl(
        "x509",
        "-req",
        "-in",
        "srv.csr",
        "-CA",
        "db-ca.crt",
        "-CAkey",
        "db-ca.key",
        "-set_serial",
        "1",
        "-days",
        "1",
        "-extfile",
        "srv.ext",
        "-out",
        "srv.crt",
      ).status,
    ).toBe(0);
    const server = createServer(
      { key: readFileSync(join(dir, "srv.key")), cert: readFileSync(join(dir, "srv.crt")) },
      (s) => s.end("ok"),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    const tryWith = (file: string) =>
      new Promise<string>((done, fail) => {
        const s = connect({ host: "127.0.0.1", port, ...caTls(join(dir, file), "redis") }, () =>
          s.once("data", (d) => {
            const group = (s.getEphemeralKeyInfo() as { name?: string } | null)?.name;
            done(`${String(d)} ${s.getProtocol()} ${group}`);
            s.end();
          }),
        );
        s.once("error", fail);
      });
    // As postgres.js does it: its own socket upgraded, no host given.
    const overSocket = (host: string | undefined) =>
      new Promise<string>((done, fail) => {
        const raw = createConnection({ host: "127.0.0.1", port }, () => {
          const s = connect({ socket: raw, ...caTls(join(dir, "db-ca.crt"), "postgres", host) }, () =>
            s.once("data", (d) => (done(String(d)), s.end())),
          );
          s.once("error", fail);
        });
        raw.once("error", fail);
      });
    try {
      expect(await tryWith("db-ca.crt")).toBe(`ok TLSv1.3 ${HYBRID_GROUP}`);
      expect(await failureCode(tryWith("other-ca.crt"))).toMatch(UNTRUSTED_CERT);
      // Without a host Node picks the name: "localhost" up to 26.13, from 26.14 on the address the
      // socket connected to (net keeps _host before its IP fast path). caTls never leaves it to Node.
      expect(await overSocket(undefined).then(String, (e: { code?: string }) => e.code)).toMatch(
        /^(?:ok|ERR_TLS_CERT_ALTNAME_INVALID)$/,
      );
      expect(await overSocket("127.0.0.1")).toBe("ok");
      expect(await failureCode(overSocket("10.9.9.9"))).toBe("ERR_TLS_CERT_ALTNAME_INVALID");
    } finally {
      server.close();
    }
  });
});

describe("urlHost", () => {
  it("is the host the certificate must name", () => {
    expect(urlHost("postgres://u:p@10.20.30.20:5432/academy?sslmode=require")).toBe("10.20.30.20");
    expect(urlHost("postgres://u:p@[fd00::20]:5432/academy")).toBe("fd00::20");
    expect(urlHost("postgres://u:p@db.internal/academy")).toBe("db.internal");
    expect(urlHost("not a url")).toBeUndefined();
  });
});
