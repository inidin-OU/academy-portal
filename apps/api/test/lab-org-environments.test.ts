import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateEnvironmentRequest,
  type AuthResponse,
  type EnvironmentView,
  type LabProject,
  type LabTask,
  type OrgEnvironmentsView,
} from "@academy/contracts";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Lab environments of organisations (ADR 0198): composed by trainers, allowed by administrators, used by tasks. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (auth: AuthResponse | string, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(typeof auth === "string" ? auth : auth.token),
    ...(payload ? { payload } : {}),
  });

/** A platform lab environment, written the way the admin console writes it (ADR 0183). */
async function platformEnvironment(input: object): Promise<EnvironmentView> {
  const id = await createEnvironment(
    ctx.services.sql,
    { tenantId: null, ...CreateEnvironmentRequest.parse(input) },
    null,
  );
  return environmentView(ctx.services.sql, id);
}

const phpWeb = (blocks: string[], resources = "M") => ({
  base: "php-8.4",
  blocks,
  resources,
  preview: { kind: "web-http" },
});

describe("lab environments of organisations", () => {
  it("are composed by trainers within what administrators allow, offered with the platform's templates, and run a class task's copies", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const platformTemplate = await platformEnvironment({
      key: `php-tpl-${randomBytes(3).toString("hex")}`,
      title: "PHP 8.4 Web (platform)",
      template: true,
      spec: phpWeb(["sqlite"]),
    });

    // The administrators say what may be used.
    expect(
      (await call(trainer, "PUT", "/v1/admin/lab-environment-settings", { blocks: ["sqlite"], resources: null }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call(owner, "PUT", "/v1/admin/lab-environment-settings", { blocks: ["nonsense"], resources: null }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await call(owner, "PUT", "/v1/admin/lab-environment-settings", {
          blocks: ["sqlite", "composer"],
          resources: ["S", "M"],
        })
      ).statusCode,
    ).toBe(200);
    const catalog = (await call(trainer, "GET", "/v1/lab-environments/catalog")).json();
    expect(catalog.settings).toEqual({ blocks: ["sqlite", "composer"], resources: ["S", "M"] });
    expect(catalog.catalog.bases.some((b: { key: string }) => b.key === "php-8.4")).toBe(true);

    // A trainer composes within it; outside it, the choice is refused.
    expect(
      (await call(trainer, "POST", "/v1/lab-environments/resolve", { spec: phpWeb(["mariadb"]) })).json().error,
    ).toBe("lab_env_block_not_allowed");
    expect(
      (
        await call(trainer, "POST", "/v1/lab-environments", {
          key: "php-big",
          title: "Groß",
          spec: phpWeb(["sqlite"], "L"),
        })
      ).json().error,
    ).toBe("lab_env_resources_not_allowed");
    const made = await call(trainer, "POST", "/v1/lab-environments", {
      key: "php-frontend",
      title: "PHP nur Frontend",
      spec: phpWeb([]),
    });
    expect(made.statusCode, made.body).toBe(201);
    const own = made.json().environment as EnvironmentView;
    expect(own.tenantId).toBe(owner.user.tenantId);
    // Templates are the administrators'.
    expect(
      (
        await call(trainer, "POST", "/v1/lab-environments", {
          key: "php-tpl",
          title: "Vorlage",
          template: true,
          spec: phpWeb(["sqlite"]),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(owner, "POST", "/v1/lab-environments", {
          key: "php-tpl",
          title: "Vorlage der Organisation",
          template: true,
          spec: phpWeb(["sqlite"]),
        })
      ).statusCode,
    ).toBe(201);

    const listed = (await call(trainer, "GET", "/v1/lab-environments/organisation")).json() as OrgEnvironmentsView;
    expect(listed.environments.map((e) => e.key).sort()).toEqual(["php-frontend", "php-tpl"]);
    expect(listed.templates.map((e) => e.title)).toEqual(
      expect.arrayContaining(["PHP 8.4 Web (platform)", "Vorlage der Organisation"]),
    );
    // The platform's environments are read, not changed; another organisation sees none of these.
    expect(
      (await call(trainer, "POST", `/v1/lab-environments/${platformTemplate.id}/versions`, { spec: phpWeb([]) }))
        .statusCode,
    ).toBe(403);
    const stranger = await signup(ctx.app);
    expect((await call(stranger, "GET", `/v1/lab-environments/${own.id}`)).statusCode).toBe(404);

    // A changed choice is a new version. Its blocks are this file's own: lab-environments builds
    // php-8.4 + composer until it is ready, and an image belongs to the choice's hash (run 10486).
    const changed = await call(trainer, "POST", `/v1/lab-environments/${own.id}/versions`, {
      spec: phpWeb(["composer", "sqlite"]),
    });
    expect(changed.statusCode, changed.body).toBe(201);
    expect((changed.json().environment as EnvironmentView).latest.version).toBe(2);

    // Testing it needs its image; then it is a project of the trainer's in the environment.
    expect((await call(trainer, "POST", `/v1/lab-environments/${own.id}/probe`)).json().error).toBe(
      "lab_environment_not_ready",
    );
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${(changed.json().environment as EnvironmentView).latest.resolution.hash}`;
    const probe = await call(trainer, "POST", `/v1/lab-environments/${own.id}/probe`);
    expect(probe.statusCode, probe.body).toBe(201);
    expect((probe.json().project as LabProject).environment).toMatchObject({ environmentId: own.id, version: 2 });

    // A class task in the environment: its language is the environment's, the learner's copy runs in its version.
    const klass = (await call(trainer, "POST", "/v1/classes", { name: `Web ${randomBytes(2).toString("hex")}` })).json()
      .class;
    await call(trainer, "POST", `/v1/classes/${klass.id}/members`, { userIds: [learner.user.id] });
    const task = (
      await call(trainer, "POST", `/v1/classes/${klass.id}/lab-tasks`, {
        title: "Rezeptseite",
        language: "python",
        environmentId: own.id,
      })
    ).json().task as LabTask;
    expect(task).toMatchObject({ language: "php", environment: { environmentId: own.id, version: 2 } });
    const copy = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project as LabProject;
    expect(copy.environment).toMatchObject({ environmentId: own.id, version: 2 });
    // Saved again with the same environment, the task keeps its version; a stranger's environment isn't offered.
    await call(trainer, "POST", `/v1/lab-environments/${own.id}/versions`, { spec: phpWeb(["sqlite"]) });
    const kept = (
      await call(trainer, "PUT", `/v1/lab-tasks/${task.id}`, {
        title: "Rezeptseite 2",
        language: "php",
        environmentId: own.id,
      })
    ).json().task as LabTask;
    expect(kept.environment?.version).toBe(2);
    const theirs = (
      await call(stranger, "POST", "/v1/lab-environments", { key: "theirs", title: "Fremd", spec: phpWeb([]) })
    ).json().environment as EnvironmentView;
    expect(
      (
        await call(trainer, "PUT", `/v1/lab-tasks/${task.id}`, {
          title: "x",
          language: "php",
          environmentId: theirs.id,
        })
      ).statusCode,
    ).toBe(404);
  });
});
