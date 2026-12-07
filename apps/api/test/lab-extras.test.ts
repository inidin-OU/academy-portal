import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { AuthResponse, LabProject } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { collabSnapshot } from "../src/modules/labs/projects.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0, maxActivePerUser: 3 } });
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

describe("the lab for free learners", () => {
  it("keeps own projects to platform accounts and an organisation's teaching staff", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const catalogue = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set external = true where id = ${catalogue.user.id}`;
    // In an organisation the lab is for courses, classes and tasks (ADR 0201), also with Pro.
    const [me] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${catalogue.user.id}`;
    await ctx.services.sql`insert into platform_plans (account_id) values (${me!.accountId})`;
    for (const who of [learner, catalogue]) {
      const refused = await call(who, "POST", "/v1/lab-projects", { title: "Page", language: "web" });
      expect(refused.statusCode).toBe(403);
      expect(refused.json().error).toBe("lab_own_projects_platform_only");
    }
    // The teaching staff prepares tasks and milestones in own projects.
    expect((await call(owner, "POST", "/v1/lab-projects", { title: "Mine", language: "web" })).statusCode).toBe(201);
  });
});

describe("editing a project together", () => {
  it("shares a project within the organisation through one collaborative document", async () => {
    const owner = await signup(ctx.app);
    const mate = await addUser(ctx.app, owner, "student");
    const files = { "main.py": "print('hi')\n", "util.py": "X = 1\n" };
    const project: LabProject = (
      await call(owner, "POST", "/v1/lab-projects", { title: "Pair", language: "python", files })
    ).json().project;
    expect(project).toMatchObject({ role: "owner", collabDocId: null, members: [] });
    expect((await call(mate, "GET", `/v1/lab-projects/${project.id}`)).statusCode).toBe(404);

    const unknown = await call(owner, "POST", `/v1/lab-projects/${project.id}/members`, {
      email: "nobody@example.com",
    });
    expect(unknown.json().error).toBe("lab_share_unknown");
    const shared: LabProject = (
      await call(owner, "POST", `/v1/lab-projects/${project.id}/members`, { email: mate.user.email })
    ).json().project;
    expect(shared.collabDocId).toBeTruthy();
    expect(shared.members).toMatchObject([{ userId: mate.user.id, role: "editor" }]);

    // The document starts from the saved files.
    const [doc] = await ctx.services.sql<
      { kind: string; snapshot: Buffer }[]
    >`select kind, snapshot from collab_docs where id = ${shared.collabDocId}`;
    expect(doc!.kind).toBe("lab");
    const y = new Y.Doc();
    Y.applyUpdate(y, new Uint8Array(doc!.snapshot));
    expect(y.getMap<Y.Text>("files").get("util.py")!.toString()).toBe("X = 1\n");

    const seen = (await call(mate, "GET", `/v1/lab-projects/${project.id}`)).json().project;
    expect(seen).toMatchObject({ role: "editor", editable: true, collabDocId: shared.collabDocId });
    expect((await call(mate, "GET", "/v1/lab-projects")).json().projects.map((p: { id: string }) => p.id)).toContain(
      project.id,
    );
    // A shared project's files are written through its document, not by saving them whole.
    const put = await call(owner, "PUT", `/v1/lab-projects/${project.id}`, { files, revision: seen.revision });
    expect(put.json().error).toBe("lab_project_shared");
    // Editors may run it as themselves; only the owner deletes it.
    expect((await call(mate, "POST", `/v1/lab-projects/${project.id}/runs`, {})).statusCode).toBe(202);
    while (await ctx.services.labs.processNext());
    expect((await call(mate, "DELETE", `/v1/lab-projects/${project.id}`)).statusCode).toBe(404);

    expect((await call(owner, "DELETE", `/v1/lab-projects/${project.id}/members/${mate.user.id}`)).statusCode).toBe(
      204,
    );
    expect((await call(mate, "GET", `/v1/lab-projects/${project.id}`)).statusCode).toBe(404);
  });

  it("builds a document whose map holds every file as text", () => {
    const y = new Y.Doc();
    Y.applyUpdate(y, new Uint8Array(collabSnapshot({ "index.html": "<h1>x</h1>", "app.js": "" })));
    expect([...y.getMap<Y.Text>("files").keys()].sort()).toEqual(["app.js", "index.html"]);
  });
});

describe("class tasks: threads and line comments", () => {
  it("tells each learner about the task and the decision, and shows the trainer's line comments", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const klass = (await call(trainer, "POST", "/v1/classes", { name: `Web ${Math.random()}` })).json().class;
    await call(trainer, "POST", `/v1/classes/${klass.id}/members`, { userIds: [learner.user.id] });
    const task = (
      await call(trainer, "POST", `/v1/classes/${klass.id}/lab-tasks`, {
        title: "My page",
        language: "web",
        dueAt: "2030-01-31T12:00:00Z",
      })
    ).json().task;

    const threads = await ctx.services.sql<
      { conversationId: string }[]
    >`select conversation_id from lab_task_threads where task_id = ${task.id} and user_id = ${learner.user.id}`;
    expect(threads).toHaveLength(1);
    const inbox = (await call(learner, "GET", "/v1/inbox")).json();
    expect(JSON.stringify(inbox)).toContain("My page");

    await call(learner, "POST", `/v1/lab-tasks/${task.id}/project`);
    const handed = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json().submission;
    const wrongFile = await call(trainer, "POST", `/v1/lab-submissions/${handed.id}/comments`, {
      file: "nope.js",
      line: 1,
      body: "?",
    });
    expect(wrongFile.json().error).toBe("lab_comment_file");
    const commented = (
      await call(trainer, "POST", `/v1/lab-submissions/${handed.id}/comments`, {
        file: "index.html",
        line: 3,
        body: "Use a title.",
      })
    ).json().submission;
    expect(commented.comments).toMatchObject([{ file: "index.html", line: 3, body: "Use a title." }]);
    expect(
      (
        await call(learner, "POST", `/v1/lab-submissions/${handed.id}/comments`, {
          file: "index.html",
          line: 1,
          body: "x",
        })
      ).statusCode,
    ).toBe(403);

    await call(trainer, "POST", `/v1/lab-submissions/${handed.id}/grade`, { decision: "return", feedback: "Almost." });
    const mine = (await call(learner, "GET", `/v1/lab-tasks/${task.id}/mine`)).json();
    expect(mine.submissions[0].comments).toHaveLength(1);
    // The decision went to the same thread.
    const [count] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from messages where conversation_id = ${threads[0]!.conversationId}`;
    expect(count!.n).toBe(2);
  });
});
