import { readdir } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateKitTopicRequest } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { pruneFileTexts, readKitFile } from "../src/kits/files.js";
import { checkDueSources } from "../src/kits/sources.js";
import { createTopic } from "../src/kits/store.js";
import { intakeDir } from "../src/knowledge/intake.js";
import type { PlatformJobRunner } from "../src/ops/platform-jobs.js";
import { createTestApp, platformJobRunner, type PlatformJobRow, type TestContext } from "./helpers.js";
import { EICAR, fakeClamd } from "./file-fixtures.js";

/** The platform's own files in the course factory's register (ADR 0404): read, sealed, the file gone. */

let ctx: TestContext;
let runner: PlatformJobRunner;
const clamd = fakeClamd();
const OPERATOR = "content@console.test";
const DECLARED = "We confirm that this material belongs to the platform.";

beforeAll(async () => {
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, clamdSocket: await clamd.start() } });
  runner = platformJobRunner(ctx);
}, 60_000);
afterAll(async () => {
  await ctx.close();
  clamd.stop();
});

async function job(payload: object, blob: Buffer): Promise<PlatformJobRow> {
  const [row] = await ctx.services.sql<{ id: string }[]>`
    insert into platform_jobs (kind, payload, blob, requested_by) values ('kit_source_file', ${ctx.services.sql.json(payload as never)}, ${blob}, ${OPERATOR}) returning id`;
  while (await runner.processNext());
  return (
    await ctx.services.sql<
      PlatformJobRow[]
    >`select status, result, error, error_detail, blob from platform_jobs where id = ${row!.id}`
  )[0]!;
}

const HANDBOOK = Buffer.from("# Academy handbook\n\nTrainers publish a course from the course studio.");

describe("the platform's own files", () => {
  it("are read in, sealed, given to a topic, and the file is gone", async () => {
    const topic = await createTopic(
      ctx.services.sql,
      CreateKitTopicRequest.parse({ key: `handbook-${Date.now()}`, title: "The Academy" }),
      null,
      null,
    );
    const done = await job(
      { name: "handbook.md", origin: "own", confirmed: true, declaration: DECLARED, topicId: topic },
      HANDBOOK,
    );
    expect(done.status, done.errorDetail ?? "").toBe("done");
    expect(done.blob).toBeNull();
    expect((await readdir(intakeDir()).catch(() => [])).filter((f) => f.startsWith("platform-"))).toEqual([]);
    const url = done.result!.url as string;
    expect(url).toMatch(/^file:sha256:[0-9a-f]{64}$/);
    const [entry] = await ctx.services.sql<
      { kind: string; origin: string; status: string; use: string; declaration: string; tenantId: string | null }[]
    >`
      select kind, origin, status, use, declaration, tenant_id from kit_sources where url = ${url}`;
    expect(entry).toMatchObject({
      kind: "file",
      origin: "own",
      status: "ok",
      use: "free",
      declaration: DECLARED,
      tenantId: null,
    });
    // Sealed: the stored bytes aren't the text.
    const [stored] = await ctx.services.sql<
      { sealed: Buffer }[]
    >`select sealed from kit_source_texts t join kit_sources s on s.id = t.source_id where s.url = ${url}`;
    expect(stored!.sealed.toString("utf8")).not.toContain("course studio");
    // The factory reads it as a page, own material it may quote.
    expect(await readKitFile(ctx.services.sql, ctx.services.kms, url)).toMatchObject({
      title: "handbook",
      own: true,
      text: expect.stringContaining("course studio"),
    });
    const given = await ctx.services
      .sql`select 1 from kit_topic_sources ts join kit_sources s on s.id = ts.source_id where ts.topic_id = ${topic} and s.url = ${url}`;
    expect(given.length).toBe(1);
    // The topic's sources show it like any entry.
    const { topicSources } = await import("../src/kits/sources.js");
    expect((await topicSources(ctx.services.sql, topic)).given.map((g) => g.url)).toEqual([url]);
    // The monthly check never fetches a file entry.
    await ctx.services.sql`update kit_sources set next_check_at = now() - interval '1 day' where url = ${url}`;
    const inspected: string[] = [];
    await checkDueSources(ctx.services.sql, async (u) => (inspected.push(u), { ok: false, reason: "failed" }), 500);
    expect(inspected).not.toContain(url);
  });

  it("ask for the confirmation and the proof, and refuse what fails the checks", async () => {
    expect((await job({ name: "a.md", origin: "own" }, HANDBOOK)).error).toBe("validation_failed");
    expect(
      (await job({ name: "a.md", origin: "licensed_permanent", confirmed: true, declaration: DECLARED }, HANDBOOK))
        .error,
    ).toBe("validation_failed");
    expect((await job({ name: "talk.mp3", origin: "licensed_analysis" }, Buffer.from("ID3"))).error).toBe(
      "file_type_unsupported",
    );
    const renamed = await job(
      { name: "notes.md", origin: "licensed_analysis" },
      Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
    );
    expect([renamed.error, renamed.errorDetail]).toEqual(["file_refused", "file_type_mismatch"]);
    const infected = await job({ name: "notes.txt", origin: "licensed_analysis" }, Buffer.from(EICAR));
    expect(infected.error).toBe("malware_found");
    expect(infected.blob).toBeNull();
  });

  it("keeps text for analysis only until its topics are approved, and replaces an old version", async () => {
    const topic = await createTopic(
      ctx.services.sql,
      CreateKitTopicRequest.parse({ key: `norm-${Date.now()}`, title: "A norm" }),
      null,
      null,
    );
    const first = await job(
      { name: "norm.md", origin: "licensed_analysis", topicId: topic },
      Buffer.from("# Norm\n\nVersion one."),
    );
    expect(first.status).toBe("done");
    const oldId = first.result!.sourceId as string;
    const [expiry] = await ctx.services.sql<
      { expiresAt: Date }[]
    >`select expires_at from kit_source_texts where source_id = ${oldId}`;
    expect((expiry!.expiresAt.getTime() - Date.now()) / 86_400_000).toBeGreaterThan(89);
    expect((await readKitFile(ctx.services.sql, ctx.services.kms, first.result!.url as string))!.own).toBe(false);

    const second = await job(
      { name: "norm.md", origin: "licensed_analysis", replaces: oldId },
      Buffer.from("# Norm\n\nVersion two."),
    );
    expect(second.result!.replaced).toBe(oldId);
    const newId = second.result!.sourceId as string;
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from kit_sources where id = ${oldId}`)[0]!.status,
    ).toBe("withdrawn");
    expect((await ctx.services.sql`select 1 from kit_source_texts where source_id = ${oldId}`).length).toBe(0);
    expect(
      (
        await ctx.services.sql<
          { sourceId: string }[]
        >`select source_id from kit_topic_sources where topic_id = ${topic}`
      ).map((r) => r.sourceId),
    ).toEqual([newId]);

    // A topic without approved blocks keeps it; once every block is approved, the text goes.
    expect(await pruneFileTexts(ctx.services.sql)).toBe(0);
    const [block] = await ctx.services.sql<
      { id: string }[]
    >`insert into kit_blocks (topic_id, key, title, minutes) values (${topic}, 'b1', 'One', 10) returning id`;
    await ctx.services
      .sql`insert into kit_block_versions (block_id, content_version, language, variant, status, body, body_hash) values (${block!.id}, 1, 'en', 'base', 'approved', '{}'::jsonb, 'h')`;
    expect(await pruneFileTexts(ctx.services.sql)).toBe(1);
    expect(
      (await ctx.services.sql<{ status: string }[]>`select status from kit_sources where id = ${newId}`)[0]!.status,
    ).toBe("gone");
    expect(await readKitFile(ctx.services.sql, ctx.services.kms, second.result!.url as string)).toBeNull();
  });
});
