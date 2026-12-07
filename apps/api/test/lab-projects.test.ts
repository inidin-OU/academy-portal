import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, LabProject, LabRun, LabTaskSubmission } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0, maxActivePerUser: 3 } });
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

/** Runs queued work, then the run as its author sees it. */
async function finish(user: AuthResponse, runId: string): Promise<LabRun> {
  while (await ctx.services.labs.processNext());
  return (await call(user, "GET", `/v1/lab-runs/${runId}`)).json().run;
}

describe("lab projects", () => {
  it("keeps a project with its files, saves by revision and keeps versions", async () => {
    const owner = await signup(ctx.app);
    const made = await call(owner, "POST", "/v1/lab-projects", { title: "My page", language: "web" });
    expect(made.statusCode, made.body).toBe(201);
    const project: LabProject = made.json().project;
    expect(Object.keys(project.files).sort()).toEqual(["app.js", "index.html", "style.css"]);
    expect((await call(owner, "GET", "/v1/lab-projects")).json().projects.map((p: { id: string }) => p.id)).toEqual([
      project.id,
    ]);

    const saved = await call(owner, "PUT", `/v1/lab-projects/${project.id}`, {
      files: { ...project.files, "index.html": "<h1>Two</h1>" },
      revision: project.revision,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    // A save from an older state is a conflict, not an overwrite.
    const stale = await call(owner, "PUT", `/v1/lab-projects/${project.id}`, {
      files: project.files,
      revision: project.revision,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toBe("lab_project_changed");

    const version = (await call(owner, "POST", `/v1/lab-projects/${project.id}/versions`, { label: "two" })).json()
      .version;
    await call(owner, "PUT", `/v1/lab-projects/${project.id}`, {
      files: { "index.html": "<h1>Three</h1>" },
      revision: saved.json().project.revision,
    });
    const restored = await call(owner, "POST", `/v1/lab-projects/${project.id}/versions/${version.id}/restore`);
    expect(restored.json().project.files["index.html"]).toBe("<h1>Two</h1>");
    expect(
      (await call(owner, "GET", `/v1/lab-projects/${project.id}/versions`))
        .json()
        .versions.map((v: { label: string }) => v.label),
    ).toEqual(["two"]);

    // Web pages run in the browser's preview, never on the server.
    const run = await call(owner, "POST", `/v1/lab-projects/${project.id}/runs`, {});
    expect(run.json().error).toBe("lab_runs_in_browser");

    const other = await addUser(ctx.app, owner, "student");
    expect((await call(other, "GET", `/v1/lab-projects/${project.id}`)).statusCode).toBe(404);
    expect((await call(owner, "DELETE", `/v1/lab-projects/${project.id}`)).statusCode).toBe(204);
  });

  it("refuses file names that could leave the project's folder", async () => {
    const owner = await signup(ctx.app);
    const bad = await call(owner, "POST", "/v1/lab-projects", {
      title: "x",
      language: "python",
      files: { "../main.py": "print(1)" },
    });
    expect(bad.statusCode).toBe(400);
    // A configuration file's dot is a project's (ADR 0505); the sandbox's own names never are.
    for (const name of ["lib/../main.py", "lib/.git/config", ".stdin", "/main.py", "a/b/c/d/e.py"]) {
      const refused = await call(owner, "POST", "/v1/lab-projects", {
        title: "x",
        language: "python",
        files: { "main.py": "print(1)", [name]: "" },
      });
      expect(refused.statusCode, name).toBe(400);
    }
  });

  it("keeps files in folders and runs them in place; pages only for PHP projects", async () => {
    const owner = await signup(ctx.app);
    const files = {
      "main.py": "from lib.text import shout\nprint(shout(input()))\n",
      "lib/text.py": "def shout(s):\n    return s.upper() + '?'\n",
    };
    const project: LabProject = (
      await call(owner, "POST", "/v1/lab-projects", { title: "Folders", language: "python", files })
    ).json().project;
    expect(Object.keys(project.files).sort()).toEqual(["lib/text.py", "main.py"]);
    const queued = await call(owner, "POST", `/v1/lab-projects/${project.id}/runs`, { stdin: "wer\n" });
    expect(queued.statusCode, queued.body).toBe(202);
    const run = await finish(owner, queued.json().run.id);
    expect(run, JSON.stringify(run)).toMatchObject({ status: "done", stdout: "WER?\n", exitCode: 0, http: [] });

    const pages = await call(owner, "POST", `/v1/lab-projects/${project.id}/runs`, {
      http: [{ method: "GET", path: "/" }],
    });
    expect(pages.statusCode).toBe(400);
    expect(pages.json().error).toBe("lab_http_php_only");

    const php: LabProject = (await call(owner, "POST", "/v1/lab-projects", { title: "Site", language: "php" })).json()
      .project;
    expect(Object.keys(php.files)).toEqual(["index.php"]);
    const badPath = await call(owner, "POST", `/v1/lab-projects/${php.id}/runs`, {
      http: [{ method: "GET", path: "index.php" }],
    });
    expect(badPath.statusCode).toBe(400);
  });

  it("runs a program of several files with its input", async () => {
    const owner = await signup(ctx.app);
    const files = {
      "main.py": "from helper import shout\nprint(shout(input()))\n",
      "helper.py": "def shout(s):\n    return s.upper() + '!'\n",
    };
    const project: LabProject = (
      await call(owner, "POST", "/v1/lab-projects", { title: "Two files", language: "python", files })
    ).json().project;
    const queued = await call(owner, "POST", `/v1/lab-projects/${project.id}/runs`, { stdin: "hallo\n" });
    expect(queued.statusCode, queued.body).toBe(202);
    const run = await finish(owner, queued.json().run.id);
    expect(run, JSON.stringify(run)).toMatchObject({
      status: "done",
      stdout: "HALLO!\n",
      exitCode: 0,
      projectId: project.id,
    });
    expect((await call(owner, "GET", `/v1/lab-projects/${project.id}/runs`)).json().runs).toHaveLength(1);
  });
});

async function classWithLearner() {
  const owner = await signup(ctx.app);
  const trainer = await addUser(ctx.app, owner, "trainer");
  const learner = await addUser(ctx.app, owner, "student");
  const outsider = await addUser(ctx.app, owner, "student");
  const klass = (await call(trainer, "POST", "/v1/classes", { name: `Code ${Math.random()}` })).json().class;
  expect(
    (await call(trainer, "POST", `/v1/classes/${klass.id}/members`, { userIds: [learner.user.id] })).statusCode,
  ).toBeLessThan(300);
  return { owner, trainer, learner, outsider, klass };
}

describe("coding tasks for a class", () => {
  it("are the class's teachers' only: another trainer of the organisation sees no copy, hand-in or task", async () => {
    const { owner, trainer, learner, klass } = await classWithLearner();
    const task = (
      await call(trainer, "POST", `/v1/classes/${klass.id}/lab-tasks`, {
        title: "Echo",
        language: "python",
        starter: { "main.py": "print(input())\n" },
      })
    ).json().task;
    const copy: LabProject = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project;
    const submission: LabTaskSubmission = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json()
      .submission;
    const other = await addUser(ctx.app, owner, "trainer");
    // With "teach" alone: as if neither class nor task existed.
    expect((await call(other, "GET", `/v1/lab-projects/${copy.id}`)).statusCode).toBe(404);
    expect((await call(other, "GET", `/v1/lab-projects/${copy.id}/versions`)).statusCode).toBe(404);
    expect((await call(other, "GET", `/v1/lab-tasks/${task.id}/overview`)).statusCode).toBe(404);
    expect((await call(other, "GET", `/v1/classes/${klass.id}/lab-tasks`)).statusCode).toBe(404);
    expect((await call(other, "GET", `/v1/classes/${klass.id}/lab-settings`)).statusCode).toBe(404);
    expect(
      (await call(other, "POST", `/v1/classes/${klass.id}/lab-tasks`, { title: "Mine", language: "python" }))
        .statusCode,
    ).toBe(404);
    expect(
      (await call(other, "PUT", `/v1/lab-tasks/${task.id}`, { title: "Changed", language: "python" })).statusCode,
    ).toBe(404);
    expect((await call(other, "DELETE", `/v1/lab-tasks/${task.id}`)).statusCode).toBe(404);
    expect(
      (await call(other, "POST", `/v1/lab-submissions/${submission.id}/grade`, { decision: "pass", feedback: "" }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await call(other, "POST", `/v1/lab-submissions/${submission.id}/comments`, {
          file: "main.py",
          line: 1,
          body: "Hm",
        })
      ).statusCode,
    ).toBe(404);
    // The one who made the class reads the copy; a teacher put into the class does too.
    expect((await call(trainer, "GET", `/v1/lab-projects/${copy.id}`)).json().project.editable).toBe(false);
    expect(
      (await call(trainer, "POST", `/v1/classes/${klass.id}/members`, { userIds: [other.user.id], role: "teacher" }))
        .statusCode,
    ).toBeLessThan(300);
    expect((await call(other, "GET", `/v1/lab-projects/${copy.id}`)).statusCode).toBe(200);
    expect((await call(other, "GET", `/v1/lab-tasks/${task.id}/overview`)).json().rows).toMatchObject([
      { userId: learner.user.id, projectId: copy.id },
    ]);
  });

  it("lets the tests decide: each learner's copy, a submission graded outside the sandbox", async () => {
    const { trainer, learner, outsider, klass } = await classWithLearner();
    const made = await call(trainer, "POST", `/v1/classes/${klass.id}/lab-tasks`, {
      title: "Double it",
      language: "python",
      starter: { "main.py": "n = int(input())\n" },
      ioTests: [
        { name: "two", stdin: "2\n", expected: "4" },
        { name: "ten", stdin: "10\n", expected: "20" },
      ],
      review: "auto",
    });
    expect(made.statusCode, made.body).toBe(201);
    const task = made.json().task;

    const mine = (await call(learner, "GET", `/v1/me/classes/${klass.id}/lab-tasks`)).json().tasks;
    expect(mine).toMatchObject([{ id: task.id, testCount: 2, projectId: null, submission: null }]);
    expect(JSON.stringify(mine)).not.toContain("expected");
    expect((await call(outsider, "GET", `/v1/lab-tasks/${task.id}/mine`)).statusCode).toBe(404);

    // Handing in needs the learner's own copy first.
    expect((await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json().error).toBe(
      "lab_task_no_project",
    );
    const copy: LabProject = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project;
    expect(copy.files).toEqual({ "main.py": "n = int(input())\n" });
    // Opening it again gives the same copy.
    expect((await call(learner, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project.id).toBe(copy.id);

    const wrong = await call(learner, "PUT", `/v1/lab-projects/${copy.id}`, {
      files: { "main.py": "n = int(input())\nprint(n + 2)\n" },
      revision: copy.revision,
    });
    let submission: LabTaskSubmission = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json()
      .submission;
    expect(submission).toMatchObject({ attempt: 1, status: "submitted", testsRunning: true });
    expect((await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json().error).toBe(
      "lab_submission_open",
    );
    while (await ctx.services.labs.processNext());
    submission = (await call(learner, "GET", `/v1/lab-tasks/${task.id}/mine`)).json().submissions[0];
    expect(submission).toMatchObject({ status: "failed", autoPassed: false, autoScore: 0.5, testsRunning: false });
    expect(submission.tests.map((t) => [t.name, t.passed])).toEqual([
      ["two", true],
      ["ten", false],
    ]);

    await call(learner, "PUT", `/v1/lab-projects/${copy.id}`, {
      files: { "main.py": "n = int(input())\nprint(n * 2)\n" },
      revision: wrong.json().project.revision,
    });
    expect((await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).statusCode).toBe(201);
    while (await ctx.services.labs.processNext());
    const { task: view, submissions } = (await call(learner, "GET", `/v1/lab-tasks/${task.id}/mine`)).json();
    expect(submissions[0]).toMatchObject({ attempt: 2, status: "passed", autoScore: 1 });
    // The submission keeps the files as handed in.
    expect(submissions[0].files).toEqual({ "main.py": "n = int(input())\nprint(n * 2)\n" });
    expect(view.submission.status).toBe("passed");
    expect((await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json().error).toBe("lab_task_passed");

    const overview = (await call(trainer, "GET", `/v1/lab-tasks/${task.id}/overview`)).json();
    expect(overview.rows).toMatchObject([
      { userId: learner.user.id, projectId: copy.id, submission: { status: "passed", attempt: 2 } },
    ]);
    expect(overview.task).toMatchObject({ learners: 1, submitted: 1, decided: 1 });
    // Trainers read the learner's copy, but can't change it.
    expect((await call(trainer, "GET", `/v1/lab-projects/${copy.id}`)).json().project.editable).toBe(false);
    expect((await call(trainer, "PUT", `/v1/lab-projects/${copy.id}`, { files: {}, revision: 1 })).statusCode).toBe(
      404,
    );
    expect((await call(learner, "GET", `/v1/classes/${klass.id}/lab-tasks`)).statusCode).toBe(403);
  });

  it("leaves web pages to the trainer, who may hand them back", async () => {
    const { trainer, learner, klass } = await classWithLearner();
    expect(
      (
        await call(trainer, "POST", `/v1/classes/${klass.id}/lab-tasks`, {
          title: "Page",
          language: "web",
          review: "auto",
        })
      ).statusCode,
    ).toBe(400);
    const task = (
      await call(trainer, "POST", `/v1/classes/${klass.id}/lab-tasks`, { title: "Page", language: "web" })
    ).json().task;
    const copy: LabProject = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project;
    expect(copy.files["index.html"]).toContain("<html");
    const handed = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json().submission;
    expect(handed).toMatchObject({ status: "submitted", testsRunning: false, autoScore: null });

    const back = await call(trainer, "POST", `/v1/lab-submissions/${handed.id}/grade`, {
      decision: "return",
      feedback: "Add a heading.",
    });
    expect(back.json().submission).toMatchObject({ status: "returned", feedback: "Add a heading." });
    const again = (await call(learner, "POST", `/v1/lab-tasks/${task.id}/submissions`)).json().submission;
    expect(again.attempt).toBe(2);
    expect(
      (await call(trainer, "POST", `/v1/lab-submissions/${again.id}/grade`, { decision: "pass" })).json().submission
        .status,
    ).toBe("passed");
    expect(
      (await call(learner, "POST", `/v1/lab-submissions/${again.id}/grade`, { decision: "pass" })).statusCode,
    ).toBe(403);
    // Each decision is in the learner's own notifications too (ADR 0425).
    const news = (await call(learner, "GET", "/v1/notifications")).json();
    expect(
      news.notifications.map((n: { kind: string; verdict: string; path: string }) => [n.kind, n.verdict, n.path]),
    ).toEqual([
      ["lab_submission_graded", "passed", `/lab/tasks/${task.id}`],
      ["lab_submission_graded", "returned", `/lab/tasks/${task.id}`],
    ]);

    expect((await call(trainer, "DELETE", `/v1/lab-tasks/${task.id}`)).statusCode).toBe(204);
    expect((await call(learner, "GET", `/v1/me/classes/${klass.id}/lab-tasks`)).json().tasks).toEqual([]);
  });
});
