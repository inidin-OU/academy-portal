/** One stage of an order job (ADR 0251). */
import { HttpError } from "../../../errors.js";
import { composeOrder, type OrderState, orderStep } from "../../order.js";
import type { FactoryHost } from "../host.js";
import { approveKitStep, resumeKitJob, startKitJob, startKitPlan } from "../jobs.js";
import type { JobRow, Stage } from "../types.js";

/** One stage of an order job (ADR 0251): its jobs started and looked at, then the person's course. */
export async function order(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  const { sql } = f.deps;
  if (job.stage === "compose") {
    const [o] = await sql<
      { ownerAccountId: string | null; ownerUserId: string | null }[]
    >`select owner_account_id, owner_user_id from kit_jobs where id = ${job.id}`;
    if (!f.deps.academy && !job.tenantId)
      throw new HttpError(409, "kit_order_place", "no academy to put the course in");
    const made = await composeOrder(
      sql,
      {
        topicId: job.topicId,
        ownerAccountId: o?.ownerAccountId ?? null,
        ownerUserId: o?.ownerUserId ?? null,
        trainer: job.state.order?.trainer ?? null,
        tenantId: job.tenantId,
      },
      () => f.deps.academy!(),
    );
    await sql`update kit_jobs set course_id = ${made.courseId} where id = ${job.id}`;
    await f.note(
      job,
      "compose",
      `the course is made: ${made.lessons} lesson(s)${made.skipped.length ? `, ${made.skipped.length} block(s) without a checked version left out` : ""}`,
    );
    return null;
  }
  return orderStep(
    {
      sql,
      note: (stage, note) => f.note(job, stage, note),
      startPlan: (topicId, body) =>
        startKitPlan(
          sql,
          topicId,
          { ...body, targetLevel: body.targetLevel as never, notes: "", stepwise: false },
          null,
        ),
      startBlock: (topicId, key, body) =>
        startKitJob(
          sql,
          topicId,
          key,
          {
            kind: body.kind,
            versionId: body.versionId,
            sourceUrls: [],
            notes: "",
            costCap: body.costCap,
            stepwise: false,
          },
          null,
        ),
      approveStep: (id) => approveKitStep(sql, id),
      resume: (id, costCap) => resumeKitJob(sql, id, costCap),
    },
    {
      id: job.id,
      topicId: job.topicId,
      stage: job.stage,
      state: job.state as OrderState,
      costCapEur: job.costCapEur,
      tenantId: job.tenantId,
    },
  );
}
