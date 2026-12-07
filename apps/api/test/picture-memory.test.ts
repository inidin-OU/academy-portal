import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AiGateway } from "../src/ai/gateway.js";
import { pictureDescriber } from "../src/knowledge/describe.js";
import {
  DECORATION_DAYS,
  DECORATION_MAX,
  decorationKey,
  decorationMemory,
  forgetDecorations,
  pictureHash,
} from "../src/knowledge/picture-memory.js";
import { describeEmbedded, type PictureNote } from "../src/knowledge/pictures.js";

/**
 * Repeated pictures cost the organisation's model once (ADR 0541): a picture is described once per
 * document, across a long PDF's batches too, and one the describer called decoration (a logo) is
 * remembered for that organisation as a hash, not sent again; pictures with content are described
 * every time.
 */

let redis: Redis;
const tenants: string[] = [];
const tenant = () => {
  const id = randomUUID();
  tenants.push(id);
  return id;
};

beforeAll(() => {
  redis = new Redis(process.env.REDIS_URL!);
});
afterAll(async () => {
  for (const t of tenants) await redis.del(decorationKey(t));
  redis.disconnect();
});

/** A plain picture large enough to be read (not an icon), different per colour. */
const picture = (background: string) =>
  sharp({ create: { width: 200, height: 120, channels: 3, background } })
    .png()
    .toBuffer();
const embedded = (png: Buffer) => `![](data:image/png;base64,${png.toString("base64")})`;

/** A gateway whose model answers with `kind` for every picture, counting what it was sent. */
function gateway(kind: PictureNote["kind"]) {
  const sent: Buffer[] = [];
  const ai = {
    providerFor: async () => ({
      name: "stub",
      generateJson: async (req: { images: { data: Buffer }[] }) => {
        sent.push(req.images[0]!.data);
        return {
          value: { kind, description: kind === "decoration" ? "A logo" : "A process with three steps", text: "" },
          model: "stub",
          usage: { inputTokens: 1, outputTokens: 1 },
          stopReason: "end",
          servedBy: null,
        };
      },
    }),
    admitTenant: async () => {},
    record: async () => {},
  } as unknown as AiGateway;
  return { ai, sent };
}
const quiet = { warn() {} };

describe("the organisation's memory of decorations", () => {
  it("knows a picture once its describer called it decoration, for that organisation only", async () => {
    const memory = decorationMemory(redis);
    const [one, other] = [tenant(), tenant()];
    const logo = await picture("#123456");
    expect(await memory.known(one, logo)).toBe(false);
    await memory.remember(one, logo);
    expect(await memory.known(one, logo)).toBe(true);
    expect(await memory.known(other, logo)).toBe(false);
    expect(await memory.known(one, await picture("#654321"))).toBe(false);
  });

  it("keeps only hashes, for at most 30 days from its first entry, and no more than its most", async () => {
    const memory = decorationMemory(redis);
    const t = tenant();
    const logo = await picture("#abcdef");
    await memory.remember(t, logo);
    expect(await redis.smembers(decorationKey(t))).toEqual([pictureHash(logo)]);
    const ttl = await redis.ttl(decorationKey(t));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(DECORATION_DAYS * 86400);
    // A later entry doesn't extend it.
    await redis.expire(decorationKey(t), 100);
    await memory.remember(t, await picture("#fedcba"));
    expect(await redis.ttl(decorationKey(t))).toBeLessThanOrEqual(100);

    const full = tenant();
    await redis.sadd(
      decorationKey(full),
      Array.from({ length: DECORATION_MAX }, (_, i) => `h${i}`),
    );
    await memory.remember(full, logo);
    expect(await redis.scard(decorationKey(full))).toBe(DECORATION_MAX);
    expect(await memory.known(full, logo)).toBe(false);
  });

  it("goes with the organisation", async () => {
    const t = tenant();
    await decorationMemory(redis).remember(t, await picture("#0a0a0a"));
    await forgetDecorations(redis, t, quiet);
    expect(await redis.exists(decorationKey(t))).toBe(0);
  });
});

describe("the describer with the memory", () => {
  it("sends a logo it called decoration once, and a picture with content every time", async () => {
    const t = tenant();
    const memory = decorationMemory(redis);
    const logo = await picture("#336699");
    const deco = gateway("decoration");
    const describe = pictureDescriber(deco.ai, quiet, memory);
    expect((await describe(t, logo, "a.pdf"))?.kind).toBe("decoration");
    expect((await describe(t, logo, "b.pdf"))?.kind).toBe("decoration");
    expect(deco.sent).toHaveLength(1);

    const diagram = await picture("#993366");
    const content = gateway("diagram");
    const again = pictureDescriber(content.ai, quiet, memory);
    await again(t, diagram, "a.pdf");
    await again(t, diagram, "b.pdf");
    expect(content.sent).toHaveLength(2);
    expect(await memory.known(t, diagram)).toBe(false);
  });

  it("describes as before when Redis can't be reached", async () => {
    const down = new Redis("redis://127.0.0.1:1/0", {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
    });
    const deco = gateway("decoration");
    const describe = pictureDescriber(deco.ai, quiet, decorationMemory(down));
    const t = tenant();
    const logo = await picture("#112233");
    expect((await describe(t, logo, "a.pdf"))?.kind).toBe("decoration");
    expect((await describe(t, logo, "b.pdf"))?.kind).toBe("decoration");
    expect(deco.sent).toHaveLength(2);
    down.disconnect();
  });
});

describe("one document's pictures across its parts", () => {
  it("describes a picture on many pages once, also when the pages come in batches", async () => {
    const t = tenant();
    const logo = await picture("#445566");
    const diagram = await picture("#778899");
    const content = gateway("diagram");
    const describe = pictureDescriber(content.ai, quiet);
    const seen = new Map<string, string>();
    const options = { tenantId: t, context: "long.pdf", describe, max: 50, maxPixels: 10_000_000, seen };
    const first = await describeEmbedded(`${embedded(logo)}\n\nPage 1\n\n${embedded(logo)}`, options);
    const second = await describeEmbedded(`${embedded(logo)}\n\nPage 51\n\n${embedded(diagram)}`, options);
    expect(content.sent.map(pictureHash)).toEqual([pictureHash(logo), pictureHash(diagram)]);
    expect([first.described, second.described]).toEqual([1, 1]);
    // The batch that met the picture again still says what it shows.
    expect(second.markdown.match(/Picture \(diagram\)/g)).toHaveLength(2);
  });
});
