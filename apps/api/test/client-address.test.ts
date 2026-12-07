import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { clearLoopbackLimits, KEPT_DATABASES, LOOPBACK, LOOPBACK_COUNTERS } from "./address-limits.js";
import { clientAddress } from "./client-address.js";

// The test files that register agents, read from the folder so a new one is checked too.
const here = new URL("./", import.meta.url);
const registering = readdirSync(here).filter(
  (f) => f.endsWith(".test.ts") && readFileSync(new URL(f, here), "utf8").includes('"/v1/oauth/register"'),
);
const address = (file: string, part = "") => clientAddress(new URL(file, here).href, part);
const PRIVATE = /^10\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

describe("the address a test file registers agents from", () => {
  it("is found for every registering file, and each registers from its own address", () => {
    expect(registering).toEqual(
      expect.arrayContaining([
        "learning-app-client.test.ts",
        "learning-app-feedback.test.ts",
        "learning-app-rest.test.ts",
        "mcp-agent-rule.test.ts",
        "mcp-oauth-accounts.test.ts",
        "mcp-oauth.test.ts",
        "mcp-scopes.test.ts",
      ]),
    );
    for (const file of registering)
      expect(readFileSync(new URL(file, here), "utf8"), file).toContain("remoteAddress: ADDRESS");
  });

  it("is a private address, the same on every run, and no two files or parts share one", () => {
    const all = [
      ...registering.map((f) => address(f)),
      address("mcp-oauth.test.ts", "limit-busy"),
      address("mcp-oauth.test.ts", "limit-other"),
    ];
    for (const a of all) {
      const m = PRIVATE.exec(a);
      expect(m, a).not.toBeNull();
      for (const octet of m!.slice(1)) expect(Number(octet)).toBeLessThanOrEqual(255);
      expect(Number(m![3])).toBeGreaterThanOrEqual(1);
      expect(Number(m![3])).toBeLessThanOrEqual(254);
    }
    expect(new Set(all).size).toBe(all.length);
    expect(address("mcp-oauth.test.ts")).toBe(address("mcp-oauth.test.ts"));
  });
});

// Every limit per address in src, read from the code so a new one is checked too: its counter for the
// loopback addresses must be one that worker-setup.ts sets to zero before each file (address-limits.ts),
// or the files of a worker share it.
const src = fileURLToPath(new URL("../src/", import.meta.url));
const sources = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
  .map((f) => ({ file: f.replace(/\\/g, "/"), text: readFileSync(join(src, f), "utf8") }));
const LIMIT_CALL = /\blimit\(\s*[\w.]+\s*,\s*(`[^`]*`|"[^"]*"(?:\s*\+\s*[\w.]+)?|\w+)\s*,/g;
/** The key of each call of limit() (src/auth/ratelimit.ts): a literal, or a const of the same file. */
const limitKeys = sources.flatMap(({ file, text }) =>
  [...text.matchAll(LIMIT_CALL)].map((m) => {
    const arg = m[1]!;
    if (!/^\w+$/.test(arg)) return { file, key: arg };
    const declared = new RegExp(`const ${arg} = (\`[^\`]*\`|"[^"]*")`).exec(text);
    return { file, key: declared?.[1] ?? `(unresolved: ${arg})` };
  }),
);
const redisDatabase = Number(new URL(process.env.REDIS_URL!).pathname.replace(/^\//, "") || 0);
const ADDRESS_PART = /\$\{(?:\w+\.)?ip\}|\+\s*(?:\w+\.)?ip$/;
const byAddress = limitKeys.filter(({ key }) => ADDRESS_PART.test(key));
/** The counter Redis keeps for a key and an address (ratelimit.ts prefixes "rl:"). */
const counter = (key: string, address: string) =>
  "rl:" +
  key
    .replace(/\$\{(?:\w+\.)?ip\}/, address)
    .replace(/"\s*\+\s*(?:\w+\.)?ip$/, address)
    .replace(/^[`"]|[`"]$/g, "");
/** Redis's MATCH with only `*` (what address-limits.ts uses). */
const matches = (glob: string, key: string) =>
  key.startsWith(glob.slice(0, glob.indexOf("*"))) && key.endsWith(glob.slice(glob.indexOf("*") + 1));

describe("the limits per address in src", () => {
  it("are all found: every key of a limit is read, and the known ones are among them", () => {
    expect(limitKeys.filter(({ key }) => key.startsWith("(unresolved"))).toEqual([]);
    const names = byAddress.map(({ key }) => counter(key, "").replace(/^rl:|:$/g, ""));
    expect(names).toEqual(
      expect.arrayContaining([
        "login-ip",
        "${purpose}-ip", // magic-ip and reset-ip
        "welcome-ip",
        "mfa-ip",
        "passkey-ip",
        "tenant-signup-ip",
        "oauth-register",
        "oauth-token",
        "mcp-upload",
        "beta-code-ip",
        "unsubscribe",
        "portal-redeem",
      ]),
    );
  });

  it.skipIf(KEPT_DATABASES.includes(redisDatabase))(
    "start at zero in the worker's own database for 127.0.0.1 and ::1, and only for them",
    async () => {
      const redis = new Redis(process.env.REDIS_URL!);
      try {
        await redis.set("rl:login-ip:127.0.0.1", "99");
        await redis.set("rl:magic-ip:::1", "99");
        await redis.set("rl:portal-redeem:::ffff:127.0.0.1", "99");
        await redis.set(`rl:login-ip:${clientAddress(import.meta.url, "kept")}`, "5");
        await redis.set("rl:login:127.0.0.1-not-an-address-counter", "5");
        expect(await clearLoopbackLimits(process.env.REDIS_URL!)).toBeGreaterThanOrEqual(3);
        expect(
          await redis.exists("rl:login-ip:127.0.0.1", "rl:magic-ip:::1", "rl:portal-redeem:::ffff:127.0.0.1"),
        ).toBe(0);
        expect(await redis.get(`rl:login-ip:${clientAddress(import.meta.url, "kept")}`)).toBe("5");
        expect(await redis.get("rl:login:127.0.0.1-not-an-address-counter")).toBe("5");
      } finally {
        await redis.del(
          `rl:login-ip:${clientAddress(import.meta.url, "kept")}`,
          "rl:login:127.0.0.1-not-an-address-counter",
        );
        redis.disconnect();
      }
    },
  );

  it("never touch the databases kept for other runs (13 to 15)", async () => {
    for (const n of KEPT_DATABASES) expect(await clearLoopbackLimits(`redis://127.0.0.1:1/${n}`)).toBe(0);
  });

  it("each counts 127.0.0.1 and ::1 in a counter that every test file starts at zero", () => {
    expect(byAddress.length).toBeGreaterThan(0);
    for (const { file, key } of byAddress)
      for (const address of LOOPBACK)
        expect(
          LOOPBACK_COUNTERS.some((glob) => matches(glob, counter(key, address))),
          `${file}: ${key}`,
        ).toBe(true);
  });
});
