/**
 * The workspace routes: the two people's shared space of one mentoring, listed, opened, edited and booked into.
 * Only the mentor and the mentee reach a workspace; everyone else (staff and admins included) gets 404.
 */
import type { FastifyInstance } from "fastify";
import { BookInWorkspaceRequest, UpdateMentoringWorkspaceRequest, type MentoringWorkspace } from "@academy/contracts";
import { isUniqueViolation, withTenant } from "../../db/client.js";
import { HttpError, forbidden, parseBody } from "../../errors.js";
import { book, booking } from "./book.js";
import type { MentoringContext } from "./context.js";
import { F_GOAL, IdParams, WORKSPACE_SELECT, ownWorkspace, scoped, toSummary, type WorkspaceRow } from "./shared.js";

/** Registers the /v1/mentoring/workspaces routes. */
export function registerWorkspaces(
  app: FastifyInstance,
  { sql, keyring, vatOf, authed, inbox, told, workspaceView }: MentoringContext,
) {
  app.get("/v1/mentoring/workspaces", authed, async (req) => {
    const user = req.user;
    const workspaces = await withTenant(sql, scoped(user), async (tx) => {
      const rows = await tx<WorkspaceRow[]>`
        ${WORKSPACE_SELECT(tx, user.sub)}
        order by (w.status = 'active') desc, n.next_starts_at nulls last, w.updated_at desc
      `;
      return rows.map((r) => toSummary(r, user.sub));
    });
    return { workspaces };
  });

  app.get("/v1/mentoring/workspaces/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const workspace = await withTenant(sql, scoped(user), async (tx) =>
      workspaceView(tx, user.tid, user.sub, await ownWorkspace(tx, user.sub, id)),
    );
    return { workspace: { ...workspace, vat: await vatOf(user.tid) } satisfies MentoringWorkspace };
  });

  /** Title and goal: either of the two. Archiving and reopening: the mentor. */
  app.patch("/v1/mentoring/workspaces/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateMentoringWorkspaceRequest, req.body);
    const user = req.user;
    let workspace: Omit<MentoringWorkspace, "vat">;
    try {
      workspace = await withTenant(sql, scoped(user), async (tx) => {
        const w = await ownWorkspace(tx, user.sub, id);
        if (body.status !== undefined && body.status !== w.status) {
          if (w.mentorId !== user.sub) throw forbidden();
          await tx`
            update mentoring_workspaces set status = ${body.status}, updated_at = now(),
              archived_at = ${body.status === "archived" ? tx`now()` : null}
            where id = ${id}
          `;
        } else if (w.status === "archived" && (body.title !== undefined || body.goal !== undefined)) {
          throw new HttpError(409, "archived", "this workspace is archived");
        }
        if (body.title !== undefined)
          await tx`update mentoring_workspaces set title = ${body.title}, updated_at = now() where id = ${id}`;
        if (body.goal !== undefined) {
          const goal = body.goal ? tx.json(await keyring.sealJson(tx, user.tid, F_GOAL, body.goal)) : null;
          await tx`update mentoring_workspaces set goal = ${goal}, updated_at = now() where id = ${id}`;
        }
        return workspaceView(tx, user.tid, user.sub, await ownWorkspace(tx, user.sub, id));
      });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(409, "active_exists", "the two of you already have an active workspace");
      throw err;
    }
    const other = workspace.role === "mentor" ? workspace.mentee.id : workspace.mentor.id;
    await inbox(user.tid, other, { kind: "mentoring.workspace", workspaceId: id });
    return { workspace: { ...workspace, vat: await vatOf(user.tid) } satisfies MentoringWorkspace };
  });

  /** The next appointment, booked inside the workspace by either of the two (one of the mentor's free slots). */
  app.post("/v1/mentoring/workspaces/:id/bookings", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(BookInWorkspaceRequest, req.body);
    const user = req.user;
    const result = await booking(() =>
      withTenant(sql, scoped(user), async (tx) => {
        const w = await ownWorkspace(tx, user.sub, id);
        if (w.status !== "active") throw new HttpError(409, "archived", "this workspace is archived");
        return book(tx, user.tid, {
          slotId: body.slotId,
          topic: body.topic,
          menteeId: w.menteeId,
          menteeName: w.menteeName,
          workspaceId: w.id,
          mentorId: w.mentorId,
        });
      }),
    );
    const other = result.mentor.id === user.sub ? result.learner.id : result.mentor.id;
    await inbox(user.tid, other, { kind: "booking", booking: result });
    told(user.tid, result);
    return reply.status(201).send({ booking: result });
  });
}
