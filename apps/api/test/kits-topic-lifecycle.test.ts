import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, KitTopicSummary } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let token: string;
let org: AuthResponse & { slug: string };
const key = `cobol-life-${randomBytes(3).toString("hex")}`;
let made = 0;

beforeAll(async () => {
  ctx = await createTestApp();
  // An organisation's trainer (its owner) in its course factory (ADR 0245).
  org = await signup(ctx.app);
  token = org.token;
});
afterAll(async () => {
  const ids = (await ctx.services.sql<{ id: string }[]>`select id from kit_topics where key like ${`${key}%`}`).map(
    (t) => t.id,
  );
  await ctx.services.sql`delete from kit_jobs where topic_id = any(${ids}::uuid[])`;
  await ctx.services.sql`delete from kit_blocks where topic_id = any(${ids}::uuid[])`;
  await ctx.services.sql`delete from kit_topics where id = any(${ids}::uuid[])`;
  await ctx.close();
});

/** Each case its own topic with two open blocks: the cases pass in any order. */
async function topic(): Promise<string> {
  const id = (await api("POST", "/v1/admin/kits", { key: `${key}-${++made}`, title: "COBOL" })).json().topic
    .id as string;
  await api("PUT", `/v1/admin/kits/${id}/competencies`, {
    competencies: [
      {
        key: "syntax",
        title: "Syntax",
        observable: "schreibt ein lauffähiges Programm",
        level: "beginner",
        evidence: "ein Programm, das etwas ausgibt",
      },
    ],
  });
  for (const b of ["divisions", "pictures"])
    await api("PUT", `/v1/admin/kits/${id}/blocks/${b}`, { title: b, competencies: [{ key: "syntax" }] });
  return id;
}

const api = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const listed = async (topicId: string) =>
  ((await api("GET", "/v1/admin/kits")).json().topics as KitTopicSummary[]).find((t) => t.id === topicId);

describe("a topic kit's next steps, archive and delete (ADR 0226)", () => {
  it("starts a job for every open block at once and leaves out blocks a job works on", async () => {
    const topicId = await topic();
    const r = await api("POST", `/v1/admin/kits/${topicId}/jobs`, { kind: "write", costCap: 1.5 });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ started: ["divisions", "pictures"], skipped: [] });
    const jobs = (await api("GET", `/v1/admin/kits/${topicId}/jobs`)).json().jobs as {
      kind: string;
      costCap: number;
      blockKey: string;
      brief: unknown;
    }[];
    expect(jobs.map((j) => [j.kind, j.blockKey, j.costCap, j.brief]).sort()).toEqual([
      ["write", "divisions", 1.5, null],
      ["write", "pictures", 1.5, null],
    ]);
    expect((await api("POST", `/v1/admin/kits/${topicId}/jobs`, { kind: "write" })).json()).toEqual({
      started: [],
      skipped: ["divisions", "pictures"],
    });
    // Nothing to check yet: no block has a draft.
    expect((await api("POST", `/v1/admin/kits/${topicId}/jobs`, { kind: "check" })).json()).toEqual({
      started: [],
      skipped: [],
    });
  });

  it("archives a topic and brings it back as it was", async () => {
    const topicId = await topic();
    expect((await listed(topicId))!.archivedAt).toBeNull();
    const r = await api("POST", `/v1/admin/kits/${topicId}/archive`, { archived: true });
    expect(r.statusCode).toBe(200);
    expect(r.json().topic.archivedAt).toEqual(expect.any(String));
    expect((await listed(topicId))!.archivedAt).toEqual(expect.any(String));
    expect((await api("POST", `/v1/admin/kits/${topicId}/archive`, { archived: false })).json().topic).toMatchObject({
      archivedAt: null,
      blocks: 2,
    });
  });

  it("refuses to delete a topic the factory works on, then deletes it with everything in it", async () => {
    const topicId = await topic();
    expect((await api("POST", `/v1/admin/kits/${topicId}/jobs`, { kind: "write", costCap: 1.5 })).statusCode).toBe(201);
    const r = await api("DELETE", `/v1/admin/kits/${topicId}`);
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe("kit_topic_busy");
    for (const j of (await api("GET", `/v1/admin/kits/${topicId}/jobs`)).json().jobs as { id: string }[])
      await api("POST", `/v1/admin/kits/jobs/${j.id}/cancel`);
    expect((await api("DELETE", `/v1/admin/kits/${topicId}`)).statusCode).toBe(204);
    expect((await api("GET", `/v1/admin/kits/${topicId}`)).statusCode).toBe(404);
    const [left] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from kit_jobs where topic_id = ${topicId}`;
    expect(left!.n).toBe(0);
    const [logged] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where tenant_id = ${org.user.tenantId} and action = 'kit.topic_deleted' and details->>'target' = ${`kit_topic:${topicId}`}
    `;
    expect(logged!.n).toBe(1);
  });
});
