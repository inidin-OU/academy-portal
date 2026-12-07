// The MCP tools per area: a student's own agent, learning on one's own, teaching, Creative Space, exchange,
// administration and files. Its own file to keep mcp.test.ts small; each test signs up its own organisation
// (helpers in mcp-fixtures.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, bearer, createTestApp, draftCourse, operatorSession, signup, type TestContext } from "./helpers.js";
import { TOOLS } from "../src/modules/mcp/tools.js";
import { exclusionOf, routeKey } from "../src/modules/mcp/coverage.js";
import { PENDING } from "../src/modules/mcp/coverage-pending.js";
import { mcpFixtures } from "./mcp-fixtures.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const { tokenFor, call, toolNames } = mcpFixtures(() => ctx);

describe("tools for a student's own agent", () => {
  it("plans and studies with my courses, notes, classes, messages and mentoring", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const student = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, trainer.token, "Hygiene");
    await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(trainer.token) });
    const klass = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/classes",
        headers: bearer(trainer.token),
        payload: { name: "Ward 4" },
      })
    ).json().class;
    await ctx.app.inject({
      method: "POST",
      url: `/v1/classes/${klass.id}/members`,
      headers: bearer(trainer.token),
      payload: { userIds: [student.user.id] },
    });
    const { secret } = await tokenFor(student);

    const names = await toolNames(secret);
    expect(names).toEqual(
      expect.arrayContaining([
        "my_courses",
        "my_notes",
        "add_note",
        "my_classes",
        "my_downloads",
        "ask_trainer",
        "list_messages",
        "my_mentoring",
      ]),
    );

    const courses = (await call(secret, "my_courses")).structuredContent!.courses as {
      course: { id: string };
      state: string;
      nextLearningObjectId: string;
    }[];
    expect(courses).toEqual([
      expect.objectContaining({
        course: expect.objectContaining({ id: course.id }),
        state: "active",
        nextLearningObjectId: lo.id,
      }),
    ]);

    // A note as plain text, one paragraph per line.
    const added = await call(secret, "add_note", {
      learningObjectId: lo.id,
      text: "ClusterIP: inside only\nNodePort: on every node",
      positionMs: 12_000,
    });
    expect(added.isError).toBeUndefined();
    const notes = (await call(secret, "my_notes")).structuredContent!.notes as {
      id: string;
      courseTitle: string;
      doc: { content: unknown[] };
    }[];
    expect(notes).toHaveLength(1);
    expect(notes[0]!.courseTitle).toBe("Hygiene");
    expect(notes[0]!.doc.content).toHaveLength(2);
    expect((await call(secret, "edit_note", { noteId: notes[0]!.id, text: "Shorter" })).isError).toBeUndefined();
    expect((await call(secret, "delete_note", { noteId: notes[0]!.id })).isError).toBe(true);

    const classes = (await call(secret, "my_classes")).structuredContent!.classes as { id: string }[];
    expect(classes.map((c) => c.id)).toEqual([klass.id]);
    expect((await call(secret, "my_downloads")).structuredContent).toEqual({ resources: [] });
    expect(
      (await call(secret, "ask_trainer", { learningObjectId: lo.id, text: "Why NodePort?" })).isError,
    ).toBeUndefined();
    expect((await call(secret, "my_mentoring")).structuredContent).toEqual({ workspaces: [] });
  });
});

describe("learning on one's own through MCP", () => {
  it("reaches the lab, the account's learning and Premium, which refused tokens before", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const { secret } = await tokenFor(student);
    expect((await call(secret, "my_lab_projects")).isError).toBeUndefined();
    // In an organisation a learner's lab is its courses, classes and tasks (ADR 0201).
    const made = await call(secret, "create_lab_project", { title: "First steps", language: "python" });
    expect(made.isError).toBe(true);
    expect(made.content[0]!.text).toContain("403");
    expect((await call(secret, "my_trainings")).isError).toBeUndefined();

    const learner = await operatorSession(ctx, `free-${Date.now()}@platform.test`);
    const own = await tokenFor(learner);
    const names = await toolNames(own.secret);
    expect(names).toEqual(expect.arrayContaining(["my_learning", "premium_status", "pro_status"]));
    expect((await call(own.secret, "my_learning")).isError).toBeUndefined();
    expect((await call(own.secret, "premium_status")).isError).toBeUndefined();
    // Paid steps ask first.
    const order = await call(own.secret, "request_course", { title: "Excel basics" });
    expect(order.isError).toBe(true);
    expect(order.content[0]!.text).toContain("confirm");
  });
});

describe("teaching through MCP", () => {
  it("lets a trainer build a programme and a question bank, and keeps those tools from students", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const { secret } = await tokenFor(trainer);
    expect(await toolNames(secret)).toEqual(
      expect.arrayContaining(["create_program", "create_question_bank", "grading_queue"]),
    );

    const made = await call(secret, "create_program", { title: "Cloud basics", summary: "Three courses" });
    expect(made.isError).toBeUndefined();
    const programId = (made.structuredContent!.program as { id: string }).id;
    const read = await call(secret, "get_program", { id: programId });
    expect(read.isError).toBeUndefined();
    expect(read.content[0]!.text).toContain("Cloud basics");

    const bank = await call(secret, "create_question_bank", { title: "Networking", questions: [] });
    expect(bank.isError).toBeUndefined();
    expect((await call(secret, "list_question_banks")).content[0]!.text).toContain("Networking");
    const bankId = (bank.structuredContent!.bank as { id: string }).id;
    expect((await call(secret, "get_question_bank", { id: bankId })).isError).toBeUndefined();
    // Deleting asks first.
    const removal = await call(secret, "delete_question_bank", { id: bankId });
    expect(removal.isError).toBe(true);
    expect(removal.content[0]!.text).toContain("confirm");

    const student = await addUser(ctx.app, owner, "student");
    const learner = await tokenFor(student);
    const names = await toolNames(learner.secret);
    expect(names).not.toContain("create_question_bank");
    expect(names).not.toContain("grade_submission");
  });
});

describe("Creative Space through MCP", () => {
  it("lets an administrator switch it on and a trainer open a room by token, and keeps managing tools from students", async () => {
    const owner = await signup(ctx.app);
    // Settings used to take no tokens.
    const admin = await tokenFor(owner);
    const on = await call(admin.secret, "set_creative_space_enabled", { scope: "organisation", enabled: true });
    expect(on.isError).toBeUndefined();
    expect(on.structuredContent).toMatchObject({ enabled: true, canManage: true });

    const trainer = await addUser(ctx.app, owner, "trainer");
    const { secret } = await tokenFor(trainer);
    expect(await toolNames(secret)).toEqual(
      expect.arrayContaining(["list_creative_rooms", "create_creative_room", "open_class_room", "list_material_kits"]),
    );
    expect((await call(secret, "creative_access", { scope: "organisation" })).structuredContent).toMatchObject({
      enabled: true,
      canTeach: true,
    });
    const made = await call(secret, "create_creative_room", {
      scope: "organisation",
      kind: "individual",
      title: "Design studio",
    });
    expect(made.isError).toBeUndefined();
    const roomId = (made.structuredContent!.space as { id: string }).id;
    expect((await call(secret, "list_creative_rooms", { scope: "organisation" })).content[0]!.text).toContain(
      "Design studio",
    );
    expect((await call(secret, "get_creative_room", { id: roomId })).isError).toBeUndefined();
    // Deleting asks first.
    const removal = await call(secret, "delete_creative_room_date", { id: roomId, dateId: roomId });
    expect(removal.isError).toBe(true);
    expect(removal.content[0]!.text).toContain("confirm");

    const student = await addUser(ctx.app, owner, "student");
    const learner = await tokenFor(student);
    const names = await toolNames(learner.secret);
    expect(names).toContain("list_creative_rooms");
    expect(names).not.toContain("set_creative_space_enabled");
    expect(names).not.toContain("open_class_room");
    expect(names).not.toContain("list_material_kits");
  });
});

describe("exchange through MCP", () => {
  it("opens and reads support tickets and the community board by token, which refused tokens before, and keeps mentor tools from students", async () => {
    const owner = await signup(ctx.app);
    const admin = await tokenFor(owner);
    const area = await call(admin.secret, "create_community_area", { kind: "organisation", title: "Intern" });
    expect(area.isError).toBeUndefined();
    const areaId = (area.structuredContent!.area as { id: string }).id;

    const student = await addUser(ctx.app, owner, "student");
    const { secret } = await tokenFor(student);
    const names = await toolNames(secret);
    expect(names).toEqual(
      expect.arrayContaining([
        "open_ticket",
        "get_ticket",
        "community_board",
        "create_community_topic",
        "my_mentoring",
      ]),
    );
    expect(names).not.toContain("add_mentoring_milestone");
    expect(names).not.toContain("my_mentoring_packages");
    expect(names).not.toContain("escalate_ticket");

    // Support tickets used to refuse every access token.
    const opened = await call(secret, "open_ticket", {
      subject: "Video stops",
      category: "problem",
      body: "It stops after a minute.",
    });
    expect(opened.isError).toBeUndefined();
    const ticketId = (opened.structuredContent!.ticket as { id: string }).id;
    const read = await call(secret, "get_ticket", { id: ticketId });
    expect(read.isError).toBeUndefined();
    expect(read.content[0]!.text).toContain("Video stops");
    expect((await call(secret, "list_tickets", { scope: "mine", status: "all" })).content[0]!.text).toContain(
      "Video stops",
    );

    // So did the community board.
    const board = await call(secret, "community_board");
    expect(board.isError).toBeUndefined();
    expect(board.content[0]!.text).toContain(areaId);
    const topic = await call(secret, "create_community_topic", {
      areaId,
      title: "Kantine",
      body: "Was gibt es heute?",
    });
    expect(topic.isError).toBeUndefined();
    const topicId = (topic.structuredContent!.topic as { id: string }).id;
    expect((await call(secret, "read_community_topic", { id: topicId })).content[0]!.text).toContain(
      "Was gibt es heute?",
    );
    const postId = (topic.structuredContent!.posts as { id: string }[])[0]!.id;
    // Deleting asks first.
    const removal = await call(secret, "delete_community_post", { id: postId });
    expect(removal.isError).toBe(true);
    expect(removal.content[0]!.text).toContain("confirm");
  });
});

describe("administration through MCP", () => {
  it("lets an administrator change a setting and read the plan by token, keeps those tools from trainers, and keeps secrets out of tools", async () => {
    const owner = await signup(ctx.app);
    const admin = await tokenFor(owner);
    expect(await toolNames(admin.secret)).toEqual(
      expect.arrayContaining([
        "ai_for_learners",
        "set_ai_for_learners",
        "organisation_plan",
        "list_teams",
        "run_report",
      ]),
    );

    // Opening the organisation's AI budget to learners asks first.
    const unasked = await call(admin.secret, "set_ai_for_learners", { enabled: true });
    expect(unasked.isError).toBe(true);
    expect(unasked.content[0]!.text).toContain("confirm");
    expect(
      (await call(admin.secret, "set_ai_for_learners", { enabled: true, confirm: true })).structuredContent,
    ).toMatchObject({ enabled: true });
    expect((await call(admin.secret, "ai_for_learners")).structuredContent).toMatchObject({ enabled: true });

    const plan = await call(admin.secret, "organisation_plan");
    expect(plan.isError).toBeUndefined();
    expect(plan.structuredContent).toHaveProperty("usage");

    const trainer = await addUser(ctx.app, owner, "trainer");
    const { secret } = await tokenFor(trainer);
    const names = await toolNames(secret);
    expect(names).not.toContain("set_ai_for_learners");
    expect(names).not.toContain("organisation_plan");
    const forTrainer = (await call(secret, "search_tools", { query: "AI for learners" })).structuredContent!.tools as {
      name: string;
    }[];
    expect(forTrainer.map((t) => t.name)).not.toContain("set_ai_for_learners");

    // Secrets of other systems are entered in the portal: no tool connects an AI provider with its key.
    expect(exclusionOf(routeKey("POST", "/v1/admin/ai/connections"))?.reason).toContain(
      "never through an AI conversation",
    );
    expect([...TOOLS.values()].some((t) => routeKey(t.method, t.path) === "POST /v1/admin/ai/connections")).toBe(false);
    const found = (await call(admin.secret, "search_tools", { query: "AI provider key connection" })).structuredContent!
      .tools as { name: string }[];
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((t) => "apiKey" in TOOLS.get(t.name)!.input.shape)).toBe(false);
  });
});

describe("files through MCP", () => {
  it("takes a file as Base64, hands files back as embedded resources, and asks before deleting one", async () => {
    // A 1×1 PNG: picture routes check the first bytes.
    const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    type Resource = { type: string; resource: { uri: string; mimeType: string; text?: string; blob?: string } };
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const { secret } = await tokenFor(trainer);
    expect(await toolNames(secret)).toEqual(
      expect.arrayContaining(["upload_diagram_file", "diagram_file", "upload_course_cover", "upload_my_photo"]),
    );

    // Up as Base64 with its name in a header (URI-encoded by the tool), down as an embedded resource.
    const made = await call(secret, "create_diagram", { title: "Mit Datei", type: "mindmap" });
    expect(made.isError).toBeUndefined();
    const diagramId = (made.structuredContent!.diagram as { id: string }).id;
    const sent = await call(secret, "upload_diagram_file", {
      id: diagramId,
      fileName: "Plan für März.png",
      contentType: "image/png",
      file: PNG,
    });
    expect(sent.isError).toBeUndefined();
    const uploaded = sent.structuredContent!.file as { id: string; filename: string; sizeBytes: number };
    expect(uploaded).toMatchObject({ filename: "Plan für März.png", sizeBytes: Buffer.from(PNG, "base64").length });
    const got = await call(secret, "diagram_file", { id: diagramId, fileId: uploaded.id });
    expect(got.isError).toBeUndefined();
    const picture = got.content[0] as unknown as Resource;
    expect(picture.type).toBe("resource");
    expect(picture.resource).toMatchObject({ mimeType: "image/png", blob: PNG });
    // Deleting asks first.
    const removal = await call(secret, "delete_diagram_file", { id: diagramId, fileId: uploaded.id });
    expect(removal.isError).toBe(true);
    expect(removal.content[0]!.text).toContain("confirm");

    // The profile photo goes up with its own picture type.
    expect((await call(secret, "upload_my_photo", { contentType: "image/png", file: PNG })).isError).toBeUndefined();
    expect(
      (
        await call(secret, "upload_my_photo", {
          contentType: "image/png",
          file: Buffer.from("not a picture").toString("base64"),
        })
      ).isError,
    ).toBe(true);

    // A text file comes back as text.
    const admin = await tokenFor(owner);
    const csv = await call(admin.secret, "export_report_csv", { source: "rounds", columns: ["name", "state"] });
    expect(csv.isError).toBeUndefined();
    const sheet = csv.content[0] as unknown as Resource;
    expect(sheet.type).toBe("resource");
    expect(sheet.resource.mimeType).toBe("text/csv");
    expect(typeof sheet.resource.text).toBe("string");
    expect(sheet.resource.text!.length).toBeGreaterThan(0);

    // Students get no trainer uploads; a live session's recording stays with the browser's recorder.
    const student = await addUser(ctx.app, owner, "student");
    const learner = await tokenFor(student);
    expect(await toolNames(learner.secret)).not.toContain("upload_diagram_file");
    expect(exclusionOf(routeKey("PUT", "/v1/live-sessions/{id}/recording"))?.reason).toContain("recorder");
    // Every route has a tool or a reason now.
    expect(Object.values(PENDING).flat()).toEqual([]);
  });
});
