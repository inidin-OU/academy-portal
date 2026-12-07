/** "What my companion knows about me" (ADR 0139): the person sees, corrects and deletes what the companion keeps. */
import type { FastifyInstance } from "fastify";
import { forgetLanguages } from "../language/trainer.js";
import { z } from "zod";
import {
  CompanionSettingsRequest,
  ForgetAllRequest,
  SaveMemoryRequest,
  UpdateMemoryRequest,
  UpdateNoticeRequest,
  type CompanionMemory,
  type CompanionMemoryView,
  type CompanionNotice,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { notFound, parseBody } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import {
  asPerson,
  F_MEMORY,
  memoriesOf,
  memoryOf,
  scheduleRetention,
  settingsOf,
  summariesOf,
} from "../../companion/memory.js";
import { wishesOf } from "../../companion/plan.js";
import { coursesElsewhere, pathOf } from "../../companion/courses.js";
import { noticesOf } from "../../companion/radar.js";
import { withdrawDemand } from "../../companion/career.js";
import { hasConsent, requireOwnSession, setConsent } from "../../compliance/consents.js";
import type { Role } from "@academy/contracts";

const IdParams = z.object({ id: z.uuid() });
/** What the companion memory route groups share, built once per registration. */
function companionMemoryContext(app: FastifyInstance, { sql, personKeys }: { sql: Sql; personKeys: PersonKeyring }) {
  const authed = { preHandler: [app.authenticateCompanion] };
  const person = (user: Claims) => ({ tenantId: user.tid, userId: user.sub });

  const view = (user: Claims): Promise<CompanionMemoryView> =>
    asPerson(sql, person(user), async (tx) => ({
      ...(await settingsOf(tx, user.sub)),
      memories: await memoriesOf(tx, personKeys, person(user)),
      summaries: await summariesOf(tx, personKeys, person(user)),
      wishes: await wishesOf(tx, personKeys, person(user)),
      path: await pathOf(
        tx,
        personKeys,
        person(user),
        user.acc ? (ids) => coursesElsewhere(sql, user.acc!, ids) : undefined,
      ),
      notices: await noticesOf(tx, personKeys, person(user)),
      // Promotional (ADR 0297): only with the person's consent, off by default.
      notifyEmail:
        (await hasConsent(tx, user.sub, "course_recommendations")) &&
        ((await tx<{ on: boolean }[]>`select notify_email as on from companion_settings where user_id = ${user.sub}`)[0]
          ?.on ??
          false),
    }));

  return { sql, personKeys, authed, person, view };
}

type CompanionMemoryContext = ReturnType<typeof companionMemoryContext>;

/** What the companion keeps: the memory, its notices, the person's notes and wishes. */
function registerMemoryRoutes(app: FastifyInstance, shared: CompanionMemoryContext): void {
  const { sql, personKeys, authed, person, view } = shared;
  app.get("/v1/companion/memory", authed, (req) => view(req.user));

  /** The companion's notices (ADR 0145): new courses for a wish, a resting learning path. */
  app.get("/v1/companion/notices", authed, async (req): Promise<{ notices: CompanionNotice[] }> => ({
    notices: await asPerson(sql, person(req.user), (tx) => noticesOf(tx, personKeys, person(req.user))),
  }));

  /** Read, dismissed, or "no more of these" (the wish leaves the radar). */
  app.patch("/v1/companion/notices/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateNoticeRequest, req.body);
    const user = req.user;
    await asPerson(sql, person(user), async (tx) => {
      const [n] = await tx<{ wishId: string | null }[]>`
        update companion_notices set
          read_at = case when ${body.read ?? null}::boolean is true then coalesce(read_at, now()) when ${body.read ?? null}::boolean is false then null else read_at end,
          dismissed_at = case when ${body.dismiss ?? false} or ${body.mute ?? false} then coalesce(dismissed_at, now()) else dismissed_at end
        where id = ${id} and user_id = ${user.sub}
        returning wish_id
      `;
      if (!n) throw notFound("notice");
      if (body.mute && n.wishId)
        await tx`update companion_wishes set radar = false where id = ${n.wishId} and user_id = ${user.sub}`;
    });
    return { ok: true };
  });

  /** A note the person writes themselves. */
  app.post("/v1/companion/memory", authed, async (req, reply): Promise<{ memory: CompanionMemory }> => {
    const { kind, text } = parseBody(SaveMemoryRequest, req.body);
    const user = req.user;
    const memory = await asPerson(sql, person(user), async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into companion_memories (tenant_id, user_id, kind, text, source)
        values (${user.tid}, ${user.sub}, ${kind}, ${await personKeys.encrypt(tx, user.sub, F_MEMORY, text)}, 'manual')
        returning id
      `;
      return (await memoryOf(tx, personKeys, person(user), row!.id))!;
    });
    return reply.status(201).send({ memory });
  });

  app.patch("/v1/companion/memory/:id", authed, async (req): Promise<{ memory: CompanionMemory }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateMemoryRequest, req.body);
    const user = req.user;
    return asPerson(sql, person(user), async (tx) => {
      const sealed = body.text === undefined ? null : await personKeys.encrypt(tx, user.sub, F_MEMORY, body.text);
      const res = await tx`
        update companion_memories set kind = coalesce(${body.kind ?? null}, kind), text = coalesce(${sealed}, text), updated_at = now()
        where id = ${id} and user_id = ${user.sub}
      `;
      if (res.count === 0) throw notFound("memory");
      return { memory: (await memoryOf(tx, personKeys, person(user), id))! };
    });
  });

  app.delete("/v1/companion/memory/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await asPerson(sql, person(user), async (tx) => {
      const res = await tx`delete from companion_memories where id = ${id} and user_id = ${user.sub}`;
      if (res.count === 0) throw notFound("memory");
    });
    return { ok: true };
  });

  /** Drops a learning wish (ADR 0142); the planning conversation stays. */
  app.delete("/v1/companion/wishes/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await asPerson(sql, person(user), async (tx) => {
      await withdrawDemand(tx, person(user), id);
      const res = await tx`delete from companion_wishes where id = ${id} and user_id = ${user.sub}`;
      if (res.count === 0) throw notFound("wish");
    });
    return { ok: true };
  });
}

/** Forgetting everything, the companion's settings, and deleting a conversation. */
function registerForgetAndSettingsRoutes(app: FastifyInstance, shared: CompanionMemoryContext): void {
  const { sql, authed, person, view } = shared;
  /** Forgets everything the companion keeps: notes, summaries and wishes, and the conversations when asked. */
  app.post("/v1/companion/forget", authed, async (req) => {
    const { conversations } = parseBody(ForgetAllRequest, req.body);
    const user = req.user;
    return asPerson(sql, person(user), async (tx) => {
      const memories = (await tx`delete from companion_memories where user_id = ${user.sub}`).count;
      const summaries = (await tx`delete from companion_summaries where user_id = ${user.sub}`).count;
      await tx`delete from companion_notices where user_id = ${user.sub}`;
      await tx`delete from companion_career where user_id = ${user.sub}`;
      await tx`delete from companion_path_steps where user_id = ${user.sub}`;
      // The language trainer's profiles, sessions and evidence (ADR 0220).
      await forgetLanguages(tx, user.sub);
      await withdrawDemand(tx, person(user));
      await tx`delete from companion_wishes where user_id = ${user.sub}`;
      const removed = conversations
        ? (await tx`delete from mentor_conversations where user_id = ${user.sub}`).count
        : 0;
      if (conversations) await tx`delete from companion_jobs where kind = 'summary' and user_id = ${user.sub}`;
      return { memories, summaries, conversations: removed };
    });
  });

  app.put("/v1/companion/settings", authed, async (req): Promise<CompanionMemoryView> => {
    const body = parseBody(CompanionSettingsRequest, req.body);
    const user = req.user;
    await asPerson(sql, person(user), async (tx) => {
      const now = await settingsOf(tx, user.sub);
      const paused = body.paused ?? now.paused;
      const retentionDays = body.retentionDays === undefined ? now.retentionDays : body.retentionDays;
      await tx`
        insert into companion_settings (user_id, tenant_id, memory_paused, retention_days) values (${user.sub}, ${user.tid}, ${paused}, ${retentionDays})
        on conflict (user_id) do update set memory_paused = excluded.memory_paused, retention_days = excluded.retention_days, updated_at = now()
      `;
      if (retentionDays !== now.retentionDays) await scheduleRetention(tx, person(user), retentionDays);
    });
    // The news email is the consent `course_recommendations` (ADR 0297): given by the person to the text's version, withdrawn as easily.
    if (body.notifyEmail !== undefined) {
      if (body.notifyEmail) requireOwnSession(user);
      const [m] = await sql<
        { roles: Role[] }[]
      >`select roles from users where id = ${user.sub} and tenant_id = ${user.tid}`;
      if (!m) throw notFound("user");
      await setConsent(
        { sql },
        { tenantId: user.tid, userId: user.sub, roles: m.roles },
        "course_recommendations",
        body.notifyEmail,
        { version: body.notifyEmailVersion, locale: body.locale, via: "account" },
      );
    }
    return view(user);
  });

  /** The person deletes one of their conversations, with its summary. */
  app.delete("/v1/mentor/conversations/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await asPerson(sql, person(user), async (tx) => {
      const res = await tx`delete from mentor_conversations where id = ${id} and user_id = ${user.sub}`;
      if (res.count === 0) throw notFound("conversation");
    });
    return { ok: true };
  });
}

/**
 * "What my companion knows about me" (ADR 0139): the person sees, corrects and deletes what the
 * companion keeps, pauses it, and sets how long their conversations stay. Only the person: every
 * route acts as them, and the rows show to no one else (ADR 0138). It stays open when the
 * organisation switches the companion off, so the person can always see and delete their data.
 */
export async function companionMemoryRoutes(app: FastifyInstance, deps: { sql: Sql; personKeys: PersonKeyring }) {
  const shared = companionMemoryContext(app, deps);
  registerMemoryRoutes(app, shared);
  registerForgetAndSettingsRoutes(app, shared);
}
