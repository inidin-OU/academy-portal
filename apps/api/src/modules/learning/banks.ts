// Question banks: an organisation's questions that quizzes draw from (ADR 0050); code only beside them (ADR 0594).
import type { FastifyInstance } from "fastify";
import { trashInOrganisation } from "../../trash/trash.js";
import type postgres from "postgres";
import { z } from "zod";
import {
  SaveQuestionBankRequest,
  type QuestionBankDetail,
  type QuestionBankSummary,
  type QuizQuestion,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";

const IdParams = z.object({ id: z.uuid() });

interface BankRow {
  id: string;
  title: string;
  questionCount: number;
  updatedAt: Date;
}

const summary = (r: BankRow): QuestionBankSummary => ({
  id: r.id,
  title: r.title,
  questionCount: r.questionCount,
  updatedAt: r.updatedAt.toISOString(),
});

const select = (tx: Tx) => tx`
  select b.id, b.title, b.updated_at, (select count(*)::int from bank_questions q where q.bank_id = b.id) as question_count
  from question_banks b
`;

/** For quizzes that draw questions: every bank must be one of the organisation's (ADR 0050). */
export async function requireBanks(tx: Tx, content: Record<string, unknown>): Promise<void> {
  const ids = (content.draw as { bankIds?: string[] } | null | undefined)?.bankIds;
  if (!ids?.length) return;
  const found = await tx<{ id: string }[]>`select id from question_banks where id in ${tx(ids)}`;
  if (found.length !== new Set(ids).size)
    throw new HttpError(400, "question_bank_invalid", "draw only from question banks of this organisation");
}

/** Question banks of the organisation, for trainers: questions a quiz can draw from. */
export async function questionBankRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };

  async function detail(tx: Tx, id: string): Promise<QuestionBankDetail> {
    const [b] = await tx<BankRow[]>`${select(tx)} where b.id = ${id}`;
    if (!b) throw notFound("question bank");
    const questions = await tx<
      { question: QuizQuestion }[]
    >`select question from bank_questions where bank_id = ${id} order by position`;
    return { ...summary(b), questions: questions.map((q) => q.question) };
  }

  async function write(tx: Tx, tenantId: string, id: string, questions: QuizQuestion[]) {
    if (new Set(questions.map((q) => q.id)).size !== questions.length)
      throw new HttpError(400, "validation_failed", "questions: ids must be unique");
    // A bank belongs to no course: its questions may show code, but no course picture or diagram, which the learners
    // of another course could not open (ADR 0594).
    if (questions.some((q) => (q.media && q.media.kind !== "code") || q.options.some((o) => o.picture)))
      throw new HttpError(
        400,
        "validation_failed",
        "questions: a bank's questions show code only, no picture or diagram",
      );
    await tx`delete from bank_questions where bank_id = ${id}`;
    for (const [i, q] of questions.entries()) {
      await tx`insert into bank_questions (tenant_id, bank_id, position, question) values (${tenantId}, ${id}, ${i}, ${tx.json(q as unknown as postgres.JSONValue)})`;
    }
  }

  app.get("/v1/question-banks", authoring, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<BankRow[]>`${select(tx)} order by b.title`,
    );
    return { banks: rows.map(summary) };
  });

  app.post("/v1/question-banks", authoring, async (req, reply) => {
    const body = parseBody(SaveQuestionBankRequest, req.body);
    const user = req.user;
    const bank = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [row] = await tx<
        { id: string }[]
      >`insert into question_banks (tenant_id, title, created_by) values (${user.tid}, ${body.title}, ${user.sub}) returning id`;
      await write(tx, user.tid, row!.id, body.questions);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "question_bank.created",
        target: row!.id,
        details: { questions: body.questions.length },
      });
      return detail(tx, row!.id);
    });
    return reply.code(201).send({ bank });
  });

  app.get("/v1/question-banks/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    return { bank: await withTenant(sql, { tenantId: req.user.tid }, (tx) => detail(tx, id)) };
  });

  /** Replaces title and questions. Running attempts keep the questions they drew. */
  app.put("/v1/question-banks/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SaveQuestionBankRequest, req.body);
    const user = req.user;
    const bank = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [row] =
        await tx`update question_banks set title = ${body.title}, updated_at = now() where id = ${id} returning id`;
      if (!row) throw notFound("question bank");
      await write(tx, user.tid, id, body.questions);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "question_bank.changed",
        target: id,
        details: { questions: body.questions.length },
      });
      return detail(tx, id);
    });
    return { bank };
  });

  app.delete("/v1/question-banks/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [used] =
        await tx`select 1 from learning_objects where type = 'quiz' and content->'draw'->'bankIds' ? ${id} limit 1`;
      if (used) throw new HttpError(409, "in_use", "a quiz draws from this bank; change it there first");
      const [row] = await tx<
        { title: string; createdBy: string | null }[]
      >`select title, created_by from question_banks where id = ${id}`;
      if (!row) throw notFound("question bank");
      // To the trash (ADR 0325); deleted for good after 60 days.
      await trashInOrganisation(tx, {
        tenantId: user.tid,
        kind: "question_bank",
        itemId: id,
        title: row.title,
        ownerUserId: row.createdBy,
        deletedBy: user.sub,
        scope: "organisation",
      });
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "question_bank.deleted", target: id });
    });
    return reply.code(204).send();
  });
}
