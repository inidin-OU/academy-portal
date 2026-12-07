/**
 * The list of mentors to book, ranked for the viewer. Its own part because the ranking (weak skills, credits,
 * free slots) is the longest single route of mentoring.
 */
import type { FastifyInstance } from "fastify";
import type { MentorListing, MentorProfile } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { MASTERED } from "../../adaptive/bkt.js";
import { avatarUrl } from "../../auth/session.js";
import { profilingOff } from "../../policy/person-rights.js";
import { packagesOf } from "./packages.js";
import type { MentoringContext } from "./context.js";
import { SLOTS_SHOWN, SLOT_SELECT, scoped, toSlot, type SlotRow } from "./shared.js";

/** Registers GET /v1/mentors. */
export function registerMentorList(app: FastifyInstance, { sql, vatOf, authed }: MentoringContext) {
  /** Mentors to book, ranked for the viewer: expertise covering their weak skills first (HLD §10.6). */
  app.get("/v1/mentors", authed, async (req) => {
    const user = req.user;
    const listings = await withTenant(sql, scoped(user), async (tx): Promise<MentorListing[]> => {
      const profiles = await tx<(MentorProfile & { userId: string; avatarKey: string | null })[]>`
        select p.user_id, u.name, u.avatar_key, p.headline, p.bio, p.expertise, p.active, p.requires_package
        from mentor_profiles p join users u on u.id = p.user_id
        where p.active and p.user_id <> ${user.sub}
      `;
      if (!profiles.length) return [];
      // Mentors for my weak spots come first, unless I objected to profiling (ADR 0293).
      const weak = (await profilingOff(tx, user.sub))
        ? []
        : await tx<{ key: string }[]>`
        select s.key from mastery m join skills s on s.id = m.skill_id
        where m.user_id = ${user.sub} and m.evidence_count > 0 and m.p_mastery < ${MASTERED}
      `;
      const weakKeys = new Set(weak.map((w) => w.key));
      const packages = await packagesOf(
        tx,
        profiles.map((p) => p.userId),
      );
      const held = await tx<{ mentorId: string; n: number }[]>`
        select w.mentor_id, coalesce(sum(pu.sessions_total - pu.sessions_used), 0)::int as n
        from mentoring_workspaces w join mentoring_purchases pu on pu.workspace_id = w.id
        where w.mentee_id = ${user.sub} and w.status = 'active' and pu.status = 'active' and pu.sessions_used < pu.sessions_total
          and (pu.valid_until is null or pu.valid_until > now())
        group by w.mentor_id
      `;
      const credits = new Map(held.map((h) => [h.mentorId, h.n]));
      const slots = await tx<SlotRow[]>`
        ${SLOT_SELECT(tx)}
        where s.mentor_id in ${tx(profiles.map((p) => p.userId))} and lower(s.during) > now() and not mentor_slot_taken(s.id)
        order by lower(s.during)
      `;
      return profiles
        .map(({ avatarKey, ...p }) => {
          const free = slots
            .filter((s) => s.mentorId === p.userId)
            .slice(0, SLOTS_SHOWN)
            .map(toSlot);
          const covers = p.expertise.filter((e) => weakKeys.has(e));
          return {
            ...p,
            avatarUrl: avatarUrl(avatarKey),
            freeSlots: free,
            packages: packages.get(p.userId) ?? [],
            credits: credits.get(p.userId) ?? 0,
            match: { score: covers.length * 10 + (free.length ? 1 : 0), covers },
          };
        })
        .sort(
          (a, b) =>
            b.match.score - a.match.score ||
            (a.freeSlots[0]?.startsAt ?? "~").localeCompare(b.freeSlots[0]?.startsAt ?? "~"),
        );
    });
    return { mentors: listings, vat: await vatOf(user.tid) };
  });
}
