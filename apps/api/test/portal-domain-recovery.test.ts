/** Verifies directory recovery against cell changes whose successful COMMIT reply was lost. */
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { PortalDirectory } from "../src/cells/portals.js";
import { createSql, type Sql, type Tx } from "../src/db/client.js";
import { createTestApp, signup } from "./helpers.js";

/** Observe actual transaction acquisition and optionally drop the reply after PostgreSQL commits. */
function observe(pool: Sql, onBegin: () => void, afterCommit?: () => void): Sql {
  return new Proxy(pool, {
    get(target, key, receiver) {
      if (key !== "begin") return Reflect.get(target, key, receiver);
      return async (work: (tx: Tx) => Promise<unknown>) => {
        onBegin();
        const value = await target.begin(work);
        afterCommit?.();
        return value;
      };
    },
  });
}

it("repairs lost cell acknowledgements for verification and removal in the same pool order as a concurrent edit", async () => {
  const ctx = await createTestApp();
  const control = createSql(ctx.config.controlDatabaseUrl, { max: 1 });
  try {
    const org = await signup(ctx.app);
    const tenantId = org.user.tenantId;
    const hostname = `learn-${randomUUID()}.example.test`;
    const order: string[] = [];
    let loseReply = true;
    const cell = observe(
      ctx.services.sql,
      () => order.push("cell"),
      () => {
        if (!loseReply) return;
        loseReply = false;
        throw new Error("cell commit acknowledgement lost");
      },
    );
    const directory = new PortalDirectory(observe(control, () => order.push("directory")));
    await ctx.services
      .sql`insert into portal_domains (tenant_id, hostname, proof) values (${tenantId}, ${hostname}, 'fixture')`;
    await expect(
      directory.edit(cell, tenantId, async (tx) => {
        await tx`update portal_domains set requested = true where tenant_id = ${tenantId}`;
        return { value: null, change: { hostname, cellId: "test-cell" } };
      }),
    ).rejects.toThrow("cell commit acknowledgement lost");
    expect(await directory.find(hostname)).toEqual({ tenantId, cellId: "test-cell" });
    expect(order).toEqual(["directory", "cell", "directory", "cell"]);

    order.length = 0;
    loseReply = true;
    await expect(
      directory.edit(cell, tenantId, async (tx) => {
        await tx`delete from portal_domains where tenant_id = ${tenantId}`;
        return { value: null, change: { hostname } };
      }),
    ).rejects.toThrow("cell commit acknowledgement lost");
    expect(await directory.find(hostname)).toBeUndefined();
    expect(order).toEqual(["directory", "cell", "directory", "cell"]);
  } finally {
    await control.end();
    await ctx.close();
  }
}, 60_000);
