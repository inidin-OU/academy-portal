import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateKitTopicRequest,
  CreateKitVersionRequest,
  KitBlockBody,
  SaveKitBlockRequest,
  SaveKitCompetenciesRequest,
} from "@academy/contracts";
import { lostAgainst } from "../src/kits/rules.js";
import {
  approveVersion,
  createTopic,
  createVersion,
  recordKitCheck,
  saveBlock,
  saveCompetencies,
  versionView,
} from "../src/kits/store.js";
import { createTestApp, type TestContext } from "./helpers.js";

/** Never worse than approved (ADR 0406): a thinner version is taken only knowingly; approval keeps what it rested on. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const body = (over: Partial<KitBlockBody> = {}) =>
  KitBlockBody.parse({
    objectives: ["Start a batch run", "Read its log"],
    explanation: "A batch run starts from the scheduler. ".repeat(20),
    questions: [
      {
        key: "start",
        kind: "choice",
        prompt: "Where does a run start?",
        options: ["The scheduler", "The shell"],
        correct: [0],
        why: "The scheduler starts it.",
      },
      {
        key: "log",
        kind: "choice",
        prompt: "Where is its log?",
        options: ["In the run", "Nowhere"],
        correct: [0],
        why: "Each run keeps its log.",
      },
    ],
    flashcards: [{ front: "Batch run", back: "A job run by the scheduler" }],
    sources: [{ url: "https://docs.example.org/batch", title: "Batch", license: "CC BY 4.0", use: "understood" }],
    ...over,
  });

describe("never worse than approved", () => {
  it("names what a new version lost against the approved one", () => {
    const approved = body();
    expect(lostAgainst(body(), approved)).toEqual([]);
    expect(lostAgainst(body({ questions: body().questions.slice(0, 1), explanation: "Short." }), approved)).toEqual([
      "questions: 2 → 1",
      expect.stringMatching(/^explanation: \d+% shorter$/),
    ]);
    // More is never worse.
    expect(lostAgainst(approved, body({ flashcards: [] }))).toEqual([]);
  });

  it("refuses a thinner version unless a person takes it with a reason, and keeps the sources it rested on", async () => {
    const sql = ctx.services.sql;
    const topic = await createTopic(
      sql,
      CreateKitTopicRequest.parse({ key: `batch-${Date.now()}`, title: "Batch" }),
      null,
      null,
    );
    await saveCompetencies(
      sql,
      topic,
      SaveKitCompetenciesRequest.parse({
        competencies: [
          { key: "run", title: "Starts a run", observable: "starts a batch run", level: "beginner", evidence: "a run" },
        ],
      }).competencies,
    );
    await saveBlock(sql, topic, "runs", SaveKitBlockRequest.parse({ title: "Runs", competencies: [{ key: "run" }] }));
    await sql`insert into kit_sources (url, host, status, content_hash) values ('https://docs.example.org/batch', 'docs.example.org', 'ok', 'hash-1') on conflict do nothing`;
    const passed = async (id: string) => {
      for (const kind of ["review", "claims", "originality"] as const)
        await recordKitCheck(sql, id, kind, {
          by: kind === "review" ? { provider: "openai", model: "gpt" } : null,
          passed: true,
          notes: "ok",
          results: [],
        });
    };
    const first = await createVersion(
      sql,
      topic,
      "runs",
      CreateKitVersionRequest.parse({ author: { provider: "anthropic", model: "claude" }, body: body() }),
      null,
    );
    await passed(first);
    await approveVersion(sql, first, null);
    expect((await versionView(sql, first)).approvalSources).toEqual([
      { url: "https://docs.example.org/batch", hash: "hash-1" },
    ]);

    // A new reading of the sources wrote less: not approved as it is.
    const second = await createVersion(
      sql,
      topic,
      "runs",
      CreateKitVersionRequest.parse({
        author: { provider: "anthropic", model: "claude" },
        body: body({ questions: body().questions.slice(0, 1) }),
      }),
      null,
    );
    await passed(second);
    const view = await versionView(sql, second);
    expect(view.gaps).toEqual(["thinner_than_approved"]);
    expect(view.lostAgainstApproved).toEqual(["questions: 2 → 1"]);
    await expect(approveVersion(sql, second, null)).rejects.toMatchObject({ code: "kit_version_gaps" });
    // Taken knowingly, with the reason kept.
    await approveVersion(sql, second, null, "the second question was wrong");
    expect(await versionView(sql, second)).toMatchObject({
      status: "approved",
      thinnerAccepted: "the second question was wrong",
    });
  });
});
