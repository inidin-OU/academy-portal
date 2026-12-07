/** Practice sessions (ADR 0219): starting one, listing the latest, and pausing, resuming or finishing one. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { StartSessionRequest, UpdateSessionRequest, type PracticeSessionView } from "@academy/contracts";
import { notFound, parseBody } from "../../../errors.js";
import type { TrainerContext } from "./context.js";
import { F_SESSION, LangParams, type SessionPlan, type SessionRow } from "./shared.js";

export function registerSessions(app: FastifyInstance, ctx: TrainerContext) {
  const { personKeys, authed, asPerson, stored, sessionView } = ctx;

  /** Starts a practice session (ADR 0219): its conversation and its settings; corrections after each turn unless chosen. */
  app.post("/v1/companion/languages/:language/sessions", authed, async (req, reply) => {
    const { language } = LangParams.parse(req.params);
    const body = parseBody(StartSessionRequest, req.body);
    const user = req.user;
    const view = await asPerson(user, async (tx) => {
      if (!(await stored(tx, user, language))) throw notFound("language");
      const [c] = await tx<
        { id: string }[]
      >`insert into mentor_conversations (tenant_id, user_id, scope) values (${user.tid}, ${user.sub}, 'courses') returning id`;
      const plan: SessionPlan = {
        goal: body.goal ?? null,
        situation: body.mode === "situation" ? (body.situation ?? null) : null,
      };
      const [r] = await tx<SessionRow[]>`
        insert into language_sessions (tenant_id, user_id, language, conversation_id, mode, correction, focus, plan)
        values (${user.tid}, ${user.sub}, ${language}, ${c!.id}, ${body.mode}, ${body.correction ?? "after_turn"}, ${body.focus ?? "all"},
          ${tx.json(await personKeys.sealJson(tx, user.sub, F_SESSION, plan))})
        returning *
      `;
      return sessionView(tx, user, r!);
    });
    return reply.status(201).send({ session: view });
  });

  /** My latest sessions in a language, the unfinished first. */
  app.get(
    "/v1/companion/languages/:language/sessions",
    authed,
    async (req): Promise<{ sessions: PracticeSessionView[] }> => {
      const { language } = LangParams.parse(req.params);
      const user = req.user;
      return {
        sessions: await asPerson(user, async (tx) => {
          const rows = await tx<SessionRow[]>`
          select * from language_sessions where user_id = ${user.sub} and language = ${language}
          order by (status = 'done'), updated_at desc limit 10
        `;
          return Promise.all(rows.map((r) => sessionView(tx, user, r)));
        }),
      };
    },
  );

  /** Pause, resume or finish a session, or change when it corrects and what it watches. */
  app.patch("/v1/companion/sessions/:id", authed, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = parseBody(UpdateSessionRequest, req.body);
    const user = req.user;
    return {
      session: await asPerson(user, async (tx) => {
        const [r] = await tx<SessionRow[]>`
          update language_sessions set
            status = coalesce(${body.status ?? null}, status),
            correction = coalesce(${body.correction ?? null}, correction),
            focus = coalesce(${body.focus ?? null}, focus),
            updated_at = now()
          where id = ${id} and user_id = ${user.sub}
          returning *
        `;
        if (!r) throw notFound("session");
        return sessionView(tx, user, r);
      }),
    };
  });
}
