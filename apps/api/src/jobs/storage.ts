import { LocalDiskStore } from "../storage/store.js";
import { SealedStore } from "../storage/sealed.js";
import { sweepLessonPictures } from "../media/lesson-picture-files.js";
import type { JobContext } from "./context.js";

/** The file key, the local store's half-written and unsealed files, and the community's files. */
export function startStorageSweeps({ services, log }: JobContext) {
  // The file key opened at the start and every ten minutes after (ADR 0448).
  services.fileKeys?.start();
  // Half-written files from a hard stop of the local store: at start, then every six hours. Then the
  // files from before encryption are sealed in place, one at a time (ADR 0448).
  const sweepPartials = () => {
    const sealed = services.store instanceof SealedStore ? services.store : null;
    const disk = sealed ? sealed.disk : services.store;
    if (disk instanceof LocalDiskStore)
      void disk
        .sweepPartials()
        .then((n) => {
          if (n) log.warn({ removed: n }, "removed unfinished storage files");
        })
        .then(async () => {
          if (!sealed) return;
          const { sealed: done, rewrapped, left } = await sealed.maintain();
          if (done || rewrapped || left)
            log.warn(
              { sealed: done, rewrapped, left },
              "stored files: sealed from before encryption, data keys wrapped anew",
            );
        })
        .catch((err) => log.error({ err }, "storage sweep failed"));
  };
  sweepPartials();
  const partialsTimer = setInterval(sweepPartials, 6 * 60 * 60 * 1000);
  partialsTimer.unref();
  // Community files (ADR 0083): unsent uploads go after a day; removed files leave the store.
  const sweepCommunity = () =>
    void (async () => {
      await services.sql`delete from community_files where post_id is null and created_at < now() - interval '1 day'`;
      const gone = await services.sql<
        { objectKey: string }[]
      >`select object_key from community_file_cleanup order by queued_at limit 200`;
      for (const g of gone) {
        await services.store.deletePrefix(g.objectKey);
        await services.sql`delete from community_file_cleanup where object_key = ${g.objectKey}`;
      }
    })().catch((err) => log.error({ err }, "community file sweep failed"));
  const communityFilesTimer = setInterval(sweepCommunity, 10 * 60 * 1000);
  communityFilesTimer.unref();
  // Lesson pictures no lesson and no course version has named for 30 days go (ADR 0562): once a day.
  const sweepPictures = () =>
    void sweepLessonPictures(services.sql, services.store)
      .then((n) => {
        if (n) log.info({ removed: n }, "removed unused lesson pictures");
      })
      .catch((err) => log.error({ err }, "lesson picture sweep failed"));
  const lessonPicturesTimer = setInterval(sweepPictures, 24 * 60 * 60 * 1000);
  lessonPicturesTimer.unref();
  return { partialsTimer, communityFilesTimer, lessonPicturesTimer };
}
