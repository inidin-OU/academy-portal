/**
 * Post-quantum stage 3 (ADR 0624): a lab node's dispatch certificate is ML-DSA-65 now (the lab node's ADR 0008), made
 * by the node's own Node. The API pins it like the P-256 ones of before, which keep working, and talks to the node over
 * TLS 1.3 with X25519MLKEM768 and exactly that certificate. No database: the check and the connection alone.
 */
import { X509Certificate } from "node:crypto";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { mlDsaNodeCert } from "./lab-node/self-signed.js";
import { checkDispatchCert } from "../src/labs/joins.js";
import { nodeFetch } from "../src/labs/node-tls.js";

describe("an ML-DSA-65 dispatch certificate", () => {
  it("is taken for exactly the node's address, and refused for another", () => {
    const { cert } = mlDsaNodeCert("10.20.30.30");
    expect(new X509Certificate(cert).publicKey.asymmetricKeyType).toBe("ml-dsa-65");
    expect(checkDispatchCert(cert, "10.20.30.30")).toBe(cert);
    expect(() => checkDispatchCert(cert, "10.20.30.31")).toThrow(/isn't for 10\.20\.30\.31/);
  });

  it("is what the API pins and talks to, over TLS 1.3 with the hybrid group, and no other", async () => {
    const mine = mlDsaNodeCert("127.0.0.1");
    const other = mlDsaNodeCert("127.0.0.1");
    // The server offers the hybrid group only: a handshake at all is one with X25519MLKEM768.
    const server = createServer({ ...mine, minVersion: "TLSv1.3", ecdhCurve: "X25519MLKEM768" }, (req, res) =>
      res.end(JSON.stringify({ path: req.url })),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const node = {
        name: "lab-pq",
        address: `https://127.0.0.1:${(server.address() as AddressInfo).port}`,
        dispatchCert: mine.cert,
      };
      const res = await nodeFetch(node, "/v1/sessions", { method: "GET", headers: {} });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ path: "/v1/sessions" });
      await expect(
        nodeFetch({ ...node, dispatchCert: other.cert }, "/v1/sessions", { method: "GET", headers: {} }),
      ).rejects.toThrow();
    } finally {
      server.close();
    }
  });
});
