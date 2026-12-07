import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ConnectorConfig } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;

beforeAll(async () => {
  const base = loadConfig();
  // Change notifications need a portal reachable over HTTPS.
  ctx = await createTestApp({ cell: { ...base.cell, apiUrl: "https://api.academy.test" } });
});
afterAll(async () => {
  await ctx.close();
});

/** A SharePoint connector (its manifest registers change notifications) with one source. */
async function sharePointSource() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  await ctx.services.sql`update tenants set knowledge_sources = true where id = ${tenantId}`;
  const token = `ck_${randomBytes(16).toString("hex")}`;
  const [connector] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'SharePoint', 'customer', 'academy.sharepoint', ${hashConnectorToken(token)}, ${token.slice(0, 7)})
    returning id
  `;
  const [source] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings, last_sync_at, sync_every)
    values (${tenantId}, ${connector!.id}, 'Handbook', '{"siteUrl":"https://contoso.sharepoint.com/sites/hr","folder":"b!drive:"}', now(), '6 hours')
    returning id
  `;
  return { tenantId, token, sourceId: source!.id };
}

const asConnector = (token: string) => ({ authorization: `Bearer ${token}` });

describe("change notifications from sources", () => {
  it("give the connector an address and a secret, and keep the subscription it registered", async () => {
    const { token, sourceId } = await sharePointSource();
    const first = (
      await ctx.app.inject({ method: "GET", url: "/v1/connector/config", headers: asConnector(token) })
    ).json() as ConnectorConfig;
    const notify = first.sources[0]!.notify!;
    expect(notify.url).toBe(`https://api.academy.test/v1/connector-hooks/${sourceId}`);
    expect(notify.clientState.length).toBeGreaterThan(20);
    expect(notify.subscription).toBeNull();
    // Sealed at rest, and the same on every read.
    const [row] = await ctx.services.sql<
      { secret: string }[]
    >`select notify_secret as secret from knowledge_sources where id = ${sourceId}`;
    expect(row!.secret).not.toContain(notify.clientState);
    const again = (
      await ctx.app.inject({ method: "GET", url: "/v1/connector/config", headers: asConnector(token) })
    ).json() as ConnectorConfig;
    expect(again.sources[0]!.notify!.clientState).toBe(notify.clientState);

    const expiresAt = new Date(Date.now() + 29 * 86_400_000).toISOString();
    const saved = await ctx.app.inject({
      method: "PUT",
      url: `/v1/connector/sources/${sourceId}/subscription`,
      headers: asConnector(token),
      payload: { id: "sub-1", expiresAt },
    });
    expect(saved.statusCode).toBe(200);
    const after = (
      await ctx.app.inject({ method: "GET", url: "/v1/connector/config", headers: asConnector(token) })
    ).json() as ConnectorConfig;
    expect(after.sources[0]!.notify!.subscription).toEqual({ id: "sub-1", expiresAt });
  });

  it("answer the handshake, accept only the source's secret, and turn a burst into one sync", async () => {
    const { token, sourceId } = await sharePointSource();
    const { clientState } = (
      (
        await ctx.app.inject({ method: "GET", url: "/v1/connector/config", headers: asConnector(token) })
      ).json() as ConnectorConfig
    ).sources[0]!.notify!;
    const hook = `/v1/connector-hooks/${sourceId}`;

    const handshake = await ctx.app.inject({
      method: "POST",
      url: `${hook}?validationToken=Validation%3A%20abc`,
      headers: { "content-type": "text/plain" },
      payload: "",
    });
    expect(handshake.statusCode).toBe(200);
    expect(handshake.headers["content-type"]).toContain("text/plain");
    expect(handshake.body).toBe("Validation: abc");

    const forged = await ctx.app.inject({
      method: "POST",
      url: hook,
      payload: { value: [{ clientState: "guess", subscriptionId: "sub-1" }] },
    });
    expect(forged.statusCode).toBe(403);
    const unknown = await ctx.app.inject({
      method: "POST",
      url: `/v1/connector-hooks/${"0".repeat(8)}-0000-4000-8000-000000000000`,
      payload: { value: [{ clientState }] },
    });
    expect(unknown.statusCode).toBe(404);

    const first = await ctx.app.inject({
      method: "POST",
      url: hook,
      payload: { value: [{ clientState, subscriptionId: "sub-1", changeType: "updated" }] },
    });
    expect(first.statusCode).toBe(202);
    const [state] = await ctx.services.sql<{ requested: Date | null; notified: Date | null }[]>`
      select sync_requested_at as requested, notified_at as notified from knowledge_sources where id = ${sourceId}
    `;
    expect(state!.requested).not.toBeNull();
    // A second notice within the minute changes nothing.
    await ctx.app.inject({ method: "POST", url: hook, payload: { value: [{ clientState, subscriptionId: "sub-1" }] } });
    const [later] = await ctx.services.sql<
      { notified: Date }[]
    >`select notified_at as notified from knowledge_sources where id = ${sourceId}`;
    expect(later!.notified.getTime()).toBe(state!.notified!.getTime());

    // The source dropped the subscription: the connector registers a new one at its next tick.
    await ctx.app.inject({
      method: "PUT",
      url: `/v1/connector/sources/${sourceId}/subscription`,
      headers: asConnector(token),
      payload: { id: "sub-1", expiresAt: new Date(Date.now() + 86_400_000 * 20).toISOString() },
    });
    await ctx.app.inject({
      method: "POST",
      url: hook,
      payload: { value: [{ clientState, subscriptionId: "sub-1", lifecycleEvent: "subscriptionRemoved" }] },
    });
    const [renew] = await ctx.services.sql<
      { expires: Date }[]
    >`select subscription_expires_at as expires from knowledge_sources where id = ${sourceId}`;
    expect(renew!.expires.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
