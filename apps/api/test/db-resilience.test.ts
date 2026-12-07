import { describe, expect, it } from "vitest";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { createSql } from "../src/db/client.js";

/** A TCP hop in front of PostgreSQL whose connections can be cut, like a server or region going away. */
async function cuttableProxy(target: URL) {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((client) => {
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    client.pipe(upstream).pipe(client);
    const drop = () => (client.destroy(), upstream.destroy());
    client.on("error", drop);
    upstream.on("error", drop);
    sockets.add(client).add(upstream);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const via = new URL(target);
  via.hostname = "127.0.0.1";
  via.port = String((server.address() as AddressInfo).port);
  return {
    url: via.toString(),
    cut: () => sockets.forEach((s) => s.destroy()),
    close: () => new Promise((r) => server.close(r)),
  };
}

describe("database connection loss", () => {
  // Unpatched postgres.js 3.4.9 crashed the whole process here: after the
  // connection dropped mid-transaction it wrote the ROLLBACK to a null socket
  // (see patches/postgres@3.4.9.patch). Found by the failover drill.
  it("fails an interrupted transaction cleanly, then reconnects", async () => {
    const proxy = await cuttableProxy(new URL(process.env.DATABASE_URL!));
    const sql = createSql(proxy.url, { max: 1 });
    try {
      const interrupted = sql.begin(async (tx) => {
        await tx`select 1`;
        proxy.cut(); // the server vanishes mid-transaction
        await tx`select pg_sleep(0.01)`;
      });
      await expect(interrupted).rejects.toMatchObject({ code: "CONNECTION_CLOSED" });
      // Let any pending write run: it must not take the process down.
      await new Promise((r) => setTimeout(r, 100));
      expect(await sql`select 1 as ok`).toEqual([{ ok: 1 }]);
      expect(await sql.begin(async (tx) => (await tx`select 2 as two`)[0])).toEqual({ two: 2 });
    } finally {
      await sql.end({ timeout: 1 });
      await proxy.close();
    }
  });
});
