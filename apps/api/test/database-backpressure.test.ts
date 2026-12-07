import { Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestApp, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

describe("database transaction reservation", () => {
  it("keeps BEGIN reserved when the socket accepts data but signals backpressure", async () => {
    const org = await signup(ctx.app);
    const port = Number(new URL(process.env.DATABASE_URL!).port || 5432);
    const original = Socket.prototype.write;
    let pressured = 0;
    const spy = vi.spyOn(Socket.prototype, "write").mockImplementation(function (
      this: Socket,
      ...args: Parameters<Socket["write"]>
    ) {
      const sent = original.apply(this, args);
      const chunk = args[0];
      if (this.remotePort === port && Buffer.isBuffer(chunk) && chunk.includes(Buffer.from("begin "))) {
        pressured++;
        return false;
      }
      return sent;
    });
    try {
      const values = await Promise.all(
        Array.from({ length: 20 }, () =>
          withTenant(ctx.services.sql, { tenantId: org.user.tenantId }, async (tx) => {
            const [row] = await tx`select current_user as role, current_setting('app.tenant_id') as tenant`;
            return row;
          }),
        ),
      );
      expect(pressured).toBeGreaterThan(0);
      expect(values).toEqual(Array.from({ length: 20 }, () => ({ role: "academy_app", tenant: org.user.tenantId })));
    } finally {
      spy.mockRestore();
    }
    const [outside] = await ctx.services.sql`select current_user as role`;
    expect(outside!.role).not.toBe("academy_app");
  });
});
