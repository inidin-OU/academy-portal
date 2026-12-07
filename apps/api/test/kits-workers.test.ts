import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_FACTORY_WORKERS, factoryWorkers, forgetFactoryWorkers, KitFactory } from "../src/kits/factory.js";
import { createTestApp, type TestContext } from "./helpers.js";

/** The course factory's workers (ADR 0397): how many jobs run at once, set in the console. */
let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
});

afterAll(async () => {
  await ctx.services.sql`delete from platform_settings where key = 'courseFactory'`;
  forgetFactoryWorkers();
  await ctx.close();
});

const set = async (value: unknown) => {
  await ctx.services.sql`
    insert into platform_settings (key, value) values ('courseFactory', ${ctx.services.sql.json(value as never)})
    on conflict (key) do update set value = excluded.value
  `;
  forgetFactoryWorkers();
};

describe("the course factory's workers", () => {
  it("are the platform's setting, read live, never above the node's ceiling", async () => {
    await ctx.services.sql`delete from platform_settings where key = 'courseFactory'`;
    forgetFactoryWorkers();
    expect(await factoryWorkers(ctx.services.sql, 4)).toBe(DEFAULT_FACTORY_WORKERS);
    await set({ workers: 3 });
    expect(await factoryWorkers(ctx.services.sql, 4)).toBe(3);
    expect(await factoryWorkers(ctx.services.sql, 1)).toBe(1);
    // Out of range or not a whole number: the default.
    for (const workers of [0, 5, 2.5, "3"]) {
      await set({ workers });
      expect(await factoryWorkers(ctx.services.sql, 4)).toBe(DEFAULT_FACTORY_WORKERS);
    }
  });

  it("run as many jobs at once as wanted, and fewer when the number goes down", async () => {
    let wanted = 3;
    let busy = 0;
    let most = 0;
    let release: () => void = () => {};
    let gate = new Promise<void>((r) => (release = r));
    // A factory whose jobs only wait at the gate: what counts is how many wait at once.
    const factory = new KitFactory({
      sql: ctx.services.sql,
      pick: null as never,
      sandbox: null,
      search: null as never,
      read: null as never,
      log: { error: () => {} },
      pollMs: 10,
      workers: async () => wanted,
    });
    factory.processNext = async () => {
      busy++;
      most = Math.max(most, busy);
      await gate;
      busy--;
      return true;
    };
    factory.start();
    await expect.poll(() => busy, { timeout: 2000 }).toBe(3);
    expect(most).toBe(3);

    // One worker wanted: the others end after their current job.
    wanted = 1;
    await new Promise((r) => setTimeout(r, 50));
    most = 0;
    release();
    gate = new Promise<void>((r) => (release = r));
    await expect.poll(() => busy, { timeout: 2000 }).toBe(1);
    await new Promise((r) => setTimeout(r, 100));
    expect(most).toBe(1);

    const stopped = factory.stop();
    release();
    await stopped;
  });
});
