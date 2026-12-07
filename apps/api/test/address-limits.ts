import { Redis } from "ioredis";
import { KEPT_REDIS_DATABASES } from "./workers.js";

/**
 * The addresses Fastify's inject() calls come from unless a test gives one (`remoteAddress`). Every
 * limit per address (`limit(redis, \`<name>:${req.ip}\`, …)`, src/auth/ratelimit.ts) counts them as one
 * client, and the files of a worker share its Redis database for the whole run: a file that signs up,
 * signs in or sends links from here could find the limit used up by the files before it, and get 429.
 */
export const LOOPBACK = ["127.0.0.1", "::1"] as const;

/** The counters of every limit per address for the loopback addresses (`::ffff:127.0.0.1` ends like the first). */
export const LOOPBACK_COUNTERS = LOOPBACK.map((address) => `rl:*:${address}`);

/**
 * Databases a test run never empties (workers.ts): a Redis shared by several runs on a developer's machine
 * keeps the highest ones for runs of their own. CI and local-test.sh give a lower one.
 */
export const KEPT_DATABASES = KEPT_REDIS_DATABASES;

/**
 * Before each test file, in its worker (worker-setup.ts): the loopback addresses' counters of the limits
 * per address go, in the worker's own Redis database only, so each file starts with them at zero. A
 * file that tests such a limit sends from addresses of its own (client-address.ts) and is not touched.
 */
export async function clearLoopbackLimits(redisUrl: string): Promise<number> {
  const database = Number(new URL(redisUrl).pathname.replace(/^\//, "") || 0);
  if (KEPT_DATABASES.includes(database)) return 0;
  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  let removed = 0;
  try {
    await redis.connect();
    for (const match of LOOPBACK_COUNTERS) {
      let cursor = "0";
      do {
        const [next, keys] = await redis.scan(cursor, "MATCH", match, "COUNT", 500);
        cursor = next;
        if (keys.length) removed += await redis.del(...keys);
      } while (cursor !== "0");
    }
  } finally {
    redis.disconnect();
  }
  return removed;
}
