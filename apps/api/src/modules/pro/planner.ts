/** The Pro planner's routes: goals, weekly study blocks and the blocks as a calendar file. */
import {
  SaveProGoal,
  SaveProStudyBlock,
  UpdateProGoal,
  type ProGoal,
  type ProPlanner,
  type ProStudyBlock,
} from "@academy/contracts";
import type { FastifyInstance } from "fastify";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { plannerBlocks, plannerIcs } from "../../pro/core.js";
import { Id, type ProContext } from "./shared.js";

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** The planner: a person's goals with their due days and the study blocks of their week. */
export function registerProPlanner(app: FastifyInstance, { sql, authed, pro }: ProContext) {
  const goals = (id: string) => sql<
    { id: string; title: string; due: Date | null; doneAt: Date | null; createdAt: Date }[]
  >`
    select id, title, due, done_at, created_at from pro_goals where account_id = ${id} order by done_at nulls first, due nulls last, created_at`;
  const blocks = (id: string) =>
    sql<
      ProStudyBlock[]
    >`select id, weekday, start_minute, minutes, title from pro_study_blocks where account_id = ${id} order by weekday, start_minute`;
  const planner = async (id: string): Promise<ProPlanner> => ({
    goals: (await goals(id)).map((g): ProGoal => ({
      id: g.id,
      title: g.title,
      // zone: utc – a date column reaches JavaScript as UTC midnight; the goal's day comes back unchanged
      due: g.due ? g.due.toISOString().slice(0, 10) : null,
      doneAt: iso(g.doneAt),
      createdAt: g.createdAt.toISOString(),
    })),
    blocks: await blocks(id),
  });
  app.get("/v1/pro/planner", authed, async (req) => planner(await pro(req)));
  app.post("/v1/pro/goals", authed, async (req) => {
    const id = await pro(req),
      body = parseBody(SaveProGoal, req.body);
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from pro_goals where account_id = ${id}`;
    if (n!.n >= 200) throw new HttpError(409, "pro_limit", "at most 200 goals");
    await sql`insert into pro_goals (account_id, title, due) values (${id}, ${body.title}, ${body.due ?? null})`;
    return planner(id);
  });
  app.patch("/v1/pro/goals/:id", authed, async (req) => {
    const id = await pro(req),
      { id: goal } = Id.parse(req.params),
      body = parseBody(UpdateProGoal, req.body);
    const rows = await sql`update pro_goals set title = coalesce(${body.title ?? null}, title),
      due = case when ${body.due !== undefined} then ${body.due ?? null}::date else due end,
      done_at = case when ${body.done === true} then coalesce(done_at, now()) when ${body.done === false} then null else done_at end
      where id = ${goal} and account_id = ${id}`;
    if (!rows.count) throw notFound("goal");
    return planner(id);
  });
  app.delete("/v1/pro/goals/:id", authed, async (req) => {
    const id = await pro(req),
      { id: goal } = Id.parse(req.params);
    await sql`delete from pro_goals where id = ${goal} and account_id = ${id}`;
    return planner(id);
  });
  app.post("/v1/pro/blocks", authed, async (req) => {
    const id = await pro(req),
      body = parseBody(SaveProStudyBlock, req.body);
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from pro_study_blocks where account_id = ${id}`;
    if (n!.n >= 100) throw new HttpError(409, "pro_limit", "at most 100 study blocks");
    await sql`insert into pro_study_blocks (account_id, weekday, start_minute, minutes, title) values (${id}, ${body.weekday}, ${body.startMinute}, ${body.minutes}, ${body.title})`;
    return planner(id);
  });
  app.delete("/v1/pro/blocks/:id", authed, async (req) => {
    const id = await pro(req),
      { id: block } = Id.parse(req.params);
    await sql`delete from pro_study_blocks where id = ${block} and account_id = ${id}`;
    return planner(id);
  });
  /** The study blocks for the person's own calendar, with reminders. */
  app.get("/v1/pro/planner.ics", authed, async (req, reply) => {
    const id = await pro(req);
    reply
      .header("content-type", "text/calendar; charset=utf-8")
      .header("content-disposition", 'attachment; filename="study-plan.ics"');
    return plannerIcs(await plannerBlocks(sql, id));
  });
}
