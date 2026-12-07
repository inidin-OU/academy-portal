import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { reportServices } from "../src/ops/server-status.js";
import { reportServiceState } from "../src/ops/service-state.js";
import { createTestApp, type TestContext } from "./helpers.js";

/*
 * What the portal's API reports of its malware scanner into the console's platform.service_state (ADR 0468).
 * The alarm about it, with its alert and ticket, is the console's (its ADR 0008, test/alarms.test.ts there); the
 * portal only reports, and keeps refusing uploads while the scanner is down (ADR 0407).
 */
const DAY = 86_400_000;
let ctx: TestContext;
const sql = () => ctx.services.sql;
const deps = () => ({ sql: sql(), log: { warn: () => undefined } });
const rows = () => sql()<{ host: string; service: string; state: string; since: Date; updatedAt: Date }[]>`
  select host, service, state, since, updated_at from platform.service_state order by host`;

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  await sql()`delete from platform.service_state`;
});

describe("what the portal reports into platform.service_state", () => {
  it("writes its state, 'not needed' as fine, and keeps 'since' while the state is the same", async () => {
    await reportServices(deps(), "web-1", async () => "down");
    expect((await rows()).map((r) => [r.host, r.service, r.state])).toEqual([["web-1", "malware_scanner", "down"]]);
    const old = new Date(Date.now() - 3 * DAY);
    await sql()`update platform.service_state set since = ${old}, updated_at = ${old}`;
    await reportServices(deps(), "web-1", async () => "down");
    const [same] = await rows();
    expect(same!.since.getTime()).toBe(old.getTime());
    expect(same!.updatedAt.getTime()).toBeGreaterThan(old.getTime());
    await reportServices(deps(), "web-1", async () => "not_needed");
    const [fine] = await rows();
    expect(fine!.state).toBe("ok");
    expect(fine!.since.getTime()).toBeGreaterThan(old.getTime());
  });

  it("is one row per host, and a failed report never stops the check", async () => {
    await reportServices(deps(), "web-1", async () => "ok");
    await reportServices(deps(), "web-2", async () => "off");
    expect((await rows()).map((r) => `${r.host}:${r.state}`)).toEqual(["web-1:ok", "web-2:off"]);
    const warnings: unknown[] = [];
    // A state the table doesn't know is refused by its check; the report logs and goes on.
    await reportServiceState(sql(), { warn: (o) => warnings.push(o) }, "web-3", "malware_scanner", "maybe" as never);
    expect(warnings).toHaveLength(1);
    expect(await rows()).toHaveLength(2);
  });
});
