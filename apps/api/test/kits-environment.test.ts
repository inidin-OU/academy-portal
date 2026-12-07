import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ComposeKitCourseRequest,
  CreateKitTopicRequest,
  SaveKitProjectRequest,
  UpdateKitTopicRequest,
} from "@academy/contracts";
import {
  composeCourse,
  compositionView,
  createTopic,
  environmentFromDesign,
  saveProject,
  topicView,
  updateTopic,
} from "../src/kits/store.js";
import { createEnvironment } from "../src/labs/environments/store.js";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * A topic kit's lab environment: from its design, chosen, checked against its language, pinned in
 * compositions (ADR 0179, 0183). The lab's environments are the platform's, so only the platform's
 * topics take one from their design (ADR 0245); the admin console keeps those topics, here
 * they go through the same store functions.
 */

let ctx: TestContext;
const tag = randomBytes(3).toString("hex");
const topics: string[] = [];
const environments: string[] = [];

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  const sql = ctx.services.sql;
  for (const id of topics) {
    await sql`delete from kit_projects where topic_id = ${id}`;
    await sql`delete from kit_topics where id = ${id}`;
  }
  for (const id of environments) await sql`delete from lab_environments where id = ${id}`;
  await ctx.close();
});

const platformTopic = (body: object) => createTopic(ctx.services.sql, CreateKitTopicRequest.parse(body), null, null);
/** The environment from the topic's design, and the topic as it is then. */
async function fromDesign(id: string) {
  const { created } = await environmentFromDesign(ctx.services.sql, id, null);
  return { created, topic: await topicView(ctx.services.sql, id) };
}
const change = async (id: string, body: object) => (
  await updateTopic(ctx.services.sql, id, UpdateKitTopicRequest.parse(body)),
  topicView(ctx.services.sql, id)
);

/** A topic whose design chose PHP with MariaDB, PHPUnit and Git (as the planner writes it). */
async function designedTopic(name: string, labLanguage: string | null = null): Promise<string> {
  const id = await platformTopic({ key: `${name}-${tag}`, title: `PHP ${name}`, labLanguage });
  topics.push(id);
  const environment = {
    base: "php-8.4",
    blocks: ["mariadb", "phpunit", "git"],
    why: "Projekt mit Datenbank, Tests und Git",
  };
  await ctx.services
    .sql`update kit_topics set plan = ${ctx.services.sql.json({ didactics: { environment } } as never)} where id = ${id}`;
  return id;
}

describe("a topic kit's lab environment", () => {
  it("is made from the design once, found again for the same choice, and takes the topic's lab language", async () => {
    const first = await designedTopic("env-a");
    const made = await fromDesign(first);
    const topic = made.topic;
    expect(made.created).toBe(true);
    expect(topic).toMatchObject({
      labLanguage: "php",
      runtimeVersion: "8.4",
      labEnvironment: {
        key: `kit-env-a-${tag}`,
        version: 1,
        base: "php-8.4",
        blocks: ["mariadb", "phpunit", "git"],
        imageStatus: "pending",
      },
    });
    environments.push(topic.labEnvironment!.id);

    // The same choice on another topic: the platform's environment is reused, nothing new is made.
    const second = await designedTopic("env-b", "php");
    const again = await fromDesign(second);
    expect(again).toMatchObject({ created: false, topic: { labEnvironment: { id: topic.labEnvironment!.id } } });

    // A topic without a design environment has nothing to take.
    const plain = await platformTopic({ key: `env-c-${tag}`, title: "Ohne Entwurf" });
    topics.push(plain);
    await expect(fromDesign(plain)).rejects.toMatchObject({ code: "kit_design_without_environment" });
  });

  it("refuses an environment in another language and can be taken away", async () => {
    const id = await designedTopic("env-d", "php");
    const python = await createEnvironment(
      ctx.services.sql,
      {
        tenantId: null,
        key: `py-${tag}`,
        title: "Python",
        description: "",
        template: true,
        spec: {
          base: "python-3.12",
          blocks: ["pytest"],
          resources: "M",
          lifecycle: "session",
          preview: { kind: "none" },
          tests: ["io"],
        },
      },
      null,
    );
    environments.push(python);
    await expect(change(id, { labEnvironmentId: python })).rejects.toMatchObject({ code: "kit_environment_language" });
    await expect(change(id, { labEnvironmentId: "00000000-0000-4000-8000-000000000000" })).rejects.toMatchObject({
      statusCode: 404,
    });
    await fromDesign(id);
    expect((await change(id, { labEnvironmentId: null })).labEnvironment).toBeNull();
  });

  it("is pinned in a composition at the version it had then", async () => {
    const id = await designedTopic("env-e");
    const env = (await fromDesign(id)).topic.labEnvironment;
    await saveProject(
      ctx.services.sql,
      id,
      "guestbook",
      SaveKitProjectRequest.parse({
        title: "Gästebuch",
        summary: "Einträge speichern",
        spec: "Speichert Einträge.",
        milestones: [{ key: "first", title: "Erster Eintrag", goal: "Ein Eintrag bleibt" }],
      }),
    );
    const { items } = ComposeKitCourseRequest.parse({ items: [{ part: "project", milestone: "first" }] });
    const c = await compositionView(
      ctx.services.sql,
      await composeCourse(ctx.services.sql, id, { key: "guestbook", items, by: null }),
    );
    expect(c.labEnvironment).toEqual({ versionId: env!.versionId, key: env!.key, version: 1 });
  });
});
