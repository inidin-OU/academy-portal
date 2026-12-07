// The platform jobs for access links and erasing a membership, and for content and services: material pictures,
// failed videos, lab projects, play-throughs, knowledge providers, course orders and the LTI key. One part of the
// platform-jobs tests.
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateEnvironmentRequest, type AuthResponse } from "@academy/contracts";
import { hashPassword } from "../src/auth/passwords.js";
import { clearLimit } from "../src/auth/ratelimit.js";
import { loadConfig } from "../src/config.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import type { PlatformJobRunner } from "../src/ops/platform-jobs.js";
import {
  addUser,
  bearer,
  consoleStandIn,
  createTestApp,
  offerAiToLearners,
  platformAccountSession,
  platformJobRunner,
  platformKnowledgeProvider,
  signup,
  type TestContext,
} from "./helpers.js";
import { SaveKnowledgeProviderRequest } from "@academy/contracts";
import { KnowledgeProviders } from "../src/commons/providers.js";
import { onKitOrderChanged, type KitOrderEvent } from "../src/kits/order.js";

/** Platform jobs (ADR 0262): the admin console writes a row, the portal's worker does it and writes the outcome back. */

let ctx: TestContext;
let runner: PlatformJobRunner;
const OPERATOR = "support@console.test";
/** The organisation's instruction (ADR 0433) when no administrator can be reached: the note says how support checked it. */
const NO_ADMIN = {
  exception: "no_reachable_admin",
  verification: "Called the managing director at the number in the commercial register.",
};

beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
  runner = platformJobRunner(ctx);
}, 60_000);
afterAll(() => ctx.close());

interface JobRow {
  status: string;
  result: Record<string, unknown> | null;
  error: string | null;
  errorDetail: string | null;
  blob: Buffer | null;
  finishedAt: Date | null;
}

/** As the console does it: a row, nothing else. */
async function ask(kind: string, payload: object, blob?: Buffer): Promise<string> {
  const [job] = await ctx.services.sql<{ id: string }[]>`
    insert into platform_jobs (kind, payload, blob, requested_by) values (${kind}, ${ctx.services.sql.json(payload as never)}, ${blob ?? null}, ${OPERATOR}) returning id`;
  return job!.id;
}
const outcome = async (id: string) =>
  (
    await ctx.services.sql<
      JobRow[]
    >`select status, result, error, error_detail, blob, finished_at from platform_jobs where id = ${id}`
  )[0]!;
/** Asks, lets the worker take every waiting job, and returns this one's outcome. */
async function run(kind: string, payload: object, blob?: Buffer): Promise<JobRow> {
  const id = await ask(kind, payload, blob);
  while (await runner.processNext());
  return outcome(id);
}

const mailer = () => ctx.services.mailer as MemoryMailer;
const auditOf = async (tenantId: string, action: string) =>
  ctx.services.sql<
    { actorId: string | null; details: Record<string, unknown> }[]
  >`select actor_id, details from audit_log where tenant_id = ${tenantId} and action = ${action}`;

describe("platform jobs", () => {
  it("email an access link to the person and never hand it to the console", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const invitedEmail = `invited-${randomBytes(3).toString("hex")}@${owner.slug}.test`;
    const invited = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/users",
        headers: bearer(owner.token),
        payload: { email: invitedEmail, name: "Ina", roles: ["student"] },
      })
    ).json().user;

    const invite = await run("access_link", { userId: invited.id, instruction: NO_ADMIN });
    expect(invite).toMatchObject({ status: "done", result: { purpose: "invite", emailed: true } });
    expect(mailer().last(invitedEmail)!.html).toContain("/auth/invite#token=");
    const reset = await run("access_link", { userId: learner.user.id, instruction: NO_ADMIN });
    expect(reset.result).toEqual({ purpose: "reset", emailed: true });
    expect(mailer().last(learner.user.email)!.html).toContain("/auth/reset#token=");
    expect(JSON.stringify(await ctx.services.sql`select result from platform_jobs`)).not.toContain("#token=");
    expect(await auditOf(owner.user.tenantId, "operator.access_link_emailed")).toHaveLength(2);

    // A free learner's account without a password gets a sign-in link.
    const email = `free-${randomBytes(3).toString("hex")}@learner.test`;
    const [free] = await ctx.services.sql<
      { id: string }[]
    >`insert into accounts (email, name, email_verified_at) values (${email}, 'Fritz', now()) returning id`;
    expect((await run("access_link", { accountId: free!.id })).result).toEqual({ purpose: "magic", emailed: true });
    expect(mailer().last(email)!.html).toContain("/auth/magic#token=");
  });

  it("erase a membership as its organisation would; never the last administrator", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const done = await run("erase_person", { userId: learner.user.id, instruction: NO_ADMIN });
    expect(done).toMatchObject({ status: "done", result: { accountGone: true, told: true } });
    // Told at the address the person had (ADR 0305).
    expect(mailer().last(learner.user.email)!.subject).toContain("removed your membership");
    const [gone] = await ctx.services.sql<
      { name: string; erasedAt: Date | null }[]
    >`select name, erased_at from users where id = ${learner.user.id}`;
    expect(gone).toMatchObject({ name: "Deleted user" });
    expect(await run("erase_person", { userId: learner.user.id, instruction: NO_ADMIN })).toMatchObject({
      status: "failed",
      error: "already_erased",
    });
    expect(await run("erase_person", { userId: owner.user.id, instruction: NO_ADMIN })).toMatchObject({
      status: "failed",
      error: "last_admin",
    });
    // Free learners delete their own account; the console can't.
    expect(await run("erase_person", { accountId: owner.user.id })).toMatchObject({
      status: "failed",
      error: "validation_failed",
    });
    expect((await auditOf(owner.user.tenantId, "operator.member_removed"))[0]!.details).toMatchObject({
      operator: OPERATOR,
      email: learner.user.email,
    });
  });

  it("upload pictures for the standard material list and read shops' pages", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
      "base64",
    );
    const [entry] = await ctx.services.sql<{ id: string }[]>`
      insert into material_standard_entries (category, names, units, position) values ('crafting', ${ctx.services.sql.json({ en: "Scissors" })}, ${ctx.services.sql.json({ en: "pair" })}, 1) returning id`;
    const up = await run("material_picture_upload", { entryId: entry!.id }, png);
    expect(up.status, up.errorDetail ?? "").toBe("done");
    const picture = up.result!.picture as string;
    expect(picture).toMatch(/^platform\/.+\.png$/);
    expect(up.blob).toBeNull();
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/material-pictures/${picture}`,
          headers: bearer((await platformAccountSession(ctx)).token),
        })
      ).statusCode,
    ).toBe(200);
    const [saved] = await ctx.services.sql<
      { picture: string }[]
    >`select picture from material_standard_entries where id = ${entry!.id}`;
    expect(saved!.picture).toBe(picture);
    expect(await run("material_picture_upload", {}, Buffer.from("not a picture"))).toMatchObject({
      status: "failed",
      error: "unsupported_image",
    });
    expect(await run("material_picture_upload", {})).toMatchObject({ status: "failed", error: "validation_failed" });

    const shop: Server = createServer((_req, res) => {
      res.setHeader("content-type", "text/html");
      res.end(
        `<html><head><meta property="og:title" content="Good scissors"><meta property="product:price:amount" content="12,99"><meta property="product:price:currency" content="EUR"></head></html>`,
      );
    });
    await new Promise<void>((resolve) => shop.listen(0, "127.0.0.1", resolve));
    try {
      const url = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/scissors`;
      const found = await run("material_from_link", { url });
      expect(found.status, found.errorDetail ?? "").toBe("done");
      expect(found.result!.found).toMatchObject({ url, title: "Good scissors", priceCents: 1299, currency: "eur" });
    } finally {
      await new Promise((resolve) => shop.close(resolve));
    }
    expect(await run("material_from_link", { url: "ftp://example.test/x" })).toMatchObject({
      status: "failed",
      error: "validation_failed",
    });
  });

  it("put a failed video back in the media queue, into the organisation's audit trail (the console writes none of its rows)", async () => {
    const owner = await signup(ctx.app);
    const sql = ctx.services.sql;
    const tenantId = owner.user.tenantId;
    const [v] = await sql<{ id: string }[]>`
      insert into video_assets (tenant_id, status, original_filename, content_type, size_bytes, error, created_by)
      values (${tenantId}, 'failed', 'talk.mp4', 'video/mp4', 1000, 'ffmpeg exited', ${owner.user.id}) returning id`;
    await sql`insert into media_jobs (tenant_id, video_asset_id, status, attempts, last_error) values (${tenantId}, ${v!.id}, 'failed', 3, 'ffmpeg exited')`;
    expect(await run("retry_video", {})).toMatchObject({ status: "failed", error: "validation_failed" });
    expect(await run("retry_video", { videoId: v!.id, extra: 1 })).toMatchObject({
      status: "failed",
      error: "validation_failed",
    });
    const done = await run("retry_video", { videoId: v!.id });
    expect(done.status, done.errorDetail ?? "").toBe("done");
    expect(done.result).toEqual({ ok: true });
    const [asset] = await sql<
      { status: string; error: string | null }[]
    >`select status, error from video_assets where id = ${v!.id}`;
    expect(asset).toEqual({ status: "queued", error: null });
    const [media] = await sql<
      { status: string; attempts: number; lastError: string | null }[]
    >`select status, attempts, last_error from media_jobs where video_asset_id = ${v!.id}`;
    expect(media).toEqual({ status: "queued", attempts: 0, lastError: null });
    expect(await auditOf(tenantId, "operator.video_retried")).toHaveLength(1);
    // Not failed any more: nothing to retry.
    expect(await run("retry_video", { videoId: v!.id })).toMatchObject({ status: "failed", error: "not_found" });
  });

  it("delete the old own lab projects, only when confirmed", async () => {
    const owner = await signup(ctx.app);
    const [p] = await ctx.services.sql<{ id: string }[]>`
      insert into lab_projects ${ctx.services.sql({ tenant_id: owner.user.tenantId, owner_id: owner.user.id, title: "Old", language: "python", files: ctx.services.sql.json({ "main.py": "print(1)\n" }), created_at: new Date("2026-01-01") } as never)} returning id`;
    expect(await run("lab_own_projects_delete", {})).toMatchObject({ status: "failed", error: "validation_failed" });
    const done = await run("lab_own_projects_delete", { confirm: true });
    expect(done.status).toBe("done");
    expect(done.result!.deleted).toBeGreaterThanOrEqual(1);
    expect(await ctx.services.sql`select 1 from lab_projects where id = ${p!.id}`).toHaveLength(0);
    const [logged] = await ctx.services.sql<
      { details: Record<string, unknown> }[]
    >`select details from platform_audit_log where action = 'platform.lab_own_projects.deleted' order by seq desc limit 1`;
    expect(logged!.details).toMatchObject({ operator: OPERATOR });
  });

  it("start a play-through of a reference project as its owner", async () => {
    const email = `content-${randomBytes(4).toString("hex")}@jobs.test`;
    const password = "Platform pass phrase 7!";
    const [a] = await ctx.services.sql<
      { id: string }[]
    >`insert into accounts (email, name, password_hash, email_verified_at) values (${email}, 'Cora', ${await hashPassword(password)}, now()) returning id`;
    await clearLimit(ctx.services.redis, "login-ip:127.0.0.1");
    const token = (
      (
        await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password } })
      ).json() as AuthResponse
    ).token;
    await consoleStandIn(ctx).referenceAuthor(a!.id, true);
    const call = (method: "POST" | "PUT", url: string, payload: object) =>
      ctx.app.inject({ method, url, headers: bearer(token), payload });
    // The platform's environment, written the way the admin console writes it.
    const envId = await createEnvironment(
      ctx.services.sql,
      {
        tenantId: null,
        ...CreateEnvironmentRequest.parse({
          key: `php-job-${randomBytes(3).toString("hex")}`,
          title: "PHP",
          spec: { base: "php-8.4", blocks: ["sqlite"], preview: { kind: "web-http" } },
        }),
      },
      null,
    );
    const env = await environmentView(ctx.services.sql, envId);
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;
    const made = await call("POST", "/v1/lab-projects", {
      title: "Reference",
      language: "php",
      environmentId: env.id,
      files: { "index.php": "<?php" },
    });
    expect(made.statusCode, made.body).toBe(201);
    const projectId = made.json().project.id as string;

    expect(await run("playthrough_start", { projectId, kind: "control" })).toMatchObject({
      status: "failed",
      error: "lab_no_milestones",
    });
    const set = await call("PUT", `/v1/lab-projects/${projectId}/milestones`, {
      milestones: [
        {
          key: "one",
          title: "One",
          goal: "Prints one.",
          tests: [{ key: "io", title: "One", expect: { contains: ["one"] } }],
          reference: { "index.php": "<?php echo 'one';" },
        },
      ],
    });
    expect(set.statusCode, set.body).toBe(200);
    const started = await run("playthrough_start", { projectId, kind: "control" });
    expect(started.status, started.errorDetail ?? "").toBe("done");
    const [queued] = await ctx.services.sql<
      { status: string; createdBy: string }[]
    >`select status, created_by from lab_playthroughs where id = ${started.result!.playthroughId as string}`;
    expect(queued).toEqual({ status: "queued", createdBy: a!.id });
    expect(await run("playthrough_start", { projectId, kind: "agent" })).toMatchObject({
      status: "failed",
      error: "lab_playthrough_running",
    });
    expect(
      await run("playthrough_start", { projectId: "00000000-0000-4000-8000-000000000000", kind: "control" }),
    ).toMatchObject({ status: "failed", error: "not_found" });
    // Not run here: the suite's other play-through tests take the oldest queued run.
    await ctx.services
      .sql`update lab_playthroughs set status = 'cancelled', finished_at = now() where id = ${started.result!.playthroughId as string}`;
  });

  it("search through one of the platform's knowledge providers as a test, nothing kept", async () => {
    const tag = randomBytes(3).toString("hex");
    const fetch = (async (input: string | URL) => {
      const url = String(input);
      if (!url.includes(`api-${tag}`)) throw new Error("not in the double");
      return new Response(
        JSON.stringify({
          data: {
            items: [
              {
                title: "PICTURE-Klausel",
                link: `https://news-${tag}.example.com/a/1`,
                body: "PIC 9 steht für eine Ziffer.",
              },
            ],
          },
        }),
        { headers: { "content-type": "application/json" } },
      );
    }) as never;
    const providers = new KnowledgeProviders({
      sql: ctx.services.sql,
      kms: ctx.services.kms,
      keyring: ctx.services.keyring,
      fetch,
    });
    const made = await platformKnowledgeProvider(
      ctx,
      SaveKnowledgeProviderRequest.parse({
        name: `Jobs ${tag}`,
        protocol: "rest",
        endpoint: `https://api-${tag}.example.com/search`,
        costPerCall: 0,
        enabled: true,
        rights: "Use for internal training, with the source named.",
        rest: {
          method: "GET",
          queryParam: "q",
          params: {},
          resultsPath: "data.items",
          titlePath: "title",
          urlPath: "link",
          textPath: "body",
        },
      }),
    );
    const withFake = platformJobRunner(ctx, { knowledgeProviders: providers });
    const run = async (payload: object) => {
      const [job] = await ctx.services.sql<
        { id: string }[]
      >`insert into platform_jobs (kind, payload, requested_by) values ('knowledge_provider_test', ${ctx.services.sql.json(payload as never)}, ${OPERATOR}) returning id`;
      while (await withFake.processNext());
      return outcome(job!.id);
    };
    try {
      const done = await run({ providerId: made.id, query: "PIC 9" });
      expect(done.status, done.errorDetail ?? "").toBe("done");
      expect(done.result).toEqual({
        test: {
          ok: true,
          error: null,
          hits: [{ title: "PICTURE-Klausel", url: `https://news-${tag}.example.com/a/1`, chars: 28 }],
        },
      });
      expect(await run({ providerId: made.id, query: "x" })).toMatchObject({
        status: "failed",
        error: "validation_failed",
      });
      expect(await run({ providerId: "00000000-0000-4000-8000-000000000000", query: "PIC 9" })).toMatchObject({
        status: "failed",
        error: "not_found",
      });
    } finally {
      await ctx.services.sql`delete from platform.knowledge_providers where id = ${made.id}`;
    }
  });

  it("cancel a person's course order; the order hears of it for its refund and notice", async () => {
    const owner = await signup(ctx.app);
    await offerAiToLearners(ctx.app, owner);
    const member = await addUser(ctx.app, owner, "student");
    expect(
      (
        await ctx.app.inject({
          method: "PUT",
          url: "/v1/admin/course-requests",
          headers: bearer(owner.token),
          payload: { requests: true, costCap: 2, hardCap: 4, downloads: false, perPersonMonth: null },
        })
      ).statusCode,
    ).toBe(200);
    const placed = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/kit-orders",
      headers: bearer(member.token),
      payload: { title: "Websites", language: "en", size: "short" },
    });
    expect(placed.statusCode, placed.body).toBe(201);
    const [order] = await ctx.services.sql<
      { id: string }[]
    >`select id from kit_jobs where kind = 'order' and owner_user_id = ${member.user.id}`;
    const heard: KitOrderEvent[] = [];
    const stop = onKitOrderChanged(async (e) => void heard.push(e));
    try {
      const done = await run("kit_order_cancel", { jobId: order!.id });
      expect(done).toMatchObject({ status: "done", result: { jobId: order!.id, status: "cancelled" } });
      expect(heard).toEqual([expect.objectContaining({ jobId: order!.id, status: "cancelled" })]);
      expect(await run("kit_order_cancel", { jobId: order!.id })).toMatchObject({
        status: "failed",
        error: "kit_job_finished",
      });
      expect(await run("kit_order_cancel", { jobId: "00000000-0000-4000-8000-000000000000" })).toMatchObject({
        status: "failed",
        error: "not_found",
      });
    } finally {
      stop();
    }
  });

  it("rotates the LTI tool's signing key with the staff member named, keeping the old key in the JWKS", async () => {
    const before = (await ctx.app.inject({ method: "GET", url: "/.well-known/jwks.json" })).json().keys as {
      kid: string;
    }[];
    const job = await run("lti_tool_key_rotate", {});
    expect(job.status, JSON.stringify(job)).toBe("done");
    const { kid, previous } = job.result as { kid: string; previous: string | null };
    const after = (await ctx.app.inject({ method: "GET", url: "/.well-known/jwks.json" })).json().keys as {
      kid: string;
    }[];
    expect(after.map((k) => k.kid)).toContain(kid);
    for (const k of before) expect(after.map((x) => x.kid)).toContain(k.kid);
    if (previous) expect(after.map((x) => x.kid)).toContain(previous);
    const [entry] = await ctx.services.sql<{ details: { operator: string } }[]>`
      select details from platform_audit_log where action = 'platform.lti_tool_key_rotated' and target = ${`lti-key:${kid}`}`;
    expect(entry!.details.operator).toBe(OPERATOR);
  });
});
