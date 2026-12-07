import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CommunityBoard, CommunityTopic } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  platformJobRunner,
  runPlatformJob,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import type { PlatformJobRunner } from "../src/ops/platform-jobs.js";

/*
 * The platform's decisions on the community board come from the admin console as platform jobs
 * (ADR 0450): keeping or hiding a reported post, removing one, muting and unmuting in a general area.
 * The portal does them as its moderators' routes do, with the statement of reasons naming the operator.
 */
const IP = "10.40.0.9";
let ctx: TestContext, runner: PlatformJobRunner, author: AuthResponse & { accountId: string }, reader: AuthResponse;
const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), remoteAddress: IP, ...(payload ? { payload } : {}) });
const general = async (u: AuthResponse) =>
  ((await call(u, "GET", "/v1/community")).json() as CommunityBoard).areas.find(
    (a) => a.kind === "general" && !a.moderatorsPost,
  )!;
const OPERATOR = "support@console.test";

async function person(name: string) {
  const email = `${uniqueSlug(name)}@decisions.test`;
  const s = await operatorSession(ctx, email, IP);
  return {
    ...s,
    accountId: (await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`)[0]!.id,
  };
}
async function postAndReport() {
  const area = await general(author);
  const t = (
    await call(author, "POST", "/v1/community/topics", {
      areaId: area.id,
      title: uniqueSlug("Topic"),
      body: "Buy cheap watches here!",
    })
  ).json() as CommunityTopic;
  const post = t.posts[0]!;
  expect((await call(reader, "POST", `/v1/community/posts/${post.id}/report`, { reason: "Spam" })).statusCode).toBe(
    201,
  );
  const [report] = await ctx.services.sql<
    { id: string }[]
  >`select id from community_reports where post_id = ${post.id}`;
  return { area, topic: t.topic, post, reportId: report!.id };
}
const statementOf = async (itemId: string) =>
  (
    await ctx.services.sql<{ action: string; decidedBy: string; operator: string | null }[]>`
    select action, decided_by, operator from statements_of_reasons where item_id = ${itemId} order by created_at desc limit 1`
  )[0];

beforeAll(async () => {
  ctx = await createTestApp();
  runner = platformJobRunner(ctx);
  author = await person("author");
  reader = await person("reader");
}, 120_000);
afterAll(async () => {
  await ctx?.close();
});

describe("the platform's decisions on the community board (ADR 0450)", () => {
  it("hides a reported post with a statement of reasons and settles its reports", async () => {
    const { post, reportId } = await postAndReport();
    const short = await runPlatformJob(
      ctx,
      runner,
      "community_report_resolve",
      { reportId, outcome: "hidden", facts: "spam" },
      undefined,
      OPERATOR,
    );
    expect(short).toMatchObject({ status: "failed", error: "reason_required" });
    const done = await runPlatformJob(
      ctx,
      runner,
      "community_report_resolve",
      { reportId, outcome: "hidden", facts: "Advertising is not allowed here." },
      undefined,
      OPERATOR,
    );
    expect(done.status, done.errorDetail ?? "").toBe("done");
    expect(done.result).toMatchObject({ postId: post.id, outcome: "hidden", reports: 1 });
    expect(await statementOf(post.id)).toMatchObject({
      action: "content_hidden",
      decidedBy: "platform",
      operator: OPERATOR,
    });
    const [r] = await ctx.services.sql<
      { outcome: string }[]
    >`select outcome from community_reports where id = ${reportId}`;
    expect(r!.outcome).toBe("hidden");
    expect(
      (
        await runPlatformJob(
          ctx,
          runner,
          "community_report_resolve",
          { reportId, outcome: "kept" },
          undefined,
          OPERATOR,
        )
      ).error,
    ).toBe("report_resolved");
  });

  it("removes a post into its author's trash, never to be restored", async () => {
    const { post } = await postAndReport();
    const done = await runPlatformJob(
      ctx,
      runner,
      "community_post_remove",
      { postId: post.id, reason: "Advertising for counterfeit goods." },
      undefined,
      OPERATOR,
    );
    expect(done.status, done.errorDetail ?? "").toBe("done");
    const [p] = await ctx.services.sql<
      { deleted: boolean }[]
    >`select deleted_at is not null as deleted from community_posts where id = ${post.id}`;
    expect(p!.deleted).toBe(true);
    const [trash] = await ctx.services.sql<
      { moderated: boolean }[]
    >`select moderated from trash_items where kind = 'community_post' and item_id = ${post.id}`;
    expect(trash!.moderated).toBe(true);
    expect(await statementOf(post.id)).toMatchObject({
      action: "content_removed",
      decidedBy: "platform",
      operator: OPERATOR,
    });
    expect(
      (
        await runPlatformJob(
          ctx,
          runner,
          "community_post_remove",
          { postId: post.id, reason: "Advertising again, removed." },
          undefined,
          OPERATOR,
        )
      ).error,
    ).toBe("post_deleted");
  });

  it("mutes and unmutes in a general area", async () => {
    const area = await general(author);
    const muted = await runPlatformJob(
      ctx,
      runner,
      "community_mute",
      { areaId: area.id, accountId: author.accountId, days: 3, reason: "Repeated advertising" },
      undefined,
      OPERATOR,
    );
    expect(muted.status, muted.errorDetail ?? "").toBe("done");
    expect(
      (await call(author, "POST", "/v1/community/topics", { areaId: area.id, title: "More", body: "x" })).json().error,
    ).toBe("community_muted");
    expect(await statementOf(area.id)).toMatchObject({ action: "muted", decidedBy: "platform", operator: OPERATOR });
    expect(
      (
        await runPlatformJob(
          ctx,
          runner,
          "community_unmute",
          { areaId: area.id, accountId: author.accountId },
          undefined,
          OPERATOR,
        )
      ).status,
    ).toBe("done");
    expect(
      (
        await runPlatformJob(
          ctx,
          runner,
          "community_unmute",
          { areaId: area.id, accountId: author.accountId },
          undefined,
          OPERATOR,
        )
      ).error,
    ).toBe("not_muted");
  });

  it("leaves an organisation's areas to the organisation", async () => {
    const owner = await signup(ctx.app);
    const [area] = await ctx.services.sql<{ id: string }[]>`
      insert into community_areas (kind, tenant_id, title, description, position) values ('organisation', ${owner.user.tenantId}, 'Ours', '', 0) returning id`;
    const refused = await runPlatformJob(
      ctx,
      runner,
      "community_mute",
      { areaId: area!.id, accountId: author.accountId, days: 1, reason: "No" },
      undefined,
      OPERATOR,
    );
    expect(refused).toMatchObject({ status: "failed", error: "not_platform_area" });
  });
});
