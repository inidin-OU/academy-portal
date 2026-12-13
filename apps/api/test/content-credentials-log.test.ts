import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ContentCredentialsUnavailable, markAiMedia, resetContentCredentials } from "../src/media/provenance.js";
import { TEST_C2PA_CHAIN, TEST_C2PA_KEY, TEST_C2PA_SIGNER } from "./fixtures/c2pa-test-ca.js";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * A line for every file the AI made as it went through the marking (ADR 0310): what it came with
 * and what the portal did, so what the providers really send can be read from the log.
 */

function png(): Buffer {
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(t));
    return Buffer.concat([l, t, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 4 }, () => Buffer.from([0, ...Array(4).fill([30, 58, 138]).flat()])));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let ctx: TestContext;
const sql = () => ctx.services.sql;
interface Line {
  kind: string;
  generator: string;
  mediaType: string | null;
  bytes: string;
  cameState: string | null;
  cameSigner: string | null;
  cameAi: boolean | null;
  outcome: string;
  reason: string | null;
  mode: string;
  keySource: string;
}
/** The lines as they are once the writes, which nobody waits for, have landed. */
async function lines(count: number): Promise<Line[]> {
  for (let i = 0; i < 100; i++) {
    const rows = await sql()<
      Line[]
    >`select kind, generator, media_type, bytes, came_state, came_signer, came_ai, outcome, reason, mode, key_source from content_credentials_log order by id`;
    if (rows.length >= count) return rows;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`fewer than ${count} lines`);
}

const library = process.env.C2PA_LIBRARY_PATH;
const loads = (() => {
  try {
    if (!library || !existsSync(library)) return false;
    createRequire(import.meta.url)(library);
    return true;
  } catch {
    return false;
  }
})();

beforeAll(async () => {
  ctx = await createTestApp();
}, 120_000);
afterAll(async () => {
  await sql()`delete from content_credentials_log`;
  resetContentCredentials();
  await ctx.close();
});
beforeEach(async () => {
  await sql()`delete from content_credentials_log`;
  resetContentCredentials();
});

const off = { cert: null, key: null, alg: "es256" as const, tsaUrl: null, socket: null, stored: null };

describe("the log of marked files", () => {
  it("keeps what an unsigned file was and why it left without a signature, and nothing of a person", async () => {
    const file = png();
    await markAiMedia({ contentCredentials: off }, file, { generator: 'FLUX.2 [pro] <b>"x"', kind: "cover" });
    const [line] = await lines(1);
    expect(line).toMatchObject({
      kind: "cover",
      generator: "FLUX.2 [pro] b x",
      mediaType: "image/png",
      bytes: String(file.length),
      outcome: "none",
      mode: "test",
      keySource: "file",
    });
    expect(line!.reason).toBeTruthy();
    const columns = await sql()<
      { columnName: string }[]
    >`select column_name from information_schema.columns where table_name = 'content_credentials_log'`;
    expect(
      columns.map((c) => c.columnName).filter((c) => /tenant|user|person|account|name|title|path|key$/.test(c)),
    ).toEqual([]);
  });

  it("the app's role can't read it", async () => {
    await expect(
      sql().begin(async (tx) => {
        await tx`set local role academy_app`;
        return tx`select 1 from content_credentials_log`;
      }),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe.skipIf(!loads)("the log, with signing", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2pa-log-"));
  writeFileSync(join(dir, "chain.pem"), TEST_C2PA_CHAIN);
  writeFileSync(join(dir, "key.pem"), TEST_C2PA_KEY);
  writeFileSync(
    join(dir, "anchors.pem"),
    TEST_C2PA_CHAIN.slice(TEST_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
  );
  const file = { ...off, cert: join(dir, "chain.pem"), key: join(dir, "key.pem") };

  it("tells a file the portal signed from one that came signed by a signer it knows, or doesn't know", async () => {
    // Came without credentials: signed here.
    const ours = await markAiMedia({ contentCredentials: file }, png(), {
      generator: "OpenAI gpt-4o-mini-tts (coral)",
      kind: "lessonAudio",
    });
    // The same file comes in again, now carrying credentials: once to a server that knows the signer, once to one that doesn't.
    await markAiMedia({ contentCredentials: { ...file, trustAnchors: join(dir, "anchors.pem") } }, ours.data, {
      generator: "OpenAI GPT Image",
      kind: "slide",
    });
    resetContentCredentials();
    await markAiMedia({ contentCredentials: file }, ours.data, { generator: "HeyGen", kind: "avatarVideo" });
    // The log is written beside the answer, over several connections: the lines' order isn't the calls'.
    const kept = await lines(3);
    const [first, second, third] = ["lessonAudio", "slide", "avatarVideo"].map((k) => kept.find((l) => l.kind === k));
    expect(first).toMatchObject({
      generator: "OpenAI gpt-4o-mini-tts (coral)",
      kind: "lessonAudio",
      cameState: "none",
      cameSigner: null,
      outcome: "ours",
      reason: null,
    });
    expect(second).toMatchObject({
      generator: "OpenAI GPT Image",
      cameState: "trusted",
      cameSigner: TEST_C2PA_SIGNER,
      cameAi: true,
      outcome: "provider",
    });
    expect(third).toMatchObject({
      generator: "HeyGen",
      cameState: "unrecognised",
      cameSigner: TEST_C2PA_SIGNER,
      cameAi: true,
      outcome: "provider-unrecognised",
    });
  });

  it("says when production made no file", async () => {
    await expect(
      markAiMedia({ contentCredentials: { ...file, mode: "production" } }, png(), {
        generator: "FLUX.2 [pro]",
        kind: "cover",
      }),
    ).rejects.toBeInstanceOf(ContentCredentialsUnavailable);
    const [line] = await lines(1);
    expect(line).toMatchObject({ outcome: "refused", mode: "production", cameState: "none" });
    expect(line!.reason).toMatch(/isn't under a certification authority/);
  });
});
