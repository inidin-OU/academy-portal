"use client";
import { CreativeVariants } from "./variants";
import { CreativeReviews } from "./reviews";
import { Button, Card, ErrorText } from "@/components/ui";
import { useView } from "./artifacts/use-view";
import type { Props } from "./artifacts/props";
import { AuthorCard, ArtifactList, ArtifactHeader, ArtifactEditor } from "./artifacts/parts";
import { ArtifactActions, FilesCard, ProjectNotes, VersionsCard } from "./artifacts/detail-parts";

/**
 * Drafts of one rubric of the room (boards, documents, diagrams, pictures and files, work logs).
 * With onReview, feedback opens in the room's feedback rubric instead of below.
 */
/** drafts: beside the room's canvas (ADR 0111): the canvases themselves are left out, each draft can be brought (or dragged) onto the open canvas, and only `createKinds` are made here. */
export function CreativeArtifacts(props: Props) {
  const v = useView(props);
  const {
    token,
    space,
    members,
    heading,
    onReview,
    data,
    reviewId,
    setReviewId,
    error,
    listHidden,
    setListHidden,
    selected,
    refresh,
    archived,
    setArchived,
    refreshArtifacts,
    t,
    choose,
  } = v;
  return (
    <section className="space-y-4" aria-label={t("creative.artifacts.title")}>
      <div>
        <h2 className="text-xl font-semibold">{heading?.title ?? t("creative.artifacts.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{heading?.hint ?? t("creative.artifacts.hint")}</p>
      </div>
      <ErrorText error={error} />
      <AuthorCard v={v} />
      {!onReview && (
        <CreativeVariants
          token={token}
          spaceId={space.id}
          refresh={refresh}
          onOpen={choose}
          onComplete={refreshArtifacts}
        />
      )}
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
          {t("creative.artifacts.showArchived")}
        </label>
        <Button variant="ghost" aria-pressed={listHidden} onClick={() => setListHidden((v) => !v)}>
          {t(listHidden ? "creative.artifacts.showList" : "creative.artifacts.hideList")}
        </Button>
      </div>
      <div className={`grid items-start gap-4 ${listHidden ? "" : "lg:grid-cols-[240px_minmax(0,1fr)]"}`}>
        <ArtifactList v={v} />
        <div className="min-w-0 space-y-4">
          {!selected && (
            <Card>
              <p className="text-sm text-slate-500">{t("creative.artifacts.select")}</p>
            </Card>
          )}
          {selected && !data && !error && <p>{t("common.loading")}</p>}
          {data && (
            <>
              <Card className="min-w-0 space-y-4">
                <ArtifactHeader v={v} data={data} />
                <ArtifactEditor v={v} data={data} />
                <ArtifactActions v={v} data={data} />
              </Card>
              <FilesCard v={v} data={data} />
              <ProjectNotes v={v} data={data} />
              <VersionsCard v={v} data={data} />
            </>
          )}
        </div>
      </div>
      {!onReview && (
        <CreativeReviews
          onVariant={refreshArtifacts}
          token={token}
          space={space}
          members={members}
          selected={reviewId}
          onSelect={setReviewId}
          refresh={refresh}
        />
      )}
    </section>
  );
}
