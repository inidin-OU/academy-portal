/**
 * The Studio library: the organisation's recordings, renaming one, and moving an unused one to the trash
 * with what happens to its copies at AI video providers.
 */
import type { FastifyInstance } from "fastify";
import { UpdateVideoRequest, type DeleteVideoResponse, type LibraryItem } from "@academy/contracts";
import { withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import * as catalog from "../../catalog/repo.js";
import { videoCopyOutcomes } from "../../../integrations/provider-deletions.js";
import { trashInOrganisation } from "../../../trash/trash.js";
import { IdParams, type AssetRow, type MediaContext } from "./context.js";

/** Listing, renaming and trashing recordings, for people who may teach. */
export function registerLibrary(app: FastifyInstance, ctx: MediaContext): void {
  const { sql, authoring, toAsset } = ctx;

  /** Every recording of the organisation, newest first, with the course item it is used in. */
  app.get("/v1/videos", authoring, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) =>
        tx<
          (AssetRow & {
            createdByName: string | null;
            loTitle: string | null;
            courseId: string | null;
            courseTitle: string | null;
          })[]
        >`
        select v.*, u.name as created_by_name, lo.title as lo_title, c.id as course_id, c.title as course_title
        from video_assets v
        left join users u on u.id = v.created_by
        left join learning_objects lo on lo.id = v.learning_object_id
        left join course_modules m on m.id = lo.module_id
        left join courses c on c.id = m.course_id
        order by v.created_at desc
        limit 500
      `,
    );
    const videos: LibraryItem[] = rows.map((r) => ({
      ...toAsset(r),
      createdBy: r.createdByName,
      usedIn:
        r.learningObjectId && r.courseId
          ? {
              learningObjectId: r.learningObjectId,
              title: r.loTitle!,
              courseId: r.courseId,
              courseTitle: r.courseTitle!,
            }
          : null,
    }));
    return { videos };
  });

  app.patch("/v1/videos/:id", authoring, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateVideoRequest, req.body);
    const video = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [a] = await tx<
        AssetRow[]
      >`update video_assets set title = ${body.title}, updated_at = now() where id = ${id} returning *`;
      if (!a) throw notFound("video");
      return a;
    });
    return { video: toAsset(video) };
  });

  /**
   * Moves a recording that no course uses to the trash (remove it from the course first; ADR 0325).
   * When it is deleted for good, an AI video goes at its provider too, as far as the provider's API
   * allows (ADR 0315): the answer says, per provider, whether it will be deleted there or stays in
   * the organisation's account there.
   */
  app.delete("/v1/videos/:id", authoring, async (req): Promise<DeleteVideoResponse> => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    const atProviders = await withTenant(sql, { tenantId }, async (tx) => {
      const [a] = await tx<AssetRow[]>`select * from video_assets where id = ${id} for update`;
      if (!a) throw notFound("video");
      if (a.learningObjectId)
        throw new HttpError(409, "in_use", "this recording is used in a course; remove it there first");
      if (await catalog.inCourseVersion(tx, id))
        throw new HttpError(
          409,
          "in_course_version",
          "a recorded course version holds this; it is kept as evidence of what was learned",
        );
      const outcomes = await videoCopyOutcomes(tx, id);
      await trashInOrganisation(tx, {
        tenantId,
        kind: "video",
        itemId: id,
        title: a.title ?? a.originalFilename,
        ownerUserId: a.createdBy ?? null,
        deletedBy: req.user.sub,
        scope: "organisation",
      });
      return outcomes;
    });
    return { atProviders };
  });
}
