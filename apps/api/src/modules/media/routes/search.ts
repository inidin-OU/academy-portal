/**
 * Transcript search across the organisation's recordings. Learners only find moments in courses they
 * may open and never in recordings of a person who revoked their consent.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { SearchHit } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { can } from "../../../auth/plugin.js";
import type { MediaContext } from "./context.js";

/** The transcript search route, for everyone signed in. */
export function registerSearch(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, authed } = ctx;

  const SearchQuery = z.object({
    q: z.string().trim().min(2).max(200),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  });

  /** Transcript search: every hit is a moment in a video the caller may watch. */
  app.get("/v1/search", authed, async (req) => {
    const { q, limit } = SearchQuery.parse(req.query);
    const includeDrafts = can(req.user, "teach");
    const hits = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) =>
        tx<(SearchHit & { rank: number })[]>`
        with matches as (
          select s.video_asset_id, s.start_ms, s.end_ms, s.text, s.lang,
                 ts_rank_cd(s.tsv, websearch_to_tsquery(s.lang, ${q})) as rank
          from transcript_segments s
          where s.tsv @@ websearch_to_tsquery(s.lang, ${q})
        )
        select m.video_asset_id, lo.id as learning_object_id, lo.title as learning_object_title,
               c.id as course_id, c.title as course_title, m.start_ms, m.end_ms, m.rank,
               ts_headline(m.lang, m.text, websearch_to_tsquery(m.lang, ${q}),
                 'StartSel=' || chr(2) || ', StopSel=' || chr(3) || ', MaxWords=30, MinWords=12') as snippet
        from matches m
        join video_assets v on v.id = m.video_asset_id and v.status = 'ready'
        join learning_objects lo on lo.id = v.learning_object_id
        join course_modules cm on cm.id = lo.module_id
        join courses c on c.id = cm.course_id
        where ${includeDrafts ? tx`c.status <> 'archived'` : tx`course_access(c.id, ${req.user.sub}) and v.likeness_revoked_at is null`}
        order by m.rank desc, m.start_ms
        limit ${limit}
      `,
    );
    return { hits: hits.map(({ rank: _rank, ...hit }) => hit) };
  });
}
