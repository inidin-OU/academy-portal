import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPrivateAddress } from "../src/integrations/http.js";
import { ReviewError, reason, reviewProbeIo, type Resolve } from "../src/knowledge/review-connection.js";

/*
 * How a review model's certificate is read (ADR 0482/0486) when its name has more than one address:
 * the console's check of 01.12.2026 answered 422 "unreachable" for a server that answers on IPv4
 * only while its name resolved to IPv6 first, and the portal read it the same way. Now every address
 * is tried, the private-address rule holds for all of them, and the address kept is the one the
 * certificate was seen on. Loopback only (the test network guard, ADR 0518): the name is resolved by
 * the test.
 */
const dir = mkdtempSync(join(tmpdir(), "portal-review-tls-"));
const openssl = (...args: string[]) => spawnSync("openssl", args, { cwd: dir, encoding: "utf8" });
const hasOpenssl = openssl("version").status === 0;
let server: Server | null = null;
let port = 0;
let ca = "";

/** A TLS server on 127.0.0.1 only, its certificate for llm.test from an internal authority. */
function listening() {
  const ec = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];
  const ok = (r: { status: number | null }) => expect(r.status).toBe(0);
  ok(
    openssl(
      "req",
      "-x509",
      ...ec,
      "-days",
      "1",
      "-subj",
      "/CN=net-ca",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-keyout",
      "ca.key",
      "-out",
      "ca.crt",
    ),
  );
  ok(openssl("req", "-new", ...ec, "-subj", "/CN=llm.test", "-keyout", "srv.key", "-out", "srv.csr"));
  writeFileSync(join(dir, "srv.ext"), "subjectAltName=DNS:llm.test\nextendedKeyUsage=serverAuth\n");
  ok(
    openssl(
      "x509",
      "-req",
      "-in",
      "srv.csr",
      "-CA",
      "ca.crt",
      "-CAkey",
      "ca.key",
      "-set_serial",
      "1",
      "-days",
      "1",
      "-extfile",
      "srv.ext",
      "-out",
      "srv.crt",
    ),
  );
  ca = readFileSync(join(dir, "ca.crt"), "utf8").trim();
  return createServer(
    { key: readFileSync(join(dir, "srv.key")), cert: readFileSync(join(dir, "srv.crt")) },
    (_q, res) => res.writeHead(404).end(),
  );
}

/** A name that resolves to these addresses, in this order (IPv6 first, as many resolvers give it). */
const resolvesTo =
  (...addresses: string[]): Resolve =>
  async () =>
    addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

beforeAll(async () => {
  if (!hasOpenssl) return;
  server = listening();
  const s = server;
  await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
  port = (s.address() as AddressInfo).port;
});
afterAll(() => {
  server?.close();
});

describe.skipIf(!hasOpenssl)("a review model whose name has an IPv6 and an IPv4 address", () => {
  it("is reached on IPv4 when the server listens there only, and that address is kept", async () => {
    const io = reviewProbeIo({ allowPrivate: true, ca, resolve: resolvesTo("::1", "127.0.0.1") });
    const seen = await io.tls("llm.test", port);
    expect(seen.address).toBe("127.0.0.1");
    expect(seen.certSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("still checks the certificate against the name", async () => {
    const io = reviewProbeIo({ allowPrivate: true, ca, resolve: resolvesTo("::1", "127.0.0.1") });
    await expect(io.tls("other.test", port)).rejects.toBeInstanceOf(Error);
  });

  it("is refused for an organisation's own server when any of its addresses is private", async () => {
    // A public address first, a private one second: the old check looked at the first only.
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    const io = reviewProbeIo({ allowPrivate: false, ca, resolve: resolvesTo("8.8.8.8", "127.0.0.1") });
    const err = await io.tls("llm.test", port).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReviewError);
    expect((err as ReviewError).code).toBe("private_address");
  });
});

describe("why a connection failed", () => {
  it("is the error's message, else its attempts', else its code", () => {
    expect(reason(new Error("timeout"))).toBe("timeout");
    expect(reason(new AggregateError([new Error("a"), new Error("b")], ""))).toBe("a; b");
    expect(reason(Object.assign(new AggregateError([], ""), { code: "ECONNREFUSED" }))).toBe("ECONNREFUSED");
    expect(reason("plain")).toBe("plain");
  });
});
