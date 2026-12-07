import type { Redis } from "ioredis";
import { HttpError } from "../errors.js";

/** Fixed-window counter; throws 429 once `limit` hits within `windowSeconds`. */
export async function limit(redis: Redis, key: string, max: number, windowSeconds: number): Promise<void> {
  const k = `rl:${key}`;
  const n = await redis.incr(k);
  if (n === 1) await redis.expire(k, windowSeconds);
  if (n > max) throw new HttpError(429, "too_many_attempts", "too many attempts; wait a few minutes and try again");
}

export async function clearLimit(redis: Redis, key: string): Promise<void> {
  await redis.del(`rl:${key}`);
}
