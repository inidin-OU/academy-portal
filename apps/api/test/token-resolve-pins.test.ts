// Pins resolveTokenHash (modules/mcp/tokens.ts) for a platform account's token as it is before that branch becomes a
// function of its own: the claims it gives, in their order, and when it writes last_used_at and last_seen_at.
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTokenHash } from "../src/modules/mcp/tokens.js";

const NOW = Date.UTC(2026, 11, 5, 12);
const account = {
  tokenId: "t1",
  lastUsedAt: null as Date | null,
  readOnly: false,
  oauthScopes: null as string[] | null,
  firstParty: null as boolean | null,
  clientId: null as string | null,
  id: "a1",
  name: "Ann",
  email: "a@x",
  deviceId: null as string | null,
  dpopJkt: null as string | null,
};

/** A stub of the sql tag: the account token query answers `row`; every statement is noted. */
function stubSql(row: typeof account | null) {
  const statements: string[] = [];
  const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    statements.push(`${text} ${JSON.stringify(values)}`);
    if (text.includes("from account_access_tokens t join accounts")) return Promise.resolve(row ? [row] : []);
    return Promise.resolve([]);
  };
  return { statements, sql: sql as never };
}

afterEach(() => vi.useRealTimers());

describe("an account's access token (pins)", () => {
  it("gives the account's claims, without an organisation, and notes its use", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const { statements, sql } = stubSql(account);
    const claims = await resolveTokenHash(sql, "H", "cell1");
    expect(claims).toEqual({
      sub: "a1",
      acc: "a1",
      tid: "",
      roles: [],
      name: "Ann",
      email: "a@x",
      cid: "cell1",
      kind: "account",
    });
    expect(statements).toHaveLength(2);
    expect(statements[1]).toBe('update account_access_tokens set last_used_at = now() where id = $ ["t1"]');
  });

  it("adds read-only, scopes without mcp, the app, client, key and device, in this order", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const row = {
      ...account,
      readOnly: true,
      oauthScopes: ["learn:read"],
      firstParty: true,
      clientId: "c1",
      deviceId: "d1",
      dpopJkt: "jk",
      lastUsedAt: new Date(NOW - 60_001),
    };
    const { statements, sql } = stubSql(row);
    const claims = await resolveTokenHash(sql, "H", "cell1");
    const keys = [
      "sub",
      "acc",
      "tid",
      "roles",
      "name",
      "email",
      "cid",
      "kind",
      "ro",
      "scp",
      "app",
      "oc",
      "dpop",
      "dev",
    ];
    expect(Object.keys(claims!)).toEqual(keys);
    expect(claims).toMatchObject({ ro: true, scp: ["learn:read"], app: true, oc: "c1", dpop: "jk", dev: "d1" });
    expect(statements.slice(1)).toEqual([
      'update account_access_tokens set last_used_at = now() where id = $ ["t1"]',
      'update app_devices set last_seen_at = now() where id = $ ["d1"]',
    ]);
  });

  it("drops scopes that include mcp, writes at most once a minute, and falls through to no token", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const recent = {
      ...account,
      oauthScopes: ["mcp", "learn:read"],
      deviceId: "d1",
      lastUsedAt: new Date(NOW - 60_000),
    };
    const { statements, sql } = stubSql(recent);
    const claims = await resolveTokenHash(sql, "H", "cell1");
    expect(claims).not.toHaveProperty("scp");
    expect(claims).toMatchObject({ dev: "d1" });
    expect(statements).toHaveLength(1);
    const none = stubSql(null);
    expect(await resolveTokenHash(none.sql, "H", "cell1")).toBeNull();
    expect(none.statements).toHaveLength(2);
  });
});
